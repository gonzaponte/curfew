import { test } from "node:test";
import assert from "node:assert/strict";
import { parameterCSV, fittedCSV } from "../web/js/results.mjs";
test("exports preserve precision and observation order", () => {
  assert.equal(
    parameterCSV({ slope: 1.234567890123 }),
    "parameter,value\nslope,1.234567890123\n",
  );
  assert.equal(
    fittedCSV({ x: [2, 1], y: [5, 3] }, { fitted: [4, 3], residuals: [1, 0] }),
    "x,y,fitted,residual\n2,5,4,1\n1,3,3,0\n",
  );
});
test("uncertainty exports preserve sigmas and adjusted coordinates", () => {
  assert.equal(
    fittedCSV(
      { x: [1], y: [3], sigma_x: [0.1], sigma_y: [0.2] },
      {
        fitted: [2.9],
        residuals: [0.1],
        adjusted_x: [1.02],
        adjusted_fitted: [2.95],
      },
    ),
    "x,y,fitted,residual,sigma_x,sigma_y,adjusted_x,adjusted_fitted\n1,3,2.9,0.1,0.1,0.2,1.02,2.95\n",
  );
  assert.equal(
    fittedCSV(
      { x: [1], y: [3], sigma_y: [0.2] },
      { fitted: [2.9], residuals: [0.1] },
    ),
    "x,y,fitted,residual,sigma_y\n1,3,2.9,0.1,0.2\n",
  );
});

test("obsolete parameter settings are removed when a model changes", async () => {
  const { pruneOptions } = await import("../web/js/configuration.mjs");
  const original = {
    initial: { c0: 1, c2: 3 },
    fixed: { c2: 3 },
    bounds: { c2: [0, 4] },
    starts: 2,
  };
  assert.deepEqual(pruneOptions(original, ["c0", "c1"]), {
    initial: { c0: 1 },
    fixed: {},
    bounds: {},
    starts: 2,
  });
  assert.equal(original.fixed.c2, 3);
});
