import { httpRequest, httpRequestBlob } from "./httpClient.js";

export function getBugs(filters = {}, options = {}) {
  return httpRequest("/bugs", {
    query: filters,
    signal: options.signal,
  });
}

export function getBugStats(options = {}) {
  return httpRequest("/bugs/stats", {
    signal: options.signal,
  });
}

export function createBug(bug, options = {}) {
  return httpRequest("/bugs", {
    method: "POST",
    body: bug,
    signal: options.signal,
  });
}

export function getBug(bugId, options = {}) {
  return httpRequest(`/bugs/${encodeURIComponent(bugId)}`, {
    signal: options.signal,
  });
}

export function updateBug(bugId, updates, options = {}) {
  return httpRequest(`/bugs/${encodeURIComponent(bugId)}`, {
    method: "PATCH",
    body: updates,
    signal: options.signal,
  });
}

export function deleteBug(bugId, options = {}) {
  return httpRequest(`/bugs/${encodeURIComponent(bugId)}`, {
    method: "DELETE",
    signal: options.signal,
  });
}

export function runBug(bugId, options = {}) {
  return httpRequest(`/bugs/${encodeURIComponent(bugId)}/runs`, {
    method: "POST",
    body: {},
    signal: options.signal,
  });
}

export function getBugRuns(bugId, options = {}) {
  return httpRequest(`/bugs/${encodeURIComponent(bugId)}/runs`, {
    signal: options.signal,
  });
}

export async function fetchRunScreenshotBlobUrl(bugId, runId, options = {}) {
  const blob = await httpRequestBlob(
    `/bugs/${encodeURIComponent(bugId)}/runs/${encodeURIComponent(runId)}/screenshot`,
    { signal: options.signal },
  );
  return URL.createObjectURL(blob);
}
