let state,
  page = 0,
  dirty = false,
  onDirty;
export function tableDirty() {
  return dirty;
}
export function clearPreview() {
  state = null;
  dirty = false;
  document.getElementById("data-preview").replaceChildren();
  document.getElementById("apply-data").hidden = true;
  document.getElementById("preview-status").textContent = "";
}
export function csvText(rows) {
  return rows
    .map((row) =>
      row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","),
    )
    .join("\n");
}
export function renderPreview(preview, callback) {
  state = structuredClone(preview);
  onDirty = callback;
  dirty = false;
  page = 0;
  render();
}
function render() {
  const root = document.getElementById("data-preview");
  root.replaceChildren();
  if (!state) return;
  const table = document.createElement("table");
  const head = document.createElement("tr");
  for (let column = 0; column < state.headers.length; column++) {
    const th = document.createElement("th");
    const input = document.createElement("input");
    input.value = state.headers[column];
    input.disabled = !state.has_header;
    input.setAttribute("aria-label", `Column ${column} name`);
    input.oninput = () => {
      state.headers[column] = input.value;
      dirty = true;
      onDirty();
    };
    th.append(input);
    const role = document.createElement("span");
    role.className = "hint";
    role.textContent = Object.entries(state.roles)
      .filter(([, value]) => value === column)
      .map(([name]) => name)
      .join("");
    th.append(role);
    head.append(th);
  }
  table.append(head);
  const start = page * 50,
    end = Math.min(start + 50, state.rows.length);
  for (let index = start; index < end; index++) {
    const row = state.rows[index];
    const tr = document.createElement("tr");
    const rowErrors = state.errors.filter((error) => error.row === index);
    for (
      let column = 0;
      column < Math.max(state.headers.length, row.length);
      column++
    ) {
      const td = document.createElement("td");
      const input = document.createElement("input");
      input.value = row[column] ?? "";
      input.setAttribute(
        "aria-label",
        `Observation ${index + 1}, column ${column}`,
      );
      const errors = rowErrors.filter(
        (error) => error.column === null || error.column === column,
      );
      if (errors.length) {
        input.setAttribute("aria-invalid", "true");
        input.title = errors.map((error) => error.message).join("\n");
      }
      input.oninput = () => {
        state.rows[index][column] = input.value;
        dirty = true;
        onDirty();
      };
      td.append(input);
      tr.append(td);
    }
    table.append(tr);
  }
  root.append(table);
  document.getElementById("apply-data").hidden = false;
  document.getElementById("preview-status").textContent =
    `${state.rows.length} observations; ${state.errors.length} validation errors. Showing ${start + 1}–${end}. Apply edits and validate again before fitting.`;
  for (const [label, offset] of [
    ["Previous", -1],
    ["Next", 1],
  ]) {
    const button = document.createElement("button");
    button.textContent = label;
    button.disabled =
      page + offset < 0 || (page + offset) * 50 >= state.rows.length;
    button.onclick = () => {
      page += offset;
      render();
    };
    root.append(button);
  }
  const messages = document.createElement("ul");
  for (const error of state.errors.slice(0, 20)) {
    const li = document.createElement("li");
    li.textContent = error.message;
    messages.append(li);
  }
  root.append(messages);
}
export function applyEdits() {
  if (!state) return null;
  dirty = false;
  return {
    text: csvText(
      state.has_header ? [state.headers, ...state.rows] : state.rows,
    ),
    roles: state.roles,
    has_header: state.has_header,
  };
}
