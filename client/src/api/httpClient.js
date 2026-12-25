export const TOKEN_STORAGE_KEY = "reprofirstToken";

const apiBaseUrl = (
  import.meta.env.VITE_API_BASE_URL || "/api"
).replace(/\/+$/, "");

let unauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = typeof handler === "function" ? handler : null;
}

export function getStoredToken() {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function clearStoredToken() {
  setStoredToken(null);
}

function buildUrl(path, query) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const fullPath = `${apiBaseUrl}${normalizedPath}`;
  if (!query || typeof query !== "object") return fullPath;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}

function buildError(message, status, data = {}) {
  const error = new Error(message || "Unable to complete your request.");
  error.status = status;
  if (data && typeof data === "object") {
    error.fields = data.fields || {};
    error.details = data.details || [];
    error.code = data.code;
  }
  return error;
}

function handleUnauthorized(status, skipUnauthorizedHandler) {
  if (status === 401 && !skipUnauthorizedHandler && unauthorizedHandler) {
    unauthorizedHandler();
  }
}

export async function httpRequest(path, options = {}) {
  const {
    method = "GET",
    body,
    query,
    headers = {},
    token,
    signal,
    skipUnauthorizedHandler = false,
  } = options;

  const authToken = token !== undefined ? token : getStoredToken();
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const finalHeaders = {
    ...(body !== undefined && !isFormData
      ? { "Content-Type": "application/json" }
      : {}),
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    ...headers,
  };

  let response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers: finalHeaders,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? body
            : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new Error("Unable to reach the server. Please try again.");
  }

  if (response.status === 204) return null;

  const contentType = response.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  const data = isJson
    ? await response.json().catch(() => ({}))
    : await response.json().catch(() => ({}));

  if (!response.ok) {
    handleUnauthorized(response.status, skipUnauthorizedHandler);
    const detailsText = Array.isArray(data?.details) && data.details.length
      ? data.details.join(", ")
      : "";
    const message =
      detailsText ||
      data?.error ||
      data?.message ||
      "Unable to complete your request.";
    throw buildError(message, response.status, data);
  }

  return data;
}

export async function httpRequestBlob(path, options = {}) {
  const {
    method = "GET",
    query,
    headers = {},
    token,
    signal,
    skipUnauthorizedHandler = false,
  } = options;

  const authToken = token !== undefined ? token : getStoredToken();
  let response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...headers,
      },
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new Error("Unable to reach the server. Please try again.");
  }

  if (!response.ok) {
    handleUnauthorized(response.status, skipUnauthorizedHandler);
    const data = await response.json().catch(() => ({}));
    throw buildError(
      data?.error || `Failed to load asset (${response.status}).`,
      response.status,
      data,
    );
  }

  return response.blob();
}

export function getApiBaseUrl() {
  return apiBaseUrl;
}
