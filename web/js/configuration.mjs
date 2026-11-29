import { modelLabel } from "./model-labels.mjs";
let instanceProvider = () => [];
let settings = {};
const names = {
  linear: ["slope", "intercept"],
  exponential: ["amplitude", "rate"],
  logarithmic: ["scale", "offset"],
  power: ["amplitude", "exponent"],
  gaussian: ["amplitude", "center", "sigma", "baseline"],
  sigmoid: ["amplitude", "center", "width", "baseline"],
  lorentzian: ["amplitude", "center", "gamma", "baseline"],
  decay: ["amplitude", "tau", "baseline"],
  saturation: ["amplitude", "half_saturation", "baseline"],
  damped_oscillation: [
    "amplitude",
    "decay_rate",
    "frequency",
    "phase",
    "baseline",
  ],
};
export function pruneOptions(option, parameters) {
  const result = structuredClone(option);
  result.starts ??= 1;
  for (const key of ["initial", "fixed", "bounds"])
    if (result[key]) {
      result[key] = Object.fromEntries(
        Object.entries(result[key]).filter(([name]) =>
          parameters.includes(name),
        ),
      );
      if (key === "initial" && !Object.keys(result[key]).length)
        delete result[key];
    }
  return result;
}
export function modelOptions() {
  const allowed = new Set([
    ...Object.keys(names),
    "polynomial",
    "custom",
    ...instanceProvider().map((item) => item.id),
  ]);
  return structuredClone(
    Object.fromEntries(
      Object.entries(settings).filter(([key]) => allowed.has(key)),
    ),
  );
}
export function restoreOptions(value) {
  settings = structuredClone(value || {});
  renderConfiguration();
}
export function renderConfiguration() {
  const model = document.getElementById("config-model").value;
  const instance = instanceProvider().find((item) => item.id === model);
  const family = instance?.name || model;
  const parameters =
    family === "polynomial"
      ? Array.from(
          {
            length:
              Number(
                instance?.degree ?? document.getElementById("degree").value,
              ) + 1,
          },
          (_, i) => `c${i}`,
        )
      : family === "custom"
        ? instance?.custom?.parameters ||
          document
            .getElementById("custom-parameters")
            .value.split(",")
            .map((x) => x.trim())
            .filter(Boolean)
        : names[family];
  const root = document.getElementById("parameter-controls");
  root.replaceChildren();
  const table = document.createElement("table");
  const head = document.createElement("tr");
  for (const label of [
    "Parameter",
    "Initial / fixed value",
    "Lower",
    "Upper",
    "Fixed",
  ]) {
    const th = document.createElement("th");
    th.textContent = label;
    head.append(th);
  }
  table.append(head);
  const option = (settings[model] = pruneOptions(
    settings[model] || instance?.options || {},
    parameters,
  ));
  for (const name of parameters) {
    const tr = document.createElement("tr");
    const label = document.createElement("th");
    label.textContent = name;
    tr.append(label);
    for (const key of ["initial", "lower", "upper", "fixed"]) {
      const td = document.createElement("td");
      const input = document.createElement("input");
      input.type = key === "fixed" ? "checkbox" : "number";
      input.step = "any";
      input.setAttribute("aria-label", `${model} ${name} ${key}`);
      const value =
        key === "initial"
          ? (option.fixed?.[name] ?? option.initial?.[name])
          : key === "lower"
            ? option.bounds?.[name]?.[0]
            : key === "upper"
              ? option.bounds?.[name]?.[1]
              : name in (option.fixed || {});
      if (key === "fixed") input.checked = !!value;
      else input.value = value ?? "";
      input.dataset.parameter = name;
      input.dataset.setting = key;
      td.append(input);
      tr.append(td);
    }
    table.append(tr);
  }
  root.append(table);
  document.getElementById("config-starts").value = option.starts || 1;
  document.getElementById("config-loss").value = option.loss || "linear";
  document.getElementById("config-f-scale").value = option.f_scale ?? 1;
}
export function setupConfiguration(provider = () => []) {
  instanceProvider = provider;
  document.addEventListener("instances-changed", () => {
    const select = document.getElementById("config-model"),
      selected = select.value;
    select
      .querySelectorAll("[data-instance]")
      .forEach((option) => option.remove());
    for (const [index, item] of instanceProvider().entries()) {
      const option = document.createElement("option");
      option.value = item.id;
      option.dataset.instance = "true";
      option.textContent =
        item.label || `${modelLabel(item.name)} variant ${index + 1}`;
      select.append(option);
    }
    select.value = [...select.options].some((o) => o.value === selected)
      ? selected
      : "linear";
    renderConfiguration();
  });
  document.getElementById("config-model").onchange = renderConfiguration;
  const update = () => {
    const model = document.getElementById("config-model").value;
    const option = {
      loss: document.getElementById("config-loss").value,
      f_scale: Number(document.getElementById("config-f-scale").value),
      initial: {},
      bounds: {},
      fixed: {},
      starts: Number(document.getElementById("config-starts").value),
    };
    const rows = {};
    document.querySelectorAll("#parameter-controls input").forEach((input) => {
      (rows[input.dataset.parameter] ??= {})[input.dataset.setting] =
        input.type === "checkbox" ? input.checked : input.value;
    });
    for (const [name, row] of Object.entries(rows)) {
      if (row.initial !== "") option.initial[name] = Number(row.initial);
      if (row.lower !== "" || row.upper !== "")
        option.bounds[name] = [
          row.lower === "" ? null : Number(row.lower),
          row.upper === "" ? null : Number(row.upper),
        ];
      if (row.fixed) {
        if (row.initial === "")
          throw new Error(`Enter a fixed value for ${name}.`);
        option.fixed[name] = Number(row.initial);
      }
    }
    if (!Object.keys(option.initial).length) delete option.initial;
    settings[model] = option;
  };
  document.getElementById("advanced-fit").addEventListener("input", () => {
    try {
      update();
      document.getElementById("configuration-error").textContent = "";
    } catch (error) {
      document.getElementById("configuration-error").textContent =
        error.message;
    }
  });
  document
    .getElementById("custom-parameters")
    .addEventListener("input", renderConfiguration);
  document
    .getElementById("degree")
    .addEventListener("input", renderConfiguration);
  renderConfiguration();
}
