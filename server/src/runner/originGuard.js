import { isLocalPath } from "../validators/stepValidation.js";

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
const SAFE_DATA_IMAGE_PATTERN = /^image\/(png|jpeg|jpg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)(;|,)/i;

function parseAllowedOrigin(demoAppUrl) {
  if (typeof demoAppUrl !== "string" || !demoAppUrl.trim()) {
    throw new Error("DEMO_APP_URL must be configured as an http or https URL");
  }

  let parsed;
  try {
    parsed = new URL(demoAppUrl.trim());
  } catch {
    throw new Error(`Invalid DEMO_APP_URL: ${demoAppUrl}`);
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`DEMO_APP_URL must use http or https protocol, got ${parsed.protocol}`);
  }

  return parsed.origin;
}

export function resolveAllowedUrl(targetPath, demoAppUrl) {
  const allowedOrigin = parseAllowedOrigin(demoAppUrl);

  if (!isLocalPath(targetPath)) {
    const error = new Error("Navigation target must be a safe local path beginning with /");
    error.status = 400;
    error.code = "DISALLOWED_PATH";
    throw error;
  }

  let resolved;
  try {
    resolved = new URL(targetPath, allowedOrigin);
  } catch {
    const error = new Error("Navigation target could not be resolved");
    error.status = 400;
    error.code = "DISALLOWED_PATH";
    throw error;
  }

  if (!ALLOWED_PROTOCOLS.has(resolved.protocol) || resolved.origin !== allowedOrigin) {
    const error = new Error("Navigation target escapes the allowed DEMO_APP_URL origin");
    error.status = 400;
    error.code = "ORIGIN_VIOLATION";
    throw error;
  }

  return resolved.href;
}

export function isAllowedRequestUrl(requestUrl, demoAppUrl) {
  let allowedOrigin;
  try {
    allowedOrigin = parseAllowedOrigin(demoAppUrl);
  } catch {
    return false;
  }

  if (typeof requestUrl !== "string" || !requestUrl.trim()) {
    return false;
  }

  let parsed;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return false;
  }

  if (parsed.protocol === "data:") {
    return SAFE_DATA_IMAGE_PATTERN.test(parsed.pathname);
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return false;
  }

  return parsed.origin === allowedOrigin;
}

export function createOriginGuard(demoAppUrl) {
  const allowedOrigin = parseAllowedOrigin(demoAppUrl);

  const handleRoute = async (route) => {
    const requestUrl = route.request().url();
    if (isAllowedRequestUrl(requestUrl, allowedOrigin)) {
      await route.continue();
      return;
    }
    await route.abort("blockedbyclient");
  };

  handleRoute.origin = allowedOrigin;
  handleRoute.demoAppUrl = allowedOrigin;
  handleRoute.isAllowed = (url) => isAllowedRequestUrl(url, allowedOrigin);
  handleRoute.resolveUrl = (targetPath) => resolveAllowedUrl(targetPath, allowedOrigin);
  handleRoute.handleRoute = handleRoute;

  return handleRoute;
}
