import { useEffect, useState } from "react";
import { analyzeRunAi } from "../api/aiApi.js";
import { fetchRunScreenshotBlobUrl } from "../api/bugApi.js";
import { OutcomeBadge, StatusBadge } from "./StatusBadge.jsx";

function formatTimestamp(value) {
  if (!value) return "Unknown time";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

function formatDuration(ms) {
  if (typeof ms !== "number" || Number.isNaN(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function RunScreenshotPreview({ bugId, runId, onOpenLightbox }) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    const controller = new AbortController();

    setLoading(true);
    setError("");

    fetchRunScreenshotBlobUrl(bugId, runId, { signal: controller.signal })
      .then((blobUrl) => {
        if (!active) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        objectUrl = blobUrl;
        setUrl(blobUrl);
      })
      .catch((requestError) => {
        if (requestError?.name === "AbortError" || !active) return;
        setError(requestError.message || "Screenshot unavailable.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [bugId, runId]);

  if (loading) return <div className="screenshot-placeholder">Loading screenshot…</div>;
  if (error) return <div className="screenshot-placeholder screenshot-placeholder--error">{error}</div>;
  if (!url) return null;

  return (
    <button
      type="button"
      className="screenshot-thumb-button"
      onClick={() => onOpenLightbox(url)}
      aria-label="Open screenshot fullscreen"
    >
      <img
        src={url}
        alt="Playwright reproduction run screenshot"
        className="screenshot-thumb"
      />
      <span className="screenshot-overlay">View full size</span>
    </button>
  );
}

function RunItem({ bugId, run, onOpenLightbox, onAnalysisUpdated }) {
  const [expanded, setExpanded] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [localAnalysis, setLocalAnalysis] = useState(run.aiAnalysis || null);

  useEffect(() => {
    setLocalAnalysis(run.aiAnalysis || null);
  }, [run.aiAnalysis]);

  async function handleAnalyze() {
    setAnalyzing(true);
    setAnalysisError("");
    try {
      const response = await analyzeRunAi(bugId, run._id);
      const analysis = response?.analysis || response;
      setLocalAnalysis(analysis);
      onAnalysisUpdated?.(run._id, analysis);
    } catch (requestError) {
      setAnalysisError(requestError.message);
    } finally {
      setAnalyzing(false);
    }
  }

  const stepResults = Array.isArray(run.stepResults) ? run.stepResults : [];

  return (
    <li className="run-card" data-testid={`run-card-${run._id}`}>
      <div className="run-card-header">
        <div className="run-card-primary">
          <OutcomeBadge outcome={run.outcome} />
          {run.statusBefore && run.statusAfter && (
            <span className="status-transition">
              <StatusBadge status={run.statusBefore} />
              <span aria-hidden="true" className="transition-arrow">→</span>
              <StatusBadge status={run.statusAfter} />
            </span>
          )}
        </div>
        <div className="run-card-meta">
          <span>{formatDuration(run.durationMs)}</span>
          <span aria-hidden="true">·</span>
          <time dateTime={run.ranAt || undefined}>{formatTimestamp(run.ranAt)}</time>
        </div>
      </div>

      {run.evidence && <p className="run-evidence">{run.evidence}</p>}

      <div className="run-card-body">
        {run.screenshotFile && (
          <div className="run-screenshot-wrap">
            <RunScreenshotPreview
              bugId={bugId}
              runId={run._id}
              onOpenLightbox={onOpenLightbox}
            />
          </div>
        )}

        <div className="run-card-actions-wrap">
          <div className="run-card-actions">
            {stepResults.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setExpanded((prev) => !prev)}
                aria-expanded={expanded}
              >
                {expanded
                  ? "Hide step trace"
                  : `Show step trace (${stepResults.length})`}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ai btn-sm"
              onClick={handleAnalyze}
              disabled={analyzing}
            >
              {analyzing
                ? "Analyzing…"
                : localAnalysis
                  ? "Re-analyze with AI"
                  : "Analyze with AI"}
            </button>
          </div>
          {analysisError && (
            <p className="form-error" role="alert">
              {analysisError}
            </p>
          )}
        </div>
      </div>

      {expanded && stepResults.length > 0 && (
        <ol className="step-trace-list">
          {stepResults.map((stepResult, idx) => {
            const status = stepResult.status || "skipped";
            return (
              <li
                key={`trace-${stepResult.index ?? idx}`}
                className={`step-trace-row step-trace-row--${status}`}
              >
                <div className="step-trace-main">
                  <span className={`trace-pill trace-pill--${status}`}>{status}</span>
                  <span className="step-trace-index">#{(stepResult.index ?? idx) + 1}</span>
                  <code className="step-action-tag">{stepResult.action}</code>
                  <span className="step-trace-duration">
                    {formatDuration(stepResult.durationMs)}
                  </span>
                </div>
                {stepResult.error && (
                  <p className="step-trace-error">{stepResult.error}</p>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {localAnalysis && (
        <div className="ai-insight-card" data-testid="run-ai-analysis">
          <div className="ai-insight-header">
            <strong>AI root-cause insight</strong>
            <div className="ai-meta-pills">
              {localAnalysis.category && (
                <span className="mini-pill">{localAnalysis.category}</span>
              )}
              {typeof localAnalysis.confidence === "number" && (
                <span className="mini-pill">
                  {Math.round(localAnalysis.confidence * 100)}% confidence
                </span>
              )}
            </div>
          </div>
          {localAnalysis.summary && <p className="ai-insight-summary">{localAnalysis.summary}</p>}
          {localAnalysis.rootCause && (
            <p className="ai-insight-detail">
              <strong>Likely root cause:</strong> {localAnalysis.rootCause}
            </p>
          )}
          {localAnalysis.likelyArea && (
            <p className="ai-insight-detail">
              <strong>Likely area:</strong> <code>{localAnalysis.likelyArea}</code>
            </p>
          )}
          {localAnalysis.suggestedFix && (
            <p className="ai-insight-detail">
              <strong>Suggested fix:</strong> {localAnalysis.suggestedFix}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

export default function RunHistoryPanel({ bugId, runs = [], onAnalysisUpdated }) {
  const [lightboxUrl, setLightboxUrl] = useState("");

  useEffect(() => {
    if (!lightboxUrl) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") setLightboxUrl("");
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [lightboxUrl]);

  const sortedRuns = [...runs].sort((a, b) => {
    const timeA = a?.ranAt ? new Date(a.ranAt).getTime() : 0;
    const timeB = b?.ranAt ? new Date(b.ranAt).getTime() : 0;
    return timeB - timeA;
  });

  return (
    <section className="run-history-panel" aria-labelledby="run-history-heading">
      <div className="section-heading-row">
        <div>
          <p className="eyebrow">EXECUTION LOG</p>
          <h2 id="run-history-heading">Browser reproduction runs ({sortedRuns.length})</h2>
        </div>
      </div>

      {sortedRuns.length === 0 ? (
        <div className="empty-state-box">
          <p>No browser runs yet. Click <strong>Run reproduction</strong> above to execute the structured steps in Playwright.</p>
        </div>
      ) : (
        <ul className="run-list">
          {sortedRuns.map((run) => (
            <RunItem
              key={run._id || `${run.ranAt}-${run.outcome}`}
              bugId={bugId}
              run={run}
              onOpenLightbox={setLightboxUrl}
              onAnalysisUpdated={onAnalysisUpdated}
            />
          ))}
        </ul>
      )}

      {lightboxUrl && (
        <div
          className="modal-backdrop lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Run screenshot fullscreen view"
          onClick={() => setLightboxUrl("")}
        >
          <div className="lightbox-content" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="btn btn-secondary btn-sm lightbox-close"
              onClick={() => setLightboxUrl("")}
            >
              Close (Esc)
            </button>
            <img src={lightboxUrl} alt="Fullscreen Playwright reproduction screenshot" />
          </div>
        </div>
      )}
    </section>
  );
}
