import test from "node:test";
import assert from "node:assert/strict";
import { WorkerPool, CancelledError } from "../web/js/worker-pool.mjs";
import { FitJobs, candidateRequests } from "../web/js/fit-jobs.mjs";
const tick = () => new Promise((resolve) => setImmediate(resolve));
function fixture(limit = 2) {
  const workers = [];
  const pool = new WorkerPool({
    limit,
    createWorker: () => {
      const worker = {
        requests: [],
        terminated: false,
        postMessage(data) {
          this.requests.push(data);
        },
        terminate() {
          this.terminated = true;
        },
        emit(data) {
          this.onmessage({ data });
        },
      };
      workers.push(worker);
      return worker;
    },
  });
  return { pool, workers };
}
const request = (models = ["linear", "exponential"]) => ({
  action: "fit",
  text: "0 1\n1 3\n2 5\n3 7",
  format: "table",
  models,
  instances: [],
  degree: 2,
  custom: { name: "", expression: "a*x", parameters: ["a"], initial: [1] },
  model_options: {},
});
const result = (name, value = 1) => ({
  x: [0, 1, 2, 3],
  y: [1, 3, 5, 7],
  results: [{ id: name, name, label: name, parameters: { value } }],
});

test("worker pool executes fits concurrently and bounds the queue", async () => {
  const { pool, workers } = fixture();
  const jobs = ["linear", "exponential", "polynomial"].map((name) =>
    pool.submit(request([name])),
  );
  assert.equal(workers.length, 2);
  workers.forEach((w) => w.emit({ type: "ready" }));
  assert.equal(workers[0].requests.length, 1);
  assert.equal(workers[1].requests.length, 1);
  workers[1].emit({ type: "result", result: result("exponential") });
  assert.equal(workers[1].requests.length, 2);
  assert.equal(workers.length, 2);
  workers[0].emit({ type: "result", result: result("linear") });
  workers[1].emit({ type: "result", result: result("polynomial") });
  await Promise.all(jobs.map((job) => job.promise));
});

test("queued cancellation does not start work; running cancellation terminates only its worker", async () => {
  const { pool, workers } = fixture();
  const a = pool.submit(request(["linear"]));
  const b = pool.submit(request(["exponential"]));
  const c = pool.submit(request(["polynomial"]));
  const cRejected = assert.rejects(c.promise, CancelledError);
  c.cancel();
  await cRejected;
  workers.forEach((w) => w.emit({ type: "ready" }));
  const aRejected = assert.rejects(a.promise, CancelledError);
  a.cancel();
  await aRejected;
  assert(workers[0].terminated);
  assert(!workers[1].terminated);
  workers[0].emit({ type: "result", result: result("linear", 999) });
  workers[1].emit({ type: "result", result: result("exponential") });
  assert.equal((await b.promise).results[0].name, "exponential");
  assert.equal(workers.length, 2);
  assert.equal(workers[1].requests.length, 1);
});

test("cached fits survive cancellation of another worker and return independent results", async () => {
  const { pool, workers } = fixture();
  const first = pool.submit(request(["linear"]));
  const other = pool.submit(request(["exponential"]));
  workers.forEach((w) => w.emit({ type: "ready" }));
  workers[0].emit({ type: "result", result: result("linear") });
  await first.promise;
  const rejected = assert.rejects(other.promise, CancelledError);
  other.cancel();
  await rejected;
  const cached = await pool.submit(request(["linear"])).promise;
  assert(cached.cached);
  cached.results[0].parameters.value = 999;
  assert.equal(
    (await pool.submit(request(["linear"])).promise).results[0].parameters
      .value,
    1,
  );
  assert.equal(workers[0].requests.length, 1);
});

test("startup errors reject queued work without spawning an endless retry loop", async () => {
  const { pool, workers } = fixture();
  const a = pool.submit(request(["linear"]));
  const b = pool.submit(request(["exponential"]));
  const rejected = Promise.all([
    assert.rejects(a.promise, /offline/),
    assert.rejects(b.promise, /offline/),
  ]);
  workers[0].emit({ type: "fatal", error: "offline" });
  workers[1].emit({ type: "fatal", error: "offline" });
  await rejected;
  assert.equal(workers.length, 2);
  const retry = pool.submit(request(["linear"]));
  workers[2].emit({ type: "ready" });
  workers[2].emit({ type: "result", result: result("linear") });
  await retry.promise;
});

test("adding a model retains completed curves and starts only the new candidate", async () => {
  const { pool, workers } = fixture();
  const jobs = new FitJobs(pool, () => {});
  jobs.sync(request(["linear"]));
  workers[0].emit({ type: "ready" });
  workers[0].emit({ type: "result", result: result("linear") });
  await tick();
  jobs.sync(request());
  assert.equal(jobs.result().results[0].name, "linear");
  assert.equal(jobs.result().partial, true);
  assert.equal(workers[0].requests.length, 2);
  assert.deepEqual(workers[0].requests[1].models, ["exponential"]);
  workers[0].emit({ type: "result", result: result("exponential") });
  await tick();
  assert.deepEqual(
    jobs.result().results.map((r) => r.name),
    ["linear", "exponential"],
  );
  assert.equal(jobs.result().partial, false);
});

test("superseded data and removed candidates cannot publish stale results", async () => {
  const { pool, workers } = fixture();
  const jobs = new FitJobs(pool, () => {});
  jobs.sync(request());
  workers.forEach((w) => w.emit({ type: "ready" }));
  jobs.sync({ ...request(["linear"]), text: "0 10\n1 20\n2 30\n3 40" });
  assert(workers[0].terminated && workers[1].terminated);
  workers[0].emit({ type: "result", result: result("linear", 999) });
  workers[1].emit({ type: "result", result: result("exponential", 999) });
  workers[2].emit({ type: "ready" });
  workers[2].emit({ type: "result", result: result("linear", 10) });
  await tick();
  assert.deepEqual(
    jobs.result().results.map((r) => r.parameters.value),
    [10],
  );
});

test("rapid editing waits for explicit start and per-model cancellation persists", async () => {
  const { pool, workers } = fixture();
  const jobs = new FitJobs(pool, () => {});
  jobs.sync(request(["linear"]), { start: false });
  jobs.sync({ ...request(["linear"]), text: "new" }, { start: false });
  assert.equal(workers.length, 0);
  jobs.cancel("linear");
  jobs.sync({ ...request(["linear"]), text: "new" });
  assert.equal(workers.length, 0);
  jobs.sync({ ...request(["linear"]), text: "new" }, { force: true });
  workers[0].emit({ type: "ready" });
  workers[0].emit({ type: "result", result: result("linear") });
  // A completion queued in a promise must also lose to cancellation.
  jobs.cancel("linear");
  await tick();
  assert.equal(jobs.entries.get("linear").state, "cancelled");
  assert.equal(jobs.result(), null);
});

test("independent candidate requests ignore unrelated templates and settings", () => {
  const base = {
    ...request(),
    instances: [
      {
        id: "candidate-quad",
        name: "polynomial",
        enabled: true,
        degree: 2,
        label: "Square",
      },
    ],
  };
  const changed = {
    ...base,
    degree: 6,
    custom: { expression: "bad" },
    model_options: { gaussian: { starts: 4 } },
  };
  const isolate = (r, id) =>
    candidateRequests(r).find((c) => c.id === id).request;
  assert.deepEqual(isolate(base, "linear"), isolate(changed, "linear"));
  assert.deepEqual(
    isolate(base, "candidate-quad"),
    isolate(changed, "candidate-quad"),
  );
});

test("resuming cancelled jobs preserves completed fit identities", async () => {
  const { pool, workers } = fixture();
  const jobs = new FitJobs(pool, () => {});
  jobs.sync(request());
  workers.forEach((w) => w.emit({ type: "ready" }));
  workers[0].emit({ type: "result", result: result("linear") });
  await tick();
  const completed = jobs.result().results[0];
  jobs.cancelAll();
  jobs.sync(request(), { retryCancelled: true });
  assert.equal(jobs.result().results[0], completed);
  assert.deepEqual(
    workers[0].requests.map((r) => r.models[0]),
    ["linear", "exponential"],
  );
  workers[0].emit({ type: "result", result: result("exponential") });
  await tick();
  assert.equal(jobs.result().results.length, 2);
});
