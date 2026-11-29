import { FitCache } from "./fit-cache.mjs";
export class CancelledError extends Error {
  constructor() {
    super("Cancelled");
    this.name = "CancelledError";
  }
}
// A worker owns one Python runtime and executes one request at a time.
export class WorkerPool {
  constructor({
    createWorker,
    limit = 2,
    onReady = () => {},
    onError = () => {},
  }) {
    this.createWorker = createWorker;
    this.limit = limit;
    this.onReady = onReady;
    this.onError = onError;
    this.slots = new Set();
    this.queue = [];
    this.cache = new FitCache();
  }
  warmup() {
    if (!this.slots.size) this.spawn();
  }
  submit(request, { onStart = () => {}, onProgress = () => {} } = {}) {
    let resolve, reject;
    const promise = new Promise((a, b) => {
      resolve = a;
      reject = b;
    });
    const job = { request, onStart, onProgress, resolve, reject, done: false };
    const key = this.cache.key(request);
    const cached = this.cache.get(key);
    if (cached) {
      queueMicrotask(() => {
        if (job.done) return;
        job.done = true;
        resolve({ ...cached, cached: true });
      });
    } else {
      job.key = key;
      this.queue.push(job);
      this.pump();
    }
    return { promise, cancel: () => this.cancel(job) };
  }
  spawn() {
    const slot = { worker: this.createWorker(), ready: false, job: null };
    this.slots.add(slot);
    slot.worker.onmessage = ({ data }) => {
      if (!this.slots.has(slot)) return;
      if (data.type === "ready") {
        slot.ready = true;
        this.onReady();
        this.pump();
      } else if (data.type === "fatal") {
        this.fail(slot, new Error(data.error));
      } else if (data.type === "progress") {
        slot.job?.onProgress(data);
      } else if (slot.job) {
        const job = slot.job;
        slot.job = null;
        job.done = true;
        if (data.type === "result") {
          this.cache.set(job.key, data.result);
          job.resolve(data.result);
        } else job.reject(new Error(data.error || "Worker failed"));
        this.pump();
      }
    };
    slot.worker.onerror = () =>
      this.fail(slot, new Error("Scientific worker failed. Retry the fit."));
    return slot;
  }
  fail(slot, error) {
    if (!this.slots.delete(slot)) return;
    slot.worker.terminate();
    if (slot.job) {
      slot.job.done = true;
      slot.job.reject(error);
    }
    // A failed startup must not enter an endless download/retry loop.
    for (const job of this.queue.splice(0)) {
      job.done = true;
      job.reject(error);
    }
    this.onError(error);
  }
  pump() {
    for (const slot of this.slots) {
      if (!slot.ready || slot.job || !this.queue.length) continue;
      const job = this.queue.shift();
      slot.job = job;
      job.onStart();
      slot.worker.postMessage(job.request);
    }
    const warming = [...this.slots].filter((slot) => !slot.ready).length;
    if (this.queue.length > warming && this.slots.size < this.limit) {
      this.spawn();
      this.pump();
    }
  }
  cancel(job) {
    if (job.done) return;
    job.done = true;
    this.queue = this.queue.filter((item) => item !== job);
    for (const slot of this.slots)
      if (slot.job === job) {
        this.slots.delete(slot);
        slot.worker.terminate();
        break;
      }
    job.reject(new CancelledError());
    this.pump();
  }
}
