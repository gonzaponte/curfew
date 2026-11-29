import { plotTheme } from "./theme.mjs";
let observer;
export function draw(x, y, curves = [], uncertainties = {}) {
  if (!observer) {
    const plot = document.getElementById("plot");
    observer = new ResizeObserver(() => {
      if (plot.data && globalThis.Plotly) Plotly.Plots.resize(plot);
    });
    observer.observe(plot);
  }
  if (!globalThis.Plotly)
    throw new Error(
      "Plot library failed to load. Check your connection and reload.",
    );
  const axisLabel = (axis) => {
    const name =
      document.getElementById(axis + "-label")?.value || axis.toUpperCase();
    const unit = document.getElementById(axis + "-unit")?.value;
    return (name + (unit ? " (" + unit + ")" : ""))
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  };
  const theme = plotTheme();
  const color = theme.model;
  const bandMode = document.getElementById("band-mode")?.value || "none";
  const bandTraces = curves.flatMap((c) => {
    const lower = c.inference?.bands?.[`${bandMode}_lower`],
      upper = c.inference?.bands?.[`${bandMode}_upper`];
    if (!lower || !upper) return [];
    return [
      {
        x: c.x,
        y: lower,
        line: { width: 0 },
        mode: "lines",
        showlegend: false,
        hoverinfo: "skip",
      },
      {
        x: c.x,
        y: upper,
        line: { width: 0 },
        mode: "lines",
        fill: "tonexty",
        fillcolor: color(c.family || c.label) + "22",
        name: c.label + " " + bandMode + " band",
        showlegend: false,
        hoverinfo: "skip",
      },
    ];
  });
  return Plotly.react(
    "plot",
    [
      ...bandTraces,
      {
        x,
        y,
        name: "Observations",
        mode: "markers",
        error_x: {
          type: "data",
          array: uncertainties.sigma_x || [],
          visible: !!uncertainties.sigma_x,
          color: theme.color("muted"),
          thickness: 1,
          width: 3,
        },
        error_y: {
          type: "data",
          array: uncertainties.sigma_y || [],
          visible: !!uncertainties.sigma_y,
          color: theme.color("muted"),
          thickness: 1,
          width: 3,
        },
        marker: {
          color: theme.color("text"),
          size: 7,
          line: { color: theme.color("surface"), width: 1.5 },
        },
      },
      ...curves.map((c) => ({
        x: c.x,
        y: c.y,
        name: c.label.replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
        mode: "lines",
        line: {
          color: color(c.family || c.label),
          width: 2.5,
          dash: c.id && c.id !== c.family ? "dash" : "solid",
        },
      })),
    ],
    {
      margin: { t: 20, r: 20, b: 55, l: 60 },
      paper_bgcolor: theme.color("surface"),
      font: {
        color: theme.color("muted"),
        family: "Inter, system-ui, sans-serif",
        size: 12,
      },
      hoverlabel: theme.hoverlabel,
      plot_bgcolor: theme.color("surface"),
      xaxis: {
        title: { text: axisLabel("x") },
        gridcolor: theme.color("grid"),
        zerolinecolor: theme.color("zero"),
      },
      yaxis: {
        title: { text: axisLabel("y") },
        gridcolor: theme.color("grid"),
        zerolinecolor: theme.color("zero"),
      },
      legend: { orientation: "h", y: 1.12 },
      hovermode: "closest",
    },
    {
      responsive: true,
      displaylogo: false,
      toImageButtonOptions: { format: "png", filename: "curfew-fit", scale: 2 },
    },
  );
}
