import { FitCache } from "./fit-cache.mjs";
const cache = new FitCache();
const runtimeURL = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
let runtime;
try {
  const { loadPyodide } = await import(runtimeURL + "pyodide.mjs");
  runtime = await loadPyodide({ indexURL: runtimeURL });
  await runtime.loadPackage(["numpy", "scipy"]);
  runtime.FS.mkdirTree("/app/curfew");
  await Promise.all(
    [
      "__init__",
      "data",
      "models",
      "custom",
      "fitting",
      "metrics",
      "bridge",
      "diagnostics",
      "inference",
      "advanced",
      "noise",
      "preview",
      "suggestions",
    ].map(async (name) => {
      const response = await fetch(
        new URL(`../python/curfew/${name}.py`, import.meta.url),
      );
      if (!response.ok)
        throw new Error(
          `Could not load Python module ${name}: ${response.status}`,
        );
      runtime.FS.writeFile(`/app/curfew/${name}.py`, await response.text());
    }),
  );
  runtime.runPython(
    "import sys; sys.path.insert(0, '/app'); from curfew.bridge import run",
  );
  postMessage({ type: "ready" });
} catch (error) {
  postMessage({ type: "fatal", error: String(error) });
}
self.onmessage = async ({ data }) => {
  try {
    const key = cache.key(data);
    const cached = cache.get(key);
    if (cached) {
      postMessage({ type: "result", result: { ...cached, cached: true } });
      return;
    }
    runtime.globals.set("request_json", JSON.stringify(data));
    runtime.globals.set("report_progress", (done, total, message) =>
      postMessage({ type: "progress", done, total, message }),
    );
    const result = await runtime.runPythonAsync(
      "run(request_json, report_progress)",
    );
    const parsed = JSON.parse(result);
    cache.set(key, parsed);
    postMessage({ type: "result", result: parsed });
  } catch (error) {
    postMessage({
      type: "error",
      error: String(error).trim().split("\n").at(-1),
    });
  }
};
