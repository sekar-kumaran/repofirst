import { httpRequest } from "./httpClient.js";

export function submitAuthForm(action, credentials, options = {}) {
  return httpRequest(`/auth/${action}`, {
    method: "POST",
    body: credentials,
    signal: options.signal,
    skipUnauthorizedHandler: true,
  });
}

export async function fetchCurrentUser(token, options = {}) {
  const data = await httpRequest("/auth/me", {
    token,
    signal: options.signal,
    skipUnauthorizedHandler: true,
  });
  return data.user;
}
