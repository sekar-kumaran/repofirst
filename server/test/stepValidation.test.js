import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALLOWED_ACTIONS,
  EXPECTATION_ACTIONS,
  MAX_STEPS,
  isLocalPath,
  normalizeLegacySteps,
  validateStructuredStep,
  validateStructuredSteps,
} from "../src/validators/stepValidation.js";

test("exports the strict allowlist of 5 actions and max 20 steps", () => {
  assert.deepEqual([...ALLOWED_ACTIONS], [
    "goto",
    "click",
    "fill",
    "expectText",
    "expectVisible",
  ]);
  assert.deepEqual([...EXPECTATION_ACTIONS], ["expectText", "expectVisible"]);
  assert.equal(MAX_STEPS, 20);
});

test("accepts valid structured steps for all 5 allowed actions", () => {
  const steps = [
    { action: "goto", value: "/", description: "Open shop home" },
    { action: "fill", selector: '[data-testid="login-email"]', value: "nobody@example.test" },
    { action: "click", selector: '[data-testid="login-submit"]', description: "Submit login" },
    { action: "expectVisible", selector: "#login-message" },
    { action: "expectText", selector: "#login-message", expected: "Invalid credentials" },
  ];

  assert.deepEqual(validateStructuredSteps(steps), []);
  for (let i = 0; i < steps.length; i += 1) {
    assert.deepEqual(validateStructuredStep(steps[i], i), []);
  }
});

test("isLocalPath accepts safe local paths and blocks external URLs, traversal, and control chars", () => {
  assert.equal(isLocalPath("/"), true);
  assert.equal(isLocalPath("/products/mug?ref=1#top"), true);
  assert.equal(isLocalPath("/items/a-b_c.html"), true);

  const badPaths = [
    "",
    "relative/path",
    "https://evil.example/phish",
    "http://127.0.0.1:4173/",
    "//evil.example/path",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "/../secret",
    "/a/../b",
    "/a/..",
    "/%2e%2e/secret",
    "/%2E%2E/secret",
    "/a\\b",
    "/a%5cb",
    "/path\u0000ignored",
    "/path%00ignored",
    "/path\nheader",
    `/${"a".repeat(512)}`,
    null,
    123,
  ];

  for (const bad of badPaths) {
    assert.equal(isLocalPath(bad), false, `expected ${JSON.stringify(bad)} to be rejected`);
  }
});

test("rejects disallowed actions including eval, evaluate, script, execute, and custom JS", () => {
  for (const action of ["eval", "evaluate", "script", "execute", "shell", "waitForFunction", "route", ""]) {
    const errors = validateStructuredStep({ action, value: "1+1" }, 0);
    assert.ok(errors.length > 0, `action "${action}" must be rejected`);
    assert.match(errors[0], /not allowed/i);
  }
});

test("rejects goto with external URLs or traversal paths", () => {
  for (const value of ["https://example.com", "//example.com", "/../etc/passwd", "/%2e%2e/admin", "javascript:void(0)"]) {
    const errors = validateStructuredStep({ action: "goto", value }, 0);
    assert.ok(errors.length > 0, `goto "${value}" must be rejected`);
  }
});

test("rejects unexpected extra fields on every action", () => {
  const cases = [
    { action: "goto", value: "/", script: "alert(1)" },
    { action: "click", selector: "#btn", extra: true },
    { action: "fill", selector: "#in", value: "hi", expected: "nope" },
    { action: "expectText", selector: "#msg", expected: "ok", value: "bad" },
    { action: "expectVisible", selector: "#el", expected: "ok" },
  ];

  for (const step of cases) {
    const errors = validateStructuredStep(step, 0);
    assert.ok(errors.some((e) => /Unexpected field/i.test(e)), `expected unexpected field error for ${JSON.stringify(step)}`);
  }
});

test("rejects empty arrays, non-arrays, non-object steps, and more than 20 steps", () => {
  assert.ok(validateStructuredSteps(null).length > 0);
  assert.ok(validateStructuredSteps([]).length > 0);
  assert.ok(validateStructuredStep("click #btn", 0).length > 0);
  assert.ok(validateStructuredStep(["click"], 0).length > 0);

  const twentySteps = Array.from({ length: 20 }, () => ({ action: "expectVisible", selector: "#ok" }));
  assert.deepEqual(validateStructuredSteps(twentySteps), []);

  const twentyOneSteps = [...twentySteps, { action: "expectVisible", selector: "#ok" }];
  const errors = validateStructuredSteps(twentyOneSteps);
  assert.ok(errors.length > 0);
  assert.match(errors[0], /1 to 20/);
});

test("rejects missing or oversized selectors, values, expected text, and descriptions", () => {
  assert.ok(validateStructuredStep({ action: "click", selector: "   " }, 0).length > 0);
  assert.ok(validateStructuredStep({ action: "click", selector: "a".repeat(201) }, 0).length > 0);
  assert.ok(validateStructuredStep({ action: "click", selector: "#a\u0000b" }, 0).length > 0);
  assert.ok(validateStructuredStep({ action: "fill", selector: "#a", value: "x".repeat(501) }, 0).length > 0);
  assert.ok(validateStructuredStep({ action: "expectText", selector: "#a", expected: "" }, 0).length > 0);
  assert.ok(validateStructuredStep({ action: "expectText", selector: "#a", expected: "x".repeat(501) }, 0).length > 0);
  assert.ok(validateStructuredStep({ action: "expectVisible", selector: "#a", description: "d".repeat(301) }, 0).length > 0);
  // Empty string fill value IS allowed (e.g. clearing an input).
  assert.deepEqual(validateStructuredStep({ action: "fill", selector: "#a", value: "" }, 0), []);
});

test("normalizeLegacySteps converts string and structured steps into clean text list capped at 20", () => {
  const input = [
    "  Open page  ",
    "",
    { action: "goto", value: "/" },
    { action: "click", selector: "#btn", description: "Click submit" },
    { action: "fill", selector: "#email", value: "a@b.com" },
    { action: "expectText", selector: "#msg", expected: "Hello" },
    { action: "expectVisible", selector: "#done" },
    ...Array.from({ length: 20 }, (_, i) => `Step ${i}`),
  ];

  const normalized = normalizeLegacySteps(input);
  assert.equal(normalized.length, 20);
  assert.equal(normalized[0], "Open page");
  assert.equal(normalized[1], "Go to /");
  assert.equal(normalized[2], "Click submit");
  assert.equal(normalized[3], 'Fill #email with "a@b.com"');
  assert.equal(normalized[4], 'Expect #msg to contain "Hello"');
  assert.equal(normalized[5], "Expect #done to be visible");
  assert.deepEqual(normalizeLegacySteps("not-array"), []);
});
