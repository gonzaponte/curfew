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

test("optional custom names and analysis controls survive sessions", async () => {
  const named = structuredClone(settings);
  named.request.custom.name = "Decay τ";
  named.request.profile = {
    parameter: "a",
    points: 21,
    lower: null,
    upper: null,
  };
  named.request.bootstrap = { repetitions: 200, seed: 42 };
  const session = await createSession(named, null);
  assert.deepEqual(
    (await readSession(JSON.stringify(session))).settings,
    named,
  );
  named.request.custom.name = "x".repeat(81);
  await assert.rejects(createSession(named, null), /function name/);
});

test("malformed archived analyses are rejected before rendering", async () => {
  const results = {
    x: [1],
    y: [2],
    sigma_x: null,
    sigma_y: null,
    results: [],
    analyses: { linear: { profile: {} } },
  };
  await assert.rejects(createSession(settings, results), /analysis model/);
});

test("automatic fitting preference is optional and validated", async () => {
  const manual = structuredClone(settings);
  manual.auto_fit = false;
  const session = await createSession(manual, null);
  assert.equal(
    (await readSession(JSON.stringify(session))).settings.auto_fit,
    false,
  );
  manual.auto_fit = "yes";
  await assert.rejects(createSession(manual, null), /automatic fitting/);
});

test("physical model families roundtrip in sessions", async () => {
  const physical = structuredClone(settings);
  physical.request.models = [
    "sigmoid",
    "lorentzian",
    "decay",
    "saturation",
    "damped_oscillation",
  ];
  physical.request.model_options = {
    lorentzian: { starts: 2, bounds: { gamma: [0.01, null] } },
  };
  const saved = await createSession(physical, null);
  assert.deepEqual(
    (await readSession(JSON.stringify(saved))).settings,
    physical,
  );
});
