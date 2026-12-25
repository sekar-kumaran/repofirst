import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  generateAiSteps,
  getAiStatus,
  suggestRegressionAi,
  triageBugAi,
} from "../api/aiApi.js";
import { formatStepSummary } from "../bugStatuses.js";
import { SeverityBadge } from "./StatusBadge.jsx";

function formatProviderLabel(status) {
  if (!status) return "AI";
  const provider = status.activeProvider || status.provider || "heuristic-fallback";
  const model = status.models?.fast || status.model;
  if (provider === "heuristic-fallback") return "Heuristic fallback";
  return model ? `${provider} · ${model}` : provider;
}

function formatStepTarget(step) {
  if (!step || typeof step !== "object") return "";
  switch (step.action) {
    case "goto":
      return step.value || "/";
    case "click":
    case "expectVisible":
      return step.selector || "";
    case "fill":
      return `${step.selector || ""} = "${step.value ?? ""}"`;
    case "expectText":
      return `${step.selector || ""} → "${step.expected ?? ""}"`;
    default:
      return "";
  }
}

export default function AiAssistantPanel({
  bugId,
  title = "",
  description = "",
  targetPath = "/",
  expectedResult = "",
  steps = [],
  onApplySteps,
  onApplyTriage,
  canSuggestRegression = false,
  aiStatus: externalAiStatus,
}) {
  const [aiStatus, setAiStatus] = useState(externalAiStatus || null);
  const [busyAction, setBusyAction] = useState("");
  const [error, setError] = useState("");
  const [generated, setGenerated] = useState(null);
  const [triage, setTriage] = useState(null);
  const [regression, setRegression] = useState(null);
  const [appliedNotice, setAppliedNotice] = useState("");

  useEffect(() => {
    if (externalAiStatus) {
      setAiStatus(externalAiStatus);
      return undefined;
    }
    let active = true;
    getAiStatus()
      .then((status) => {
        if (active) setAiStatus(status);
      })
      .catch(() => {
        // Non-fatal: panel still works and will report errors on action.
      });
    return () => {
      active = false;
    };
  }, [externalAiStatus]);

  async function handleGenerateSteps() {
    if (!title.trim() && !description.trim()) {
      setError("Enter a bug title or description first so AI can draft steps.");
      return;
    }
    setBusyAction("generate");
    setError("");
    setAppliedNotice("");
    try {
      const result = await generateAiSteps({
        title,
        description,
        targetPath: targetPath || "/",
        expectedResult,
        steps: Array.isArray(steps) ? steps.map((s) => (typeof s === "string" ? s : formatStepSummary(s))) : [],
      });
      setGenerated(result);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyAction("");
    }
  }

  async function handleTriage() {
    if (!title.trim() && !description.trim()) {
      setError("Enter a bug title or description first to run triage.");
      return;
    }
    setBusyAction("triage");
    setError("");
    try {
      const result = await triageBugAi({
        title,
        description,
        targetPath: targetPath || "/",
        expectedResult,
        ...(bugId ? { excludeBugId: bugId } : {}),
      });
      setTriage(result);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyAction("");
    }
  }

  async function handleSuggestRegression() {
    if (!bugId) return;
    setBusyAction("regression");
    setError("");
    setAppliedNotice("");
    try {
      const result = await suggestRegressionAi(bugId);
      setRegression(result);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyAction("");
    }
  }

  function applySuggestedSteps(candidateSteps, sourceLabel) {
    if (!Array.isArray(candidateSteps) || candidateSteps.length === 0) return;
    onApplySteps?.(candidateSteps);
    setAppliedNotice(`Applied ${candidateSteps.length} ${sourceLabel} step${candidateSteps.length === 1 ? "" : "s"} to the editor. Review before saving.`);
  }

  const completeness = Math.max(
    0,
    Math.min(100, Number(triage?.completenessScore ?? 0)),
  );
  const activeProvider = aiStatus?.activeProvider || aiStatus?.provider;
  const isFallbackProvider =
    activeProvider === "heuristic-fallback" || Boolean(aiStatus?.fallbackMode);
  const activeProviderLabel = formatProviderLabel(aiStatus);

  return (
    <section className="ai-panel" aria-labelledby="ai-panel-heading">
      <div className="ai-panel-header">
        <div>
          <p className="eyebrow">AI ASSISTANT</p>
          <h2 id="ai-panel-heading">Human-in-the-loop drafting &amp; triage</h2>
        </div>
        <span
          className={`provider-pill ${isFallbackProvider ? "provider-pill--fallback" : "provider-pill--live"}`}
          title="Active AI provider"
        >
          {activeProviderLabel}
        </span>
      </div>

      <p className="ai-panel-intro">
        AI suggestions are validated against the safe Playwright allowlist and never saved or executed without your review.
      </p>

      <div className="ai-actions">
        <button
          type="button"
          className="btn btn-ai"
          onClick={handleGenerateSteps}
          disabled={Boolean(busyAction)}
        >
          {busyAction === "generate" ? "Generating…" : "Generate Playwright Steps"}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleTriage}
          disabled={Boolean(busyAction)}
        >
          {busyAction === "triage" ? "Triaging…" : "Triage & Find Duplicates"}
        </button>
        {canSuggestRegression && bugId && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={handleSuggestRegression}
            disabled={Boolean(busyAction)}
          >
            {busyAction === "regression" ? "Thinking…" : "Suggest Regression"}
          </button>
        )}
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {appliedNotice && (
        <p className="inline-success" role="status">
          {appliedNotice}
        </p>
      )}

      {generated && (
        <div className="ai-result-card" data-testid="ai-generated-steps">
          <div className="ai-result-header">
            <h3>Drafted Playwright steps</h3>
            <div className="ai-meta-pills">
              {(generated.meta?.provider || generated.provider) && (
                <span className="mini-pill">{generated.meta?.provider || generated.provider}</span>
              )}
              {(generated.meta?.cacheHit ?? generated.cacheHit) && (
                <span className="mini-pill mini-pill--cache">Cache hit</span>
              )}
              {typeof generated.confidence === "number" && (
                <span className="mini-pill">
                  Confidence {Math.round(generated.confidence * 100)}%
                </span>
              )}
            </div>
          </div>

          {generated.rationale && <p className="ai-rationale">{generated.rationale}</p>}

          {Array.isArray(generated.warnings) && generated.warnings.length > 0 && (
            <div className="ai-warning-box" role="note">
              <strong>Safety &amp; review notices</strong>
              <ul>
                {generated.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          )}

          {Array.isArray(generated.steps) && generated.steps.length > 0 ? (
            <>
              <ol className="ai-steps-preview">
                {generated.steps.map((step, index) => {
                  const target = formatStepTarget(step);
                  return (
                    <li key={`${index}-${step.action}`}>
                      <code className="step-action-tag">{step.action}</code>{" "}
                      <span>{step.description || formatStepSummary(step)}</span>
                      {target && (
                        <code className="ai-step-target">{target}</code>
                      )}
                    </li>
                  );
                })}
              </ol>
              {onApplySteps && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => applySuggestedSteps(generated.steps, "AI-generated")}
                >
                  Apply steps
                </button>
              )}
            </>
          ) : (
            <p className="muted-text">No safe steps could be produced. Add more detail and retry.</p>
          )}
        </div>
      )}

      {triage && (
        <div className="ai-result-card" data-testid="ai-triage-result">
          <div className="ai-result-header">
            <h3>Triage assessment</h3>
            {triage.suggestedSeverity && (
              <SeverityBadge severity={triage.suggestedSeverity} />
            )}
          </div>

          <div className="completeness-meter">
            <div className="completeness-label">
              <span>Report completeness</span>
              <strong>{completeness}%</strong>
            </div>
            <div
              className="completeness-track"
              role="progressbar"
              aria-valuenow={completeness}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Report completeness score"
            >
              <div
                className={`completeness-fill ${
                  completeness >= 75
                    ? "completeness-fill--good"
                    : completeness >= 45
                      ? "completeness-fill--mid"
                      : "completeness-fill--low"
                }`}
                style={{ width: `${completeness}%` }}
              />
            </div>
          </div>

          {Array.isArray(triage.suggestedTags) && triage.suggestedTags.length > 0 && (
            <div className="ai-subsection">
              <span className="ai-sublabel">Suggested tags</span>
              <div className="tag-list">
                {triage.suggestedTags.map((tag) => (
                  <span key={tag} className="tag-pill">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {onApplyTriage && (triage.suggestedSeverity || triage.suggestedTags?.length > 0) && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onApplyTriage(triage)}
            >
              Apply severity &amp; tags
            </button>
          )}

          {Array.isArray(triage.clarifyingQuestions) && triage.clarifyingQuestions.length > 0 && (
            <div className="ai-subsection">
              <span className="ai-sublabel">Clarifying questions</span>
              <ul className="ai-bullet-list">
                {triage.clarifyingQuestions.map((question) => (
                  <li key={question}>{question}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="ai-subsection">
            <span className="ai-sublabel">Possible duplicates</span>
            {Array.isArray(triage.duplicates) && triage.duplicates.length > 0 ? (
              <ul className="duplicate-list">
                {triage.duplicates.map((dup) => {
                  const id = dup.bugId || dup._id || dup.id;
                  const scorePct =
                    typeof dup.score === "number"
                      ? `${Math.round(dup.score * 100)}% match`
                      : null;
                  return (
                    <li key={id || dup.title} className="duplicate-item">
                      {id ? (
                        <Link to={`/bugs/${id}`} className="duplicate-link">
                          {dup.title || id}
                        </Link>
                      ) : (
                        <span>{dup.title}</span>
                      )}
                      {scorePct && <span className="mini-pill">{scorePct}</span>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted-text">No close duplicates detected.</p>
            )}
          </div>
        </div>
      )}

      {regression && (
        <div className="ai-result-card" data-testid="ai-regression-result">
          <div className="ai-result-header">
            <h3>Regression check suggestions</h3>
          </div>
          {regression.rationale && <p className="ai-rationale">{regression.rationale}</p>}
          {Array.isArray(regression.edgeCases) && regression.edgeCases.length > 0 && (
            <div className="ai-subsection">
              <span className="ai-sublabel">Edge cases to cover</span>
              <ul className="ai-bullet-list">
                {regression.edgeCases.map((edge) => (
                  <li key={edge}>{edge}</li>
                ))}
              </ul>
            </div>
          )}
          {Array.isArray(regression.steps) && regression.steps.length > 0 && (
            <>
              <ol className="ai-steps-preview">
                {regression.steps.map((step, index) => {
                  const target = formatStepTarget(step);
                  return (
                    <li key={`reg-${index}-${step.action}`}>
                      <code className="step-action-tag">{step.action}</code>{" "}
                      <span>{step.description || formatStepSummary(step)}</span>
                      {target && (
                        <code className="ai-step-target">{target}</code>
                      )}
                    </li>
                  );
                })}
              </ol>
              {onApplySteps && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => applySuggestedSteps(regression.steps, "regression")}
                >
                  Apply steps
                </button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
