export function plotTheme() {
  const style = getComputedStyle(document.documentElement);
  const color = (name) => style.getPropertyValue(`--${name}`).trim();
  return {
    color,
    model: (name) => color(`model-${name}`) || color("accent"),
    hoverlabel: {
      bgcolor: color("button"),
      bordercolor: color("control-border"),
      font: { color: color("text") },
    },
  };
}
