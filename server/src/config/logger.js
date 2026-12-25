import pino from "pino";
import pinoHttp from "pino-http";
import crypto from "node:crypto";
import { env } from "./env.js";

const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "req.body.password",
  "req.body.inviteCode",
  "req.body.token",
  "res.headers[\"set-cookie\"]",
  "password",
  "passwordHash",
  "authorization",
  "cookie",
  "token",
  "jwtSecret",
  "apiKey",
  "geminiApiKey",
  "openaiApiKey",
];

const isTestEnv =
  env.nodeEnv === "test" || process.env.NODE_ENV === "test" || process.argv.some((a) => a.includes("test"));

export const logger = pino({
  level: isTestEnv ? "silent" : env.logLevel,
  redact: {
    paths: REDACT_PATHS,
    censor: "[REDACTED]",
  },
  base: { service: "reprofirst-api" },
});

export const httpLogger = pinoHttp({
  logger,
  genReqId(req, res) {
    const existing = req.id || req.headers["x-request-id"];
    if (typeof existing === "string" && existing.trim() && existing.length <= 128) {
      res.setHeader("X-Request-Id", existing.trim());
      return existing.trim();
    }
    const generated = crypto.randomUUID();
    res.setHeader("X-Request-Id", generated);
    return generated;
  },
  customLogLevel(_req, res, err) {
    if (res.statusCode >= 500 || err) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  autoLogging: {
    ignore(req) {
      return req.url === "/api/health" || req.url === "/api/metrics";
    },
  },
  serializers: {
    req(req) {
      return {
        id: req.id,
        method: req.method,
        url: req.url,
        remoteAddress: req.remoteAddress,
      };
    },
    res(res) {
      return {
        statusCode: res.statusCode,
      };
    },
  },
});
