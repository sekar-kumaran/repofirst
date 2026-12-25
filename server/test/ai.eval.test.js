import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  analyzeRun,
  analyzeRunOutputSchema,
  generateSteps,
  generateStepsOutputSchema,
  suggestRegressionOutputSchema,
  suggestRegressionSteps,
  triageBug,
  triageBugOutputSchema,
} from "../src/ai/aiService.js";
import { validateStructuredSteps } from "../src/validators/stepValidation.js";

let previousProvider;

before(() => {
  previousProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = "fallback";
});

after(() => {
  if (previousProvider === undefined) delete process.env.AI_PROVIDER;
  else process.env.AI_PROVIDER = previousProvider;
});

const DEMO_BUGS = [
  {
    id: "bug-login",
    title: "Login accepts invalid credentials",
    description:
      "Submitting unknown email nobody@example.test with wrong-password signs the user in instead of rejecting.",
    targetPath: "/",
    expectedResult: "Show invalid credentials error message",
    status: "New",
  },
  {
    id: "bug-cart-qty",
    title: "Add to cart adds two units",
    description:
      'Clicking [data-testid="add-mug"] once increments [data-testid="cart-count"] to 2 instead of 1.',
    targetPath: "/",
    expectedResult: "Cart count is 1 after one click",
    status: "New",
  },
  {
    id: "bug-subtotal",
    title: "Subtotal ignores item quantity",
    description:
      'Two $12 Morning Mugs show subtotal $12.00 in [data-testid="cart-subtotal"] instead of $24.00.',
    targetPath: "/",
    expectedResult: "Subtotal equals $24.00",
    status: "New",
  },
];

test("golden dataset: all 3 demo-app bugs produce schema-valid, safe, executable structured steps", async () => {
  for (const bug of DEMO_BUGS) {
    const result = await generateSteps(bug, { skipCache: true });

    // Schema compliance
    assert.doesNotThrow(() =>
      generateStepsOutputSchema.parse({
        steps: result.steps,
        rationale: result.rationale,
        confidence: result.confidence,
        warnings: result.warnings,
      }),
    );

    assert.equal(result.meta.provider, "heuristic-fallback");
    assert.deepEqual(validateStructuredSteps(result.steps), []);
    assert.equal(result.steps[0].action, "goto");
    assert.equal(result.steps[0].value, "/");

    const lastStep = result.steps[result.steps.length - 1];
    assert.ok(
      lastStep.action === "expectText" || lastStep.action === "expectVisible",
      `expected final assertion for ${bug.id}, got ${lastStep.action}`,
    );
  }
});

test("golden dataset: duplicate detection ranks the matching demo-app bug top-1", async () => {
  const query = {
    title: "Cart subtotal ignores mug quantity",
    description: "Subtotal stays at $12.00 instead of $24.00 for two mugs in cart",
    targetPath: "/",
    expectedResult: "Subtotal should be $24.00",
  };

  const triage = await triageBug(query, DEMO_BUGS);
  assert.doesNotThrow(() =>
    triageBugOutputSchema.parse({
      completenessScore: triage.completenessScore,
      suggestedSeverity: triage.suggestedSeverity,
      suggestedTags: triage.suggestedTags,
      clarifyingQuestions: triage.clarifyingQuestions,
      duplicates: triage.duplicates,
    }),
  );

  assert.ok(triage.duplicates.length >= 1, "expected at least one duplicate match");
  assert.equal(triage.duplicates[0].id, "bug-subtotal");
});

test("golden dataset: completeness scoring clearly differentiates vague vs detailed reports", async () => {
  const vague = await triageBug(
    {
      title: "Bug",
      description: "Broken",
      targetPath: "",
      expectedResult: "",
      steps: [],
    },
    [],
  );

  const detailed = await triageBug(
    {
      title: "Subtotal ignores Morning Mug quantity on Repro Shop",
      description:
        'When clicking [data-testid="add-mug"] once, two mugs are in the cart at $12 each, yet [data-testid="cart-subtotal"] displays $12.00 instead of $24.00.',
      targetPath: "/",
      expectedResult: "Subtotal equals unit price multiplied by quantity ($24.00).",
      steps: [
        "Open /",
        'Click [data-testid="add-mug"] once',
        'Inspect [data-testid="cart-subtotal"]',
      ],
    },
    [],
  );

  assert.ok(
    detailed.completenessScore >= vague.completenessScore + 40,
    `expected detailed (${detailed.completenessScore}) >> vague (${vague.completenessScore})`,
  );
  assert.ok(vague.clarifyingQuestions.length > detailed.clarifyingQuestions.length);
  assert.equal(detailed.suggestedSeverity, "high");
  assert.ok(detailed.suggestedTags.includes("pricing"));
});

test("golden dataset: run analyzer categorizes reproduced, verified_fixed, not_reproduced, and needs_info accurately", async () => {
  const cases = [
    {
      bug: DEMO_BUGS[0],
      run: {
        outcome: "reproduced",
        statusBefore: "New",
        statusAfter: "Reproduced",
        evidence: 'Expected "Invalid credentials" in #login-message, found "Welcome back! You are signed in."',
        stepResults: [
          { index: 0, action: "goto", status: "passed", durationMs: 10 },
          { index: 1, action: "expectText", status: "failed", durationMs: 20, error: "Mismatch" },
        ],
      },
      expectedCategory: "reproduced_defect",
    },
    {
      bug: DEMO_BUGS[1],
      run: {
        outcome: "verified_fixed",
        statusBefore: "Reproduced",
        statusAfter: "Verified fixed",
        evidence: "All steps passed",
        stepResults: [
          { index: 0, action: "goto", status: "passed", durationMs: 10 },
          { index: 1, action: "expectText", status: "passed", durationMs: 10 },
        ],
      },
      expectedCategory: "likely_fixed",
    },
    {
      bug: DEMO_BUGS[1],
      run: {
        outcome: "not_reproduced",
        statusBefore: "New",
        statusAfter: "Not reproduced",
        evidence: "All steps passed",
        stepResults: [
          { index: 0, action: "goto", status: "passed", durationMs: 10 },
          { index: 1, action: "expectText", status: "passed", durationMs: 10 },
        ],
      },
      expectedCategory: "not_reproduced",
    },
    {
      bug: DEMO_BUGS[2],
      run: {
        outcome: "needs_info",
        statusBefore: "New",
        statusAfter: "Needs info",
        evidence: "Earlier step 2 failed: Locator timed out",
        stepResults: [
          { index: 0, action: "goto", status: "passed", durationMs: 10 },
          { index: 1, action: "click", status: "failed", durationMs: 5000, error: "Locator timed out" },
          { index: 2, action: "expectText", status: "skipped", durationMs: 0 },
        ],
      },
      expectedCategory: "selector_or_step_issue",
    },
  ];

  for (const tc of cases) {
    const analysis = await analyzeRun(tc.bug, tc.run);
    assert.doesNotThrow(() =>
      analyzeRunOutputSchema.parse({
        summary: analysis.summary,
        category: analysis.category,
        rootCause: analysis.rootCause,
        likelyArea: analysis.likelyArea,
        suggestedFix: analysis.suggestedFix,
        improvedSteps: analysis.improvedSteps,
        confidence: analysis.confidence,
      }),
    );
    assert.equal(analysis.category, tc.expectedCategory);
    assert.deepEqual(validateStructuredSteps(analysis.improvedSteps), []);
  }
});

test("golden dataset: suggestRegressionSteps produces valid safe regression suite with edge cases", async () => {
  const result = await suggestRegressionSteps(DEMO_BUGS[2], { skipCache: true });
  assert.doesNotThrow(() =>
    suggestRegressionOutputSchema.parse({
      steps: result.steps,
      edgeCases: result.edgeCases,
      rationale: result.rationale,
    }),
  );
  assert.deepEqual(validateStructuredSteps(result.steps), []);
  assert.ok(result.edgeCases.length >= 2);
});
