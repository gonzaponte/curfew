import { modelLabel } from "./model-labels.mjs";
function node(tag, text, className = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}
export function renderSuggestions(suggestions, apply) {
  const root = document.getElementById("suggestions");
  root.replaceChildren();
  root.append(node("p", suggestions.note, "hint"));
  if (suggestions.baseline_score !== undefined)
    root.append(
      node(
        "p",
        `Validation: ${suggestions.validation} · constant baseline: ${suggestions.baseline_score.toPrecision(6)}`,
        "hint",
      ),
    );
  if (suggestions.items.length) {
    root.append(
      node("p", `${suggestions.score_label} · lower is better`, "hint"),
    );
    const list = document.createElement("ul");
    list.className = "suggestion-list";
    for (const item of suggestions.items) {
      const row = document.createElement("li");
      row.dataset.model = item.name;
      row.append(
        node(
          "strong",
          item.name === "polynomial"
            ? "Polynomial (degree 2)"
            : modelLabel(item.name),
        ),
        node(
          "span",
          `${item.score.toPrecision(6)} ± ${item.score_spread.toPrecision(3)} fold SD · ${item.parameter_count} parameters`,
        ),
        node("code", item.equation),
      );
      item.warnings.forEach((warning) =>
        row.append(node("p", warning, "warning")),
      );
      list.append(row);
    }
    const button = node("button", "Fit suggested models");
    button.type = "button";
    button.id = "apply-suggestions";
    button.onclick = () => apply(suggestions.items);
    root.append(list, button);
  }
  if (suggestions.skipped.length) {
    const details = document.createElement("details");
    details.append(
      node("summary", `${suggestions.skipped.length} skipped models`),
    );
    suggestions.skipped.forEach((item) =>
      details.append(node("p", `${item.name}: ${item.reason}`, "hint")),
    );
    root.append(details);
  }
}
