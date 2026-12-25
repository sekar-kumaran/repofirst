import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { deleteBug, getBug, runBug, updateBug } from "../api/bugApi.js";
import {
  bugSeverities,
  bugStatuses,
  formatStepSummary,
  runnerOnlyStatuses,
} from "../bugStatuses.js";
import AiAssistantPanel from "../components/AiAssistantPanel.jsx";
import ConfirmModal from "../components/ConfirmModal.jsx";
import RunHistoryPanel from "../components/RunHistoryPanel.jsx";
import { SeverityBadge, StatusBadge } from "../components/StatusBadge.jsx";
import StepEditor from "../components/StepEditor.jsx";

function parseTags(raw) {
  return raw
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 10);
}

function cleanStepsForApi(steps) {
  return (steps || []).map((step) => {
    const next = { action: step.action };
    if (step.action === "goto") next.value = String(step.value || "").trim();
    if (step.action !== "goto") next.selector = String(step.selector || "").trim();
    if (step.action === "fill") next.value = String(step.value ?? "");
    if (step.action === "expectText") next.expected = String(step.expected ?? "");
    if (step.description?.trim()) next.description = step.description.trim();
    return next;
  });
}

export default function BugDetailsPage({ user, aiStatus }) {
  const { bugId } = useParams();
  const navigate = useNavigate();

  const [bug, setBug] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [runNotice, setRunNotice] = useState("");
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);

  const isDeveloper = user?.role === "developer";

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    getBug(bugId, { signal: controller.signal })
      .then((data) => {
        if (active) setBug(data);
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
  }, [bugId]);

  function startEdit() {
    if (!bug) return;
    setDraft({
      title: bug.title || "",
      description: bug.description || "",
      targetPath: bug.targetPath || "/",
      expectedResult: bug.expectedResult || "",
      severity: bug.severity || "medium",
      tagsInput: Array.isArray(bug.tags) ? bug.tags.join(", ") : "",
      triageNotes: bug.triageNotes || "",
      structuredSteps: Array.isArray(bug.structuredSteps)
        ? bug.structuredSteps.map((step) => ({ ...step }))
        : [],
    });
    setEditing(true);
    setError("");
  }

  function cancelEdit() {
    setEditing(false);
    setDraft(null);
    setError("");
  }

  async function saveEdit(event) {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError("");

    const cleanedSteps = cleanStepsForApi(draft.structuredSteps);
    const payload = {
      title: draft.title.trim(),
      description: draft.description.trim(),
      targetPath: draft.targetPath.trim(),
      expectedResult: draft.expectedResult.trim(),
      severity: draft.severity,
      tags: parseTags(draft.tagsInput),
      structuredSteps: cleanedSteps,
      steps: cleanedSteps.length
        ? cleanedSteps.map(formatStepSummary)
        : bug.steps || [],
      ...(isDeveloper ? { triageNotes: draft.triageNotes } : {}),
    };

    try {
      const updated = await updateBug(bugId, payload);
      setBug(updated);
      setEditing(false);
      setDraft(null);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(status) {
    setSaving(true);
    setError("");
    try {
      const updated = await updateBug(bugId, { status });
      setBug(updated);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleRunReproduction() {
    setRunning(true);
    setError("");
    setRunNotice("");
    try {
      const result = await runBug(bugId);
      const updatedBug = result?.bug || result;
      const newRun = result?.run;
      if (updatedBug && updatedBug._id) {
        setBug(updatedBug);
      } else {
        const refreshed = await getBug(bugId);
        setBug(refreshed);
      }
      if (newRun?.statusAfter) {
        setRunNotice(
          `Run completed — outcome: ${newRun.outcome || newRun.statusAfter} (status is now ${newRun.statusAfter}).`,
        );
      } else {
        setRunNotice("Reproduction run completed.");
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setRunning(false);
    }
  }

  async function handleDeleteConfirmed() {
    setDeleting(true);
    setError("");
    try {
      await deleteBug(bugId);
      setConfirmDeleteOpen(false);
      navigate("/bugs");
    } catch (requestError) {
      setError(requestError.message);
      setConfirmDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  function handleApplyAiSteps(aiSteps) {
    if (editing && draft) {
      setDraft((curr) => ({ ...curr, structuredSteps: aiSteps }));
      return;
    }
    setDraft({
      title: bug.title || "",
      description: bug.description || "",
      targetPath: bug.targetPath || "/",
      expectedResult: bug.expectedResult || "",
      severity: bug.severity || "medium",
      tagsInput: Array.isArray(bug.tags) ? bug.tags.join(", ") : "",
      triageNotes: bug.triageNotes || "",
      structuredSteps: aiSteps,
    });
    setEditing(true);
  }

  function handleApplyAiTriage(triage) {
    if (editing && draft) {
      setDraft((curr) => ({
        ...curr,
        ...(triage.suggestedSeverity ? { severity: triage.suggestedSeverity } : {}),
        ...(Array.isArray(triage.suggestedTags) && triage.suggestedTags.length > 0
          ? { tagsInput: triage.suggestedTags.join(", ") }
          : {}),
      }));
      return;
    }
    setDraft({
      title: bug.title || "",
      description: bug.description || "",
      targetPath: bug.targetPath || "/",
      expectedResult: bug.expectedResult || "",
      severity: triage.suggestedSeverity || bug.severity || "medium",
      tagsInput:
        Array.isArray(triage.suggestedTags) && triage.suggestedTags.length > 0
          ? triage.suggestedTags.join(", ")
          : Array.isArray(bug.tags)
            ? bug.tags.join(", ")
            : "",
      triageNotes: bug.triageNotes || "",
      structuredSteps: Array.isArray(bug.structuredSteps)
        ? bug.structuredSteps.map((s) => ({ ...s }))
        : [],
    });
    setEditing(true);
    setError("");
  }

  function handleRunAnalysisUpdated(runId, analysis) {
    setBug((current) => {
      if (!current) return current;
      const nextRuns = (current.runs || []).map((run) =>
        run._id === runId ? { ...run, aiAnalysis: analysis } : run,
      );
      return { ...current, runs: nextRuns };
    });
  }

  if (loading) {
    return (
      <section className="bug-page">
        <Link to="/bugs" className="back-link">← All bugs</Link>
        <div className="skeleton-card">
          <div className="skeleton-line skeleton-line--title" />
          <div className="skeleton-line skeleton-line--text" />
          <div className="skeleton-line skeleton-line--text" />
        </div>
      </section>
    );
  }

  if (!bug) {
    return (
      <section className="bug-page">
        <Link to="/bugs" className="back-link">← All bugs</Link>
        <div className="empty-state-card">
          <h1>Bug not found</h1>
          <p role="alert" className="form-error">{error || "Unable to load this bug report."}</p>
          <Link to="/bugs" className="btn btn-primary">Return to bugs</Link>
        </div>
      </section>
    );
  }

  const canDelete =
    !user?.id && !user?._id
      ? true
      : String(bug.createdBy?._id || bug.createdBy) === String(user.id || user._id) ||
        user.role !== "developer";

  const hasStructuredSteps =
    Array.isArray(bug.structuredSteps) && bug.structuredSteps.length > 0;
  const availableManualStatuses = bugStatuses.filter(
    (status) => !runnerOnlyStatuses.includes(status),
  );
  const currentIsRunnerLocked = runnerOnlyStatuses.includes(bug.status);

  return (
    <article className="bug-page bug-page--wide">
      <div className="breadcrumb-row">
        <Link to="/bugs" className="back-link">← All bugs</Link>
      </div>

      <header className="details-hero card">
        <div className="details-hero-top">
          <div>
            <p className="eyebrow">BUG REPORT</p>
            <h1>{bug.title}</h1>
            <div className="details-badges">
              <StatusBadge status={bug.status} />
              <SeverityBadge severity={bug.severity} />
              <code className="path-chip">{bug.targetPath}</code>
              {Array.isArray(bug.tags) &&
                bug.tags.map((tag) => (
                  <span key={tag} className="tag-pill">
                    {tag}
                  </span>
                ))}
            </div>
          </div>

          <div className="details-hero-actions">
            <button
              type="button"
              className="btn btn-run"
              onClick={handleRunReproduction}
              disabled={running || !hasStructuredSteps}
              title={
                hasStructuredSteps
                  ? "Execute structured steps in Playwright"
                  : "Add structured steps first to run reproduction"
              }
            >
              {running ? "Running Playwright…" : "Run reproduction"}
            </button>
            {!editing && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={startEdit}
              >
                Edit bug
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={() => setConfirmDeleteOpen(true)}
              >
                Delete
              </button>
            )}
          </div>
        </div>

        {runNotice && (
          <p className="inline-success" role="status">
            {runNotice}
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </header>

      <div className="two-col-layout">
        <div className="main-column">
          {editing && draft ? (
            <form className="card bug-form" onSubmit={saveEdit}>
              <div className="section-heading-row">
                <h2>Edit bug report</h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={cancelEdit}
                >
                  Cancel
                </button>
              </div>

              <div className="form-field">
                <label htmlFor="edit-title">Title</label>
                <input
                  id="edit-title"
                  required
                  minLength={3}
                  maxLength={120}
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                />
              </div>

              <div className="form-field">
                <label htmlFor="edit-description">Description</label>
                <textarea
                  id="edit-description"
                  required
                  maxLength={2000}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                />
              </div>

              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="edit-target-path">Target path</label>
                  <input
                    id="edit-target-path"
                    required
                    maxLength={512}
                    value={draft.targetPath}
                    onChange={(e) => setDraft({ ...draft, targetPath: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="edit-severity">Severity</label>
                  <select
                    id="edit-severity"
                    value={draft.severity}
                    onChange={(e) => setDraft({ ...draft, severity: e.target.value })}
                  >
                    {bugSeverities.map((severity) => (
                      <option key={severity} value={severity}>
                        {severity.charAt(0).toUpperCase() + severity.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="form-field">
                <label htmlFor="edit-expected">Expected result</label>
                <input
                  id="edit-expected"
                  required
                  maxLength={500}
                  value={draft.expectedResult}
                  onChange={(e) => setDraft({ ...draft, expectedResult: e.target.value })}
                />
              </div>

              <div className="form-field">
                <label htmlFor="edit-tags">Tags (comma-separated)</label>
                <input
                  id="edit-tags"
                  value={draft.tagsInput}
                  onChange={(e) => setDraft({ ...draft, tagsInput: e.target.value })}
                />
              </div>

              {isDeveloper && (
                <div className="form-field">
                  <label htmlFor="edit-triage-notes">Developer triage notes</label>
                  <textarea
                    id="edit-triage-notes"
                    maxLength={2000}
                    value={draft.triageNotes}
                    onChange={(e) => setDraft({ ...draft, triageNotes: e.target.value })}
                    placeholder="Internal diagnosis, PR links, or reproduction notes…"
                  />
                </div>
              )}

              <StepEditor
                steps={draft.structuredSteps}
                onChange={(nextSteps) =>
                  setDraft({ ...draft, structuredSteps: nextSteps })
                }
                targetPath={draft.targetPath}
                disabled={saving}
              />

              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={cancelEdit}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "Saving…" : "Save changes"}
                </button>
              </div>
            </form>
          ) : (
            <section className="card details-card">
              <dl className="details-dl">
                <dt>Description</dt>
                <dd>{bug.description}</dd>
                <dt>Expected result</dt>
                <dd>{bug.expectedResult}</dd>
                <dt>Target path</dt>
                <dd><code className="path-chip">{bug.targetPath}</code></dd>
                <dt>Steps</dt>
                <dd>
                  {hasStructuredSteps ? (
                    <ol className="structured-steps-list">
                      {bug.structuredSteps.map((step, index) => (
                        <li key={`${index}-${step.action}`}>
                          <code className="step-action-tag">{step.action}</code>{" "}
                          <span>{formatStepSummary(step)}</span>
                        </li>
                      ))}
                    </ol>
                  ) : Array.isArray(bug.steps) && bug.steps.length > 0 ? (
                    <ol className="structured-steps-list">
                      {bug.steps.map((step, index) => (
                        <li key={`${index}-${step}`}>{step}</li>
                      ))}
                    </ol>
                  ) : (
                    <span className="muted-text">No steps recorded.</span>
                  )}
                </dd>
                {(bug.triageNotes || isDeveloper) && (
                  <>
                    <dt>Triage notes</dt>
                    <dd>
                      {bug.triageNotes ? (
                        bug.triageNotes
                      ) : (
                        <span className="muted-text">No triage notes yet. Click Edit bug to add notes.</span>
                      )}
                    </dd>
                  </>
                )}
              </dl>

              <div className="status-control-box">
                <label className="status-control">
                  <span>Workflow status</span>
                  <select
                    aria-label="Status"
                    disabled={saving}
                    value={bug.status}
                    onChange={(event) => changeStatus(event.target.value)}
                  >
                    {currentIsRunnerLocked && (
                      <option value={bug.status} disabled>
                        {bug.status} (runner verified)
                      </option>
                    )}
                    {availableManualStatuses.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="field-hint">
                  <strong>Runner-locked statuses:</strong> <code>Reproduced</code> and{" "}
                  <code>Verified fixed</code> can only be set automatically by the Playwright reproduction runner — never manually.
                </p>
              </div>
            </section>
          )}

          <RunHistoryPanel
            bugId={bug._id}
            runs={bug.runs || []}
            onAnalysisUpdated={handleRunAnalysisUpdated}
          />
        </div>

        <aside className="side-column">
          <AiAssistantPanel
            bugId={bug._id}
            title={editing && draft ? draft.title : bug.title}
            description={editing && draft ? draft.description : bug.description}
            targetPath={editing && draft ? draft.targetPath : bug.targetPath}
            expectedResult={editing && draft ? draft.expectedResult : bug.expectedResult}
            steps={
              editing && draft
                ? draft.structuredSteps
                : bug.structuredSteps || bug.steps || []
            }
            onApplySteps={handleApplyAiSteps}
            onApplyTriage={handleApplyAiTriage}
            canSuggestRegression={true}
            aiStatus={aiStatus}
          />
        </aside>
      </div>

      <ConfirmModal
        open={confirmDeleteOpen}
        title="Delete bug report?"
        message={`This will permanently delete "${bug.title}" and its reproduction run history.`}
        confirmLabel="Delete bug"
        cancelLabel="Cancel"
        variant="danger"
        busy={deleting}
        onConfirm={handleDeleteConfirmed}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </article>
  );
}
