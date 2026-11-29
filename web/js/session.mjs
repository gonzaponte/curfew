const models = new Set([
  "linear",
  "polynomial",
  "exponential",
  "logarithmic",
  "power",
  "gaussian",
  "sigmoid",
  "lorentzian",
  "decay",
  "saturation",
  "damped_oscillation",
  "custom",
]);
function check(condition, message) {
  if (!condition) throw new Error("Invalid session: " + message);
}
function finiteTree(value, depth = 0) {
  check(depth < 40, "structure too deep");
  if (typeof value === "number")
    check(Number.isFinite(value), "non-finite number");
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      check(
        !["__proto__", "prototype", "constructor"].includes(key),
        "reserved property",
      );
      finiteTree(item, depth + 1);
    }
  }
}
function array(value, length) {
  check(
    Array.isArray(value) &&
      value.length === length &&
      value.every((n) => typeof n === "number" && Number.isFinite(n)),
    "invalid numeric array",
  );
}
function validateAnalyses(data) {
  if (data.analyses === undefined) return;
  check(
    data.analyses &&
      typeof data.analyses === "object" &&
      !Array.isArray(data.analyses),
    "analyses",
  );
  const ids = new Set(
    data.results.filter((fit) => !fit.error).map((fit) => fit.id || fit.name),
  );
  for (const [id, analyses] of Object.entries(data.analyses)) {
    check(
      ids.has(id) && analyses && typeof analyses === "object",
      "analysis model",
    );
    for (const [type, analysis] of Object.entries(analyses)) {
      check(
        ["profile", "bootstrap"].includes(type) &&
          analysis?.type === type &&
          analysis.id === id,
        "analysis type",
      );
      check(
        Array.isArray(analysis.warnings) &&
          analysis.warnings.every((v) => typeof v === "string"),
        "analysis warnings",
      );
      if (type === "profile") {
        check(
          typeof analysis.parameter === "string" &&
            typeof analysis.statistic_label === "string" &&
            typeof analysis.threshold === "number" &&
            analysis.threshold > 0 &&
            analysis.interval,
          "profile interval",
        );
        for (const key of ["lower", "upper"])
          check(
            analysis.interval[key] === null ||
              typeof analysis.interval[key] === "number",
            "profile endpoint",
          );
        check(
          Array.isArray(analysis.points) &&
            analysis.points.length <= 1000 &&
            analysis.points.every(
              (p) =>
                p &&
                typeof p.value === "number" &&
                (p.statistic === null || typeof p.statistic === "number"),
            ),
          "profile points",
        );
      } else {
        check(
          Number.isInteger(analysis.requested) &&
            analysis.requested >= 20 &&
            analysis.requested <= 2000 &&
            Number.isInteger(analysis.successful) &&
            analysis.successful >= 0 &&
            analysis.successful <= analysis.requested,
          "bootstrap counts",
        );
        check(
          Array.isArray(analysis.parameter_names) &&
            analysis.parameter_names.length <= 12 &&
            analysis.parameter_names.every((v) => typeof v === "string"),
          "bootstrap parameters",
        );
        check(
          Array.isArray(analysis.samples) &&
            analysis.samples.length === analysis.successful,
          "bootstrap samples",
        );
        for (const sample of analysis.samples)
          array(sample, analysis.parameter_names.length);
        if (analysis.intervals !== null) {
          check(
            analysis.intervals && typeof analysis.intervals === "object",
            "bootstrap intervals",
          );
          for (const [name, interval] of Object.entries(analysis.intervals))
            check(
              analysis.parameter_names.includes(name) &&
                interval &&
                typeof interval.lower === "number" &&
                typeof interval.upper === "number",
              "bootstrap interval",
            );
        }
      }
    }
  }
}
export function validateSession(value) {
  check(
    value && value.format === "curfew-session" && value.schema_version === 1,
    "unsupported format or version",
  );
  finiteTree(value);
  const s = value.settings,
    r = s?.request;
  if (s?.auto_fit !== undefined)
    check(typeof s.auto_fit === "boolean", "automatic fitting");
  check(
    r && typeof r.text === "string" && r.text.length <= 5_000_000,
    "missing or oversized dataset",
  );
  check(
    ["csv", "table"].includes(r.format) && typeof r.header === "boolean",
    "invalid data format",
  );
  check(
    ["none", "y", "xy"].includes(r.uncertainties),
    "invalid uncertainty mode",
  );
  check(
    Array.isArray(r.models) &&
      r.models.length <= models.size &&
      r.models.every((name) => models.has(name)),
    "unknown model",
  );
  check(
    Number.isInteger(r.degree) && r.degree >= 1 && r.degree <= 6,
    "polynomial degree",
  );
  for (const key of [
    "x_column",
    "y_column",
    "sigma_x_column",
    "sigma_y_column",
  ])
    check(
      typeof r[key] === "string" || (Number.isInteger(r[key]) && r[key] >= 0),
      "column selector",
    );
  check(
    ["interleaved", "blocked", "forward", "grouped"].includes(r.validation),
    "validation strategy",
  );
  check(
    Array.isArray(r.validation_groups) &&
      r.validation_groups.every((v) => typeof v === "string"),
    "group labels",
  );
  check(
    r.custom &&
      typeof r.custom.expression === "string" &&
      r.custom.expression.length <= 1000 &&
      Array.isArray(r.custom.parameters) &&
      Array.isArray(r.custom.initial),
    "custom function",
  );
  check(
    r.custom.parameters.every((v) => typeof v === "string") &&
      r.custom.initial.every(
        (v) => typeof v === "string" || typeof v === "number",
      ),
    "custom parameters",
  );
  if (r.custom.name != null)
    check(
      typeof r.custom.name === "string" && r.custom.name.length <= 80,
      "custom function name",
    );
  if (r.covariance)
    check(
      typeof r.covariance.enabled === "boolean" &&
        typeof r.covariance.x === "string" &&
        typeof r.covariance.y === "string",
      "covariance inputs",
    );
  const instances = r.instances || [];
  check(Array.isArray(instances) && instances.length <= 20, "model instances");
  const ids = new Set(r.models);
  for (const item of instances) {
    check(
      item &&
        /^candidate-[A-Za-z0-9-]{1,80}$/.test(item.id) &&
        !ids.has(item.id) &&
        models.has(item.name) &&
        typeof item.enabled === "boolean" &&
        typeof item.label === "string" &&
        item.label.length <= 80,
      "model instance",
    );
    ids.add(item.id);
    check(
      Number.isInteger(item.degree) && item.degree >= 1 && item.degree <= 6,
      "instance degree",
    );
    if (item.name === "custom")
      check(
        item.custom &&
          typeof item.custom.expression === "string" &&
          Array.isArray(item.custom.parameters) &&
          Array.isArray(item.custom.initial),
        "instance function",
      );
    if (item.custom?.name != null)
      check(
        typeof item.custom.name === "string" && item.custom.name.length <= 80,
        "instance function name",
      );
  }
  check(
    r.model_options &&
      typeof r.model_options === "object" &&
      !Array.isArray(r.model_options),
    "model options",
  );
  for (const [name, options] of Object.entries(r.model_options)) {
    check(
      (models.has(name) || ids.has(name)) &&
        options &&
        typeof options === "object",
      "model settings",
    );
    check(
      Number.isInteger(options.starts) &&
        options.starts >= 1 &&
        options.starts <= 8,
      "starting points",
    );
    if (options.loss !== undefined)
      check(
        ["linear", "huber", "soft_l1"].includes(options.loss) &&
          typeof options.f_scale === "number" &&
          options.f_scale > 0,
        "robust loss",
      );
    for (const key of ["initial", "fixed", "bounds"]) {
      if (options[key] === undefined) continue;
      check(
        options[key] &&
          typeof options[key] === "object" &&
          !Array.isArray(options[key]),
        "parameter settings",
      );
      for (const [parameter, entry] of Object.entries(options[key])) {
        check(/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(parameter), "parameter name");
        if (key === "bounds")
          check(
            Array.isArray(entry) &&
              entry.length === 2 &&
              entry.every((v) => v === null || typeof v === "number"),
            "parameter bounds",
          );
        else check(typeof entry === "number", "parameter value");
      }
    }
  }
  for (const key of ["x_label", "y_label", "x_unit", "y_unit"])
    check(typeof s[key] === "string" && s[key].length <= 100, "axis metadata");
  check(
    ["none", "confidence", "prediction"].includes(s.band_mode),
    "curve band",
  );
  const data = value.results;
  if (data) {
    check(Array.isArray(data.x) && data.x.length > 0, "saved observations");
    const n = data.x.length;
    array(data.x, n);
    array(data.y, n);
    for (const key of ["sigma_x", "sigma_y"])
      if (data[key] !== null) {
        array(data[key], n);
        check(
          data[key].every((v) => v > 0),
          "nonpositive uncertainty",
        );
      }
    check(
      Array.isArray(data.results) && data.results.length <= models.size + 20,
      "saved fits",
    );
    for (const key of ["cov_x", "cov_y"])
      if (data[key] != null) {
        check(
          Array.isArray(data[key]) && data[key].length === n,
          "covariance dimensions",
        );
        for (const row of data[key]) array(row, n);
      }
    if (data.suggestions) {
      const suggestion = data.suggestions;
      check(
        Array.isArray(suggestion.items) &&
          suggestion.items.length <= 5 &&
          typeof suggestion.note === "string" &&
          typeof suggestion.score_label === "string",
        "suggestions",
      );
      check(
        Array.isArray(suggestion.skipped) &&
          suggestion.skipped.every(
            (item) =>
              typeof item.name === "string" && typeof item.reason === "string",
          ),
        "skipped suggestions",
      );
      for (const item of suggestion.items)
        check(
          models.has(item.name) &&
            typeof item.equation === "string" &&
            typeof item.score === "number" &&
            item.score >= 0 &&
            typeof item.score_spread === "number" &&
            item.score_spread >= 0 &&
            Number.isInteger(item.parameter_count) &&
            Array.isArray(item.warnings) &&
            item.warnings.every((v) => typeof v === "string"),
          "suggested model",
        );
    }
    for (const fit of data.results) {
      check(models.has(fit.name), "saved model");
      if (fit.label !== undefined)
        check(
          typeof fit.label === "string" && fit.label.length <= 80,
          "saved model label",
        );
      if (fit.id !== undefined)
        check(
          models.has(fit.id) || /^candidate-[A-Za-z0-9-]{1,80}$/.test(fit.id),
          "saved model ID",
        );
      if (fit.error) {
        check(typeof fit.error === "string", "fit error");
        continue;
      }
      check(
        typeof fit.equation === "string" &&
          typeof fit.method === "string" &&
          fit.parameters &&
          Object.values(fit.parameters).every((v) => typeof v === "number"),
        "saved parameters",
      );
      check(
        fit.chi2 >= 0 &&
          Number.isInteger(fit.dof) &&
          fit.dof > 0 &&
          fit.reduced_chi2 >= 0,
        "saved objective",
      );
      for (const key of [
        "fitted",
        "residuals",
        "adjusted_x",
        "adjusted_fitted",
      ])
        array(fit[key], n);
      check(Array.isArray(fit.curve_x) && fit.curve_x.length <= 5000, "curve");
      array(fit.curve_y, fit.curve_x.length);
      array(fit.curve_x, fit.curve_x.length);
      check(
        fit.metrics &&
          ["SSR", "RMSE", "MAE", "R²"].every(
            (key) =>
              fit.metrics[key] === null || typeof fit.metrics[key] === "number",
          ),
        "metrics",
      );
      check(
        Array.isArray(fit.warnings) &&
          fit.warnings.every((v) => typeof v === "string"),
        "warnings",
      );
      check(
        fit.diagnostics && Array.isArray(fit.diagnostics.vertical),
        "diagnostics",
      );
      for (const key of [
        "vertical",
        "normalized",
        "x_correction",
        "y_correction",
      ])
        if (fit.diagnostics[key] !== null) array(fit.diagnostics[key], n);
      check(
        fit.inference &&
          fit.inference.standard_errors &&
          Array.isArray(fit.inference.warnings),
        "inference",
      );
      const names = Object.keys(fit.parameters);
      check(
        names.length <= 12 &&
          names.every((name) => /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(name)),
        "parameter names",
      );
      check(
        names.every(
          (name) =>
            fit.inference.standard_errors[name] === null ||
            (typeof fit.inference.standard_errors[name] === "number" &&
              fit.inference.standard_errors[name] >= 0),
        ),
        "parameter errors",
      );
      check(
        fit.inference.warnings.every((v) => typeof v === "string"),
        "inference warnings",
      );
      for (const key of ["covariance", "correlation"])
        if (fit.inference[key] !== null) {
          check(
            Array.isArray(fit.inference[key]) &&
              fit.inference[key].length === names.length,
            "inference matrix",
          );
          for (const row of fit.inference[key])
            check(
              Array.isArray(row) &&
                row.length === names.length &&
                row.every(
                  (v) =>
                    typeof v === "number" ||
                    (key === "correlation" && v === null),
                ),
              "inference matrix row",
            );
        }
      check(
        Array.isArray(fit.start_diagnostics) &&
          fit.start_diagnostics.every(
            (item) =>
              Number.isInteger(item.start) &&
              (typeof item.error === "string" ||
                (typeof item.chi2 === "number" && item.chi2 >= 0)),
          ),
        "start diagnostics",
      );
      if (fit.inference.bands)
        for (const values of Object.values(fit.inference.bands))
          if (values !== null) array(values, fit.curve_x.length);
    }
    validateAnalyses(data);
  }
  return value;
}
export async function fingerprint(settings) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(settings)),
  );
  return [...new Uint8Array(digest)]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}
export async function createSession(settings, results, build = {}) {
  const value = {
    format: "curfew-session",
    schema_version: 1,
    created_at: new Date().toISOString(),
    settings,
    results,
    provenance: { ...build, runtime: results?.versions || null },
    settings_sha256: await fingerprint(settings),
  };
  return validateSession(value);
}
export async function readSession(text) {
  check(text.length <= 20_000_000, "file too large");
  const value = validateSession(JSON.parse(text));
  check(
    value.settings_sha256 === (await fingerprint(value.settings)),
    "settings checksum mismatch",
  );
  return value;
}
export function downloadSession(value) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "curfew-session.json";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
