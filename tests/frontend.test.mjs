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
