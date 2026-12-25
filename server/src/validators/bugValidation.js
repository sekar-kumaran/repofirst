import { isLocalPath, validateStructuredSteps } from "./stepValidation.js";

export const bugStatuses = [
  "New",
  "Reproduced",
  "Not reproduced",
  "Needs info",
  "Verified fixed",
];

export const runnerOnlyStatuses = ["Reproduced", "Verified fixed"];

export const bugSeverities = ["low", "medium", "high", "critical"];

const fields = [
  "title",
  "description",
  "targetPath",
  "expectedResult",
  "status",
  "severity",
  "tags",
  "steps",
  "structuredSteps",
  "triageNotes",
];

export function validateBugInput(
  input,
  { partial = false, allowReproduced = false, allowRunnerStatuses = false } = {},
) {
  const errors = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return ["A JSON object is required"];
  }

  for (const key of Object.keys(input)) {
    if (!fields.includes(key)) errors.push(`Unexpected field: ${key}`);
  }
  if (partial && Object.keys(input).length === 0) {
    errors.push("At least one field is required");
  }
  if (!partial) {
    for (const key of ["title", "description", "targetPath", "expectedResult"]) {
      if (!(key in input)) errors.push(`${key} is required`);
    }
    const hasSteps = Array.isArray(input.steps) && input.steps.length > 0;
    const hasStructuredSteps = Array.isArray(input.structuredSteps) && input.structuredSteps.length > 0;
    if (!hasSteps && !hasStructuredSteps) {
      errors.push("steps or structuredSteps is required");
    }
  }

  const textRules = [
    ["title", 3, 120],
    ["description", 1, 2000],
    ["expectedResult", 1, 500],
  ];
  for (const [field, min, max] of textRules) {
    if (input[field] === undefined && partial) continue;
    const value = input[field];
    if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) {
      errors.push(`${field} must be ${min}-${max} characters`);
    }
  }

  if (input.targetPath !== undefined && !isLocalPath(input.targetPath)) {
    errors.push("targetPath must be a local path beginning with /");
  }

  const canSetRunnerStatus = allowReproduced || allowRunnerStatuses;
  if (input.status !== undefined) {
    if (!bugStatuses.includes(input.status)) {
      errors.push("status is invalid");
    } else if (!partial && input.status !== "New") {
      if (!canSetRunnerStatus && runnerOnlyStatuses.includes(input.status)) {
        errors.push(`${input.status} can only be set by a browser run`);
      } else {
        errors.push("New bugs must start with status New");
      }
    } else if (!canSetRunnerStatus && runnerOnlyStatuses.includes(input.status)) {
      errors.push(`${input.status} can only be set by a browser run`);
    }
  }

  if (input.severity !== undefined && !bugSeverities.includes(input.severity)) {
    errors.push(`severity must be one of: ${bugSeverities.join(", ")}`);
  }

  if (input.tags !== undefined) {
    if (!Array.isArray(input.tags) || input.tags.length > 10) {
      errors.push("tags must be an array of up to 10 strings");
    } else if (
      input.tags.some(
        (tag) => typeof tag !== "string" || tag.trim().length < 1 || tag.trim().length > 32,
      )
    ) {
      errors.push("each tag must be 1 to 32 characters");
    }
  }

  if (input.triageNotes !== undefined) {
    if (typeof input.triageNotes !== "string" || input.triageNotes.length > 2000) {
      errors.push("triageNotes must be a string up to 2000 characters");
    }
  }

  if (input.steps !== undefined) {
    const allowEmptyWhenStructuredPresent =
      !partial && Array.isArray(input.structuredSteps) && input.structuredSteps.length > 0;
    if (!Array.isArray(input.steps) || input.steps.length > 20) {
      errors.push("steps must contain 1 to 20 steps");
    } else if (input.steps.length === 0 && !allowEmptyWhenStructuredPresent) {
      errors.push("steps must contain 1 to 20 steps");
    } else if (
      input.steps.some(
        (step) => typeof step !== "string" || !step.trim() || step.trim().length > 500,
      )
    ) {
      errors.push("each step must be 1 to 500 characters");
    }
  }

  if (input.structuredSteps !== undefined) {
    const allowEmptyWhenLegacyPresent =
      !partial && Array.isArray(input.steps) && input.steps.length > 0;
    if (
      Array.isArray(input.structuredSteps) &&
      input.structuredSteps.length === 0 &&
      (partial || allowEmptyWhenLegacyPresent)
    ) {
      // Allowed to clear/omit structuredSteps on PATCH or when legacy steps are provided
    } else {
      const stepErrors = validateStructuredSteps(input.structuredSteps);
      errors.push(...stepErrors);
    }
  }

  return errors;
}
