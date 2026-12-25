# ReproFirst AI Subsystem Design

ReproFirst integrates AI as a **safe, human-in-the-loop assistant** across the bug lifecycle: generating structured Playwright steps, triaging reports & finding duplicates, diagnosing reproduction runs, and suggesting regression checks. All AI features degrade gracefully when external LLM providers are unavailable or unconfigured.

## 1. Multi-Provider Routing

Configured via `AI_ENABLED` and `AI_PROVIDER` (`auto` | `gemini` | `openai` | `ollama` | `fallback`) using native `fetch` with `AbortSignal` timeouts (no heavy third-party LLM SDKs):

| Priority in `auto` | Provider | Env Trigger | Fast Model | Smart Model | Embedding Model |
| --- | --- | --- | --- | --- | --- |
| 1 | **Gemini** | `GEMINI_API_KEY` | `gemini-2.5-flash` | `gemini-2.5-pro` | `text-embedding-004` |
| 2 | **OpenAI** | `OPENAI_API_KEY` | `gpt-4o-mini` | `gpt-4o` | `text-embedding-3-small` |
| 3 | **Ollama** | `OLLAMA_BASE_URL` | `llama3.2` | `qwen2.5` | `nomic-embed-text` |
| 4 | **Heuristic Fallback** | Always available | `heuristic-fallback` | `heuristic-fallback` | Deterministic 128-dim token-hash vector |

- Every response explicitly reports its `provider` and `model` (including `"heuristic-fallback"` when running offline or after a provider failure).
- `GET /api/ai/status` exposes active provider status and safety flags to authenticated users **without ever exposing API keys or secrets**.

## 2. Features & Structured Contracts

All outputs are validated with **Zod** schemas before reaching clients or Playwright:

| Endpoint | Feature Key | Output Contract |
| --- | --- | --- |
| `POST /api/ai/generate-steps` | `generate_steps` | `{ steps, rationale, confidence, warnings }` |
| `POST /api/ai/triage` | `triage` | `{ completenessScore, suggestedSeverity, suggestedTags, clarifyingQuestions, duplicates }` |
| `POST /api/ai/bugs/:bugId/analyze-run` | `analyze_run` | `{ summary, category, rootCause, likelyArea, suggestedFix, improvedSteps, confidence }` |
| `POST /api/ai/bugs/:bugId/suggest-regression` | `suggest_regression` | `{ steps, edgeCases, rationale }` |
| `GET /api/ai/metrics` | *(developer only)* | Aggregated `AiRunLog` metrics + cache statistics |

### Grounding & Duplicate Detection

- `server/src/ai/demoCatalog.js` grounds step generation in the verified `data-testid` selector catalog from `demo-app/BUGS.md` (login controls, product add buttons, quantities, remove buttons, cart count/subtotal, checkout).
- Duplicate detection combines **embedding cosine similarity** (`0.65`) with **token Jaccard overlap** (`0.35`) as a hybrid score across candidate bugs visible to the requesting user (respecting RBAC).

### Human-in-the-Loop UX

AI-generated steps are **never auto-executed or silently overwritten**. The UI previews steps alongside safety warnings and requires the user to click **Apply steps** before updating the `StepEditor`.

## 3. Safety Guardrails & PII Redaction

Implemented in `server/src/ai/safety.js` and `server/src/validators/stepValidation.js`:

1. **PII & secret redaction before egress (`redactSensitiveData` / `redactObject`)**: Masks email addresses, Bearer tokens, JWTs, API key prefixes (`sk-`, `AIza`, `ghp_`), and `password`/`secret`/`token` key-value pairs before text is sent to any external LLM or written to logs.
2. **Prompt-injection detection (`detectPromptInjection`)**: Flags override attempts (`ignore previous instructions`, `system prompt`, `eval(`, `exec(`, `javascript:`, `<script>`, boundary-tag spoofing, etc.), logs `status: "blocked"`, and falls back locally without external LLM egress.
3. **Untrusted input isolation (`wrapUntrustedInput`)**: Wraps user-supplied bug text inside XML-style boundary tags while neutralizing closing-tag breakouts.
4. **Strict step sanitization (`sanitizeAiSteps`)**: Every step returned by **either an LLM or the fallback** is re-validated against `validateStructuredSteps` — only `goto` (local path), `click`, `fill`, `expectText`, and `expectVisible` are kept. Unknown actions or external URLs are rejected and returned in `rejectedReasons`.
5. **No raw sensitive persistence**: `AiRunLog` stores operational metadata only (never raw passwords, JWTs, or unredacted prompts) and expires automatically after 30 days via a MongoDB TTL index.

## 4. Resilience, Caching & Cost Controls

- **In-memory LRU/TTL cache (`server/src/ai/cache.js`)**: Deduplicates identical requests (`maxSize = 200`, `ttlMs = 10 min`) using deterministic request hash keys, reducing latency and token spend.
- **Retry with backoff (`withRetry`)**: Retries transient upstream errors (default `2` retries, `250ms` base delay).
- **Circuit breaker (`createCircuitBreaker`)**: Opens after `5` consecutive failures and fast-falls back to `heuristic-fallback` for `60s` to protect user latency and avoid cascading timeouts.
- **Tiered model routing**: Routes simpler tasks to the fast/cheap tier (`gemini-2.5-flash` / `gpt-4o-mini`) and complex reasoning tasks to the smart tier when configured.
- **Rate limiting**: `aiRateLimit` throttles `/api/ai/*` traffic per caller.
- **Cost & usage observability**: `AiRunLog` tracks `cacheHit`, `latencyMs`, `inputTokens`, `outputTokens`, `estimatedCostUsd`, `status` (`ok` | `fallback` | `error` | `blocked`), `errorCode`, and `promptVersion`. Developers monitor totals and per-feature breakdowns on `/ai-metrics`.

## 5. Automated Evaluations

Run AI safety and golden-dataset evaluations without needing external API keys:

```bash
npm run test:ai-eval
```

- `server/test/ai.safety.test.js`: Verifies PII/secret redaction, prompt-injection detection, step sanitization blocking `eval`/external URLs, cache hit/miss behavior, and circuit breaker fallback.
- `server/test/ai.eval.test.js`: Evaluates the deterministic golden dataset:
  - All 3 `demo-app` bugs generate executable, safe `structuredSteps`.
  - Duplicate detection ranks matching bugs top-1.
  - Completeness scoring distinguishes vague vs. detailed bug reports.
  - Run analyzer accurately classifies reproduction outcomes.
