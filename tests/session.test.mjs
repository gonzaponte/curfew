import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession, readSession } from "../web/js/session.mjs";
const settings = {
  request: {
    action: "fit",
    text: "X Y\n1 2",
    format: "table",
    header: true,
    uncertainties: "none",
    x_column: 0,
    y_column: 1,
    sigma_x_column: 2,
    sigma_y_column: 2,
    degree: 2,
    models: ["linear"],
    model_options: {
      linear: {
        initial: { slope: 1 },
        fixed: { intercept: 0 },
        bounds: { slope: [0, null] },
        starts: 2,
      },
    },
    custom: { expression: "a*x", parameters: ["a"], initial: ["1"] },
    validation: "interleaved",
    validation_groups: [""],
  },
  x_label: "Time",
  y_label: "Response",
  x_unit: "s",
  y_unit: "V",
  band_mode: "none",
};
test("session roundtrip preserves complete settings and provenance", async () => {
  const session = await createSession(settings, null, { source_commit: "abc" });
  const loaded = await readSession(JSON.stringify(session));
  assert.deepEqual(loaded.settings, settings);
  assert.equal(loaded.provenance.source_commit, "abc");
});
test("malformed or tampered sessions are rejected", async () => {
  const original = await createSession(settings, null);
  const changed = structuredClone(original);
  changed.settings.request.text = "changed";
  await assert.rejects(readSession(JSON.stringify(changed)), /checksum/);
  const wrong = structuredClone(original);
  wrong.schema_version = 2;
  await assert.rejects(readSession(JSON.stringify(wrong)), /version/);
  const options = structuredClone(original);
  options.settings.request.model_options.linear.starts = 100;
  await assert.rejects(readSession(JSON.stringify(options)), /starting points/);
});
