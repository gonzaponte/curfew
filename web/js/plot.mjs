let observer;
export function draw(x, y, curves = []) {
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
  return Plotly.react(
    "plot",
    [
      {
        x,
        y,
        name: "Observations",
        mode: "markers",
        marker: { color: "#162c38", size: 7 },
      },
      ...curves.map((c) => ({ x: c.x, y: c.y, name: c.label, mode: "lines" })),
    ],
    {
      margin: { t: 20, r: 20, b: 55, l: 60 },
      paper_bgcolor: "white",
      plot_bgcolor: "white",
      xaxis: { title: { text: "X" }, gridcolor: "#e9eff2" },
      yaxis: { title: { text: "Y" }, gridcolor: "#e9eff2" },
      legend: { orientation: "h", y: 1.12 },
      colorway: ["#007f75", "#b85d26", "#7865ac"],
      hovermode: "closest",
    },
    {
      responsive: true,
      displaylogo: false,
      toImageButtonOptions: { format: "png", filename: "curfew-fit", scale: 2 },
    },
  );
}
