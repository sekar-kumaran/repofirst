import { httpRequest } from "./httpClient.js";

export function getAiStatus(options = {}) {
  return httpRequest("/ai/status", {
    signal: options.signal,
  });
}

export function generateAiSteps(payload, options = {}) {
  return httpRequest("/ai/generate-steps", {
    method: "POST",
    body: payload,
    signal: options.signal,
  });
}

export function triageBugAi(payload, options = {}) {
  return httpRequest("/ai/triage", {
    method: "POST",
    body: payload,
    signal: options.signal,
  });
}

export function analyzeRunAi(bugId, runId, options = {}) {
  return httpRequest(`/ai/bugs/${encodeURIComponent(bugId)}/analyze-run`, {
    method: "POST",
    body: runId ? { runId } : {},
    signal: options.signal,
  });
}

export function suggestRegressionAi(bugId, options = {}) {
  return httpRequest(
    `/ai/bugs/${encodeURIComponent(bugId)}/suggest-regression`,
    {
      method: "POST",
      body: {},
      signal: options.signal,
    },
  );
}

export function getAiMetrics(options = {}) {
  return httpRequest("/ai/metrics", {
    signal: options.signal,
  });
}
