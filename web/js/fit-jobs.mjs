import { modelLabel } from "./model-labels.mjs";
import { FitCache } from "./fit-cache.mjs";
import { CancelledError } from "./worker-pool.mjs";

export function candidateRequests(request) {
  const {
    models,
    instances = [],
    model_options = {},
    degree,
    custom,
    target_id,
    profile,
    bootstrap,
    validation,
    validation_groups,
    ...common
  } = request;
  return [
    ...models.map((name) => ({
      id: name,
      name,
      label:
        name === "custom" ? custom?.name?.trim() || "custom" : modelLabel(name),
      degree,
      custom: custom || {},
    })),
    ...instances
      .filter((item) => item.enabled)
      .map((item) => ({
        ...item,
        label:
          item.label?.trim() ||
          (item.name === "custom" ? item.custom?.name?.trim() : "") ||
          `${modelLabel(item.name)} variant ${instances.indexOf(item) + 1}`,
      })),
  ].map((candidate) => {
    const extra = candidate.id !== candidate.name;
    const own = {
      ...common,
      action: "fit",
      models: extra ? [] : [candidate.name],
      instances: extra ? [candidate] : [],
      model_options: {
        [candidate.id]: {
          starts: 1,
          loss: "linear",
          f_scale: 1,
          ...(model_options[candidate.id] || candidate.options || {}),
        },
      },
      degree: candidate.name === "polynomial" ? candidate.degree : 2,
      custom: candidate.name === "custom" ? candidate.custom : {},
    };
    // Irrelevant template changes must not restart an independent instance.
    if (extra) {
      own.instances = [
        {
          id: candidate.id,
          name: candidate.name,
          label: candidate.label,
          enabled: true,
          ...(candidate.name === "polynomial"
            ? { degree: candidate.degree }
            : {}),
          ...(candidate.name === "custom" ? { custom: candidate.custom } : {}),
        },
      ];
    }
    return {
      id: candidate.id,
      name: candidate.name,
      label: candidate.label,
      request: own,
    };
  });
}
export class FitJobs {
  constructor(pool, onChange) {
    this.pool = pool;
    this.onChange = onChange;
    this.entries = new Map();
    this.keys = new FitCache();
  }
  sync(request, { start = true, force = false, retryCancelled = false } = {}) {
    const specifications = candidateRequests(request);
    const wanted = new Set(specifications.map((s) => s.id));
    for (const [id, entry] of this.entries)
      if (!wanted.has(id)) {
        this.entries.delete(id);
        entry.job?.cancel();
      }
    const ordered = new Map();
    for (const specification of specifications) {
      const key = this.keys.key(specification.request);
      let entry = this.entries.get(specification.id);
      if (
        !entry ||
        entry.key !== key ||
        force ||
        (retryCancelled && entry.state === "cancelled")
      ) {
        entry?.job?.cancel();
        entry = { ...specification, key, state: "waiting", result: null };
      }
      ordered.set(entry.id, entry);
    }
    this.entries = ordered;
    if (start)
      for (const entry of this.entries.values())
        if (entry.state === "waiting") this.launch(entry);
    this.onChange();
  }
  launch(entry) {
    entry.state = "queued";
    const current = () =>
      this.entries.get(entry.id) === entry && entry.state !== "cancelled";
    entry.job = this.pool.submit(entry.request, {
      onStart: () => {
        if (current()) {
          entry.state = "running";
          this.onChange();
        }
      },
      onProgress: (progress) => {
        if (current()) {
          entry.progress = progress;
          this.onChange();
        }
      },
    });
    entry.job.promise.then(
      (result) => {
        if (!current()) return;
        entry.state = "complete";
        entry.result = result;
        this.onChange();
      },
      (error) => {
        if (!current()) return;
        entry.state = error instanceof CancelledError ? "cancelled" : "failed";
        entry.error = error.message;
        this.onChange();
      },
    );
  }
  cancel(id) {
    const entry = this.entries.get(id);
    if (!entry || !["waiting", "queued", "running"].includes(entry.state))
      return;
    entry.state = "cancelled";
    entry.job?.cancel();
    this.onChange();
  }
  cancelAll() {
    for (const id of this.entries.keys()) this.cancel(id);
  }
  clear() {
    const entries = [...this.entries.values()];
    this.entries.clear();
    for (const entry of entries) entry.job?.cancel();
    this.onChange();
  }
  result() {
    const complete = [...this.entries.values()].filter((e) => e.result);
    const base = complete[0]?.result;
    const failed = [...this.entries.values()].filter(
      (e) => e.state === "failed",
    );
    if (!base && !failed.length) return null;
    return {
      ...(base || { x: [], y: [], sigma_x: null, sigma_y: null }),
      cached: complete.length > 0 && complete.every((e) => e.result.cached),
      partial: [...this.entries.values()].some(
        (entry) => !["complete", "failed"].includes(entry.state),
      ),
      results: [...this.entries.values()].flatMap(
        (entry) =>
          entry.result?.results ||
          (entry.state === "failed"
            ? [
                {
                  name: entry.name,
                  id: entry.id,
                  label: entry.label,
                  error: entry.error,
                },
              ]
            : []),
      ),
    };
  }
}
