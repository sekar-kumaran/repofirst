import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import mongoose from "mongoose";
import Bug from "../models/Bug.js";
import { authenticate } from "../middleware/authenticate.js";
import { runnerRateLimit } from "../middleware/rateLimit.js";
import { validateStructuredSteps } from "../validators/stepValidation.js";
import { runReproduction } from "../runner/playwrightRunner.js";

const router = Router();

const SCREENSHOT_FILENAME_PATTERN = /^run-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/i;

function buildBugAccessFilter(bugId, user) {
  if (user.role === "developer") {
    return { _id: bugId };
  }
  return { _id: bugId, createdBy: user.id };
}

function getScreenshotDir() {
  return path.resolve(process.env.SCREENSHOT_DIR || path.join(process.cwd(), "screenshots"));
}

router.post("/:bugId/runs", authenticate, runnerRateLimit, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.bugId)) {
      return res.status(400).json({ error: "Invalid bug id" });
    }

    const filter = buildBugAccessFilter(req.params.bugId, req.user);
    const bug = await Bug.findOne(filter).lean();
    if (!bug) {
      return res.status(404).json({ error: "Bug not found" });
    }

    const stepErrors = validateStructuredSteps(bug.structuredSteps);
    if (stepErrors.length > 0) {
      return res.status(400).json({
        error: "Bug must have valid structured steps before running a reproduction",
        details: stepErrors
      });
    }

    const runResult = await runReproduction(bug, {
      triggeredBy: req.user.id
    });

    const updatedBug = await Bug.findOneAndUpdate(
      filter,
      {
        $push: { runs: runResult },
        $set: { status: runResult.statusAfter }
      },
      { new: true, runValidators: true }
    );

    if (!updatedBug) {
      return res.status(404).json({ error: "Bug not found" });
    }

    const savedRun = updatedBug.runs[updatedBug.runs.length - 1];
    return res.status(201).json({ bug: updatedBug, run: savedRun });
  } catch (error) {
    if (error && error.status === 429) {
      return res.status(429).json({ error: error.message, code: error.code || "RUNNER_BUSY" });
    }
    if (error && error.status === 400) {
      return res.status(400).json({ error: error.message, details: error.details });
    }
    return next(error);
  }
});

router.get("/:bugId/runs", authenticate, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.bugId)) {
      return res.status(400).json({ error: "Invalid bug id" });
    }

    const filter = buildBugAccessFilter(req.params.bugId, req.user);
    const bug = await Bug.findOne(filter).select("runs createdBy").lean();
    if (!bug) {
      return res.status(404).json({ error: "Bug not found" });
    }

    const runs = [...(bug.runs || [])].sort(
      (a, b) => new Date(b.ranAt).getTime() - new Date(a.ranAt).getTime()
    );
    return res.json(runs);
  } catch (error) {
    return next(error);
  }
});

router.get("/:bugId/runs/:runId/screenshot", authenticate, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.bugId) || !mongoose.isValidObjectId(req.params.runId)) {
      return res.status(400).json({ error: "Invalid bug or run id" });
    }

    const filter = buildBugAccessFilter(req.params.bugId, req.user);
    const bug = await Bug.findOne(filter).select("runs createdBy").lean();
    if (!bug) {
      return res.status(404).json({ error: "Bug not found" });
    }

    const run = (bug.runs || []).find((entry) => String(entry._id) === String(req.params.runId));
    if (!run || typeof run.screenshotFile !== "string") {
      return res.status(404).json({ error: "Screenshot not found" });
    }

    const filename = run.screenshotFile;
    if (!SCREENSHOT_FILENAME_PATTERN.test(filename) || path.basename(filename) !== filename) {
      return res.status(400).json({ error: "Invalid screenshot reference" });
    }

    const screenshotDir = getScreenshotDir();
    const resolvedPath = path.resolve(screenshotDir, filename);
    if (!resolvedPath.startsWith(screenshotDir + path.sep)) {
      return res.status(403).json({ error: "Access denied" });
    }

    let stat;
    try {
      stat = await fs.stat(resolvedPath);
    } catch (err) {
      if (err && err.code === "ENOENT") {
        return res.status(404).json({ error: "Screenshot file not found" });
      }
      return next(err);
    }

    if (!stat.isFile()) {
      return res.status(404).json({ error: "Screenshot file not found" });
    }

    res.setHeader("Content-Type", "image/png");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=300");

    const stream = createReadStream(resolvedPath);
    stream.on("error", (err) => {
      if (!res.headersSent) {
        if (err && err.code === "ENOENT") {
          res.status(404).json({ error: "Screenshot file not found" });
        } else {
          next(err);
        }
      } else {
        res.destroy(err);
      }
    });
    stream.pipe(res);
  } catch (error) {
    return next(error);
  }
});

export default router;
