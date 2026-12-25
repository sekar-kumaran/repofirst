import "dotenv/config";
import { loadEnv } from "./config/env.js";
import { logger } from "./config/logger.js";
import { connectDatabase, disconnectDatabase } from "./config/db.js";
import app from "./app.js";

let server;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Shutting down ReproFirst API gracefully");

  const forceTimer = setTimeout(() => {
    logger.error("Forced shutdown after timeout");
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await disconnectDatabase();
    clearTimeout(forceTimer);
    logger.info("ReproFirst API stopped cleanly");
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, "Error during graceful shutdown");
    process.exit(1);
  }
}

try {
  const config = loadEnv();
  await connectDatabase(config.mongoUri);
  server = app.listen(config.port, () => {
    logger.info({ port: config.port, env: config.nodeEnv, demoAppUrl: config.demoAppUrl }, "ReproFirst API listening");
  });

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
} catch (error) {
  logger.fatal({ err: error }, "Failed to start ReproFirst API");
  process.exitCode = 1;
}
