import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import Bug from "../models/Bug.js";
import { authenticate, requireRole } from "../middleware/authenticate.js";
import { aiRateLimit } from "../middleware/rateLimit.js";
import { getAiConfigStatus } from "../ai/providers.js";
import {
  generateSteps,
  triageBug,
  analyzeRun,
  suggestRegressionSteps,
  getAiMetrics,
} from "../ai/aiService.js";

const router = Router();

const generateStepsBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2500).default(""),
  targetPath: z.string().trim().max(512).default("/"),
  expectedResult: z.string().trim().max(800).default(""),
  steps: z.array(z.string().max(500)).max(20).optional(),
  bugId: z.string().optional(),
});

const triageBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2500).default(""),
  targetPath: z.string().trim().max(512).default("/"),
  expectedResult: z.string().trim().max(800).default(""),
  steps: z.array(z.string().max(500)).max(20).optional(),
  structuredSteps: z.array(z.record(z.unknown())).max(20).optional(),
  excludeBugId: z.string().optional(),
});

const analyzeRunBodySchema = z.object({
  runId: z.string().trim().optional(),
});

function formatZodError(error) {
  return error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; ");
}

function canAccessBug(bug, user) {
  if (!bug || !user) return false;
  if (user.role === "developer") return true;
  return String(bug.createdBy) === String(user.id);
}

router.use(authenticate);

// GET /api/ai/status — active provider, models, fallback mode, safety flags (NO secrets)
router.get("/status", (_req, res) => {
  return res.status(200).json(getAiConfigStatus());
});

// POST /api/ai/generate-steps
router.post("/generate-steps", aiRateLimit, async (req, res, next) => {
  try {
    const parsed = generateStepsBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: formatZodError(parsed.error) });
    }

    const result = await generateSteps(parsed.data, {
      userId: req.user.id,
      bugId: parsed.data.bugId,
    });
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
});

// POST /api/ai/triage
router.post("/triage", aiRateLimit, async (req, res, next) => {
  try {
    const parsed = triageBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: formatZodError(parsed.error) });
    }

    const filter = req.user.role === "developer" ? {} : { createdBy: req.user.id };
    const candidateBugs = await Bug.find(filter)
      .select("_id title description expectedResult status +embedding")
      .sort({ updatedAt: -1 })
      .limit(100)
      .lean();

    const result = await triageBug(parsed.data, candidateBugs, {
      userId: req.user.id,
      bugId: parsed.data.excludeBugId,
    });
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
});

// POST /api/ai/bugs/:bugId/analyze-run
router.post("/bugs/:bugId/analyze-run", aiRateLimit, async (req, res, next) => {
  try {
    const { bugId } = req.params;
    if (!mongoose.isValidObjectId(bugId)) {
      return res.status(400).json({ error: "Invalid bug ID" });
    }

    const parsed = analyzeRunBodySchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: formatZodError(parsed.error) });
    }

    const bug = await Bug.findById(bugId);
    if (!bug) {
      return res.status(404).json({ error: "Bug not found" });
    }
    if (!canAccessBug(bug, req.user)) {
      return res.status(403).json({ error: "You do not have access to this bug" });
    }

    if (!Array.isArray(bug.runs) || bug.runs.length === 0) {
      return res.status(404).json({ error: "No reproduction runs found for this bug" });
    }

    let targetRun;
    if (parsed.data.runId) {
      targetRun = bug.runs.id(parsed.data.runId);
      if (!targetRun) {
        return res.status(404).json({ error: "Run not found for this bug" });
      }
    } else {
      targetRun = bug.runs[bug.runs.length - 1];
    }

    const analysis = await analyzeRun(bug.toObject(), targetRun.toObject(), {
      userId: req.user.id,
      bugId: bug._id,
    });

    targetRun.aiAnalysis = {
      ...analysis,
      analyzedAt: new Date().toISOString(),
    };
    bug.markModified("runs");
    await bug.save();

    return res.status(200).json({
      analysis: targetRun.aiAnalysis,
      runId: String(targetRun._id),
      meta: analysis.meta,
    });
  } catch (error) {
    return next(error);
  }
});

// POST /api/ai/bugs/:bugId/suggest-regression
router.post("/bugs/:bugId/suggest-regression", aiRateLimit, async (req, res, next) => {
  try {
    const { bugId } = req.params;
    if (!mongoose.isValidObjectId(bugId)) {
      return res.status(400).json({ error: "Invalid bug ID" });
    }

    const bug = await Bug.findById(bugId).lean();
    if (!bug) {
      return res.status(404).json({ error: "Bug not found" });
    }
    if (!canAccessBug(bug, req.user)) {
      return res.status(403).json({ error: "You do not have access to this bug" });
    }

    const result = await suggestRegressionSteps(bug, {
      userId: req.user.id,
      bugId: bug._id,
    });
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
});

// GET /api/ai/metrics — developer role only
router.get("/metrics", requireRole("developer"), async (_req, res, next) => {
  try {
    const metrics = await getAiMetrics();
    return res.status(200).json(metrics);
  } catch (error) {
    return next(error);
  }
});

export default router;
