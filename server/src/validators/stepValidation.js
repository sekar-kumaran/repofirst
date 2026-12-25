export const ALLOWED_ACTIONS = Object.freeze([
  "goto",
  "click",
  "fill",
  "expectText",
  "expectVisible"
]);

export const EXPECTATION_ACTIONS = Object.freeze([
  "expectText",
  "expectVisible"
]);

export const MAX_STEPS = 20;
const MAX_LOCAL_PATH_LENGTH = 512;
const MAX_SELECTOR_LENGTH = 200;
const MAX_VALUE_LENGTH = 500;
const MAX_EXPECTED_LENGTH = 500;
const MAX_DESCRIPTION_LENGTH = 300;

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

const ACTION_FIELDS = {
  goto: ["action", "value", "description"],
  click: ["action", "selector", "description"],
  fill: ["action", "selector", "value", "description"],
  expectText: ["action", "selector", "expected", "description"],
  expectVisible: ["action", "selector", "description"]
};

function hasTraversalSegment(pathPart) {
  return pathPart.split("/").includes("..");
}

export function isLocalPath(value) {
  if (typeof value !== "string") return false;
  if (value.length === 0 || value.length > MAX_LOCAL_PATH_LENGTH) return false;
  if (!value.startsWith("/") || value.startsWith("//")) return false;
  if (value.includes("\\")) return false;
  if (CONTROL_CHAR_PATTERN.test(value)) return false;

  const queryOrHashIndex = value.search(/[?#]/);
  const pathPart = queryOrHashIndex === -1 ? value : value.slice(0, queryOrHashIndex);

  if (hasTraversalSegment(pathPart)) return false;
  if (/%2e%2e/i.test(pathPart) || /%5c/i.test(value) || /%00/i.test(value)) return false;

  try {
    const decodedPath = decodeURIComponent(pathPart);
    if (decodedPath.includes("\\") || CONTROL_CHAR_PATTERN.test(decodedPath)) return false;
    if (hasTraversalSegment(decodedPath)) return false;
  } catch {
    // Allow raw paths that aren't valid percent-encoded sequences unless already blocked above.
  }

  return true;
}

function isValidSelector(value) {
  return (
    typeof value === "string" &&
    value.trim().length >= 1 &&
    value.length <= MAX_SELECTOR_LENGTH &&
    !CONTROL_CHAR_PATTERN.test(value)
  );
}

function formatError(index, message) {
  return index === null || index === undefined ? message : `step[${index}]: ${message}`;
}

export function validateStructuredStep(step, index = null) {
  const errors = [];

  if (!step || typeof step !== "object" || Array.isArray(step)) {
    return [formatError(index, "Step must be an object")];
  }

  const raw = typeof step.toObject === "function" ? step.toObject() : step;
  const { action } = raw;

  if (typeof action !== "string" || !ALLOWED_ACTIONS.includes(action)) {
    return [
      formatError(
        index,
        `Action "${String(action)}" is not allowed. Allowed actions: ${ALLOWED_ACTIONS.join(", ")}`
      )
    ];
  }

  const allowedKeys = ACTION_FIELDS[action];
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.includes(key)) {
      errors.push(formatError(index, `Unexpected field "${key}" for action "${action}"`));
    }
  }

  if (raw.description !== undefined) {
    if (
      typeof raw.description !== "string" ||
      raw.description.length > MAX_DESCRIPTION_LENGTH ||
      raw.description.includes("\u0000")
    ) {
      errors.push(
        formatError(index, `description must be a string up to ${MAX_DESCRIPTION_LENGTH} characters`)
      );
    }
  }

  switch (action) {
    case "goto": {
      if (!isLocalPath(raw.value)) {
        errors.push(
          formatError(
            index,
            `goto value must be a local path starting with a single / (max ${MAX_LOCAL_PATH_LENGTH} chars)`
          )
        );
      }
      break;
    }
    case "click": {
      if (!isValidSelector(raw.selector)) {
        errors.push(
          formatError(index, `click selector must be 1-${MAX_SELECTOR_LENGTH} characters without control characters`)
        );
      }
      break;
    }
    case "fill": {
      if (!isValidSelector(raw.selector)) {
        errors.push(
          formatError(index, `fill selector must be 1-${MAX_SELECTOR_LENGTH} characters without control characters`)
        );
      }
      if (
        typeof raw.value !== "string" ||
        raw.value.length > MAX_VALUE_LENGTH ||
        raw.value.includes("\u0000")
      ) {
        errors.push(
          formatError(index, `fill value must be a string up to ${MAX_VALUE_LENGTH} characters`)
        );
      }
      break;
    }
    case "expectText": {
      if (!isValidSelector(raw.selector)) {
        errors.push(
          formatError(index, `expectText selector must be 1-${MAX_SELECTOR_LENGTH} characters without control characters`)
        );
      }
      if (
        typeof raw.expected !== "string" ||
        raw.expected.trim().length < 1 ||
        raw.expected.length > MAX_EXPECTED_LENGTH ||
        raw.expected.includes("\u0000")
      ) {
        errors.push(
          formatError(index, `expectText expected must be 1-${MAX_EXPECTED_LENGTH} characters`)
        );
      }
      break;
    }
    case "expectVisible": {
      if (!isValidSelector(raw.selector)) {
        errors.push(
          formatError(index, `expectVisible selector must be 1-${MAX_SELECTOR_LENGTH} characters without control characters`)
        );
      }
      break;
    }
    default:
      errors.push(formatError(index, `Unsupported action "${action}"`));
  }

  return errors;
}

export function validateStructuredSteps(steps) {
  if (!Array.isArray(steps)) {
    return ["structuredSteps must be an array"];
  }
  if (steps.length < 1 || steps.length > MAX_STEPS) {
    return [`structuredSteps must contain 1 to ${MAX_STEPS} steps`];
  }

  const errors = [];
  for (let i = 0; i < steps.length; i += 1) {
    errors.push(...validateStructuredStep(steps[i], i));
  }
  return errors;
}

function formatStepToText(step) {
  if (typeof step.description === "string" && step.description.trim()) {
    return step.description.trim();
  }
  switch (step.action) {
    case "goto":
      return `Go to ${step.value}`;
    case "click":
      return `Click ${step.selector}`;
    case "fill":
      return `Fill ${step.selector} with "${step.value}"`;
    case "expectText":
      return `Expect ${step.selector} to contain "${step.expected}"`;
    case "expectVisible":
      return `Expect ${step.selector} to be visible`;
    default:
      return "";
  }
}

export function normalizeLegacySteps(steps) {
  if (!Array.isArray(steps)) return [];

  const normalized = [];
  for (const item of steps) {
    if (normalized.length >= MAX_STEPS) break;

    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) {
        normalized.push(trimmed.slice(0, MAX_VALUE_LENGTH));
      }
    } else if (item && typeof item === "object" && !Array.isArray(item)) {
      const text = formatStepToText(item).trim();
      if (text) {
        normalized.push(text.slice(0, MAX_VALUE_LENGTH));
      }
    }
  }
  return normalized;
}
