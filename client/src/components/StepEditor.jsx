import {
  isExpectationAction,
  isLocalPath,
  stepActions,
} from "../bugStatuses.js";

const ACTION_LABELS = {
  goto: "goto — Open local path",
  click: "click — Click element",
  fill: "fill — Type into input",
  expectText: "expectText — Assert text",
  expectVisible: "expectVisible — Assert visible",
};

const MAX_STEPS = 20;

export function createEmptyStep(action = "click", targetPath = "/") {
  switch (action) {
    case "goto":
      return { action: "goto", value: targetPath || "/", description: "" };
    case "fill":
      return { action: "fill", selector: "", value: "", description: "" };
    case "expectText":
      return { action: "expectText", selector: "", expected: "", description: "" };
    case "expectVisible":
      return { action: "expectVisible", selector: "", description: "" };
    case "click":
    default:
      return { action: "click", selector: "", description: "" };
  }
}

function getStepWarnings(steps) {
  const warnings = [];
  if (!steps.length) {
    warnings.push("Add at least one step ending with an assertion (expectText or expectVisible).");
    return warnings;
  }

  steps.forEach((step, index) => {
    const stepNum = index + 1;
    if (step.action === "goto") {
      if (!step.value || !isLocalPath(step.value)) {
        warnings.push(
          `Step ${stepNum}: goto value must be a safe local path starting with a single "/" (no external URLs or "..").`,
        );
      }
    }
    if (step.action !== "goto" && !String(step.selector || "").trim()) {
      warnings.push(`Step ${stepNum}: selector is required for ${step.action}.`);
    }
    if (step.action === "expectText" && !String(step.expected || "").trim()) {
      warnings.push(`Step ${stepNum}: expected text is required for expectText.`);
    }
  });

  const last = steps[steps.length - 1];
  if (last && !isExpectationAction(last.action)) {
    warnings.push(
      `Final step (#${steps.length}) is "${last.action}". Add an expectText or expectVisible assertion at the end so the runner can determine Reproduced vs Not reproduced.`,
    );
  }
  return warnings;
}

export default function StepEditor({
  steps = [],
  onChange,
  targetPath = "/",
  disabled = false,
}) {
  const warnings = getStepWarnings(steps);

  function updateStep(index, patch) {
    const next = steps.map((step, i) => (i === index ? { ...step, ...patch } : step));
    onChange(next);
  }

  function changeAction(index, nextAction) {
    const current = steps[index] || {};
    const description = current.description || "";
    const fresh = createEmptyStep(nextAction, targetPath);
    fresh.description = description;
    if (nextAction !== "goto" && current.selector) {
      fresh.selector = current.selector;
    }
    if (nextAction === "fill" && current.value && current.action !== "goto") {
      fresh.value = current.value;
    }
    if (nextAction === "expectText" && current.expected) {
      fresh.expected = current.expected;
    }
    const next = steps.map((step, i) => (i === index ? fresh : step));
    onChange(next);
  }

  function addStep(action = "click") {
    if (steps.length >= MAX_STEPS) return;
    onChange([...steps, createEmptyStep(action, targetPath)]);
  }

  function addExampleSteps() {
    const safePath = isLocalPath(targetPath) ? targetPath : "/";
    const example = [
      { action: "goto", value: safePath, description: "Open target page" },
      { action: "click", selector: '[data-testid="add-mug"]', description: "Click Add to cart for mug" },
      { action: "expectText", selector: '[data-testid="cart-count"]', expected: "1", description: "Cart count should equal 1" },
    ];
    onChange(example.slice(0, MAX_STEPS));
  }

  function removeStep(index) {
    onChange(steps.filter((_, i) => i !== index));
  }

  function moveStep(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    const next = [...steps];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange(next);
  }

  return (
    <div className="step-editor" data-testid="step-editor">
      <div className="step-editor-header">
        <div>
          <span className="step-editor-title">Structured Playwright Steps</span>
          <span className="step-editor-count">{steps.length} / {MAX_STEPS}</span>
        </div>
        <div className="step-editor-header-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={addExampleSteps}
            disabled={disabled}
          >
            Quick-add example
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => addStep(steps.length === 0 ? "goto" : "click")}
            disabled={disabled || steps.length >= MAX_STEPS}
          >
            + Add step
          </button>
        </div>
      </div>

      <p className="field-hint">
        Only safe allowlisted actions are permitted: <code>goto</code>, <code>click</code>,{" "}
        <code>fill</code>, <code>expectText</code>, and <code>expectVisible</code>. No custom scripts or external URLs.
      </p>

      {steps.length === 0 ? (
        <div className="step-editor-empty">
          <p>No structured steps yet. Add a step or use AI to draft reproducible steps from your bug description.</p>
          <div className="step-editor-empty-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => addStep("goto")}
              disabled={disabled}
            >
              Add goto step
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={addExampleSteps}
              disabled={disabled}
            >
              Load demo example
            </button>
          </div>
        </div>
      ) : (
        <ol className="step-list">
          {steps.map((step, index) => {
            const gotoInvalid =
              step.action === "goto" &&
              Boolean(step.value) &&
              !isLocalPath(step.value);
            return (
              <li className="step-row" key={`step-${index}`} data-testid={`step-row-${index}`}>
                <div className="step-row-top">
                  <span className="step-index" aria-label={`Step ${index + 1}`}>
                    #{index + 1}
                  </span>
                  <select
                    aria-label={`Step ${index + 1} action`}
                    className="step-action-select"
                    value={step.action}
                    onChange={(event) => changeAction(index, event.target.value)}
                    disabled={disabled}
                  >
                    {stepActions.map((action) => (
                      <option key={action} value={action}>
                        {ACTION_LABELS[action]}
                      </option>
                    ))}
                  </select>
                  <div className="step-row-controls">
                    <button
                      type="button"
                      className="btn-icon"
                      aria-label={`Move step ${index + 1} up`}
                      title="Move up"
                      disabled={disabled || index === 0}
                      onClick={() => moveStep(index, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      aria-label={`Move step ${index + 1} down`}
                      title="Move down"
                      disabled={disabled || index === steps.length - 1}
                      onClick={() => moveStep(index, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="btn-icon btn-icon--danger"
                      aria-label={`Remove step ${index + 1}`}
                      title="Remove step"
                      disabled={disabled}
                      onClick={() => removeStep(index)}
                    >
                      ×
                    </button>
                  </div>
                </div>

                <div className="step-row-fields">
                  {step.action === "goto" && (
                    <label className="step-field">
                      <span>Local path</span>
                      <input
                        type="text"
                        placeholder="/cart"
                        value={step.value ?? ""}
                        aria-invalid={gotoInvalid}
                        onChange={(event) => updateStep(index, { value: event.target.value })}
                        disabled={disabled}
                        maxLength={512}
                      />
                    </label>
                  )}

                  {step.action !== "goto" && (
                    <label className="step-field">
                      <span>Selector</span>
                      <input
                        type="text"
                        placeholder='[data-testid="add-mug"]'
                        value={step.selector ?? ""}
                        onChange={(event) => updateStep(index, { selector: event.target.value })}
                        disabled={disabled}
                        maxLength={200}
                      />
                    </label>
                  )}

                  {step.action === "fill" && (
                    <label className="step-field">
                      <span>Value</span>
                      <input
                        type="text"
                        placeholder="nobody@example.test"
                        value={step.value ?? ""}
                        onChange={(event) => updateStep(index, { value: event.target.value })}
                        disabled={disabled}
                        maxLength={500}
                      />
                    </label>
                  )}

                  {step.action === "expectText" && (
                    <label className="step-field">
                      <span>Expected text</span>
                      <input
                        type="text"
                        placeholder="Invalid email or password"
                        value={step.expected ?? ""}
                        onChange={(event) => updateStep(index, { expected: event.target.value })}
                        disabled={disabled}
                        maxLength={500}
                      />
                    </label>
                  )}

                  <label className="step-field step-field--wide">
                    <span>Description (optional)</span>
                    <input
                      type="text"
                      placeholder="Short human-readable note"
                      value={step.description ?? ""}
                      onChange={(event) => updateStep(index, { description: event.target.value })}
                      disabled={disabled}
                      maxLength={300}
                    />
                  </label>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {warnings.length > 0 && (
        <div className="step-warnings" role="status" aria-live="polite">
          <strong>Validation notices</strong>
          <ul>
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
