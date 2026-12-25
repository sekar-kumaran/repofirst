import { logger } from "../config/logger.js";

export function notFoundHandler(req, _res, next) {
  const error = new Error(`Route not found: ${req.method} ${req.originalUrl}`);
  error.status = 404;
  next(error);
}

export function errorHandler(error, req, res, _next) {
  // Body-parser malformed JSON
  if (error?.type === "entity.parse.failed" || (error instanceof SyntaxError && error.status === 400)) {
    return res.status(400).json({ error: "Malformed JSON request body" });
  }

  // Body-parser payload too large
  if (error?.type === "entity.too.large" || error?.status === 413) {
    return res.status(413).json({ error: "Request payload is too large" });
  }

  // CORS origin rejection
  if (error?.message === "Not allowed by CORS" || error?.status === 403) {
    return res.status(403).json({ error: error.message || "Forbidden" });
  }

  // Mongoose ValidationError
  if (error?.name === "ValidationError") {
    const details = Object.values(error.errors || {}).map((item) => item.message);
    return res.status(400).json({ error: "Validation failed", details });
  }

  // Mongoose CastError (invalid ObjectId / type cast)
  if (error?.name === "CastError") {
    return res.status(400).json({ error: `Invalid value for ${error.path || "parameter"}` });
  }

  // MongoDB duplicate key
  if (error?.code === 11000) {
    return res.status(409).json({ error: "A record with that unique value already exists" });
  }

  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 600
    ? error.status
    : 500;

  if (status >= 500) {
    logger.error({ err: error, requestId: req?.id, method: req?.method, url: req?.originalUrl }, "Unhandled server error");
    return res.status(500).json({ error: "Internal server error" });
  }

  const payload = { error: error.message || "Request failed" };
  if (Array.isArray(error.details) && error.details.length > 0) {
    payload.details = error.details;
  }
  return res.status(status).json(payload);
}
