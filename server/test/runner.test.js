import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  createOriginGuard,
  isAllowedRequestUrl,
  resolveAllowedUrl,
} from "../src/runner/originGuard.js";
import {
  determineRunStatus,
  executeStepsWithPage,
  runReproduction,
} from "../src/runner/playwrightRunner.js";

const DEMO_URL = "http://127.0.0.1:4173";

function createFakePage({
  texts = {},
  visible = {},
  failSelector = null,
  hangMs = 0,
  currentUrl = `${DEMO_URL}/`,
  onAction = () => {},
} = {}) {
  return {
    url: () => currentUrl,
    async goto(url) {
      onAction({ type: "goto", url });
      if (hangMs) await new Promise((r) => setTimeout(r, hangMs));
    },
    locator(selector) {
      const api = {
        first() {
          return api;
        },
        async click() {
          onAction({ type: "click", selector });
          if (hangMs) await new Promise((r) => setTimeout(r, hangMs));
          if (failSelector === selector) throw new Error(`Element ${selector} not clickable`);
        },
        async fill(value) {
          onAction({ type: "fill", selector, value });
          if (failSelector === selector) throw new Error(`Element ${selector} not editable`);
        },
        async waitFor({ state }) {
          onAction({ type: "waitFor", selector, state });
          if (hangMs) await new Promise((r) => setTimeout(r, hangMs));
          if (failSelector === selector) throw new Error(`Locator ${selector} timed out`);
          if (state === "visible" && visible[selector] === false) {
            throw new Error(`Element ${selector} is not visible`);
          }
        },
        async textContent() {
          onAction({ type: "textContent", selector });
          return texts[selector] ?? "";
        },
      };
      return api;
    },
    async screenshot({ path: filePath }) {
      onAction({ type: "screenshot", filePath });
      await fs.writeFile(filePath, Buffer.from("89504e470d0a1a0a", "hex"));
    },
  };
}

test("originGuard resolves local paths strictly inside DEMO_APP_URL and blocks SSRF", () => {
  assert.equal(resolveAllowedUrl("/", DEMO_URL), `${DEMO_URL}/`);
  assert.equal(resolveAllowedUrl("/cart?item=mug", DEMO_URL), `${DEMO_URL}/cart?item=mug`);

  for (const target of [
    "https://169.254.169.254/latest/meta-data/",
    "http://evil.example/",
    "//evil.example/",
    "/../etc/passwd",
    "file:///etc/passwd",
    "javascript:alert(1)",
  ]) {
    assert.throws(() => resolveAllowedUrl(target, DEMO_URL));
  }

  assert.throws(() => resolveAllowedUrl("/", "ftp://127.0.0.1:4173"));
  assert.throws(() => resolveAllowedUrl("/", ""));
});

test("originGuard allows same-origin and safe raster data URLs, blocks external/active schemes", () => {
  assert.equal(isAllowedRequestUrl(`${DEMO_URL}/styles.css`, DEMO_URL), true);
  assert.equal(isAllowedRequestUrl("data:image/png;base64,iVBORw0KGgo=", DEMO_URL), true);

  for (const blocked of [
    "https://evil.example/exfil",
    "http://127.0.0.1:5000/api/bugs",
    "http://169.254.169.254/latest/meta-data/",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "data:image/svg+xml,<svg onload=alert(1)>",
    "",
  ]) {
    assert.equal(isAllowedRequestUrl(blocked, DEMO_URL), false, `expected ${blocked} to be blocked`);
  }
});

test("createOriginGuard aborts cross-origin routes and continues same-origin routes", async () => {
  const guard = createOriginGuard(DEMO_URL);
  const events = [];

  await guard({
    request: () => ({ url: () => `${DEMO_URL}/app.js` }),
    continue: async () => events.push("continue"),
    abort: async (reason) => events.push(`abort:${reason}`),
  });
  await guard({
    request: () => ({ url: () => "https://attacker.example/steal" }),
    continue: async () => events.push("continue"),
    abort: async (reason) => events.push(`abort:${reason}`),
  });

  assert.deepEqual(events, ["continue", "abort:blockedbyclient"]);
});

test("determineRunStatus enforces all 4 Step 6 status rules", () => {
  const stepsWithExpect = [
    { action: "goto", value: "/" },
    { action: "click", selector: '[data-testid="add-mug"]' },
    { action: "expectText", selector: '[data-testid="cart-count"]', expected: "1" },
  ];

  // Final step is not an expectation -> Needs info
  assert.deepEqual(
    determineRunStatus({ previousStatus: "New", steps: stepsWithExpect.slice(0, 2), failedIndex: -1 }),
    { statusAfter: "Needs info", outcome: "needs_info" },
  );

  // Earlier step failed -> Needs info
  assert.deepEqual(
    determineRunStatus({ previousStatus: "New", steps: stepsWithExpect, failedIndex: 1 }),
    { statusAfter: "Needs info", outcome: "needs_info" },
  );

  // Final expectation failed -> Reproduced
  assert.deepEqual(
    determineRunStatus({ previousStatus: "New", steps: stepsWithExpect, failedIndex: 2 }),
    { statusAfter: "Reproduced", outcome: "reproduced" },
  );

  // Final expectation passed & previousStatus !== Reproduced -> Not reproduced
  assert.deepEqual(
    determineRunStatus({ previousStatus: "New", steps: stepsWithExpect, failedIndex: -1 }),
    { statusAfter: "Not reproduced", outcome: "not_reproduced" },
  );

  // Final expectation passed & previousStatus === Reproduced -> Verified fixed
  assert.deepEqual(
    determineRunStatus({ previousStatus: "Reproduced", steps: stepsWithExpect, failedIndex: -1 }),
    { statusAfter: "Verified fixed", outcome: "verified_fixed" },
  );
});

test("executeStepsWithPage executes steps against fake page and produces Reproduced / Verified fixed / Needs info", async () => {
  const steps = [
    { action: "goto", value: "/" },
    { action: "click", selector: '[data-testid="add-mug"]' },
    { action: "expectText", selector: '[data-testid="cart-count"]', expected: "1" },
  ];

  const reproduced = await executeStepsWithPage(
    createFakePage({ texts: { '[data-testid="cart-count"]': "2" } }),
    steps,
    { demoAppUrl: DEMO_URL, previousStatus: "New", stepTimeoutMs: 500 },
  );
  assert.equal(reproduced.outcome, "reproduced");
  assert.equal(reproduced.statusAfter, "Reproduced");
  assert.equal(reproduced.stepResults[2].status, "failed");

  const verified = await executeStepsWithPage(
    createFakePage({ texts: { '[data-testid="cart-count"]': "1" } }),
    steps,
    { demoAppUrl: DEMO_URL, previousStatus: "Reproduced", stepTimeoutMs: 500 },
  );
  assert.equal(verified.outcome, "verified_fixed");
  assert.equal(verified.statusAfter, "Verified fixed");
  assert.ok(verified.stepResults.every((s) => s.status === "passed"));

  const needsInfo = await executeStepsWithPage(
    createFakePage({ failSelector: '[data-testid="add-mug"]' }),
    steps,
    { demoAppUrl: DEMO_URL, previousStatus: "New", stepTimeoutMs: 500 },
  );
  assert.equal(needsInfo.outcome, "needs_info");
  assert.equal(needsInfo.statusAfter, "Needs info");
  assert.equal(needsInfo.stepResults[1].status, "failed");
  assert.equal(needsInfo.stepResults[2].status, "skipped");
});

test("executeStepsWithPage times out hanging steps and blocks redirects outside origin", async () => {
  const timedOut = await executeStepsWithPage(
    createFakePage({ hangMs: 250 }),
    [
      { action: "goto", value: "/" },
      { action: "expectVisible", selector: "#slow" },
    ],
    { demoAppUrl: DEMO_URL, stepTimeoutMs: 60 },
  );
  assert.equal(timedOut.outcome, "needs_info");
  assert.match(timedOut.stepResults[0].error, /timed out/i);

  const redirected = await executeStepsWithPage(
    createFakePage({ currentUrl: "https://evil.example/redirected" }),
    [
      { action: "goto", value: "/" },
      { action: "expectVisible", selector: "#ok" },
    ],
    { demoAppUrl: DEMO_URL, stepTimeoutMs: 500 },
  );
  assert.equal(redirected.outcome, "needs_info");
  assert.match(redirected.stepResults[0].error, /origin/i);
});

test("runReproduction saves UUID screenshot, closes context/browser, and enforces concurrency limit", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "reprofirst-runner-"));
  let closedContext = 0;
  let closedBrowser = 0;
  let releaseFirst;
  const firstStarted = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  let unblockFirst;
  const holdFirst = new Promise((resolve) => {
    unblockFirst = resolve;
  });

  const bug = {
    status: "New",
    structuredSteps: [
      { action: "goto", value: "/" },
      { action: "expectVisible", selector: "#ok" },
    ],
  };

  try {
    const slowLauncher = async () => ({
      async newContext() {
        return {
          async route() {},
          async newPage() {
            releaseFirst();
            await holdFirst;
            return createFakePage({ visible: { "#ok": true } });
          },
          async close() {
            closedContext += 1;
          },
        };
      },
      async close() {
        closedBrowser += 1;
      },
    });

    const firstRunPromise = runReproduction(bug, {
      demoAppUrl: DEMO_URL,
      screenshotDir: tmpDir,
      maxConcurrentRuns: 1,
      maxQueueSize: 0,
      browserLauncher: slowLauncher,
      triggeredBy: "507f1f77bcf86cd799439011",
    });

    await firstStarted;

    await assert.rejects(
      () =>
        runReproduction(bug, {
          demoAppUrl: DEMO_URL,
          screenshotDir: tmpDir,
          maxConcurrentRuns: 1,
          maxQueueSize: 0,
          browserLauncher: slowLauncher,
        }),
      (err) => err.status === 429 && err.code === "RUNNER_BUSY",
    );

    unblockFirst();
    const result = await firstRunPromise;

    assert.equal(result.outcome, "not_reproduced");
    assert.equal(result.statusAfter, "Not reproduced");
    assert.match(result.screenshotFile, /^run-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/i);
    assert.equal(closedContext, 1);
    assert.equal(closedBrowser, 1);

    const stat = await fs.stat(path.join(tmpDir, result.screenshotFile));
    assert.ok(stat.size > 0);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
