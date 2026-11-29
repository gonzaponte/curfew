export function modelLabel(name) {
  return (
    { decay: "Exponential decay", damped_oscillation: "Damped oscillation" }[
      name
    ] || name
  );
}
