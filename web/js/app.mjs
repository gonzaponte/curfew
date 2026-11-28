import { setupAdvanced, setAdvanced, receiveAnalysis } from "./advanced.mjs";
import {
  setupInstances,
  getInstances,
  restoreInstances,
} from "./instances.mjs";
import { createSession, readSession, downloadSession } from "./session.mjs";
import {
  clearPreview,
  renderPreview,
  applyEdits,
  tableDirty,
} from "./data-editor.mjs";
import {
  setupConfiguration,
  modelOptions,
  restoreOptions,
} from "./configuration.mjs";
import { setupTabs, activateTab } from "./tabs.mjs";
import { setDiagnostics, drawDiagnostics } from "./diagnostics.mjs";
import { draw } from "./plot.mjs";
import { render } from "./results.mjs";
import { renderSuggestions } from "./suggestions.mjs";
const $ = (id) => document.getElementById(id);
const sample =
  "X\tY\n0\t2.10\n0.5\t2.63\n1\t3.36\n1.5\t4.18\n2\t5.52\n2.5\t6.88\n3\t8.98\n3.5\t11.39\n4\t14.82\n4.5\t18.78";
let latestResult;
let worker,
  ready = false;
function status(text, error = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", error);
}
function busy(active) {
  document
    .querySelectorAll(
      ".inputs input,.inputs select,.inputs textarea,.inputs button,.analysis-controls input,.analysis-controls select,.analysis-controls button",
    )
    .forEach((el) => (el.disabled = active));
  $("fit").disabled = active || !ready;
  $("suggest").disabled = active || !ready;
  $("preview-data").disabled = active || !ready;
  $("cancel").disabled = false;
  $("cancel").hidden = !active;
}
function invalidate() {
  latestResult = null;
  setDiagnostics(null);
  setAdvanced(null);
  $("results").replaceChildren();
  $("suggestions-panel").hidden = true;
  $("suggestions").replaceChildren();
  $("count").textContent = "Run fit to validate observations";
  if (globalThis.Plotly) Plotly.purge("plot");
  status(
    ready ? "Input changed. Run fit to refresh results." : "Loading Python…",
  );
}
function loadSample() {
  clearPreview();
  $("x-label").value = "X";
  $("y-label").value = "Y";
  $("x-unit").value = "";
  $("y-unit").value = "";
  $("data").value = sample;
  $("format").value = "table";
  $("header").checked = true;
  $("uncertainties").value = "none";
  $("use-covariance").checked = false;
  updateUncertainties();
  $("x-column").value = "0";
  $("y-column").value = "1";
  invalidate();
}
function column(id) {
  const value = $(id).value.trim();
  return /^\d+$/.test(value) ? Number(value) : value;
}
function requestSnapshot(action = "fit") {
  const models = [...document.querySelectorAll("#models input:checked")].map(
    (el) => el.value,
  );
  return {
    action,
    instances: getInstances(),
    covariance: {
      enabled: $("use-covariance").checked,
      x: $("covariance-x").value,
      y: $("covariance-y").value,
    },
    target_id: $("diagnostic-model").value,
    profile: {
      parameter: $("profile-parameter").value,
      points: Number($("profile-points").value),
      lower:
        $("profile-lower").value === ""
          ? null
          : Number($("profile-lower").value),
      upper:
        $("profile-upper").value === ""
          ? null
          : Number($("profile-upper").value),
    },
    bootstrap: {
      repetitions: Number($("bootstrap-count").value),
      seed: Number($("bootstrap-seed").value),
    },
    model_options: modelOptions(),
    validation: $("validation").value,
    validation_groups: $("validation-groups")
      .value.split(",")
      .map((value) => value.trim()),
    text: $("data").value,
    format: $("format").value,
    header: $("header").checked,
    x_column: column("x-column"),
    y_column: column("y-column"),
    uncertainties: $("uncertainties").value,
    sigma_x_column: column("sigma-x-column"),
    sigma_y_column: column("sigma-y-column"),
    degree: Number($("degree").value),
    models,
    custom: {
      name: $("custom-name").value,
      expression: $("custom-expression").value,
      parameters: $("custom-parameters")
        .value.split(",")
        .map((value) => value.trim()),
      initial: $("custom-initial")
        .value.split(",")
        .map((value) => value.trim()),
    },
  };
}
function run(action = "fit") {
  if (action !== "preview" && tableDirty()) {
    status("Apply table edits before fitting or suggesting models.", true);
    activateTab("data");
    return;
  }
  const models = [...document.querySelectorAll("#models input:checked")].map(
    (el) => el.value,
  );
  if (action === "fit" && $("configuration-error").textContent) {
    status($("configuration-error").textContent, true);
    return;
  }
  if (
    action === "fit" &&
    !models.length &&
    !getInstances().some((item) => item.enabled)
  ) {
    status("Select at least one model.", true);
    return;
  }
  if (action === "fit" && !$("degree").checkValidity()) {
    $("degree").reportValidity();
    return;
  }
  if (["fit", "suggest"].includes(action)) activateTab("fit");
  if (!["profile", "bootstrap"].includes(action)) {
    latestResult = null;
    setDiagnostics(null);
    $("results").replaceChildren();
    $("suggestions-panel").hidden = true;
    setAdvanced(null);
  }
  busy(true);
  status(
    action === "suggest"
      ? "Evaluating candidate models on held-out data…"
      : "Fitting candidate models locally…",
  );
  worker.postMessage(requestSnapshot(action));
}
async function displayResult(result) {
  latestResult = result;
  await draw(
    result.x,
    result.y,
    result.results
      .filter((r) => !r.error)
      .map((r) => ({
        x: r.curve_x,
        y: r.curve_y,
        label: r.label || r.name,
        id: r.id,
        family: r.name,
        inference: r.inference,
      })),
    { sigma_x: result.sigma_x, sigma_y: result.sigma_y },
  );
  $("count").textContent = `${result.x.length} observations`;
  $("dataset-summary").textContent =
    `${result.x.length} validated observations`;
  if (result.suggestions) {
    $("suggestions-panel").hidden = false;
    renderSuggestions(result.suggestions, (items) => {
      restoreInstances(
        getInstances().map((item) => ({ ...item, enabled: false })),
      );
      document
        .querySelectorAll("#models input")
        .forEach(
          (el) => (el.checked = items.some((item) => item.name === el.value)),
        );
      $("custom-fields").hidden = true;
      if (items.some((item) => item.name === "polynomial"))
        $("degree").value = "2";
      run();
    });
    status("Suggestions ready. Review the scores before choosing models.");
  } else {
    render(result);
    setDiagnostics(result);
    setAdvanced(result);
    status(
      result.cached ? "Fit complete. Reused unchanged fits." : "Fit complete.",
    );
  }
}
function start(auto = false) {
  worker?.terminate();
  ready = false;
  $("fit").disabled = true;
  $("fit").textContent = "Preparing Python…";
  $("suggest").disabled = true;
  $("preview-data").disabled = true;
  worker = new Worker(new URL("./worker.mjs", import.meta.url), {
    type: "module",
  });
  worker.onmessage = async ({ data }) => {
    if (data.type === "progress") {
      status(`${data.message}: ${data.done}/${data.total}`);
      return;
    }
    if (data.type === "ready") {
      ready = true;
      $("fit").textContent = "Run fit";
      busy(false);
      status("Scientific runtime ready.");
      if (auto) run();
    } else if (data.type === "result") {
      busy(false);
      try {
        if (data.result.analysis) {
          receiveAnalysis(data.result.analysis);
          status("Advanced inference complete.");
          return;
        }
        if (data.result.preview) {
          renderPreview(data.result.preview, () => {
            invalidate();
            status("Table has unapplied edits. Apply before fitting.");
          });
          status("Data preview ready.");
          return;
        }
        await displayResult(data.result);
      } catch (error) {
        status(error.message, true);
      }
    } else {
      busy(false);
      status(data.error, true);
      if (data.type === "fatal") {
        ready = false;
        $("suggest").disabled = true;
        $("preview-data").disabled = true;
        $("fit").disabled = false;
        $("fit").textContent = "Retry loading Python";
      }
    }
  };
  worker.onerror = () => {
    ready = false;
    busy(false);
    $("fit").disabled = false;
    $("fit").textContent = "Retry loading Python";
    status("Worker failed. Check your network connection and retry.", true);
  };
}
$("edit-data").onclick = () => activateTab("data");
$("preview-data").onclick = () => run("preview");
$("apply-data").onclick = () => {
  const edited = applyEdits();
  if (!edited) return;
  $("data").value = edited.text;
  $("format").value = "csv";
  $("header").checked = edited.has_header;
  $("x-column").value = String(edited.roles.X);
  $("y-column").value = String(edited.roles.Y);
  if (edited.roles.sigma_x !== undefined)
    $("sigma-x-column").value = String(edited.roles.sigma_x);
  if (edited.roles.sigma_y !== undefined)
    $("sigma-y-column").value = String(edited.roles.sigma_y);
  updateUncertainties();
  invalidate();
  run("preview");
};
$("suggest").onclick = () => run("suggest");
$("fit").onclick = () => (ready ? run() : start(true));
$("cancel").onclick = () => {
  worker.terminate();
  busy(false);
  status("Fit cancelled. Restarting Python…");
  start();
};
$("sample").onclick = loadSample;
$("upload").onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    clearPreview();
    $("data").value = await file.text();
    $("format").value = "csv";
    updateUncertainties();
    invalidate();
  } catch (error) {
    status(`File could not be read: ${error.message}`, true);
  }
};
document.querySelectorAll(".inputs").forEach((container) =>
  container.addEventListener("input", (event) => {
    if (
      event.target.id === "upload" ||
      event.target.closest(".session-controls")
    )
      return;
    if (event.target.id === "config-model") return;
    if (
      [
        "data",
        "format",
        "header",
        "uncertainties",
        "x-column",
        "y-column",
        "sigma-x-column",
        "sigma-y-column",
      ].includes(event.target.id)
    ) {
      clearPreview();
    }
    invalidate();
  }),
);
function updateUncertainties() {
  $("csv-column-settings").hidden = $("format").value !== "csv";
  const mode = $("uncertainties").value;
  $("uncertainty-columns").hidden =
    mode === "none" || $("format").value !== "csv";
  $("sigma-x-label").hidden = mode !== "xy";
  $("uncertainty-help").textContent = $("use-covariance").checked
    ? "Covariance matrices supply absolute measurement errors. Optional σ columns must match their marginal standard deviations."
    : mode === "none"
      ? "No uncertainties: unit σy weights. χ² equals SSR."
      : `Positive, independent 1σ standard deviations. Table order: ${mode === "xy" ? "X, Y, σx, σy" : "X, Y, σy"}. CSV: choose uncertainty columns.`;
}
$("uncertainties").addEventListener("change", () => {
  $("sigma-y-column").value = $("uncertainties").value === "xy" ? "3" : "2";
  updateUncertainties();
});
$("format").addEventListener("change", updateUncertainties);
$("use-covariance").addEventListener("change", updateUncertainties);
$("custom-enabled").addEventListener("change", () => {
  $("custom-fields").hidden = !$("custom-enabled").checked;
});
$("band-mode").onchange = () => {
  if (latestResult)
    draw(
      latestResult.x,
      latestResult.y,
      latestResult.results
        .filter((r) => !r.error)
        .map((r) => ({
          x: r.curve_x,
          y: r.curve_y,
          label: r.label || r.name,
          id: r.id,
          family: r.name,
          inference: r.inference,
        })),
      { sigma_x: latestResult.sigma_x, sigma_y: latestResult.sigma_y },
    );
};
$("validation").onchange = () =>
  ($("validation-groups-label").hidden = $("validation").value !== "grouped");
const buildInfo = fetch(new URL("../build-info.json", import.meta.url))
  .then((response) => (response.ok ? response.json() : {}))
  .catch(() => ({}));
function settingsSnapshot() {
  return {
    request: requestSnapshot("fit"),
    x_label: $("x-label").value,
    y_label: $("y-label").value,
    x_unit: $("x-unit").value,
    y_unit: $("y-unit").value,
    band_mode: $("band-mode").value,
  };
}
$("save-session").onclick = async () => {
  try {
    if (tableDirty()) throw new Error("Apply table edits before saving.");
    const session = await createSession(
      settingsSnapshot(),
      latestResult,
      await buildInfo,
    );
    downloadSession(session);
    $("session-status").textContent = "Session saved.";
  } catch (error) {
    $("session-status").textContent = error.message;
  }
};
$("load-session").onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 20_000_000) throw new Error("Session file exceeds 20 MB.");
    const saved = await readSession(await file.text());
    const s = saved.settings,
      r = s.request;
    clearPreview();
    invalidate();
    for (const [id, key] of [
      ["data", "text"],
      ["format", "format"],
      ["x-column", "x_column"],
      ["y-column", "y_column"],
      ["uncertainties", "uncertainties"],
      ["sigma-x-column", "sigma_x_column"],
      ["sigma-y-column", "sigma_y_column"],
      ["degree", "degree"],
      ["validation", "validation"],
    ])
      $(id).value = String(r[key]);
    $("header").checked = r.header;
    $("use-covariance").checked = !!r.covariance?.enabled;
    $("covariance-y").value = r.covariance?.y || "";
    $("covariance-x").value = r.covariance?.x || "";
    $("validation-groups").value = r.validation_groups.join(", ");
    document
      .querySelectorAll("#models input")
      .forEach((el) => (el.checked = r.models.includes(el.value)));
    $("custom-expression").value = r.custom.expression;
    $("custom-name").value = r.custom.name || "";
    $("custom-parameters").value = r.custom.parameters.join(", ");
    $("custom-initial").value = r.custom.initial.join(", ");
    for (const [id, key] of [
      ["x-label", "x_label"],
      ["y-label", "y_label"],
      ["x-unit", "x_unit"],
      ["y-unit", "y_unit"],
      ["band-mode", "band_mode"],
    ])
      $(id).value = s[key];
    restoreInstances(r.instances || []);
    restoreOptions(r.model_options);
    for (const [id, value] of [
      ["profile-points", r.profile?.points ?? 21],
      ["profile-lower", r.profile?.lower ?? ""],
      ["profile-upper", r.profile?.upper ?? ""],
      ["bootstrap-count", r.bootstrap?.repetitions ?? 200],
      ["bootstrap-seed", r.bootstrap?.seed ?? 0],
    ])
      $(id).value = String(value);
    updateUncertainties();
    $("custom-fields").hidden = !$("custom-enabled").checked;
    $("validation-groups-label").hidden = r.validation !== "grouped";
    $("configuration-error").textContent = "";
    if (saved.results) await displayResult(saved.results);
    if (r.target_id) {
      $("diagnostic-model").value = r.target_id;
      $("diagnostic-model").dispatchEvent(new Event("change"));
    }
    if (r.profile?.parameter)
      $("profile-parameter").value = r.profile.parameter;
    $("session-status").textContent =
      "Session restored. Saved results are historical; recompute to verify with the current runtime.";
    $("session-provenance").textContent = JSON.stringify(
      { created_at: saved.created_at, ...saved.provenance },
      null,
      2,
    );
    status("Session loaded. Recompute fits to verify saved results.");
    activateTab("fit");
  } catch (error) {
    $("session-status").textContent = error.message;
  }
};
$("recompute-session").onclick = () => {
  activateTab("fit");
  run();
};
setupAdvanced(run);
setupConfiguration(getInstances);
setupInstances((name) => ({
  degree: Number($("degree").value),
  custom: {
    name: "",
    expression: $("custom-expression").value,
    parameters: $("custom-parameters")
      .value.split(",")
      .map((v) => v.trim()),
    initial: $("custom-initial")
      .value.split(",")
      .map((v) => v.trim()),
  },
  options: modelOptions()[name] || { starts: 1 },
}));
document.addEventListener("instances-changed", () => invalidate());
setupTabs();
$("diagnostic-model").onchange = drawDiagnostics;
$("diagnostic-mode").onchange = drawDiagnostics;
document.addEventListener("workspace-tab", drawDiagnostics);
loadSample();
start(true);
