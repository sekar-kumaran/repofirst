import { Router } from "express";
import mongoose from "mongoose";
import Bug from "../models/Bug.js";
import { authenticate } from "../middleware/authenticate.js";
import { apiRateLimit } from "../middleware/rateLimit.js";
import { bugSeverities, bugStatuses, validateBugInput } from "../validators/bugValidation.js";
import { normalizeLegacySteps } from "../validators/stepValidation.js";

const router = Router();

router.use(authenticate);
router.use(apiRateLimit);

const ALLOWED_SORTS = {
  updatedAt: "updatedAt",
  createdAt: "createdAt",
  severity: "severity",
  title: "title",
  status: "status",
};

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildOwnerScope(user) {
  if (user.role === "developer") {
    return {};
  }
  return { createdBy: user.id };
}

function buildCountsByStatus(rows = []) {
  const counts = {};
  for (const status of bugStatuses) {
    counts[status] = 0;
  }
  for (const row of rows) {
    if (row?._id && Object.hasOwn(counts, row._id)) {
      counts[row._id] = row.count;
    }
  }
  return counts;
}

function buildCountsBySeverity(rows = []) {
  const counts = {};
  for (const severity of bugSeverities) {
    counts[severity] = 0;
  }
  for (const row of rows) {
    if (row?._id && Object.hasOwn(counts, row._id)) {
      counts[row._id] = row.count;
    }
  }
  return counts;
}

function parseSort(rawSort, rawDir) {
  if (typeof rawSort !== "string" || !rawSort.trim()) {
    return { updatedAt: -1 };
  }
  let field = rawSort.trim();
  let direction = rawDir === "asc" ? 1 : -1;
  if (field.startsWith("-")) {
    field = field.slice(1);
    direction = -1;
  } else if (field.startsWith("+")) {
    field = field.slice(1);
    direction = 1;
  }
  const safeField = ALLOWED_SORTS[field] || "updatedAt";
  return { [safeField]: direction };
}

function normalizeTags(tags) {
  if (!Array.isArray(tags)) return undefined;
  return [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))];
}

// GET /api/bugs/stats — must be registered before /:bugId
router.get("/stats", async (req, res, next) => {
  try {
    const scope = buildOwnerScope(req.user);
    const match = scope.createdBy
      ? { createdBy: new mongoose.Types.ObjectId(scope.createdBy) }
      : {};

    const [statusRows, severityRows, total] = await Promise.all([
      Bug.aggregate([{ $match: match }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
      Bug.aggregate([{ $match: match }, { $group: { _id: "$severity", count: { $sum: 1 } } }]),
      Bug.countDocuments(scope),
    ]);

    return res.json({
      total,
      countsByStatus: buildCountsByStatus(statusRows),
      countsBySeverity: buildCountsBySeverity(severityRows),
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const scope = buildOwnerScope(req.user);
    const filter = { ...scope };

    const { status, severity, q } = req.query;
    if (typeof status === "string" && status.trim()) {
      if (!bugStatuses.includes(status.trim())) {
        return res.status(400).json({ error: "Invalid status filter" });
      }
      filter.status = status.trim();
    }

    if (typeof severity === "string" && severity.trim()) {
      if (!bugSeverities.includes(severity.trim())) {
        return res.status(400).json({ error: "Invalid severity filter" });
      }
      filter.severity = severity.trim();
    }

    if (typeof q === "string" && q.trim()) {
      const pattern = new RegExp(escapeRegex(q.trim().slice(0, 120)), "i");
      filter.$or = [
        { title: pattern },
        { description: pattern },
        { targetPath: pattern },
        { tags: pattern },
      ];
    }

    const parsedPage = Number.parseInt(String(req.query.page ?? "1"), 10);
    const parsedLimit = Number.parseInt(String(req.query.limit ?? "20"), 10);
    const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(100, Math.max(1, parsedLimit))
      : 20;
    const skip = (page - 1) * limit;
    const sort = parseSort(req.query.sort, req.query.sortDir);

    const statusMatch = scope.createdBy
      ? { createdBy: new mongoose.Types.ObjectId(scope.createdBy) }
      : {};

    const [items, total, statusRows] = await Promise.all([
      Bug.find(filter).sort(sort).skip(skip).limit(limit).lean(),
      Bug.countDocuments(filter),
      Bug.aggregate([{ $match: statusMatch }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return res.json({
      items,
      total,
      page,
      limit,
      totalPages,
      countsByStatus: buildCountsByStatus(statusRows),
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const errors = validateBugInput(req.body);
    if (errors.length) {
      return res.status(400).json({ error: "Invalid bug", details: errors });
    }

    const payload = {
      ...req.body,
      createdBy: req.user.id,
      status: "New",
    };

    if (payload.tags !== undefined) {
      payload.tags = normalizeTags(payload.tags);
    }

    if (
      Array.isArray(payload.structuredSteps) &&
      payload.structuredSteps.length > 0 &&
      (!Array.isArray(payload.steps) || payload.steps.length === 0)
    ) {
      payload.steps = normalizeLegacySteps(payload.structuredSteps);
    }

    if (req.user.role !== "developer" && payload.triageNotes !== undefined) {
      delete payload.triageNotes;
    }

    const bug = await Bug.create(payload);
    return res.status(201).json(bug);
  } catch (error) {
    return next(error);
  }
});

router.get("/:bugId", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.bugId)) {
      return res.status(400).json({ error: "Invalid bug id" });
    }
    const filter = { _id: req.params.bugId, ...buildOwnerScope(req.user) };
    const bug = await Bug.findOne(filter).lean();
    if (!bug) return res.status(404).json({ error: "Bug not found" });
    return res.json(bug);
  } catch (error) {
    return next(error);
  }
});

router.patch("/:bugId", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.bugId)) {
      return res.status(400).json({ error: "Invalid bug id" });
    }
    const errors = validateBugInput(req.body, { partial: true });
    if (errors.length) {
      return res.status(400).json({ error: "Invalid bug", details: errors });
    }

    if (req.body.triageNotes !== undefined && req.user.role !== "developer") {
      return res.status(403).json({ error: "Only developers can update triage notes" });
    }

    const updates = { ...req.body };
    if (updates.tags !== undefined) {
      updates.tags = normalizeTags(updates.tags);
    }
    if (
      Array.isArray(updates.structuredSteps) &&
      updates.structuredSteps.length > 0 &&
      updates.steps === undefined
    ) {
      updates.steps = normalizeLegacySteps(updates.structuredSteps);
    }

    const filter = { _id: req.params.bugId, ...buildOwnerScope(req.user) };
    const bug = await Bug.findOneAndUpdate(
      filter,
      { $set: updates },
      { new: true, runValidators: true },
    );
    if (!bug) return res.status(404).json({ error: "Bug not found" });
    return res.json(bug);
  } catch (error) {
    return next(error);
  }
});

router.delete("/:bugId", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.bugId)) {
      return res.status(400).json({ error: "Invalid bug id" });
    }

    if (req.user.role === "developer") {
      const existing = await Bug.findOne({ _id: req.params.bugId }).select("createdBy").lean();
      if (!existing) return res.status(404).json({ error: "Bug not found" });
      if (String(existing.createdBy) !== String(req.user.id)) {
        return res.status(403).json({ error: "Developers cannot delete other users' bugs" });
      }
    }

    const bug = await Bug.findOneAndDelete({ _id: req.params.bugId, createdBy: req.user.id });
    if (!bug) return res.status(404).json({ error: "Bug not found" });
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

export default router;
