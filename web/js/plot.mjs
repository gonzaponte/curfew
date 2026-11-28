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
  const style = getComputedStyle(document.documentElement);
  const color = (name) =>
    style.getPropertyValue(`--model-${name}`).trim() || "#b5ed80";
  return Plotly.react(
    "plot",
    [
      {
        x,
        y,
        name: "Observations",
        mode: "markers",
        error_x: {
          type: "data",
          array: uncertainties.sigma_x || [],
          visible: !!uncertainties.sigma_x,
          color: "#8d9db4",
          thickness: 1,
          width: 3,
        },
        error_y: {
          type: "data",
          array: uncertainties.sigma_y || [],
          visible: !!uncertainties.sigma_y,
          color: "#8d9db4",
          thickness: 1,
          width: 3,
        },
        marker: {
          color: "#e5edf7",
          size: 7,
          line: { color: "#111925", width: 1.5 },
        },
      },
      ...curves.map((c) => ({
        x: c.x,
        y: c.y,
        name: c.label,
        mode: "lines",
        line: { color: color(c.label), width: 2.5 },
      })),
    ],
    {
      margin: { t: 20, r: 20, b: 55, l: 60 },
      paper_bgcolor: "#111925",
      font: {
        color: "#a3b2c7",
        family: "Inter, system-ui, sans-serif",
        size: 12,
      },
      hoverlabel: {
        bgcolor: "#1a2636",
        bordercolor: "#536783",
        font: { color: "#e5edf7" },
      },
      plot_bgcolor: "#111925",
      xaxis: {
        title: { text: "X" },
        gridcolor: "#263244",
        zerolinecolor: "#45546b",
      },
      yaxis: {
        title: { text: "Y" },
        gridcolor: "#263244",
        zerolinecolor: "#45546b",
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
