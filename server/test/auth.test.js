import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { authenticate, createToken, requireRole } from "../src/middleware/authenticate.js";
import { authRateLimit } from "../src/middleware/authRateLimit.js";
import { validateCredentials } from "../src/validators/authValidation.js";

process.env.JWT_SECRET = "test-secret-with-more-than-thirty-two-characters";

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test("credential validation reports missing and malformed fields", () => {
  const missing = validateCredentials({}, true);
  assert.equal(missing.errors.email, "Email is required.");
  assert.equal(missing.errors.password, "Password is required.");

  const malformed = validateCredentials({ email: "bad", password: "short" }, true);
  assert.equal(malformed.errors.email, "Enter a valid email address.");
  assert.match(malformed.errors.password, /at least 8 characters/);
});

test("credential validation normalizes email and accepts valid registration input", () => {
  const result = validateCredentials({ email: "  USER@example.com ", password: "long-password" }, true);

  assert.deepEqual(result.errors, {});
  assert.equal(result.email, "user@example.com");
});

test("credential validation rejects passwords longer than bcrypt's UTF-8 byte limit", () => {
  const result = validateCredentials(
    { email: "user@example.com", password: "é".repeat(37) },
    true,
  );

  assert.equal(result.errors.password, "Password must be no more than 72 UTF-8 bytes.");
});

test("bcrypt hashes verify passwords without storing the original password", async () => {
  const hash = await bcrypt.hash("long-password", 4);

  assert.notEqual(hash, "long-password");
  assert.equal(await bcrypt.compare("long-password", hash), true);
  assert.equal(await bcrypt.compare("wrong-password", hash), false);
});

test("auth middleware rejects missing and invalid bearer tokens", () => {
  for (const authorization of [undefined, "Bearer invalid"]) {
    const req = { get: () => authorization };
    const res = responseRecorder();
    let calledNext = false;

    authenticate(req, res, () => { calledNext = true; });

    assert.equal(res.statusCode, 401);
    assert.equal(calledNext, false);
  }
});

test("auth middleware attaches only identity and role from a valid token", () => {
  const token = createToken({ id: "user-1", email: "user@example.com", role: "reporter" });
  const req = { get: () => `Bearer ${token}` };
  const res = responseRecorder();
  let calledNext = false;

  authenticate(req, res, () => { calledNext = true; });

  assert.equal(calledNext, true);
  assert.deepEqual(req.user, { id: "user-1", email: "user@example.com", role: "reporter" });
});

test("auth middleware rejects a token with an unsupported role", () => {
  const token = jwt.sign(
    { email: "user@example.com", role: "admin" },
    process.env.JWT_SECRET,
    { subject: "user-1", algorithm: "HS256" },
  );
  const req = { get: () => `Bearer ${token}` };
  const res = responseRecorder();

  authenticate(req, res, () => assert.fail("invalid role must not authenticate"));

  assert.equal(res.statusCode, 401);
});

test("requireRole allows authorized roles and blocks unauthorized roles with 403", () => {
  const guard = requireRole("developer");

  const allowedRes = responseRecorder();
  let allowedNext = false;
  guard({ user: { id: "u1", role: "developer" } }, allowedRes, () => {
    allowedNext = true;
  });
  assert.equal(allowedNext, true);

  const deniedRes = responseRecorder();
  let deniedNext = false;
  guard({ user: { id: "u2", role: "reporter" } }, deniedRes, () => {
    deniedNext = true;
  });
  assert.equal(deniedNext, false);
  assert.equal(deniedRes.statusCode, 403);
});

test("auth rate limit returns 429 after the allowed attempts", () => {
  const req = { ip: "auth-rate-limit-test" };
  let allowed = 0;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    authRateLimit(req, { set() {}, status() { return this; }, json() {} }, () => { allowed += 1; });
  }
  const res = responseRecorder();
  res.set = () => res;

  authRateLimit(req, res, () => assert.fail("request should be rate limited"));

  assert.equal(allowed, 20);
  assert.equal(res.statusCode, 429);
});
