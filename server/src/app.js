import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import { isDatabaseReady } from "./config/db.js";
import { httpLogger } from "./config/logger.js";
import { metricsHandler, metricsMiddleware } from "./middleware/metrics.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import authRoutes from "./routes/authRoutes.js";
import bugRoutes from "./routes/bugRoutes.js";
import runRoutes from "./routes/runRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";

const app = express();

app.disable("x-powered-by");
if (env.trustProxy) {
  app.set("trust proxy", env.trustProxy);
}

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "same-site" },
  }),
);

function getAllowedOrigins() {
  const raw = process.env.CLIENT_ORIGINS || process.env.CLIENT_ORIGIN;
  if (raw) {
    return raw
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean);
  }
  return env.clientOrigins;
}

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser requests (curl, server-to-server, tests) with no Origin header
      if (!origin) return callback(null, true);
      const allowed = getAllowedOrigins();
      if (allowed.includes(origin)) {
        return callback(null, true);
      }
      const err = new Error("Not allowed by CORS");
      err.status = 403;
      return callback(err);
    },
    credentials: true,
  }),
);

app.use(httpLogger);
app.use(metricsMiddleware);
app.use(express.json({ limit: "100kb" }));

app.get("/api/health", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

app.get("/api/health/ready", (_req, res) => {
  if (!isDatabaseReady()) {
    return res.status(503).json({ status: "not_ready", database: "disconnected" });
  }
  return res.status(200).json({ status: "ready", database: "connected" });
});

app.get("/api/metrics", metricsHandler);

app.use("/api/auth", authRoutes);
app.use("/api/bugs", bugRoutes);
app.use("/api/bugs", runRoutes);
app.use("/api/ai", aiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
