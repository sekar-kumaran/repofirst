import crypto from "node:crypto";

function canonicalize(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      const next = value[key];
      if (next !== undefined) {
        sorted[key] = canonicalize(next);
      }
    }
    return sorted;
  }
  return value;
}

export function computeCacheKey(parts) {
  const serialized = JSON.stringify(canonicalize(parts));
  return crypto.createHash("sha256").update(serialized).digest("hex");
}

export function createAiCache({ maxSize = 200, ttlMs = 600000 } = {}) {
  const store = new Map();
  let hits = 0;
  let misses = 0;
  let sets = 0;
  let evictions = 0;

  function pruneExpired(now = Date.now()) {
    for (const [key, entry] of store.entries()) {
      if (entry.expiresAt <= now) {
        store.delete(key);
        evictions += 1;
      }
    }
  }

  function get(key) {
    const entry = store.get(key);
    if (!entry) {
      misses += 1;
      return undefined;
    }

    if (entry.expiresAt <= Date.now()) {
      store.delete(key);
      evictions += 1;
      misses += 1;
      return undefined;
    }

    // Refresh insertion order for simple LRU behavior
    store.delete(key);
    store.set(key, entry);
    hits += 1;
    return entry.value;
  }

  function set(key, value, entryTtlMs = ttlMs) {
    const now = Date.now();
    if (store.has(key)) {
      store.delete(key);
    } else if (store.size >= maxSize) {
      pruneExpired(now);
      while (store.size >= maxSize) {
        const oldestKey = store.keys().next().value;
        if (oldestKey === undefined) break;
        store.delete(oldestKey);
        evictions += 1;
      }
    }

    store.set(key, {
      value,
      expiresAt: now + Math.max(0, entryTtlMs),
    });
    sets += 1;
    return value;
  }

  function has(key) {
    const entry = store.get(key);
    if (!entry) return false;
    if (entry.expiresAt <= Date.now()) {
      store.delete(key);
      evictions += 1;
      return false;
    }
    return true;
  }

  function del(key) {
    return store.delete(key);
  }

  function clear() {
    store.clear();
    hits = 0;
    misses = 0;
    sets = 0;
    evictions = 0;
  }

  function stats() {
    pruneExpired();
    const total = hits + misses;
    return {
      size: store.size,
      maxSize,
      ttlMs,
      hits,
      misses,
      sets,
      evictions,
      hitRate: total > 0 ? Number((hits / total).toFixed(4)) : 0,
    };
  }

  return {
    get,
    set,
    has,
    delete: del,
    clear,
    stats,
  };
}

export function createCircuitBreaker({ failureThreshold = 5, resetTimeoutMs = 60000 } = {}) {
  let state = "closed";
  let failureCount = 0;
  let lastFailureAt = 0;

  function maybeTransitionToHalfOpen() {
    if (state === "open" && Date.now() - lastFailureAt >= resetTimeoutMs) {
      state = "half_open";
    }
  }

  function canExecute() {
    maybeTransitionToHalfOpen();
    return state !== "open";
  }

  function recordSuccess() {
    failureCount = 0;
    state = "closed";
  }

  function recordFailure() {
    failureCount += 1;
    lastFailureAt = Date.now();
    if (state === "half_open" || failureCount >= failureThreshold) {
      state = "open";
    }
  }

  function getState() {
    maybeTransitionToHalfOpen();
    return {
      state,
      failureCount,
      failureThreshold,
      resetTimeoutMs,
      lastFailureAt: lastFailureAt ? new Date(lastFailureAt).toISOString() : null,
    };
  }

  function reset() {
    state = "closed";
    failureCount = 0;
    lastFailureAt = 0;
  }

  async function execute(fn, fallbackFn) {
    if (!canExecute()) {
      if (typeof fallbackFn === "function") {
        return fallbackFn(new Error("AI circuit breaker is open"));
      }
      const err = new Error("AI circuit breaker is open");
      err.code = "CIRCUIT_OPEN";
      throw err;
    }

    try {
      const result = await fn();
      recordSuccess();
      return result;
    } catch (error) {
      recordFailure();
      if (typeof fallbackFn === "function") {
        return fallbackFn(error);
      }
      throw error;
    }
  }

  return {
    canExecute,
    recordSuccess,
    recordFailure,
    getState,
    reset,
    execute,
  };
}

function defaultShouldRetry(error) {
  if (!error) return false;
  if (error.retryable === false) return false;
  if (typeof error.status === "number") {
    if (error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429) {
      return false;
    }
  }
  return true;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetry(
  fn,
  { retries = 2, baseDelayMs = 250, shouldRetry = defaultShouldRetry } = {},
) {
  let attempt = 0;
  let lastError;

  while (attempt <= retries) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= retries || !shouldRetry(error)) {
        throw error;
      }
      const delayMs = baseDelayMs > 0 ? baseDelayMs * Math.pow(2, attempt) : 0;
      if (delayMs > 0) {
        await sleep(delayMs);
      }
      attempt += 1;
    }
  }

  throw lastError;
}
