import { DEMO_APP_CATALOG } from "./demoCatalog.js";

const DEFAULT_TIMEOUT_MS = 15000;
const EMBEDDING_DIMS = 128;

const MODEL_PRICING_PER_MILLION = {
  "gemini-2.5-flash": { input: 0.15, output: 0.6 },
  "gemini-2.5-pro": { input: 1.25, output: 10.0 },
  "text-embedding-004": { input: 0.025, output: 0 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
  "gpt-4o": { input: 2.5, output: 10.0 },
  "text-embedding-3-small": { input: 0.02, output: 0 },
  "deterministic-v1": { input: 0, output: 0 },
};

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "but",
  "by",
  "for",
  "from",
  "has",
  "have",
  "in",
  "into",
  "is",
  "it",
  "of",
  "on",
  "or",
  "should",
  "that",
  "the",
  "then",
  "this",
  "to",
  "was",
  "when",
  "with",
]);

function readAiEnv() {
  const enabled = String(process.env.AI_ENABLED ?? "true").toLowerCase() !== "false";
  const configuredProvider = String(process.env.AI_PROVIDER || "auto").toLowerCase().trim();
  const geminiApiKey = process.env.GEMINI_API_KEY || "";
  const openaiApiKey = process.env.OPENAI_API_KEY || "";
  const ollamaBaseUrl = (process.env.OLLAMA_BASE_URL || "").replace(/\/+$/, "");
  const modelFast = process.env.AI_MODEL_FAST || "";
  const modelSmart = process.env.AI_MODEL_SMART || "";
  const embeddingModel = process.env.AI_EMBEDDING_MODEL || "";
  const timeoutMs = Number(process.env.AI_TIMEOUT_MS) > 0 ? Number(process.env.AI_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;

  return {
    enabled,
    configuredProvider,
    geminiApiKey,
    openaiApiKey,
    ollamaBaseUrl,
    modelFast,
    modelSmart,
    embeddingModel,
    timeoutMs,
  };
}

function resolveActiveProvider(env = readAiEnv()) {
  if (!env.enabled) return "heuristic-fallback";

  const requested = env.configuredProvider;
  if (requested === "fallback" || requested === "heuristic-fallback" || requested === "none") {
    return "heuristic-fallback";
  }

  if (requested === "gemini") {
    return env.geminiApiKey ? "gemini" : "heuristic-fallback";
  }
  if (requested === "openai") {
    return env.openaiApiKey ? "openai" : "heuristic-fallback";
  }
  if (requested === "ollama") {
    return env.ollamaBaseUrl ? "ollama" : "heuristic-fallback";
  }

  // auto mode
  if (env.geminiApiKey) return "gemini";
  if (env.openaiApiKey) return "openai";
  if (env.ollamaBaseUrl) return "ollama";
  return "heuristic-fallback";
}

function resolveModels(provider, env = readAiEnv()) {
  if (provider === "gemini") {
    return {
      fast: env.modelFast || "gemini-2.5-flash",
      smart: env.modelSmart || "gemini-2.5-pro",
      embedding: env.embeddingModel || "text-embedding-004",
    };
  }
  if (provider === "openai") {
    return {
      fast: env.modelFast || "gpt-4o-mini",
      smart: env.modelSmart || "gpt-4o",
      embedding: env.embeddingModel || "text-embedding-3-small",
    };
  }
  if (provider === "ollama") {
    return {
      fast: env.modelFast || "llama3.2",
      smart: env.modelSmart || "qwen2.5",
      embedding: env.embeddingModel || "nomic-embed-text",
    };
  }
  return {
    fast: "deterministic-v1",
    smart: "deterministic-v1",
    embedding: "token-hash-128",
  };
}

export function getAiConfigStatus() {
  const env = readAiEnv();
  const activeProvider = resolveActiveProvider(env);
  const models = resolveModels(activeProvider, env);

  return {
    enabled: env.enabled,
    configuredProvider: env.configuredProvider,
    activeProvider,
    fallbackMode: activeProvider === "heuristic-fallback",
    models,
    safety: {
      piiRedaction: true,
      promptInjectionDetection: true,
      xmlBoundaryWrapping: true,
      strictStepAllowlist: true,
      maxSteps: 20,
      humanInTheLoop: true,
    },
  };
}

export function estimateTokens(text) {
  if (!text) return 0;
  return Math.max(1, Math.ceil(String(text).length / 4));
}

export function estimateCostUsd(model, inputTokens = 0, outputTokens = 0) {
  const rates = MODEL_PRICING_PER_MILLION[model] || { input: 0, output: 0 };
  const cost = (inputTokens / 1_000_000) * rates.input + (outputTokens / 1_000_000) * rates.output;
  return Number(cost.toFixed(8));
}

function extractJsonString(raw) {
  const text = String(raw || "").trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1);
  }
  return text;
}

function createProviderError(message, { status, code, retryable = true } = {}) {
  const err = new Error(message);
  err.status = status;
  err.code = code || "PROVIDER_ERROR";
  err.retryable = retryable;
  return err;
}

async function callGeminiStructured({ apiKey, model, system, user, timeoutMs }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.2,
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    throw createProviderError(`Gemini request failed (${response.status})`, {
      status: response.status,
      code: `GEMINI_HTTP_${response.status}`,
      retryable,
    });
  }

  const payload = await response.json();
  const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw createProviderError("Gemini returned empty response", { code: "GEMINI_EMPTY_RESPONSE" });
  }

  const inputTokens = payload?.usageMetadata?.promptTokenCount ?? estimateTokens(`${system}\n${user}`);
  const outputTokens = payload?.usageMetadata?.candidatesTokenCount ?? estimateTokens(rawText);

  return { rawText, inputTokens, outputTokens };
}

async function callOpenAiStructured({ apiKey, model, system, user, timeoutMs }) {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        ...(system ? [{ role: "system", content: system }] : []),
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    throw createProviderError(`OpenAI request failed (${response.status})`, {
      status: response.status,
      code: `OPENAI_HTTP_${response.status}`,
      retryable,
    });
  }

  const payload = await response.json();
  const rawText = payload?.choices?.[0]?.message?.content;
  if (!rawText) {
    throw createProviderError("OpenAI returned empty response", { code: "OPENAI_EMPTY_RESPONSE" });
  }

  const inputTokens = payload?.usage?.prompt_tokens ?? estimateTokens(`${system}\n${user}`);
  const outputTokens = payload?.usage?.completion_tokens ?? estimateTokens(rawText);

  return { rawText, inputTokens, outputTokens };
}

async function callOllamaStructured({ baseUrl, model, system, user, timeoutMs }) {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      format: "json",
      options: { temperature: 0.2 },
      messages: [
        ...(system ? [{ role: "system", content: system }] : []),
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    throw createProviderError(`Ollama request failed (${response.status})`, {
      status: response.status,
      code: `OLLAMA_HTTP_${response.status}`,
      retryable,
    });
  }

  const payload = await response.json();
  const rawText = payload?.message?.content;
  if (!rawText) {
    throw createProviderError("Ollama returned empty response", { code: "OLLAMA_EMPTY_RESPONSE" });
  }

  const inputTokens = payload?.prompt_eval_count ?? estimateTokens(`${system}\n${user}`);
  const outputTokens = payload?.eval_count ?? estimateTokens(rawText);

  return { rawText, inputTokens, outputTokens };
}

export async function generateStructured({
  feature = "generate_steps",
  tier = "fast",
  system = "",
  user = "",
  schema,
  fallbackFn,
}) {
  const env = readAiEnv();
  const provider = resolveActiveProvider(env);
  const models = resolveModels(provider, env);
  const model = tier === "smart" ? models.smart : models.fast;

  if (provider === "heuristic-fallback") {
    if (typeof fallbackFn !== "function") {
      throw createProviderError("No AI provider configured and no fallback function provided", {
        code: "NO_PROVIDER",
        retryable: false,
      });
    }
    const rawData = await fallbackFn();
    const data = schema ? schema.parse(rawData) : rawData;
    return {
      data,
      provider: "heuristic-fallback",
      model: "deterministic-v1",
      feature,
      inputTokens: estimateTokens(user),
      outputTokens: estimateTokens(JSON.stringify(data)),
      estimatedCostUsd: 0,
      fallback: true,
      errorCode: "",
    };
  }

  let result;
  try {
    if (provider === "gemini") {
      result = await callGeminiStructured({
        apiKey: env.geminiApiKey,
        model,
        system,
        user,
        timeoutMs: env.timeoutMs,
      });
    } else if (provider === "openai") {
      result = await callOpenAiStructured({
        apiKey: env.openaiApiKey,
        model,
        system,
        user,
        timeoutMs: env.timeoutMs,
      });
    } else if (provider === "ollama") {
      result = await callOllamaStructured({
        baseUrl: env.ollamaBaseUrl,
        model,
        system,
        user,
        timeoutMs: env.timeoutMs,
      });
    } else {
      throw createProviderError(`Unsupported provider: ${provider}`, {
        code: "UNSUPPORTED_PROVIDER",
        retryable: false,
      });
    }

    const parsedJson = JSON.parse(extractJsonString(result.rawText));
    const data = schema ? schema.parse(parsedJson) : parsedJson;
    return {
      data,
      provider,
      model,
      feature,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      estimatedCostUsd: estimateCostUsd(model, result.inputTokens, result.outputTokens),
      fallback: false,
      errorCode: "",
    };
  } catch (error) {
    if (typeof fallbackFn === "function") {
      const rawData = await fallbackFn();
      const data = schema ? schema.parse(rawData) : rawData;
      return {
        data,
        provider: "heuristic-fallback",
        model: "deterministic-v1",
        feature,
        inputTokens: estimateTokens(user),
        outputTokens: estimateTokens(JSON.stringify(data)),
        estimatedCostUsd: 0,
        fallback: true,
        errorCode: error?.code || "PROVIDER_FALLBACK",
      };
    }
    throw error;
  }
}

export function tokenizeText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]+/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token))
    .map((token) => {
      if (token.length > 5 && token.endsWith("ing")) return token.slice(0, -3);
      if (token.length > 4 && token.endsWith("ed")) return token.slice(0, -2);
      if (token.length > 4 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
      return token;
    });
}

function hashString(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function heuristicEmbedText(text, dims = EMBEDDING_DIMS) {
  const vector = new Array(dims).fill(0);
  const tokens = tokenizeText(text);
  if (tokens.length === 0) return vector;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const h = hashString(token);
    const idx = h % dims;
    const sign = (h & 1) === 0 ? 1 : -1;
    vector[idx] += sign * 1.0;

    if (i + 1 < tokens.length) {
      const bigram = `${token}_${tokens[i + 1]}`;
      const bh = hashString(bigram);
      const bIdx = bh % dims;
      const bSign = (bh & 1) === 0 ? 1 : -1;
      vector[bIdx] += bSign * 0.5;
    }
  }

  let normSq = 0;
  for (let i = 0; i < dims; i += 1) {
    normSq += vector[i] * vector[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vector;

  return vector.map((val) => Number((val / norm).toFixed(6)));
}

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || b.length === 0) {
    return 0;
  }
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < len; i += 1) {
    const av = Number(a[i]) || 0;
    const bv = Number(b[i]) || 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

export async function embedTextWithMeta(text) {
  const input = String(text || "").trim();
  const env = readAiEnv();
  const provider = resolveActiveProvider(env);
  const models = resolveModels(provider, env);

  if (provider === "heuristic-fallback" || !input) {
    return {
      vector: heuristicEmbedText(input),
      provider: "heuristic-fallback",
      model: "token-hash-128",
      inputTokens: estimateTokens(input),
      estimatedCostUsd: 0,
      fallback: true,
    };
  }

  try {
    if (provider === "gemini") {
      const model = models.embedding;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.geminiApiKey,
        },
        body: JSON.stringify({
          content: { parts: [{ text: input }] },
        }),
        signal: AbortSignal.timeout(env.timeoutMs),
      });
      if (!response.ok) throw new Error(`Gemini embed failed (${response.status})`);
      const payload = await response.json();
      const vector = payload?.embedding?.values;
      if (!Array.isArray(vector) || vector.length === 0) {
        throw new Error("Gemini embed returned invalid vector");
      }
      const tokens = estimateTokens(input);
      return {
        vector,
        provider: "gemini",
        model,
        inputTokens: tokens,
        estimatedCostUsd: estimateCostUsd(model, tokens, 0),
        fallback: false,
      };
    }

    if (provider === "openai") {
      const model = models.embedding;
      const response = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.openaiApiKey}`,
        },
        body: JSON.stringify({ model, input }),
        signal: AbortSignal.timeout(env.timeoutMs),
      });
      if (!response.ok) throw new Error(`OpenAI embed failed (${response.status})`);
      const payload = await response.json();
      const vector = payload?.data?.[0]?.embedding;
      if (!Array.isArray(vector) || vector.length === 0) {
        throw new Error("OpenAI embed returned invalid vector");
      }
      const tokens = payload?.usage?.prompt_tokens ?? estimateTokens(input);
      return {
        vector,
        provider: "openai",
        model,
        inputTokens: tokens,
        estimatedCostUsd: estimateCostUsd(model, tokens, 0),
        fallback: false,
      };
    }

    if (provider === "ollama") {
      const model = models.embedding;
      const response = await fetch(`${env.ollamaBaseUrl}/api/embeddings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, prompt: input }),
        signal: AbortSignal.timeout(env.timeoutMs),
      });
      if (!response.ok) throw new Error(`Ollama embed failed (${response.status})`);
      const payload = await response.json();
      const vector = payload?.embedding;
      if (!Array.isArray(vector) || vector.length === 0) {
        throw new Error("Ollama embed returned invalid vector");
      }
      return {
        vector,
        provider: "ollama",
        model,
        inputTokens: estimateTokens(input),
        estimatedCostUsd: 0,
        fallback: false,
      };
    }
  } catch {
    // Graceful fallback to deterministic embedding
  }

  return {
    vector: heuristicEmbedText(input),
    provider: "heuristic-fallback",
    model: "token-hash-128",
    inputTokens: estimateTokens(input),
    estimatedCostUsd: 0,
    fallback: true,
  };
}

export async function embedText(text) {
  const result = await embedTextWithMeta(text);
  return result.vector;
}

function normalizeLocalPath(targetPath) {
  const raw = String(targetPath || "/").trim();
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || raw.includes("..")) {
    return "/";
  }
  return raw;
}

function detectProduct(combinedText) {
  if (/\btote\b/i.test(combinedText)) return DEMO_APP_CATALOG.products[1];
  if (/\bnotebook\b/i.test(combinedText)) return DEMO_APP_CATALOG.products[2];
  return DEMO_APP_CATALOG.products[0];
}

export function heuristicGenerateSteps(input = {}) {
  const title = String(input.title || "");
  const description = String(input.description || "");
  const expectedResult = String(input.expectedResult || "");
  const targetPath = normalizeLocalPath(input.targetPath);
  const combined = `${title} ${description} ${expectedResult}`;
  const lower = combined.toLowerCase();
  const warnings = [
    "Generated by deterministic heuristic fallback (review selectors before applying).",
  ];

  // Pattern 1: Login accepts invalid credentials
  if (/(login|sign\s*in|auth|credential|password)/.test(lower)) {
    const emailMatch = combined.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
    const email = emailMatch ? emailMatch[0] : "nobody@example.test";
    const expectedError = /error|invalid|reject|denied|incorrect|wrong/i.test(expectedResult)
      ? "Invalid credentials"
      : "Invalid email or password";

    return {
      steps: [
        { action: "goto", value: targetPath, description: "Open the Repro Shop login page" },
        { action: "fill", selector: '[data-testid="login-email"]', value: email, description: "Enter unknown email address" },
        { action: "fill", selector: '[data-testid="login-password"]', value: "wrong-password", description: "Enter invalid password" },
        { action: "click", selector: '[data-testid="login-submit"]', description: "Submit login form" },
        {
          action: "expectText",
          selector: "#login-message",
          expected: expectedError,
          description: "Expect login to reject invalid credentials with an error message",
        },
      ],
      rationale:
        "Matched login/authentication bug pattern against demo-app selectors (login-email, login-password, login-submit, #login-message). The final expectation asserts that invalid credentials are rejected.",
      confidence: 0.9,
      warnings,
    };
  }

  const product = detectProduct(combined);

  // Pattern 2: Subtotal ignores item quantity
  if (/(subtotal|price|total|multiply|multiplied|amount|\$24|\$36|\$16)/.test(lower)) {
    const expectedSubtotal = `$${(product.price * 2).toFixed(2)}`;
    return {
      steps: [
        { action: "goto", value: targetPath, description: "Open the Repro Shop home page" },
        {
          action: "click",
          selector: `[data-testid="add-${product.id}"]`,
          description: `Add ${product.name} to the cart`,
        },
        {
          action: "expectText",
          selector: '[data-testid="cart-subtotal"]',
          expected: expectedSubtotal,
          description: `Expect subtotal to reflect quantity x ${product.formattedPrice}`,
        },
      ],
      rationale: `Matched cart subtotal/pricing defect pattern for ${product.name} (${product.formattedPrice}). Asserts [data-testid="cart-subtotal"] equals ${expectedSubtotal} for two units.`,
      confidence: 0.9,
      warnings,
    };
  }

  // Pattern 3: Add to cart adds two units / wrong quantity / cart count
  if (/(cart|add\s+to\s+cart|quantity|qty|two\s+units|2\s+units|double|count|mug|tote|notebook)/.test(lower)) {
    return {
      steps: [
        { action: "goto", value: targetPath, description: "Open the Repro Shop home page" },
        {
          action: "click",
          selector: `[data-testid="add-${product.id}"]`,
          description: `Click Add to cart for ${product.name} once`,
        },
        {
          action: "expectText",
          selector: '[data-testid="cart-count"]',
          expected: "1",
          description: "Expect cart count to increment by 1 after a single click",
        },
      ],
      rationale: `Matched add-to-cart quantity defect pattern for ${product.name}. Clicking [data-testid="add-${product.id}"] once should set [data-testid="cart-count"] to 1.`,
      confidence: 0.88,
      warnings,
    };
  }

  // Pattern 4: Checkout flow
  if (/(checkout|order|purchase|buy)/.test(lower)) {
    return {
      steps: [
        { action: "goto", value: targetPath, description: "Open the Repro Shop home page" },
        {
          action: "click",
          selector: `[data-testid="add-${product.id}"]`,
          description: `Add ${product.name} so checkout is enabled`,
        },
        { action: "click", selector: '[data-testid="checkout-button"]', description: "Click Continue to checkout" },
        {
          action: "expectText",
          selector: "#checkout-message",
          expected: "Checkout is ready for this demo order.",
          description: "Verify checkout feedback message",
        },
      ],
      rationale: "Matched checkout flow using grounded catalog selectors.",
      confidence: 0.78,
      warnings,
    };
  }

  // Pattern 5: Remove item from cart
  if (/(remove|delete|clear\s+cart)/.test(lower)) {
    return {
      steps: [
        { action: "goto", value: targetPath, description: "Open the Repro Shop home page" },
        {
          action: "click",
          selector: `[data-testid="add-${product.id}"]`,
          description: `Add ${product.name} to cart`,
        },
        {
          action: "click",
          selector: `[data-testid="remove-${product.id}"]`,
          description: `Remove ${product.name} from cart`,
        },
        {
          action: "expectText",
          selector: '[data-testid="cart-count"]',
          expected: "0",
          description: "Expect cart count to return to 0",
        },
      ],
      rationale: "Matched cart item removal flow using grounded catalog selectors.",
      confidence: 0.76,
      warnings,
    };
  }

  // General fallback extraction from explicit [data-testid="..."] / #id mentions
  const steps = [{ action: "goto", value: targetPath, description: "Open the target page" }];
  const testIdMatches = [...combined.matchAll(/data-testid=["']?([a-zA-Z0-9_-]+)["']?/g)].map(
    (m) => `[data-testid="${m[1]}"]`,
  );
  const uniqueSelectors = [...new Set(testIdMatches)];

  if (uniqueSelectors.length > 0) {
    for (const sel of uniqueSelectors.slice(0, 4)) {
      if (/input|email|password|search|field|text/i.test(sel)) {
        steps.push({ action: "fill", selector: sel, value: "test-value", description: `Fill ${sel}` });
      } else {
        steps.push({ action: "click", selector: sel, description: `Interact with ${sel}` });
      }
    }
    const lastSel = uniqueSelectors[uniqueSelectors.length - 1];
    if (expectedResult && expectedResult.length <= 200) {
      steps.push({
        action: "expectText",
        selector: lastSel,
        expected: expectedResult.slice(0, 120),
        description: "Verify expected result text",
      });
    } else {
      steps.push({
        action: "expectVisible",
        selector: lastSel,
        description: "Verify target element is visible",
      });
    }
  } else {
    steps.push({
      action: "expectVisible",
      selector: "body",
      description: "Placeholder visibility assertion — refine selector before running",
    });
    warnings.push(
      "Could not infer specific DOM selectors from the bug description. Replace selector with a real [data-testid] or CSS selector.",
    );
  }

  return {
    steps,
    rationale:
      uniqueSelectors.length > 0
        ? "Extracted explicit selector references from the bug report and built a safe reproduction sequence."
        : "Created a minimal starter template because no known selectors were mentioned in the report.",
    confidence: uniqueSelectors.length > 0 ? 0.65 : 0.35,
    warnings,
  };
}

export function heuristicTriageBug(input = {}) {
  const title = String(input.title || "").trim();
  const description = String(input.description || "").trim();
  const targetPath = String(input.targetPath || "").trim();
  const expectedResult = String(input.expectedResult || "").trim();
  const steps = Array.isArray(input.structuredSteps) && input.structuredSteps.length > 0
    ? input.structuredSteps
    : Array.isArray(input.steps)
      ? input.steps
      : [];

  const combined = `${title} ${description} ${expectedResult}`.toLowerCase();
  let score = 0;
  const clarifyingQuestions = [];

  if (title.length >= 10) score += 15;
  else if (title.length >= 4) score += 8;
  else clarifyingQuestions.push("Can you write a more specific title describing what fails and where?");

  if (description.length >= 80) score += 25;
  else if (description.length >= 30) score += 15;
  else {
    score += description.length > 0 ? 5 : 0;
    clarifyingQuestions.push("What exact behavior did you observe (actual result vs. expected result)?");
  }

  if (targetPath.startsWith("/")) score += 10;
  else clarifyingQuestions.push("Which local route or page path triggers this issue (e.g. /)?");

  if (expectedResult.length >= 15) score += 20;
  else if (expectedResult.length > 0) score += 8;
  else clarifyingQuestions.push("What is the exact expected result or error message?");

  if (steps.length >= 2) score += 20;
  else if (steps.length === 1) score += 10;
  else clarifyingQuestions.push("Can you provide step-by-step reproduction actions?");

  if (/data-testid|#[a-z0-9_-]+|\.[a-z0-9_-]+/i.test(`${description} ${JSON.stringify(steps)}`)) {
    score += 10;
  } else {
    clarifyingQuestions.push("Which UI control, button label, or data-testid selector is involved?");
  }

  const completenessScore = Math.min(100, Math.max(0, score));

  // Severity classification
  let suggestedSeverity = "medium";
  if (/(auth|login|security|bypass|invalid credentials|payment|crash|data loss|xss|injection|unauthorized|500)/i.test(combined)) {
    suggestedSeverity = "critical";
  } else if (/(subtotal|price|billing|checkout|wrong total|quantity|broken|cannot|fails to|error)/i.test(combined)) {
    suggestedSeverity = "high";
  } else if (/(typo|cosmetic|color|alignment|spacing|minor|tooltip|label)/i.test(combined)) {
    suggestedSeverity = "low";
  }

  // Tags inference
  const tagCandidates = [
    ["auth", /(login|sign\s*in|password|auth|credential|token|session)/i],
    ["security", /(security|bypass|invalid credentials|xss|injection|csrf|unauthorized)/i],
    ["cart", /(cart|add\s+to\s+cart|remove|quantity|qty)/i],
    ["pricing", /(subtotal|price|total|discount|tax|billing)/i],
    ["checkout", /(checkout|order|purchase|payment)/i],
    ["ui", /(layout|button|css|color|style|alignment|responsive|modal)/i],
    ["regression", /(regression|previously|used to work|broken again)/i],
  ];

  const suggestedTags = [];
  for (const [tag, regex] of tagCandidates) {
    if (regex.test(combined)) suggestedTags.push(tag);
  }
  if (suggestedTags.length === 0) suggestedTags.push("triage");

  return {
    completenessScore,
    suggestedSeverity,
    suggestedTags: suggestedTags.slice(0, 6),
    clarifyingQuestions: clarifyingQuestions.slice(0, 5),
    duplicates: [],
  };
}

export function heuristicAnalyzeRun(bug = {}, run = {}) {
  const outcome = String(run.outcome || "").toLowerCase();
  const statusAfter = String(run.statusAfter || "");
  const evidence = String(run.evidence || "");
  const stepResults = Array.isArray(run.stepResults) ? run.stepResults : [];
  const failedStep = stepResults.find((s) => s.status === "failed");
  const isFinalStepFailed =
    failedStep && stepResults.length > 0 && failedStep.index === stepResults.length - 1;
  const combinedBug = `${bug.title || ""} ${bug.description || ""}`.toLowerCase();
  const lowerEvidence = `${evidence} ${failedStep?.error || ""}`.toLowerCase();

  let category = "inconclusive";
  let summary = "Run completed with inconclusive diagnostics.";
  let rootCause = evidence || "Insufficient step telemetry to pinpoint the root cause.";
  let likelyArea = "ui";
  let suggestedFix = "Review the step trace and screenshot, then refine the final assertion.";
  let confidence = 0.65;

  if (/(login|sign\s*in|password|auth)/i.test(combinedBug)) likelyArea = "demo-app/login";
  else if (/(subtotal|price|total)/i.test(combinedBug)) likelyArea = "demo-app/cart-subtotal";
  else if (/(cart|quantity|add-mug|add-tote|add-notebook)/i.test(combinedBug)) likelyArea = "demo-app/cart-quantity";

  if (outcome === "verified_fixed" || statusAfter === "Verified fixed") {
    category = "likely_fixed";
    summary = "Previously reproduced bug now passes the final expectation and is marked Verified fixed.";
    rootCause = "All reproduction steps and the final assertion passed without errors.";
    suggestedFix = "Add the regression check to automated tests and monitor for future regressions.";
    confidence = 0.92;
  } else if (outcome === "not_reproduced" || statusAfter === "Not reproduced") {
    category = "not_reproduced";
    summary = "The bug did not reproduce — all reproduction steps and the final expectation passed.";
    rootCause = "Observed UI behavior matched the expected assertion during this run.";
    suggestedFix = "Confirm preconditions, test data, or exact expected text if the issue is still occurring manually.";
    confidence = 0.85;
  } else if (outcome === "reproduced" || statusAfter === "Reproduced" || isFinalStepFailed) {
    category = "reproduced_defect";
    summary = "Defect reproduced reliably: setup steps succeeded and the final expectation failed.";
    if (likelyArea === "demo-app/login") {
      rootCause =
        "The login form handler accepts any non-empty email/password and displays the signed-in message instead of validating credentials.";
      suggestedFix =
        "Validate email/password against known credentials on submit and render an authentication error in #login-message when invalid.";
    } else if (likelyArea === "demo-app/cart-subtotal") {
      rootCause =
        "Subtotal calculation adds product.price once per cart line rather than multiplying by item quantity.";
      suggestedFix =
        "Update renderCart() to compute subtotal += product.price * quantity.";
    } else if (likelyArea === "demo-app/cart-quantity") {
      rootCause =
        "The add-to-cart click handler increments cart quantity by 2 instead of 1.";
      suggestedFix =
        "Update the add-to-cart event handler to increment quantity by 1 per click.";
    } else {
      rootCause = failedStep?.error || evidence || "The final expectation did not match actual application output.";
      suggestedFix = "Inspect the application logic responsible for the failing assertion and review the captured screenshot.";
    }
    confidence = 0.9;
  } else if (
    /(timeout|timed out|waiting for selector|locator|strict mode|no element)/i.test(lowerEvidence)
  ) {
    category =
      outcome === "needs_info" && failedStep && !isFinalStepFailed
        ? "selector_or_step_issue"
        : "environment_or_timeout";
    summary =
      category === "selector_or_step_issue"
        ? `An earlier step failed before reaching the final assertion (${failedStep?.error || "selector timeout"}).`
        : "Run timed out waiting for a page element or network response.";
    rootCause = failedStep?.error || evidence || "Element selector was not found or visible before step timeout.";
    suggestedFix =
      "Verify the selector exists on the target route (prefer stable [data-testid] selectors) and confirm the demo app is reachable.";
    confidence = 0.82;
  } else if (outcome === "needs_info" || statusAfter === "Needs info") {
    category = "selector_or_step_issue";
    summary = "Run needs more info because either an earlier step failed or the final step was not an assertion.";
    rootCause = failedStep?.error || evidence || "Incomplete or invalid reproduction step sequence.";
    suggestedFix = "Ensure all intermediate selectors are valid and end the steps with expectText or expectVisible.";
    confidence = 0.8;
  }

  const improvedSteps = Array.isArray(bug.structuredSteps) && bug.structuredSteps.length > 0
    ? bug.structuredSteps.slice(0, 20)
    : heuristicGenerateSteps(bug).steps;

  return {
    summary,
    category,
    rootCause,
    likelyArea,
    suggestedFix,
    improvedSteps,
    confidence,
  };
}

export function heuristicSuggestRegressionSteps(bug = {}) {
  const combined = `${bug.title || ""} ${bug.description || ""} ${bug.expectedResult || ""}`.toLowerCase();
  const targetPath = normalizeLocalPath(bug.targetPath);
  const product = detectProduct(combined);

  if (/(login|sign\s*in|password|auth)/i.test(combined)) {
    return {
      steps: [
        { action: "goto", value: targetPath, description: "Open login page" },
        { action: "fill", selector: '[data-testid="login-email"]', value: "nobody@example.test", description: "Fill unregistered email" },
        { action: "fill", selector: '[data-testid="login-password"]', value: "wrong-password", description: "Fill invalid password" },
        { action: "click", selector: '[data-testid="login-submit"]', description: "Submit invalid login attempt" },
        { action: "expectText", selector: "#login-message", expected: "Invalid", description: "Verify authentication error is shown" },
      ],
      edgeCases: [
        "Empty email or password fields should trigger native/inline validation.",
        "Whitespace-only password should be rejected.",
        "Registered email with wrong password must show an error, not sign in.",
        "Repeated failed attempts should not bypass validation state.",
      ],
      rationale:
        "Regression sequence verifies invalid credentials remain rejected across future authentication changes.",
    };
  }

  if (/(subtotal|price|total)/i.test(combined)) {
    const doublePrice = `$${(product.price * 2).toFixed(2)}`;
    return {
      steps: [
        { action: "goto", value: targetPath, description: "Open Repro Shop" },
        { action: "click", selector: `[data-testid="add-${product.id}"]`, description: `Add ${product.name}` },
        { action: "expectVisible", selector: `[data-testid="quantity-${product.id}"]`, description: "Confirm cart line quantity renders" },
        { action: "expectText", selector: '[data-testid="cart-subtotal"]', expected: doublePrice, description: "Verify subtotal scales with quantity" },
      ],
      edgeCases: [
        "Adding multiple different products sums price * quantity across all lines.",
        "Removing one product recalculates subtotal accurately.",
        "Empty cart displays $0.00 and disables checkout button.",
      ],
      rationale:
        "Regression check ensures cart subtotal always multiplies unit price by line quantity.",
    };
  }

  if (/(cart|quantity|add-mug|add-tote|add-notebook)/i.test(combined)) {
    return {
      steps: [
        { action: "goto", value: targetPath, description: "Open Repro Shop" },
        { action: "click", selector: `[data-testid="add-${product.id}"]`, description: `Add ${product.name} once` },
        { action: "expectText", selector: `[data-testid="quantity-${product.id}"]`, expected: "Qty 1", description: "Verify line quantity increments by 1" },
        { action: "expectText", selector: '[data-testid="cart-count"]', expected: "1", description: "Verify cart count equals 1" },
      ],
      edgeCases: [
        "Clicking Add to cart twice increments quantity from 1 to 2 (not 4).",
        "Adding different products independently updates each line quantity.",
        "Removing an item resets cart count and shows empty cart state.",
      ],
      rationale:
        "Regression check asserts both the line-item quantity badge and header cart counter advance by exactly 1 per click.",
    };
  }

  const base = heuristicGenerateSteps(bug);
  return {
    steps: base.steps,
    edgeCases: [
      "Verify behavior on empty or boundary inputs.",
      "Verify state remains consistent after repeating the primary action twice.",
      "Verify reload or reset clears transient UI state cleanly.",
    ],
    rationale: "Derived regression steps and boundary cases from the bug report.",
  };
}
