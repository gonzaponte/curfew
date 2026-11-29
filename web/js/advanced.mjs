import { plotTheme } from "./theme.mjs";
let current;
export function setAdvanced(data) {
  current = data;
  refresh();
}
function selected() {
  return current?.results.find(
    (item) =>
      (item.id || item.name) ===
      document.getElementById("diagnostic-model").value,
  );
}
function refresh() {
  const item = selected(),
    select = document.getElementById("profile-parameter"),
    previous = select.value;
  select.replaceChildren();
  if (item && !item.error)
    for (const name of Object.keys(item.parameters)) {
      if (Object.hasOwn(item.fixed || {}, name)) continue;
      const option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      select.append(option);
    }
  if ([...select.options].some((o) => o.value === previous))
    select.value = previous;
  document.getElementById("advanced-output").replaceChildren();
  const analysis = current?.analyses?.[item?.id || item?.name];
  if (analysis) {
    for (const value of Object.values(analysis)) renderAnalysis(value, false);
  }
}
export function receiveAnalysis(analysis) {
  if (!current) return;
  ((current.analyses ??= {})[analysis.id] ??= {})[analysis.type] = analysis;
  refresh();
}
function renderAnalysis(analysis) {
  const root = document.getElementById("advanced-output"),
    section = document.createElement("section");
  section.className = "advanced-result";
  const title = document.createElement("h3");
  title.textContent =
    analysis.type === "profile"
      ? `Profile: ${analysis.parameter}`
      : "Parametric bootstrap";
  section.append(title);
  const summary = document.createElement("p");
  summary.className = "hint";
  summary.textContent =
    analysis.type === "profile"
      ? `95% interval: ${analysis.interval.lower ?? "open"} to ${analysis.interval.upper ?? "open"} · ${analysis.statistic_label} threshold ${analysis.threshold.toPrecision(5)}`
      : `${analysis.successful}/${analysis.requested} successful refits · seed ${analysis.seed}`;
  section.append(summary);
  if (analysis.intervals)
    for (const [name, interval] of Object.entries(analysis.intervals)) {
      const p = document.createElement("p");
      p.textContent = `${name}: ${interval.lower.toPrecision(6)} to ${interval.upper.toPrecision(6)} (95%)`;
      section.append(p);
    }
  analysis.warnings.forEach((message) => {
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = message;
    section.append(p);
  });
  const button = document.createElement("button");
  button.textContent = "Export analysis JSON";
  button.onclick = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(analysis, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${analysis.id}-${analysis.type}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  section.append(button);
  if (analysis.type === "profile") {
    const plot = document.createElement("div");
    plot.style.height = "300px";
    section.append(plot);
    root.append(section);
    const theme = plotTheme();
    Plotly.newPlot(
      plot,
      [
        {
          x: analysis.points.map((p) => p.value),
          y: analysis.points.map((p) => p.statistic),
          mode: "lines+markers",
          name: analysis.statistic_label,
          line: { color: theme.color("accent") },
        },
      ],
      {
        paper_bgcolor: theme.color("surface"),
        plot_bgcolor: theme.color("surface"),
        font: { color: theme.color("muted") },
        margin: { t: 20, l: 55, b: 45, r: 15 },
        hoverlabel: theme.hoverlabel,
        xaxis: {
          title: { text: analysis.parameter },
          gridcolor: theme.color("grid"),
          zerolinecolor: theme.color("zero"),
        },
        yaxis: {
          title: { text: analysis.statistic_label },
          gridcolor: theme.color("grid"),
          zerolinecolor: theme.color("zero"),
        },
        shapes: [
          {
            type: "line",
            xref: "paper",
            x0: 0,
            x1: 1,
            y0: analysis.threshold,
            y1: analysis.threshold,
            line: { color: theme.color("warning"), dash: "dash" },
          },
        ],
      },
      { responsive: true, displaylogo: false },
    );
  } else root.append(section);
}
export function setupAdvanced(run) {
  document.getElementById("run-profile").onclick = () => run("profile");
  document.getElementById("run-bootstrap").onclick = () => run("bootstrap");
  document
    .getElementById("diagnostic-model")
    .addEventListener("change", refresh);
}
