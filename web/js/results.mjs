function element(tag, text, className = "") {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  el.className = className;
  return el;
}
function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function parameterCSV(parameters) {
  return (
    "parameter,value\n" +
    Object.entries(parameters)
      .map(([name, value]) => `${name},${value}`)
      .join("\n") +
    "\n"
  );
}
export function fittedCSV(data, result) {
  const extras = [];
  if (data.sigma_x) extras.push(["sigma_x", data.sigma_x]);
  if (data.sigma_y) extras.push(["sigma_y", data.sigma_y]);
  if (data.sigma_x)
    extras.push(
      ["adjusted_x", result.adjusted_x],
      ["adjusted_fitted", result.adjusted_fitted],
    );
  return (
    [
      ["x", "y", "fitted", "residual", ...extras.map(([name]) => name)].join(
        ",",
      ),
      ...data.x.map((x, i) =>
        [
          x,
          data.y[i],
          result.fitted[i],
          result.residuals[i],
          ...extras.map(([, values]) => values[i]),
        ].join(","),
      ),
    ].join("\n") + "\n"
  );
}
function number(value) {
  return value === null ? "Undefined" : Number(value).toPrecision(6);
}
export function render(data) {
  const root = document.getElementById("results");
  root.replaceChildren();
  const wrap = element("div", undefined, "table-scroll");
  const summary = element("table");
  summary.setAttribute("aria-label", "Candidate model comparison");
  const head = element("tr");
  const robust = data.results.some(
    (item) => item.loss && item.loss !== "linear",
  );
  [
    "Model",
    ...(robust ? ["Loss minimum"] : []),
    "χ²",
    "χ²/ν",
    "SSR",
    "RMSE",
    "MAE",
    "R²",
  ].forEach((label) => {
    const th = element("th", label);
    th.scope = "col";
    head.append(th);
  });
  const thead = element("thead");
  thead.append(head);
  summary.append(thead);
  const body = element("tbody");
  for (const result of data.results) {
    const row = element("tr");
    row.dataset.model = result.name;
    row.dataset.instance = result.id || result.name;
    row.append(element("td", result.label || result.name));
    if (robust)
      row.append(
        element(
          "td",
          result.error ? "Failed" : number(result.objective ?? result.chi2),
        ),
      );
    for (const value of [result.chi2, result.reduced_chi2])
      row.append(element("td", result.error ? "Failed" : number(value)));
    for (const metric of ["SSR", "RMSE", "MAE", "R²"])
      row.append(
        element("td", result.error ? "Failed" : number(result.metrics[metric])),
      );
    body.append(row);
    const card = element("article", undefined, "result");
    card.dataset.model = result.name;
    card.dataset.instance = result.id || result.name;
    card.append(element("h3", result.label || result.name));
    if (result.error) {
      card.append(element("p", result.error, "warning"));
      root.append(card);
      continue;
    }
    card.append(element("p", result.equation, "equation"));
    card.append(
      element(
        "p",
        `${result.method} · χ² = ${number(result.chi2)} · χ²/ν = ${number(result.reduced_chi2)} · ν = ${result.dof}`,
        "hint",
      ),
    );
    if (result.loss && result.loss !== "linear")
      card.append(
        element(
          "p",
          `Minimized ${result.loss} loss = ${number(result.objective)}. χ² is not the minimized objective.`,
          "hint",
        ),
      );
    const list = element("dl", undefined, "parameters");
    for (const [name, value] of Object.entries(result.parameters))
      list.append(element("dt", name), element("dd", number(value)));
    card.append(list);
    result.warnings.forEach((message) =>
      card.append(element("p", message, "warning")),
    );
    const buttons = element("div", undefined, "exports");
    const exports = [
      [
        "Parameters CSV",
        () =>
          download(
            `${result.id || result.name}-parameters.csv`,
            parameterCSV(result.parameters),
            "text/csv",
          ),
      ],
      [
        "Results JSON",
        () =>
          download(
            `${result.id || result.name}-results.json`,
            JSON.stringify(
              {
                model: result.name,
                id: result.id,
                label: result.label,
                equation: result.equation,
                parameters: result.parameters,
                fixed: result.fixed,
                active_bounds: result.active_bounds,
                start_diagnostics: result.start_diagnostics,
                inference: result.inference,
                metrics: result.metrics,
                chi2: result.chi2,
                objective: result.objective,
                loss: result.loss,
                f_scale: result.f_scale,
                reduced_chi2: result.reduced_chi2,
                dof: result.dof,
                method: result.method,
                cov_x: data.cov_x,
                cov_y: data.cov_y,
                sigma_x: data.sigma_x,
                sigma_y: data.sigma_y,
                warnings: result.warnings,
              },
              null,
              2,
            ),
            "application/json",
          ),
      ],
      [
        "Fitted values CSV",
        () =>
          download(
            `${result.id || result.name}-fitted.csv`,
            fittedCSV(data, result),
            "text/csv",
          ),
      ],
    ];
    exports.forEach(([title, action]) => {
      const button = element("button", title);
      button.type = "button";
      button.onclick = action;
      buttons.append(button);
    });
    card.append(buttons);
    root.append(card);
  }
  summary.append(body);
  wrap.append(summary);
  root.prepend(wrap);
}
