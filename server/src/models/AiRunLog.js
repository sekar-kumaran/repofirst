import mongoose from "mongoose";

export const AI_FEATURES = ["generate_steps", "triage", "analyze_run", "suggest_regression"];
export const AI_RUN_STATUSES = ["ok", "fallback", "error", "blocked"];

const THIRTY_DAYS_SECONDS = 60 * 60 * 24 * 30;

const aiRunLogSchema = new mongoose.Schema(
  {
    feature: {
      type: String,
      enum: AI_FEATURES,
      required: true,
      index: true,
    },
    provider: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
    },
    model: {
      type: String,
      default: "",
      trim: true,
      maxlength: 128,
    },
    cacheHit: {
      type: Boolean,
      default: false,
    },
    latencyMs: {
      type: Number,
      default: 0,
      min: 0,
    },
    inputTokens: {
      type: Number,
      default: 0,
      min: 0,
    },
    outputTokens: {
      type: Number,
      default: 0,
      min: 0,
    },
    estimatedCostUsd: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: AI_RUN_STATUSES,
      required: true,
      index: true,
    },
    errorCode: {
      type: String,
      default: "",
      trim: true,
      maxlength: 64,
    },
    promptVersion: {
      type: String,
      default: "v1",
      trim: true,
      maxlength: 32,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    bugId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Bug",
      default: null,
      index: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    versionKey: false,
  },
);

aiRunLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: THIRTY_DAYS_SECONDS });
aiRunLogSchema.index({ feature: 1, createdAt: -1 });
aiRunLogSchema.index({ status: 1, createdAt: -1 });

export default mongoose.models.AiRunLog || mongoose.model("AiRunLog", aiRunLogSchema);
