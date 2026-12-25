import path from "node:path";

const DEFAULT_TEST_JWT_SECRET = "test-secret-with-more-than-thirty-two-characters";

function parseBoolean(value, defaultValue = false) {
  if (value === undefined || value === "") return defaultValue;
  return ["true", "1", "yes"].includes(String(value).trim().toLowerCase());
}

function parsePositiveInt(value, defaultValue, name) {
  if (value === undefined || value === "") return defaultValue;
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

function parseOrigins(raw) {
  const value = raw || process.env.CLIENT_ORIGIN || "http://localhost:5173";
  return value
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function parseTrustProxy(raw) {
  if (raw === undefined || raw === "") return false;
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === "false" || normalized === "0") return false;
  if (normalized === "true") return true;
  const asNum = Number.parseInt(normalized, 10);
  if (Number.isFinite(asNum) && String(asNum) === normalized) return asNum;
  return raw.trim();
}

export function loadEnv(overrides = {}) {
  const source = { ...process.env, ...overrides };
  const nodeEnv = source.NODE_ENV || "development";
  const isProduction = nodeEnv === "production";
  const isTest = nodeEnv === "test" || process.argv.some((arg) => arg.includes("test"));

  let jwtSecret = source.JWT_SECRET || "";
  if (!jwtSecret && isTest) {
    jwtSecret = DEFAULT_TEST_JWT_SECRET;
  }
  if (!jwtSecret || jwtSecret.length < 32) {
    if (isProduction) {
      throw new Error("JWT_SECRET must be set to at least 32 characters in production");
    }
    if (!isTest) {
      // Allow booting in local dev tools until auth is invoked if env is loaded lazily,
      // while authenticate.js still strictly enforces length >= 32.
      jwtSecret = jwtSecret || "";
    }
  }

  const aiProvider = (source.AI_PROVIDER || "auto").trim().toLowerCase();
  const validProviders = ["auto", "gemini", "openai", "ollama", "fallback"];
  if (!validProviders.includes(aiProvider)) {
    throw new Error(`AI_PROVIDER must be one of: ${validProviders.join(", ")}`);
  }

  const port = parsePositiveInt(source.PORT, 5000, "PORT");
  const clientOrigins = parseOrigins(source.CLIENT_ORIGINS);
  const demoAppUrl = (source.DEMO_APP_URL || "http://127.0.0.1:4173").trim().replace(/\/+$/, "");
  const screenshotDir = path.resolve(source.SCREENSHOT_DIR || "./screenshots");

  return {
    nodeEnv,
    isProduction,
    isTest,
    port,
    logLevel: source.LOG_LEVEL || (isTest ? "silent" : isProduction ? "info" : "debug"),
    trustProxy: parseTrustProxy(source.TRUST_PROXY),
    mongoUri: source.MONGODB_URI || "",
    clientOrigins,
    jwtSecret,
    jwtExpiresIn: source.JWT_EXPIRES_IN || "1h",
    developerInviteCode: source.DEVELOPER_INVITE_CODE || "",
    demoAppUrl,
    screenshotDir,
    runnerStepTimeoutMs: parsePositiveInt(source.RUNNER_STEP_TIMEOUT_MS, 5000, "RUNNER_STEP_TIMEOUT_MS"),
    runnerRunTimeoutMs: parsePositiveInt(source.RUNNER_RUN_TIMEOUT_MS, 25000, "RUNNER_RUN_TIMEOUT_MS"),
    maxConcurrentRuns: parsePositiveInt(source.MAX_CONCURRENT_RUNS, 2, "MAX_CONCURRENT_RUNS"),
    aiEnabled: parseBoolean(source.AI_ENABLED, true),
    aiProvider,
    aiModelFast: source.AI_MODEL_FAST || "",
    aiModelSmart: source.AI_MODEL_SMART || "",
    aiEmbeddingModel: source.AI_EMBEDDING_MODEL || "",
    geminiApiKey: source.GEMINI_API_KEY || "",
    openaiApiKey: source.OPENAI_API_KEY || "",
    ollamaBaseUrl: (source.OLLAMA_BASE_URL || "").trim().replace(/\/+$/, ""),
    seedPassword: source.SEED_PASSWORD || "",
  };
}

export const env = loadEnv();
