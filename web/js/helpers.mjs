export function setupHelpers() {
  const helpers = [...document.querySelectorAll(".field-help")];
  const dismiss = (helper) => {
    helper.classList.remove("is-open");
    helper.classList.add("is-dismissed");
  };
  for (const helper of helpers) {
    helper.addEventListener("pointerenter", () =>
      helper.classList.remove("is-dismissed"),
    );
    helper.addEventListener("focusin", () =>
      helper.classList.remove("is-dismissed"),
    );
    helper.addEventListener("focusout", (event) => {
      if (!helper.contains(event.relatedTarget)) {
        helper.classList.remove("is-open", "is-dismissed");
      }
    });
    helper.querySelector("button").onclick = () => {
      const open = helper.classList.contains("is-open");
      helpers.forEach(dismiss);
      if (!open) {
        helper.classList.remove("is-dismissed");
        helper.classList.add("is-open");
      }
    };
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") helpers.forEach(dismiss);
  });
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest(".field-help")) helpers.forEach(dismiss);
  });
}
