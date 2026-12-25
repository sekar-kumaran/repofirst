import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  EXPECTATION_ACTIONS,
  validateStructuredSteps
} from "../validators/stepValidation.js";
import {
  createOriginGuard,
  isAllowedRequestUrl,
  resolveAllowedUrl
} from "./originGuard.js";

const DEFAULT_STEP_TIMEOUT_MS = 5000;
const DEFAULT_RUN_TIMEOUT_MS = 25000;
const DEFAULT_MAX_CONCURRENT_RUNS = 2;
const DEFAULT_DEMO_APP_URL = "http://127.0.0.1:4173";

let activeRuns = 0;
const waitQueue = [];

let metricsRecorderPromise = null;
async function safeRecordRunnerMetric(payload) {
  try {
    if (!metricsRecorderPromise) {
      metricsRecorderPromise = import("../middleware/metrics.js")
        .then((mod) => (typeof mod.recordRunnerMetric === "function" ? mod.recordRunnerMetric : null))
        .catch(() => null);
    }
    const recorder = await metricsRecorderPromise;
    if (recorder) {
      recorder(payload);
    }
  } catch {
    // Metrics recording must never break reproduction execution.
  }
}

function getEnvNumber(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function sanitizeErrorMessage(error) {
  const message = error instanceof Error ? error.message : String(error ?? "Unknown step error");
  return message.replace(/[\r\n]+/g, " ").trim().slice(0, 500);
}

function withTimeout(promise, timeoutMs, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${timeoutMs}ms`);
      err.code = "STEP_TIMEOUT";
      reject(err);
    }, timeoutMs);
  });

  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    timeoutPromise
  ]);
}

function createBusyError() {
  const error = new Error("Reproduction runner is busy. Please try again shortly.");
  error.status = 429;
  error.code = "RUNNER_BUSY";
  return error;
}

async function acquireSlot(maxConcurrentRuns, maxQueueSize) {
  if (activeRuns < maxConcurrentRuns) {
    activeRuns += 1;
    return;
  }
  if (waitQueue.length >= maxQueueSize) {
    throw createBusyError();
  }
  await new Promise((resolve) => {
    waitQueue.push(resolve);
  });
}

function releaseSlot() {
  if (waitQueue.length > 0) {
    const next = waitQueue.shift();
    next();
    return;
  }
  activeRuns = Math.max(0, activeRuns - 1);
}

function getLocator(page, selector) {
  const locator = page.locator(selector);
  if (locator && typeof locator.first === "function") {
    return locator.first();
  }
  return locator;
}

async function sleep(ms) {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function executeSingleStep(page, step, { demoAppUrl, stepTimeoutMs }) {
  switch (step.action) {
    case "goto": {
      const allowedUrl = resolveAllowedUrl(step.value, demoAppUrl);
      await page.goto(allowedUrl, { waitUntil: "domcontentloaded", timeout: stepTimeoutMs });
      if (typeof page.url === "function") {
        const finalUrl = page.url();
        if (finalUrl && !isAllowedRequestUrl(finalUrl, demoAppUrl)) {
          const error = new Error("Blocked redirect outside allowed DEMO_APP_URL origin");
          error.code = "ORIGIN_VIOLATION";
          throw error;
        }
      }
      return;
    }

    case "click": {
      const loc = getLocator(page, step.selector);
      await loc.click({ timeout: stepTimeoutMs });
      return;
    }

    case "fill": {
      const loc = getLocator(page, step.selector);
      await loc.fill(step.value, { timeout: stepTimeoutMs });
      return;
    }

    case "expectText": {
      const loc = getLocator(page, step.selector);
      if (typeof loc.waitFor === "function") {
        await loc.waitFor({ state: "attached", timeout: stepTimeoutMs });
      }
      const deadline = Date.now() + Math.min(stepTimeoutMs, 400);
      let lastText = "";
      while (true) {
        const rawText = typeof loc.textContent === "function"
          ? await loc.textContent({ timeout: stepTimeoutMs })
          : typeof loc.innerText === "function"
            ? await loc.innerText({ timeout: stepTimeoutMs })
            : "";
        lastText = rawText ?? "";
        if (lastText.includes(step.expected)) {
          return;
        }
        if (Date.now() >= deadline) {
          break;
        }
        await sleep(50);
      }
      throw new Error(
        `Expected "${step.expected}" in ${step.selector}, but found "${lastText.trim().slice(0, 200)}"`
      );
    }

    case "expectVisible": {
      const loc = getLocator(page, step.selector);
      if (typeof loc.waitFor === "function") {
        await loc.waitFor({ state: "visible", timeout: stepTimeoutMs });
        return;
      }
      if (typeof loc.isVisible === "function") {
        const visible = await loc.isVisible();
        if (!visible) {
          throw new Error(`Expected element ${step.selector} to be visible`);
        }
        return;
      }
      throw new Error("Page locator does not support visibility checks");
    }

    default: {
      throw new Error(`Disallowed step action: ${String(step.action)}`);
    }
  }
}

export function determineRunStatus({ previousStatus = "New", steps = [], stepResults = [], failedIndex } = {}) {
  if (!Array.isArray(steps) || steps.length === 0) {
    return { statusAfter: "Needs info", outcome: "needs_info" };
  }

  const finalIndex = steps.length - 1;
  const finalStep = steps[finalIndex];
  const finalIsExpectation = Boolean(finalStep && EXPECTATION_ACTIONS.includes(finalStep.action));

  if (!finalIsExpectation) {
    return { statusAfter: "Needs info", outcome: "needs_info" };
  }

  let resolvedFailedIndex = -1;
  if (typeof failedIndex === "number" && failedIndex >= 0) {
    resolvedFailedIndex = failedIndex;
  } else if (Array.isArray(stepResults)) {
    resolvedFailedIndex = stepResults.findIndex((r) => r && r.status === "failed");
  }

  if (resolvedFailedIndex >= 0 && resolvedFailedIndex < finalIndex) {
    return { statusAfter: "Needs info", outcome: "needs_info" };
  }

  if (resolvedFailedIndex === finalIndex) {
    return { statusAfter: "Reproduced", outcome: "reproduced" };
  }

  if (previousStatus === "Reproduced") {
    return { statusAfter: "Verified fixed", outcome: "verified_fixed" };
  }

  return { statusAfter: "Not reproduced", outcome: "not_reproduced" };
}

function buildEvidence({ outcome, steps, stepResults, failedIndex }) {
  if (steps.length === 0) {
    return "No structured steps were provided.";
  }

  const finalStep = steps[steps.length - 1];
  const finalIsExpectation = Boolean(finalStep && EXPECTATION_ACTIONS.includes(finalStep.action));

  if (!finalIsExpectation) {
    return `Final step (${finalStep?.action ?? "unknown"}) is not an expectation (expectText or expectVisible). Mark as Needs info.`;
  }

  if (outcome === "needs_info" && failedIndex >= 0) {
    const failedResult = stepResults[failedIndex];
    return `Earlier step ${failedIndex + 1} (${failedResult?.action ?? "unknown"}) failed before the final expectation: ${failedResult?.error ?? "unknown error"}`.slice(0, 1000);
  }

  if (outcome === "reproduced" && failedIndex >= 0) {
    const failedResult = stepResults[failedIndex];
    return `Bug reproduced at final expectation step ${failedIndex + 1} (${failedResult?.action ?? "unknown"}): ${failedResult?.error ?? "assertion failed"}`.slice(0, 1000);
  }

  if (outcome === "verified_fixed") {
    return `All ${steps.length} steps including final expectation (${finalStep.action}) passed on a previously reproduced bug. Verified fixed.`.slice(0, 1000);
  }

  return `All ${steps.length} steps including final expectation (${finalStep.action}) passed. Bug was not reproduced.`.slice(0, 1000);
}

export async function executeStepsWithPage(page, steps, options = {}) {
  const validationErrors = validateStructuredSteps(steps);
  if (validationErrors.length > 0) {
    const error = new Error(`Invalid structured steps: ${validationErrors.join("; ")}`);
    error.status = 400;
    error.details = validationErrors;
    throw error;
  }

  const demoAppUrl = options.demoAppUrl || process.env.DEMO_APP_URL || DEFAULT_DEMO_APP_URL;
  const stepTimeoutMs = options.stepTimeoutMs ?? getEnvNumber("RUNNER_STEP_TIMEOUT_MS", DEFAULT_STEP_TIMEOUT_MS);
  const runTimeoutMs = options.runTimeoutMs ?? getEnvNumber("RUNNER_RUN_TIMEOUT_MS", DEFAULT_RUN_TIMEOUT_MS);
  const previousStatus = options.previousStatus || "New";

  const startedAt = Date.now();
  const runDeadline = startedAt + runTimeoutMs;
  const stepResults = [];
  let failedIndex = -1;

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];

    if (failedIndex >= 0) {
      stepResults.push({
        index: i,
        action: step.action,
        status: "skipped",
        durationMs: 0
      });
      continue;
    }

    const remainingRunMs = runDeadline - Date.now();
    if (remainingRunMs <= 0) {
      failedIndex = i;
      stepResults.push({
        index: i,
        action: step.action,
        status: "failed",
        durationMs: 0,
        error: `Run timeout exceeded (${runTimeoutMs}ms)`
      });
      continue;
    }

    const effectiveTimeoutMs = Math.max(1, Math.min(stepTimeoutMs, remainingRunMs));
    const stepStartedAt = Date.now();
    try {
      await withTimeout(
        executeSingleStep(page, step, { demoAppUrl, stepTimeoutMs: effectiveTimeoutMs }),
        effectiveTimeoutMs,
        `Step ${i + 1} (${step.action})`
      );
      stepResults.push({
        index: i,
        action: step.action,
        status: "passed",
        durationMs: Date.now() - stepStartedAt
      });
    } catch (error) {
      failedIndex = i;
      stepResults.push({
        index: i,
        action: step.action,
        status: "failed",
        durationMs: Date.now() - stepStartedAt,
        error: sanitizeErrorMessage(error)
      });
    }
  }

  const durationMs = Date.now() - startedAt;
  const { statusAfter, outcome } = determineRunStatus({
    previousStatus,
    steps,
    stepResults,
    failedIndex
  });

  const evidence = buildEvidence({ outcome, steps, stepResults, failedIndex });

  return {
    outcome,
    statusBefore: previousStatus,
    statusAfter,
    evidence,
    stepResults,
    failedIndex,
    durationMs
  };
}

async function resolveBrowserLauncher(options) {
  if (typeof options.browserLauncher === "function" || (options.browserLauncher && typeof options.browserLauncher.launch === "function")) {
    return options.browserLauncher;
  }
  const playwright = await import("playwright");
  return playwright.chromium;
}

async function captureScreenshot(page, screenshotDir, timeoutMs) {
  if (!page || typeof page.screenshot !== "function") {
    return undefined;
  }
  try {
    const resolvedDir = path.resolve(screenshotDir);
    await fs.mkdir(resolvedDir, { recursive: true });
    const filename = `run-${crypto.randomUUID()}.png`;
    const filePath = path.resolve(resolvedDir, filename);
    if (!filePath.startsWith(resolvedDir + path.sep)) {
      return undefined;
    }
    await page.screenshot({
      path: filePath,
      fullPage: true,
      timeout: Math.min(timeoutMs, 5000)
    });
    return filename;
  } catch {
    return undefined;
  }
}

export async function runReproduction(bug, options = {}) {
  const steps = bug?.structuredSteps;
  const validationErrors = validateStructuredSteps(steps);
  if (validationErrors.length > 0) {
    const error = new Error(`Invalid structured steps: ${validationErrors.join("; ")}`);
    error.status = 400;
    error.details = validationErrors;
    throw error;
  }

  const demoAppUrl = options.demoAppUrl || process.env.DEMO_APP_URL || DEFAULT_DEMO_APP_URL;
  const stepTimeoutMs = options.stepTimeoutMs ?? getEnvNumber("RUNNER_STEP_TIMEOUT_MS", DEFAULT_STEP_TIMEOUT_MS);
  const runTimeoutMs = options.runTimeoutMs ?? getEnvNumber("RUNNER_RUN_TIMEOUT_MS", DEFAULT_RUN_TIMEOUT_MS);
  const maxConcurrentRuns = options.maxConcurrentRuns ?? getEnvNumber("MAX_CONCURRENT_RUNS", DEFAULT_MAX_CONCURRENT_RUNS);
  const maxQueueSize = options.maxQueueSize ?? 0;
  const screenshotDir = options.screenshotDir || process.env.SCREENSHOT_DIR || path.join(process.cwd(), "screenshots");
  const previousStatus = bug?.status || "New";

  // Pre-validate origin URL configuration before launching a browser.
  const originGuard = createOriginGuard(demoAppUrl);

  await acquireSlot(maxConcurrentRuns, maxQueueSize);
  const startedAt = Date.now();
  let browser = null;
  let context = null;
  let page = null;

  try {
    const launcher = await resolveBrowserLauncher(options);
    browser = typeof launcher === "function"
      ? await launcher({ headless: true })
      : await launcher.launch({ headless: true });

    context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      acceptDownloads: false
    });

    if (typeof context.route === "function") {
      await context.route("**/*", originGuard);
    }

    page = await context.newPage();

    if (typeof page.route === "function" && typeof context.route !== "function") {
      await page.route("**/*", originGuard);
    }

    const execution = await executeStepsWithPage(page, steps, {
      demoAppUrl,
      stepTimeoutMs,
      runTimeoutMs,
      previousStatus
    });

    const screenshotFile = options.skipScreenshot
      ? undefined
      : await captureScreenshot(page, screenshotDir, stepTimeoutMs);

    const result = {
      outcome: execution.outcome,
      statusBefore: execution.statusBefore,
      statusAfter: execution.statusAfter,
      evidence: execution.evidence,
      stepResults: execution.stepResults,
      screenshotFile,
      durationMs: Date.now() - startedAt,
      triggeredBy: options.triggeredBy,
      ranAt: new Date()
    };

    await safeRecordRunnerMetric({ outcome: result.outcome, durationMs: result.durationMs });
    return result;
  } catch (error) {
    await safeRecordRunnerMetric({ outcome: "error", durationMs: Date.now() - startedAt });
    throw error;
  } finally {
    if (context && typeof context.close === "function") {
      try {
        await context.close();
      } catch {
        // Ignore close errors during cleanup.
      }
    }
    if (browser && typeof browser.close === "function") {
      try {
        await browser.close();
      } catch {
        // Ignore close errors during cleanup.
      }
    }
    releaseSlot();
  }
}
