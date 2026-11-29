import { modelLabel } from "./model-labels.mjs";
let items = [];
export function getInstances() {
  return structuredClone(items);
}
export function restoreInstances(value) {
  items = structuredClone(value || []);
  render();
}
function changed(immediate = false) {
  document.dispatchEvent(
    new CustomEvent("instances-changed", { detail: { immediate } }),
  );
}
function input(label, value, update, multiline = false) {
  const wrap = document.createElement("label");
  wrap.textContent = label;
  const control = document.createElement(multiline ? "textarea" : "input");
  control.value = value;
  control.setAttribute("aria-label", label);
  control.oninput = () => {
    update(control.value);
    changed();
  };
  wrap.append(control);
  return wrap;
}
function render() {
  const root = document.getElementById("instances-list");
  root.replaceChildren();
  items.forEach((item, index) => {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent =
      item.label || `${modelLabel(item.name)} variant ${index + 1}`;
    details.append(summary);
    const enabled = document.createElement("input");
    enabled.type = "checkbox";
    enabled.checked = item.enabled;
    enabled.oninput = () => {
      item.enabled = enabled.checked;
      changed(true);
    };
    const label = document.createElement("label");
    label.append(enabled, document.createTextNode("Include in comparison"));
    details.append(label);
    details.append(
      input("Candidate name (optional)", item.label || "", (value) => {
        item.label = value.slice(0, 80);
        summary.textContent =
          item.label || `${modelLabel(item.name)} variant ${index + 1}`;
      }),
    );
    if (item.name === "polynomial")
      details.append(
        input(
          "Polynomial degree",
          item.degree,
          (value) => (item.degree = Number(value)),
        ),
      );
    if (item.name === "custom") {
      details.append(
        input(
          "Expression",
          item.custom.expression,
          (value) => (item.custom.expression = value),
          true,
        ),
      );
      details.append(
        input(
          "Parameter names",
          item.custom.parameters.join(", "),
          (value) =>
            (item.custom.parameters = value.split(",").map((v) => v.trim())),
        ),
      );
      details.append(
        input(
          "Initial values",
          item.custom.initial.join(", "),
          (value) =>
            (item.custom.initial = value.split(",").map((v) => v.trim())),
        ),
      );
    }
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent =
      "Set bounds, fixed values and starts by selecting this candidate in Advanced fit settings.";
    details.append(hint);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove candidate";
    remove.onclick = () => {
      items.splice(index, 1);
      render();
    };
    details.append(remove);
    root.append(details);
  });
  changed(true);
}
export function setupInstances(defaults) {
  document.getElementById("add-instance").onclick = () => {
    if (items.length >= 20) return;
    const name = document.getElementById("instance-template").value,
      source = defaults(name);
    items.push({
      id: "candidate-" + crypto.randomUUID(),
      name,
      label: "",
      enabled: true,
      ...source,
    });
    render();
  };
}
