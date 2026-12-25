const httpRequestsTotal = new Map();
const httpDurationBuckets = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
const httpDurationCounts = new Array(httpDurationBuckets.length + 1).fill(0);
let httpDurationSumMs = 0;
let httpDurationTotal = 0;

const runnerOutcomesTotal = new Map();
let runnerDurationSumMs = 0;
let runnerDurationTotal = 0;

const aiCallsTotal = new Map();
let aiLatencySumMs = 0;
let aiLatencyTotal = 0;
let aiEstimatedCostUsdTotal = 0;

function escapeLabel(value) {
  return String(value ?? "unknown")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/"/g, '\\"');
}

function normalizeRoute(req) {
  const baseUrl = req.baseUrl || "";
  const routePath = req.route?.path;
  if (routePath) {
    return `${baseUrl}${routePath === "/" ? "" : routePath}` || "/";
  }
  const raw = (req.originalUrl || req.url || "/").split("?")[0];
  return raw
    .replace(/\/[0-9a-f]{24}(?=\/|$)/gi, "/:id")
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, "/:uuid");
}

export function metricsMiddleware(req, res, next) {
  const start = process.hrtime.bigint();

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    const method = req.method || "UNKNOWN";
    const route = normalizeRoute(req);
    const status = String(res.statusCode || 0);
    const key = `${method}|${route}|${status}`;
    httpRequestsTotal.set(key, (httpRequestsTotal.get(key) || 0) + 1);

    httpDurationSumMs += durationMs;
    httpDurationTotal += 1;
    let bucketIndex = httpDurationBuckets.findIndex((bound) => durationMs <= bound);
    if (bucketIndex === -1) bucketIndex = httpDurationBuckets.length;
    for (let i = bucketIndex; i < httpDurationCounts.length; i += 1) {
      httpDurationCounts[i] += 1;
    }
  });

  next();
}

export function recordRunnerMetric({ outcome = "unknown", durationMs = 0 } = {}) {
  const key = String(outcome);
  runnerOutcomesTotal.set(key, (runnerOutcomesTotal.get(key) || 0) + 1);
  if (Number.isFinite(durationMs) && durationMs >= 0) {
    runnerDurationSumMs += durationMs;
    runnerDurationTotal += 1;
  }
}

export function recordAiMetric({
  feature = "unknown",
  provider = "unknown",
  status = "ok",
  cacheHit = false,
  latencyMs = 0,
  estimatedCostUsd = 0,
} = {}) {
  const key = `${feature}|${provider}|${status}|${cacheHit ? "true" : "false"}`;
  aiCallsTotal.set(key, (aiCallsTotal.get(key) || 0) + 1);
  if (Number.isFinite(latencyMs) && latencyMs >= 0) {
    aiLatencySumMs += latencyMs;
    aiLatencyTotal += 1;
  }
  if (Number.isFinite(estimatedCostUsd) && estimatedCostUsd > 0) {
    aiEstimatedCostUsdTotal += estimatedCostUsd;
  }
}

export function metricsHandler(_req, res) {
  const lines = [
    "# HELP process_uptime_seconds Process uptime in seconds.",
    "# TYPE process_uptime_seconds gauge",
    `process_uptime_seconds ${process.uptime().toFixed(2)}`,
    "# HELP process_resident_memory_bytes Resident set size in bytes.",
    "# TYPE process_resident_memory_bytes gauge",
    `process_resident_memory_bytes ${process.memoryUsage().rss}`,
    "# HELP reprofirst_http_requests_total Total HTTP requests handled.",
    "# TYPE reprofirst_http_requests_total counter",
  ];

  for (const [key, count] of httpRequestsTotal) {
    const [method, route, status] = key.split("|");
    lines.push(
      `reprofirst_http_requests_total{method="${escapeLabel(method)}",route="${escapeLabel(route)}",status="${escapeLabel(status)}"} ${count}`,
    );
  }

  lines.push(
    "# HELP reprofirst_http_request_duration_ms HTTP request duration in milliseconds.",
    "# TYPE reprofirst_http_request_duration_ms histogram",
  );
  httpDurationBuckets.forEach((bound, idx) => {
    lines.push(`reprofirst_http_request_duration_ms_bucket{le="${bound}"} ${httpDurationCounts[idx]}`);
  });
  lines.push(`reprofirst_http_request_duration_ms_bucket{le="+Inf"} ${httpDurationCounts[httpDurationBuckets.length]}`);
  lines.push(`reprofirst_http_request_duration_ms_sum ${httpDurationSumMs.toFixed(2)}`);
  lines.push(`reprofirst_http_request_duration_ms_count ${httpDurationTotal}`);

  lines.push(
    "# HELP reprofirst_runner_runs_total Total Playwright reproduction runs by outcome.",
    "# TYPE reprofirst_runner_runs_total counter",
  );
  for (const [outcome, count] of runnerOutcomesTotal) {
    lines.push(`reprofirst_runner_runs_total{outcome="${escapeLabel(outcome)}"} ${count}`);
  }
  lines.push(
    "# HELP reprofirst_runner_duration_ms_sum Total Playwright reproduction duration in ms.",
    "# TYPE reprofirst_runner_duration_ms_sum counter",
    `reprofirst_runner_duration_ms_sum ${runnerDurationSumMs.toFixed(2)}`,
    "# HELP reprofirst_runner_duration_ms_count Total Playwright reproduction timings recorded.",
    "# TYPE reprofirst_runner_duration_ms_count counter",
    `reprofirst_runner_duration_ms_count ${runnerDurationTotal}`,
  );

  lines.push(
    "# HELP reprofirst_ai_calls_total Total AI calls by feature, provider, status, and cache hit.",
    "# TYPE reprofirst_ai_calls_total counter",
  );
  for (const [key, count] of aiCallsTotal) {
    const [feature, provider, status, cacheHit] = key.split("|");
    lines.push(
      `reprofirst_ai_calls_total{feature="${escapeLabel(feature)}",provider="${escapeLabel(provider)}",status="${escapeLabel(status)}",cache_hit="${cacheHit}"} ${count}`,
    );
  }
  lines.push(
    "# HELP reprofirst_ai_latency_ms_sum Total AI latency in milliseconds.",
    "# TYPE reprofirst_ai_latency_ms_sum counter",
    `reprofirst_ai_latency_ms_sum ${aiLatencySumMs.toFixed(2)}`,
    "# HELP reprofirst_ai_latency_ms_count Total AI latency observations.",
    "# TYPE reprofirst_ai_latency_ms_count counter",
    `reprofirst_ai_latency_ms_count ${aiLatencyTotal}`,
    "# HELP reprofirst_ai_estimated_cost_usd_total Total estimated AI spend in USD.",
    "# TYPE reprofirst_ai_estimated_cost_usd_total counter",
    `reprofirst_ai_estimated_cost_usd_total ${aiEstimatedCostUsdTotal.toFixed(6)}`,
  );

  res.set("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
  return res.status(200).send(`${lines.join("\n")}\n`);
}
