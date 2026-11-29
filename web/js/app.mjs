import { setupHelpers } from "./helpers.mjs";
import { WorkerPool, CancelledError } from "./worker-pool.mjs";
import { FitJobs } from "./fit-jobs.mjs";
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
let latestResult, auxiliary, automaticTimer;
let ready = false,
  changesSuspended = true,
  renderEpoch = 0;
let plotQueue = Promise.resolve();
const pool = new WorkerPool({
  createWorker: () =>
    new Worker(new URL("./worker.mjs", import.meta.url), { type: "module" }),
  limit: Math.max(1, Math.min(2, navigator.hardwareConcurrency || 2)),
  onReady: () => {
    ready = true;
    busy();
  },
  onError: (error) => {
    if (!pool.slots.size) {
      ready = false;
      busy();
      status(error.message, true);
    }
  },
});
const fits = new FitJobs(pool, () => {
  if (!changesSuspended)
    refreshFits().catch((error) => status(error.message, true));
});
function status(text, error = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", error);
}
function busy() {
  $("fit").disabled = !ready && pool.slots.size > 0;
  $("fit").textContent = ready
    ? "Run fit"
    : pool.slots.size
      ? "Preparing Python…"
      : "Retry fitting";
  $("suggest").disabled = !ready || !!auxiliary;
  $("preview-data").disabled = !ready || !!auxiliary;
  $("run-profile").disabled = !ready || !!auxiliary;
  $("run-bootstrap").disabled = !ready || !!auxiliary;
  const active =
    !!automaticTimer ||
    !!auxiliary ||
    [...fits.entries.values()].some((entry) =>
      ["queued", "running"].includes(entry.state),
    );
  $("cancel").disabled = false;
  $("cancel").hidden = !active;
}
function plotResult(result) {
  const epoch = ++renderEpoch;
  plotQueue = plotQueue
    .catch(() => {})
    .then(async () => {
      if (epoch !== renderEpoch) return;
      if (!result?.x.length) {
        if (globalThis.Plotly) Plotly.purge("plot");
        return;
      }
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
    });
  return plotQueue;
}
function clearView() {
  latestResult = null;
  setDiagnostics(null);
  setAdvanced(null);
  $("results").replaceChildren();
  $("count").textContent = "No current fits";
  plotResult(null);
}
function cancelAuxiliary() {
  const previous = auxiliary;
  auxiliary = null;
  previous?.cancel();
}
function invalidate({ immediate = false } = {}) {
  if (changesSuspended) return;
  clearTimeout(automaticTimer);
  automaticTimer = null;
  cancelAuxiliary();
  $("suggestions-panel").hidden = true;
  if (tableDirty() || $("configuration-error").textContent) {
    fits.clear();
    clearView();
    status(
      tableDirty()
        ? "Apply table edits before fitting."
        : $("configuration-error").textContent,
      true,
    );
    busy();
    return;
  }
  fits.sync(requestSnapshot(), { start: false });
  if ($("auto-fit").checked)
    automaticTimer = setTimeout(
      () => {
        automaticTimer = null;
        fits.sync(requestSnapshot());
        busy();
      },
      immediate ? 0 : 350,
    );
  busy();
}
async function refreshFits() {
  const entries = [...fits.entries.values()];
  const list = $("fit-jobs");
  list.replaceChildren();
  for (const entry of entries.filter((e) => e.state !== "complete")) {
    const row = document.createElement("div");
    row.className = "fit-job";
    row.dataset.job = entry.id;
    row.dataset.state = entry.state;
    const label = document.createElement("span");
    label.textContent = `${entry.label} · ${entry.state === "waiting" ? "waiting for fit" : entry.state}`;
    row.append(label);
    if (["waiting", "queued", "running"].includes(entry.state)) {
      const button = document.createElement("button");
      button.textContent = "Cancel";
      button.setAttribute("aria-label", `Cancel ${entry.label} fit`);
      button.onclick = () => fits.cancel(entry.id);
      row.append(button);
    }
    list.append(row);
  }
  const result = fits.result();
  // Preserve analyses only for candidates whose fitted result did not change.
  if (result && latestResult?.analyses)
    result.analyses = Object.fromEntries(
      result.results
        .filter(
          (item) =>
            latestResult.results.includes(item) &&
            latestResult.analyses[item.id || item.name],
        )
        .map((item) => [
          item.id || item.name,
          latestResult.analyses[item.id || item.name],
        ]),
    );
  const drawing = result ? displayResult(result) : (clearView(), plotQueue);
  const epoch = renderEpoch;
  await drawing;
  if (epoch !== renderEpoch || auxiliary || changesSuspended) return;
  const active = entries.filter((e) =>
    ["waiting", "queued", "running"].includes(e.state),
  );
  const complete = entries.filter((e) => e.state === "complete").length;
  const cancelled = entries.filter((e) => e.state === "cancelled").length;
  if (active.length)
    status(
      `${complete}/${entries.length} fits complete · ${active.filter((e) => e.state === "running").length} running · ${active.filter((e) => e.state !== "running").length} waiting`,
    );
  else if (cancelled)
    status(
      `Fitting stopped. ${cancelled} cancelled; completed curves retained.`,
    );
  else if (entries.length && entries.every((e) => e.state === "failed"))
    status(entries[0].error, true);
  else if (entries.length)
    status(
      result?.cached ? "Fit complete. Reused unchanged fits." : "Fit complete.",
    );
  else status("Select a model to fit.");
  busy();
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
  const models = [
    ...document.querySelectorAll("#models input[type=checkbox]:checked"),
  ].map((el) => el.value);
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
  if (action === "fit") {
    clearTimeout(automaticTimer);
    automaticTimer = null;
  }
  if (action !== "preview" && tableDirty()) {
    status("Apply table edits before fitting or suggesting models.", true);
    activateTab("data");
    return;
  }
  if (action === "fit") {
    if ($("configuration-error").textContent) {
      status($("configuration-error").textContent, true);
      return;
    }
    if (!$("degree").checkValidity()) {
      $("degree").reportValidity();
      return;
    }
    cancelAuxiliary();
    $("suggestions-panel").hidden = true;
    activateTab("fit");
    fits.sync(requestSnapshot(), { force: true });
    busy();
    return;
  }
  cancelAuxiliary();
  const job = pool.submit(requestSnapshot(action), {
    onProgress: (data) => {
      if (auxiliary === job)
        status(`${data.message}: ${data.done}/${data.total}`);
    },
  });
  auxiliary = job;
  busy();
  status(
    action === "suggest"
      ? "Evaluating candidate models on held-out data…"
      : action === "preview"
        ? "Validating data…"
        : "Running advanced inference…",
  );
  job.promise
    .then(
      async (result) => {
        if (auxiliary !== job) return;
        auxiliary = null;
        busy();
        if (result.analysis) {
          receiveAnalysis(result.analysis);
          status("Advanced inference complete.");
        } else if (result.preview) {
          renderPreview(result.preview, () => {
            invalidate();
            status("Table has unapplied edits. Apply before fitting.");
          });
          status("Data preview ready.");
        } else await displayResult(result);
      },
      (error) => {
        if (auxiliary !== job) return;
        auxiliary = null;
        busy();
        if (!(error instanceof CancelledError)) status(error.message, true);
      },
    )
    .catch((error) => status(error.message, true));
}
async function displayResult(result) {
  latestResult = result.x.length ? result : null;
  const drawing = plotResult(result);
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
        .querySelectorAll("#models input[type=checkbox]")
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
    const selected = $("diagnostic-model").value;
    render(result);
    setDiagnostics(result);
    if (
      [...$("diagnostic-model").options].some((item) => item.value === selected)
    )
      $("diagnostic-model").value = selected;
    setAdvanced(result);
    drawDiagnostics();
  }
  await drawing;
}
function start(auto = false) {
  pool.warmup();
  busy();
  if (auto) run();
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
  clearTimeout(automaticTimer);
  automaticTimer = null;
  cancelAuxiliary();
  fits.cancelAll();
  status("Fitting stopped. Completed curves retained.");
  busy();
};
$("auto-fit").onchange = () => {
  if ($("auto-fit").checked) {
    // Enabling automatic mode is an explicit request to resume cancelled fits.
    if (!tableDirty() && !$("configuration-error").textContent) {
      fits.sync(requestSnapshot(), { retryCancelled: true });
      busy();
    }
  } else {
    clearTimeout(automaticTimer);
    automaticTimer = null;
    fits.cancelAll();
    busy();
  }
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
    if (
      ["config-model", "instance-template", "auto-fit"].includes(
        event.target.id,
      ) ||
      event.target.closest("#instances-list")
    )
      return;
    if (["x-label", "y-label", "x-unit", "y-unit"].includes(event.target.id)) {
      plotResult(latestResult);
      return;
    }
    if (["validation", "validation-groups"].includes(event.target.id)) {
      $("suggestions-panel").hidden = true;
      cancelAuxiliary();
      busy();
      return;
    }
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
    invalidate({ immediate: event.target.type === "checkbox" });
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
$("band-mode").onchange = () => plotResult(latestResult);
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
    auto_fit: $("auto-fit").checked,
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
    $("session-status").textContent = latestResult?.partial
      ? "Session saved with completed fits; some candidates are unfinished."
      : "Session saved.";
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
    changesSuspended = true;
    clearTimeout(automaticTimer);
    automaticTimer = null;
    cancelAuxiliary();
    fits.clear();
    clearPreview();
    clearView();
    $("auto-fit").checked = s.auto_fit ?? true;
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
      .querySelectorAll("#models input[type=checkbox]")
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
  } finally {
    changesSuspended = false;
    busy();
  }
};
$("recompute-session").onclick = () => {
  activateTab("fit");
  run();
};
setupHelpers();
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
document.addEventListener("instances-changed", (event) =>
  invalidate({ immediate: event.detail?.immediate }),
);
setupTabs();
$("diagnostic-model").onchange = drawDiagnostics;
$("diagnostic-mode").onchange = drawDiagnostics;
document.addEventListener("workspace-tab", drawDiagnostics);
changesSuspended = false;
loadSample();
start(true);
