import {
  clearPreview,
  renderPreview,
  applyEdits,
  tableDirty,
} from "./data-editor.mjs";
import { setupConfiguration, modelOptions } from "./configuration.mjs";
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
      ".inputs input,.inputs select,.inputs textarea,.inputs button",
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
  $("data").value = sample;
  $("format").value = "table";
  $("header").checked = true;
  $("uncertainties").value = "none";
  updateUncertainties();
  $("x-column").value = "0";
  $("y-column").value = "1";
  invalidate();
}
function column(id) {
  const value = $(id).value.trim();
  return /^\d+$/.test(value) ? Number(value) : value;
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
  if (action === "fit" && !models.length) {
    status("Select at least one model.", true);
    return;
  }
  if (action === "fit" && !$("degree").checkValidity()) {
    $("degree").reportValidity();
    return;
  }
  latestResult = null;
  setDiagnostics(null);
  $("results").replaceChildren();
  $("suggestions-panel").hidden = true;
  busy(true);
  status(
    action === "suggest"
      ? "Evaluating candidate models on held-out data…"
      : "Fitting candidate models locally…",
  );
  worker.postMessage({
    action,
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
      expression: $("custom-expression").value,
      parameters: $("custom-parameters")
        .value.split(",")
        .map((value) => value.trim()),
      initial: $("custom-initial")
        .value.split(",")
        .map((value) => value.trim()),
    },
  });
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
    if (data.type === "ready") {
      ready = true;
      $("fit").textContent = "Run fit";
      busy(false);
      status("Scientific runtime ready.");
      if (auto) run();
    } else if (data.type === "result") {
      busy(false);
      try {
        if (data.result.preview) {
          renderPreview(data.result.preview, () => {
            invalidate();
            status("Table has unapplied edits. Apply before fitting.");
          });
          status("Data preview ready.");
          return;
        }
        latestResult = data.result;
        await draw(
          data.result.x,
          data.result.y,
          data.result.results
            .filter((r) => !r.error)
            .map((r) => ({
              x: r.curve_x,
              y: r.curve_y,
              label: r.name,
              inference: r.inference,
            })),
          { sigma_x: data.result.sigma_x, sigma_y: data.result.sigma_y },
        );
        $("count").textContent = `${data.result.x.length} observations`;
        $("dataset-summary").textContent =
          `${data.result.x.length} validated observations`;
        if (data.result.suggestions) {
          $("suggestions-panel").hidden = false;
          renderSuggestions(data.result.suggestions, (items) => {
            document
              .querySelectorAll("#models input")
              .forEach(
                (el) =>
                  (el.checked = items.some((item) => item.name === el.value)),
              );
            $("custom-fields").hidden = true;
            if (items.some((item) => item.name === "polynomial"))
              $("degree").value = "2";
            run();
          });
          status(
            "Suggestions ready. Review the scores before choosing models.",
          );
        } else {
          render(data.result);
          setDiagnostics(data.result);
          status("Fit complete.");
        }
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
    if (event.target.id === "upload") return;
    if (event.target.id === "config-model") return;
    if (event.target.id === "data") {
      clearPreview();
    }
    invalidate();
  }),
);
function updateUncertainties() {
  const mode = $("uncertainties").value;
  $("uncertainty-columns").hidden =
    mode === "none" || $("format").value !== "csv";
  $("sigma-x-label").hidden = mode !== "xy";
  $("uncertainty-help").textContent =
    mode === "none"
      ? "No uncertainties: unit σy weights. χ² equals SSR."
      : `Positive, independent 1σ standard deviations. Table order: ${mode === "xy" ? "X, Y, σx, σy" : "X, Y, σy"}. CSV: choose uncertainty columns.`;
}
$("uncertainties").addEventListener("change", () => {
  $("sigma-y-column").value = $("uncertainties").value === "xy" ? "3" : "2";
  updateUncertainties();
});
$("format").addEventListener("change", updateUncertainties);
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
          label: r.name,
          inference: r.inference,
        })),
      { sigma_x: latestResult.sigma_x, sigma_y: latestResult.sigma_y },
    );
};
$("validation").onchange = () =>
  ($("validation-groups-label").hidden = $("validation").value !== "grouped");
setupConfiguration();
setupTabs();
$("diagnostic-model").onchange = drawDiagnostics;
$("diagnostic-mode").onchange = drawDiagnostics;
document.addEventListener("workspace-tab", drawDiagnostics);
loadSample();
start(true);
