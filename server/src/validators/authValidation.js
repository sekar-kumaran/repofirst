const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const passwordMinLength = 8;

export function validateCredentials(body, isRegistration) {
  const errors = {};
  const payload = body && typeof body === "object" ? body : {};
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  const inviteCode = typeof payload.inviteCode === "string" ? payload.inviteCode.trim() : "";

  if (!email) {
    errors.email = "Email is required.";
  } else if (email.length > 254 || !emailPattern.test(email)) {
    errors.email = "Enter a valid email address.";
  }
  if (!password) {
    errors.password = "Password is required.";
  } else if (isRegistration && password.length < passwordMinLength) {
    errors.password = `Password must be at least ${passwordMinLength} characters.`;
  } else if (Buffer.byteLength(password, "utf8") > 72) {
    errors.password = "Password must be no more than 72 UTF-8 bytes.";
  }

  if (isRegistration && inviteCode.length > 128) {
    errors.inviteCode = "Invite code is invalid.";
  }

  return { email, password, inviteCode, errors };
}
