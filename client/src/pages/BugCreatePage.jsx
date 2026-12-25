import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createBug } from "../api/bugApi.js";
import { bugSeverities, formatStepSummary } from "../bugStatuses.js";
import AiAssistantPanel from "../components/AiAssistantPanel.jsx";
import StepEditor from "../components/StepEditor.jsx";

function parseTags(raw) {
  return raw
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 10);
}

export default function BugCreatePage({ aiStatus }) {
  const [values, setValues] = useState({
    title: "",
    description: "",
    targetPath: "/",
    expectedResult: "",
    severity: "medium",
    tagsInput: "",
  });
  const [structuredSteps, setStructuredSteps] = useState([
    { action: "goto", value: "/", description: "Open target page" },
  ]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();

  function update(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setError("");
  }

  function handleApplySteps(aiSteps) {
    setStructuredSteps(aiSteps);
  }

  function handleApplyTriage(triage) {
    setValues((current) => ({
      ...current,
      ...(triage.suggestedSeverity ? { severity: triage.suggestedSeverity } : {}),
      ...(Array.isArray(triage.suggestedTags) && triage.suggestedTags.length > 0
        ? { tagsInput: triage.suggestedTags.join(", ") }
        : {}),
    }));
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");

    const tags = parseTags(values.tagsInput);
    const cleanedSteps = structuredSteps.map((step) => {
      const next = { action: step.action };
      if (step.action === "goto") next.value = String(step.value || "").trim();
      if (step.action !== "goto") next.selector = String(step.selector || "").trim();
      if (step.action === "fill") next.value = String(step.value ?? "");
      if (step.action === "expectText") next.expected = String(step.expected ?? "");
      if (step.description?.trim()) next.description = step.description.trim();
      return next;
    });

    const summarySteps = cleanedSteps.map(formatStepSummary);

    try {
      const bug = await createBug({
        title: values.title.trim(),
        description: values.description.trim(),
        targetPath: values.targetPath.trim(),
        expectedResult: values.expectedResult.trim(),
        severity: values.severity,
        tags,
        structuredSteps: cleanedSteps,
        steps: summarySteps.length ? summarySteps : ["Open target page"],
      });
      navigate(`/bugs/${bug._id}`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  const parsedTags = parseTags(values.tagsInput);

  return (
    <section className="bug-page bug-page--wide">
      <div className="breadcrumb-row">
        <Link to="/bugs" className="back-link">
          ← All bugs
        </Link>
      </div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">NEW REPORT</p>
          <h1>Report a bug</h1>
        </div>
      </div>

      <div className="two-col-layout">
        <form className="card bug-form" onSubmit={submit}>
          <div className="form-field">
            <label htmlFor="bug-title">Title</label>
            <input
              id="bug-title"
              name="title"
              required
              minLength={3}
              maxLength={120}
              placeholder="e.g., Add to cart adds two units instead of one"
              value={values.title}
              onChange={update}
            />
          </div>

          <div className="form-field">
            <label htmlFor="bug-description">Description</label>
            <textarea
              id="bug-description"
              name="description"
              required
              maxLength={2000}
              placeholder="Describe what happened, steps you tried, and any relevant context."
              value={values.description}
              onChange={update}
            />
          </div>

          <div className="form-grid-2">
            <div className="form-field">
              <label htmlFor="bug-target-path">Target path</label>
              <input
                id="bug-target-path"
                name="targetPath"
                required
                maxLength={512}
                value={values.targetPath}
                onChange={update}
                placeholder="/cart"
              />
            </div>

            <div className="form-field">
              <label htmlFor="bug-severity">Severity</label>
              <select
                id="bug-severity"
                name="severity"
                value={values.severity}
                onChange={update}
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
            <label htmlFor="bug-expected">Expected result</label>
            <input
              id="bug-expected"
              name="expectedResult"
              required
              maxLength={500}
              placeholder="e.g., Cart count displays 1"
              value={values.expectedResult}
              onChange={update}
            />
          </div>

          <div className="form-field">
            <label htmlFor="bug-tags">Tags (comma-separated, max 10)</label>
            <input
              id="bug-tags"
              name="tagsInput"
              value={values.tagsInput}
              onChange={update}
              placeholder="cart, checkout, ui"
            />
            {parsedTags.length > 0 && (
              <div className="tag-list">
                {parsedTags.map((tag) => (
                  <span key={tag} className="tag-pill">
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          <StepEditor
            steps={structuredSteps}
            onChange={setStructuredSteps}
            targetPath={values.targetPath}
            disabled={saving}
          />

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <div className="form-actions">
            <Link to="/bugs" className="btn btn-secondary">
              Cancel
            </Link>
            <button className="btn btn-primary" disabled={saving} type="submit">
              {saving ? "Saving…" : "Create bug"}
            </button>
          </div>
        </form>

        <aside className="side-column">
          <AiAssistantPanel
            title={values.title}
            description={values.description}
            targetPath={values.targetPath}
            expectedResult={values.expectedResult}
            steps={structuredSteps}
            onApplySteps={handleApplySteps}
            onApplyTriage={handleApplyTriage}
            aiStatus={aiStatus}
          />
        </aside>
      </div>
    </section>
  );
}
