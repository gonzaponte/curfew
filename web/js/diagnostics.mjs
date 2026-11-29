import { plotTheme } from "./theme.mjs";
let current;
let observer;
let plotQueue = Promise.resolve();
let plotRevision = 0;
export function setDiagnostics(data) {
  if (!data)
    document.getElementById("diagnostic-note").textContent =
      "No completed fits to display. Select candidate models or wait for their fits.";
  const previous = current;
  const previousMode = document.getElementById("diagnostic-mode").value;
  current = data;
  document.getElementById("inference").replaceChildren();
  const selector = document.getElementById("diagnostic-model");
  selector.replaceChildren();
  for (const result of data?.results || []) {
    if (result.error) continue;
    const option = document.createElement("option");
    option.value = result.id || result.name;
    option.textContent = result.label || result.name;
    selector.append(option);
  }
  const available =
    previousMode === "vertical" ||
    (previousMode === "normalized" ? data?.sigma_y : data?.sigma_x);
  document.getElementById("diagnostic-mode").value =
    previous && data && available
      ? previousMode
      : data?.sigma_x
        ? "joint"
        : data?.sigma_y
          ? "normalized"
          : "vertical";
  drawDiagnostics();
}
export function drawDiagnostics() {
  const plot = document.getElementById("residual-plot");
  const revision = ++plotRevision;
  if (!current || !globalThis.Plotly) {
    if (globalThis.Plotly)
      plotQueue = plotQueue
        .catch(() => {})
        .then(() => {
          if (revision === plotRevision) Plotly.purge(plot);
        });
    return;
  }
  if (document.getElementById("view-diagnostics").hidden) return;
  if (!observer) {
    observer = new ResizeObserver(() => {
      plotQueue = plotQueue
        .catch(() => {})
        .then(() => {
          if (plot.data && !document.getElementById("view-diagnostics").hidden)
            return Plotly.Plots.resize(plot);
        });
    });
    observer.observe(plot);
  }
  const result = current.results.find(
    (item) =>
      (item.id || item.name) ===
      document.getElementById("diagnostic-model").value,
  );
  const mode = document.getElementById("diagnostic-mode").value;
  const root = document.getElementById("inference");
  root.replaceChildren();
  const inference = result?.inference;
  if (inference) {
    if (result.start_diagnostics?.length > 1) {
      const detail = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "Starting-point outcomes";
      detail.append(summary);
      result.start_diagnostics.forEach((item) => {
        const p = document.createElement("p");
        p.className = "hint";
        p.textContent = `Start ${item.start}: ${item.error || "χ² = " + item.chi2.toPrecision(6)}`;
        if (item.parameters)
          p.textContent +=
            " · " +
            Object.entries(item.parameters)
              .map(([name, value]) => `${name}=${value.toPrecision(5)}`)
              .join(", ");
        detail.append(p);
      });
      root.append(detail);
    }
    const title = document.createElement("h3");
    title.textContent = "Parameter uncertainty";
    root.append(title);
    for (const [name, value] of Object.entries(result.parameters)) {
      const line = document.createElement("p");
      const error = inference.standard_errors[name];
      line.textContent = `${name}${Object.hasOwn(result.fixed || {}, name) ? " (fixed)" : ""}: ${value.toPrecision(6)} ± ${error === null ? "unavailable" : error.toPrecision(4)} (1σ)`;
      root.append(line);
    }
    inference.warnings.forEach((warning) => {
      const p = document.createElement("p");
      p.className = "hint";
      p.textContent = warning;
      root.append(p);
    });
    if (inference.correlation) {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "Parameter correlations";
      details.append(summary);
      const wrap = document.createElement("div");
      wrap.className = "table-scroll";
      const table = document.createElement("table");
      const names = Object.keys(result.parameters);
      const head = document.createElement("tr");
      for (const name of ["", ...names]) {
        const th = document.createElement("th");
        th.textContent = name;
        head.append(th);
      }
      table.append(head);
      inference.correlation.forEach((row, index) => {
        const tr = document.createElement("tr");
        const label = document.createElement("th");
        label.textContent = names[index];
        tr.append(label);
        row.forEach((value) => {
          const td = document.createElement("td");
          td.textContent = value === null ? "—" : value.toFixed(3);
          tr.append(td);
        });
        table.append(tr);
      });
      wrap.append(table);
      details.append(wrap);
      root.append(details);
    }
  }
  const theme = plotTheme();
  const models = current.results.filter(
    (item) => !item.error && item.diagnostics,
  );
  const correlated = models.some((item) => item.diagnostics.correlated);
  const traces = [];
  const label =
    mode === "joint"
      ? correlated
        ? "Whitened corrections"
        : "Normalized corrections"
      : mode === "normalized"
        ? correlated
          ? "Whitened Y residual"
          : "(Y − f(X)) / σy"
        : "Y − f(X)";
  for (const model of models) {
    const id = model.id || model.name;
    const variant = id !== model.name;
    const name = (model.label || model.name)
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
    const add = (values, component) => {
      if (!values?.length) return;
      traces.push({
        x: current.x,
        y: values,
        name: mode === "joint" ? `${name} · ${component.toUpperCase()}` : name,
        legendgroup: `${id}-${component}`,
        meta: { modelId: id, component },
        mode: "markers",
        marker: {
          color: theme.model(model.name),
          size: 7,
          symbol:
            component === "x"
              ? variant
                ? "diamond-open"
                : "circle-open"
              : variant
                ? "diamond"
                : "circle",
        },
      });
    };
    if (mode === "joint") {
      add(model.diagnostics.x_correction, "x");
      add(model.diagnostics.y_correction, "y");
    } else
      add(
        mode === "normalized"
          ? model.diagnostics.normalized
          : model.diagnostics.vertical,
        "residual",
      );
  }
  document.getElementById("diagnostic-note").textContent = !models.length
    ? "No completed fits to display. Select candidates or wait for their fits."
    : correlated
      ? "Cholesky-whitened components mix observations in input order. Their joint sum of squares equals generalized χ² for ordinary least squares."
      : traces.length
        ? mode === "joint"
          ? "For each ordinary least-squares X/Y fit, squared correction components sum to χ²."
          : "Vertical residuals are evaluated at observed X. For X/Y fits these are not the minimized joint residuals."
        : "This diagnostic needs measurement uncertainties.";
  if (mode === "joint" && traces.length)
    document.getElementById("diagnostic-note").textContent +=
      " Open markers and hatched histograms show X; filled markers show Y.";
  // Project each displayed component onto the same residual axis. Keeping one
  // Y axis makes zooming/panning align the scatter and histogram automatically.
  const histograms = traces.map((trace) => {
    return {
      type: "histogram",
      orientation: "h",
      y: trace.y,
      xaxis: "x2",
      yaxis: "y",
      name: trace.name,
      legendgroup: trace.legendgroup,
      showlegend: false,
      bingroup: "residual-projection",
      nbinsy: 20,
      histfunc: "count",
      marker: {
        color: trace.marker.color,
        pattern: { shape: trace.meta.component === "x" ? "/" : "" },
      },
      opacity: traces.length > 1 ? 0.55 : 0.8,
      hovertemplate:
        "Residual: %{y}<br>Count: %{x}<extra>%{fullData.name}</extra>",
    };
  });
  plotQueue = plotQueue
    .catch(() => {})
    .then(() => {
      if (
        revision !== plotRevision ||
        document.getElementById("view-diagnostics").hidden
      )
        return;
      return Plotly.react(
        plot,
        [...traces, ...histograms],
        {
          paper_bgcolor: theme.color("surface"),
          plot_bgcolor: theme.color("surface"),
          font: { color: theme.color("muted") },
          hoverlabel: theme.hoverlabel,
          margin: { t: 30, l: 65, r: 20, b: 55 },
          xaxis: {
            title: { text: "Observed X" },
            domain: [0, 0.72],
            gridcolor: theme.color("grid"),
          },
          xaxis2: {
            title: { text: "Count" },
            domain: [0.78, 1],
            anchor: "y",
            rangemode: "tozero",
            nticks: 3,
            showgrid: false,
            zeroline: false,
          },
          yaxis: {
            title: { text: label },
            gridcolor: theme.color("grid"),
            zerolinecolor: theme.color("accent"),
            zerolinewidth: 1,
          },
          legend: { orientation: "h", y: 1.15 },
          barmode: "overlay",
          bargap: 0.05,
        },
        { responsive: true, displaylogo: false },
      );
    });
}
