import { useEffect, useState } from "react";
import { getAiMetrics } from "../api/aiApi.js";

function formatPercent(value) {
  if (typeof value !== "number" || Number.isNaN(value)) return "0%";
  const pct = value <= 1 ? value * 100 : value;
  return `${pct.toFixed(1)}%`;
}

function formatCost(value) {
  if (typeof value !== "number" || Number.isNaN(value)) return "$0.0000";
  return `$${value.toFixed(4)}`;
}

function formatMs(value) {
  if (typeof value !== "number" || Number.isNaN(value)) return "0 ms";
  return `${Math.round(value)} ms`;
}

export default function AiMetricsPage() {
  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    getAiMetrics({ signal: controller.signal })
      .then((data) => {
        if (active) setMetrics(data);
      })
      .catch((requestError) => {
        if (requestError?.name === "AbortError" || !active) return;
        setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  if (loading) {
    return (
      <section className="bug-page">
        <p className="eyebrow">AI OBSERVABILITY</p>
        <h1>AI Metrics</h1>
        <div className="skeleton-card">
          <div className="skeleton-line skeleton-line--title" />
          <div className="skeleton-line skeleton-line--text" />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="bug-page">
        <p className="eyebrow">AI OBSERVABILITY</p>
        <h1>AI Metrics</h1>
        <p className="form-error" role="alert">{error}</p>
      </section>
    );
  }

  const config = metrics?.config || metrics?.providerConfig || {};
  const activeProvider = config.activeProvider || config.provider || "heuristic-fallback";
  const isFallback = activeProvider === "heuristic-fallback" || Boolean(config.fallbackMode);
  const summary = metrics?.totals || metrics?.summary || metrics || {};
  const totalCalls = Number(summary.totalCalls ?? 0);
  const cacheHitRate = Number(summary.cacheHitRate ?? 0);
  const fallbackRate = Number(summary.fallbackRate ?? 0);
  const avgLatencyMs = Number(summary.avgLatencyMs ?? 0);
  const inputTokens = Number(summary.inputTokens ?? summary.totalInputTokens ?? 0);
  const outputTokens = Number(summary.outputTokens ?? summary.totalOutputTokens ?? 0);
  const estimatedCostUsd = Number(
    summary.estimatedCostUsd ?? summary.totalEstimatedCostUsd ?? 0,
  );
  const byFeatureRaw = metrics?.byFeature || metrics?.features || [];
  const featureRows = Array.isArray(byFeatureRaw)
    ? byFeatureRaw
    : Object.entries(byFeatureRaw).map(([feature, stats]) => ({
        feature,
        ...(stats || {}),
      }));

  return (
    <section className="bug-page bug-page--wide">
      <div className="page-heading">
        <div>
          <p className="eyebrow">AI OBSERVABILITY</p>
          <h1>AI Metrics</h1>
        </div>
        <span
          className={`provider-pill ${isFallback ? "provider-pill--fallback" : "provider-pill--live"}`}
        >
          {activeProvider}
        </span>
      </div>

      <div className="metrics-kpi-grid">
        <div className="kpi-card kpi-card--neutral">
          <span className="kpi-label">Total calls</span>
          <strong className="kpi-value">{totalCalls.toLocaleString()}</strong>
        </div>
        <div className="kpi-card kpi-card--success">
          <span className="kpi-label">Cache hit rate</span>
          <strong className="kpi-value">{formatPercent(cacheHitRate)}</strong>
        </div>
        <div className="kpi-card kpi-card--warning">
          <span className="kpi-label">Fallback rate</span>
          <strong className="kpi-value">{formatPercent(fallbackRate)}</strong>
        </div>
        <div className="kpi-card kpi-card--indigo">
          <span className="kpi-label">Avg latency</span>
          <strong className="kpi-value">{formatMs(avgLatencyMs)}</strong>
        </div>
        <div className="kpi-card kpi-card--neutral">
          <span className="kpi-label">Tokens (in / out)</span>
          <strong className="kpi-value kpi-value--sm">
            {inputTokens.toLocaleString()} / {outputTokens.toLocaleString()}
          </strong>
        </div>
        <div className="kpi-card kpi-card--neutral">
          <span className="kpi-label">Estimated cost</span>
          <strong className="kpi-value">{formatCost(estimatedCostUsd)}</strong>
        </div>
      </div>

      <section className="card metrics-section">
        <h2>Provider configuration</h2>
        <dl className="details-dl">
          <dt>Active provider</dt>
          <dd><code>{activeProvider}</code></dd>
          <dt>Fast model</dt>
          <dd><code>{config.models?.fast || config.fastModel || "n/a"}</code></dd>
          <dt>Smart model</dt>
          <dd><code>{config.models?.smart || config.smartModel || "n/a"}</code></dd>
          <dt>Embedding model</dt>
          <dd><code>{config.models?.embedding || config.embeddingModel || "n/a"}</code></dd>
          <dt>Fallback mode</dt>
          <dd>{isFallback ? "Active (deterministic heuristic)" : "Standby"}</dd>
        </dl>
      </section>

      <section className="card metrics-section">
        <h2>Breakdown by feature</h2>
        {featureRows.length === 0 ? (
          <p className="muted-text">No AI invocations recorded yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="metrics-table">
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Calls</th>
                  <th>Cache hits</th>
                  <th>Fallbacks</th>
                  <th>Avg latency</th>
                  <th>Tokens (in / out)</th>
                  <th>Est. cost</th>
                </tr>
              </thead>
              <tbody>
                {featureRows.map((row) => (
                  <tr key={row.feature || row._id}>
                    <td><code>{row.feature || row._id}</code></td>
                    <td>{Number(row.calls ?? row.count ?? 0)}</td>
                    <td>{Number(row.cacheHits ?? 0)}</td>
                    <td>{Number(row.fallbacks ?? 0)}</td>
                    <td>{formatMs(Number(row.avgLatencyMs ?? 0))}</td>
                    <td>
                      {Number(row.inputTokens ?? 0).toLocaleString()} /{" "}
                      {Number(row.outputTokens ?? 0).toLocaleString()}
                    </td>
                    <td>{formatCost(Number(row.estimatedCostUsd ?? 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
