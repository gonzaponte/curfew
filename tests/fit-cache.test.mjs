import test from "node:test";
import assert from "node:assert/strict";
import { FitCache } from "../web/js/fit-cache.mjs";
test("Fit cache ignores analysis controls and isolates returned objects", () => {
  const cache = new FitCache();
  const request = { action: "fit", text: "1 2", models: ["linear"] };
  const key = cache.key(request);
  cache.set(key, { results: [{ chi2: 1 }] });
  assert.equal(
    cache.key({ ...request, profile: { points: 51 }, target_id: "linear" }),
    key,
  );
  cache.get(key).results[0].chi2 = 999;
  assert.equal(cache.get(key).results[0].chi2, 1);
  assert.equal(cache.get(cache.key({ ...request, text: "2 3" })), null);
  assert.equal(cache.key({ ...request, action: "bootstrap" }), null);
});
test("Fit cache evicts old entries within its memory budget", () => {
  const cache = new FitCache(100);
  cache.set("first", { value: "a".repeat(15) });
  cache.set("second", { value: "b".repeat(15) });
  assert.equal(cache.get("first"), null);
  assert(cache.get("second"));
  cache.set("oversize", { value: "x".repeat(1000) });
  assert.equal(cache.get("oversize"), null);
  assert(cache.size <= cache.limit);
});
