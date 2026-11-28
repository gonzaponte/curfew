// In-memory only. Never persist data; cancelling the worker clears this cache.
export class FitCache {
  constructor(limit = 8_000_000) {
    this.limit = limit;
    this.entries = new Map();
    this.size = 0;
  }
  key(request) {
    if (request.action !== "fit") return null;
    const {
      target_id,
      profile,
      bootstrap,
      validation,
      validation_groups,
      ...fit
    } = request;
    return JSON.stringify(fit);
  }
  get(key) {
    if (!key || !this.entries.has(key)) return null;
    const value = this.entries.get(key);
    this.entries.delete(key);
    this.entries.set(key, value);
    return JSON.parse(value);
  }
  set(key, result) {
    if (!key) return;
    const value = JSON.stringify(result);
    // Approximate UTF-16 storage, including keys containing original data.
    const bytes = 2 * (key.length + value.length);
    if (bytes > this.limit) return;
    if (this.entries.has(key)) {
      this.size -= 2 * (key.length + this.entries.get(key).length);
      this.entries.delete(key);
    }
    while (
      this.entries.size &&
      (this.size + bytes > this.limit || this.entries.size >= 16)
    ) {
      const oldest = this.entries.keys().next().value;
      this.size -= 2 * (oldest.length + this.entries.get(oldest).length);
      this.entries.delete(oldest);
    }
    this.entries.set(key, value);
    this.size += bytes;
  }
}
