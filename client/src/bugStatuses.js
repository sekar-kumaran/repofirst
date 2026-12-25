export const bugStatuses = [
  "New",
  "Reproduced",
  "Not reproduced",
  "Needs info",
  "Verified fixed",
];

export const runnerOnlyStatuses = ["Reproduced", "Verified fixed"];

export const bugSeverities = ["low", "medium", "high", "critical"];

export const stepActions = [
  "goto",
  "click",
  "fill",
  "expectText",
  "expectVisible",
];

export function isLocalPath(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/")) return false;
  if (trimmed.startsWith("//")) return false;
  if (trimmed.includes("\\") || trimmed.includes("..")) return false;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  if (trimmed.length > 512) return false;
  return true;
}

export function isExpectationAction(action) {
  return action === "expectText" || action === "expectVisible";
}

export function formatStepSummary(step) {
  if (!step || typeof step !== "object") return String(step || "");
  if (step.description) return step.description;
  switch (step.action) {
    case "goto":
      return `Open ${step.value || "/"}`;
    case "click":
      return `Click ${step.selector || "element"}`;
    case "fill":
      return `Fill ${step.selector || "field"} with "${step.value ?? ""}"`;
    case "expectText":
      return `Expect ${step.selector || "element"} to contain "${step.expected ?? ""}"`;
    case "expectVisible":
      return `Expect ${step.selector || "element"} to be visible`;
    default:
      return `${step.action || "step"}`;
  }
}
