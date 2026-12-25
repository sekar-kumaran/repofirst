import mongoose from "mongoose";
import {
  ALLOWED_ACTIONS,
  MAX_STEPS,
  validateStructuredStep
} from "../validators/stepValidation.js";

const BUG_STATUSES = [
  "New",
  "Reproduced",
  "Not reproduced",
  "Needs info",
  "Verified fixed"
];

const BUG_SEVERITIES = ["low", "medium", "high", "critical"];

const RUN_OUTCOMES = [
  "reproduced",
  "not_reproduced",
  "needs_info",
  "verified_fixed",
  "error"
];

const structuredStepSchema = new mongoose.Schema(
  {
    action: { type: String, enum: ALLOWED_ACTIONS, required: true },
    selector: { type: String, trim: true, maxlength: 200 },
    value: { type: String, maxlength: 500 },
    expected: { type: String, maxlength: 500 },
    description: { type: String, trim: true, maxlength: 300 }
  },
  { _id: false }
);

const stepResultSchema = new mongoose.Schema(
  {
    index: { type: Number, required: true },
    action: { type: String, required: true },
    status: { type: String, enum: ["passed", "failed", "skipped"], required: true },
    durationMs: { type: Number, default: 0 },
    error: { type: String, maxlength: 500 }
  },
  { _id: false }
);

const runSchema = new mongoose.Schema(
  {
    outcome: { type: String, enum: RUN_OUTCOMES, required: true },
    statusBefore: { type: String, enum: BUG_STATUSES },
    statusAfter: { type: String, enum: BUG_STATUSES },
    evidence: { type: String, required: true, maxlength: 1000 },
    stepResults: { type: [stepResultSchema], default: [] },
    screenshotFile: { type: String },
    durationMs: { type: Number },
    triggeredBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    ranAt: { type: Date, default: Date.now },
    aiAnalysis: { type: mongoose.Schema.Types.Mixed }
  },
  { _id: true }
);

const aiMetadataSchema = new mongoose.Schema(
  {
    completenessScore: { type: Number },
    suggestedSeverity: { type: String },
    suggestedTags: { type: [String], default: undefined },
    clarifyingQuestions: { type: [String], default: undefined },
    duplicateIds: { type: [String], default: undefined },
    lastTriagedAt: { type: Date },
    provider: { type: String },
    model: { type: String }
  },
  { _id: false }
);

function validateStructuredStepArray(steps) {
  if (!Array.isArray(steps)) return false;
  if (steps.length > MAX_STEPS) return false;
  for (const step of steps) {
    const plain = step && typeof step.toObject === "function" ? step.toObject() : step;
    if (validateStructuredStep(plain).length > 0) return false;
  }
  return true;
}

const bugSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    targetPath: { type: String, required: true, trim: true, maxlength: 512 },
    expectedResult: { type: String, required: true, trim: true, maxlength: 500 },
    status: {
      type: String,
      enum: BUG_STATUSES,
      default: "New",
      required: true
    },
    severity: {
      type: String,
      enum: BUG_SEVERITIES,
      default: "medium",
      required: true
    },
    tags: {
      type: [{ type: String, trim: true, maxlength: 32 }],
      default: [],
      validate: [(tags) => tags.length <= 10, "A maximum of 10 tags is allowed"]
    },
    steps: {
      type: [{ type: String, trim: true, maxlength: 500 }],
      default: [],
      validate: [(steps) => steps.length <= MAX_STEPS, `Provide at most ${MAX_STEPS} steps`]
    },
    structuredSteps: {
      type: [structuredStepSchema],
      default: [],
      validate: [
        validateStructuredStepArray,
        `Provide at most ${MAX_STEPS} valid structured steps using allowed actions`
      ]
    },
    triageNotes: { type: String, default: "", maxlength: 2000 },
    embedding: { type: [Number], select: false, default: undefined },
    aiMetadata: { type: aiMetadataSchema, default: undefined },
    runs: { type: [runSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true }
  },
  { timestamps: true }
);

bugSchema.index({ createdBy: 1, updatedAt: -1 });
bugSchema.index({ status: 1, updatedAt: -1 });
bugSchema.index({ severity: 1, updatedAt: -1 });
bugSchema.index({ title: "text", description: "text" });

export default mongoose.model("Bug", bugSchema);
