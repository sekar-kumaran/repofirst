# ReproFirst Architecture

ReproFirst is an AI-assisted bug tracking and deterministic Playwright reproduction workspace. It pairs a React (Vite) SPA with an Express/Mongoose API, a sandboxed Playwright runner, a multi-provider AI subsystem with deterministic heuristic fallback, and a deliberately buggy demo storefront (`Repro Shop`) used for end-to-end reproduction testing.

## System Overview

```mermaid
flowchart LR
  User["Browser User (Reporter / Developer)"] --> Client["Client SPA (Nginx :80 -> :8080)"]
  Client -->|"REST /api/* (reverse proxy)"| Server["ReproFirst API (Express :5000)"]
  Server --> Mongo["MongoDB 7 (:27017, internal)"]
  Server -->|"Playwright Chromium (same-origin guard)"| Demo["Repro Shop demo-app (Nginx :4173)"]
  Server --> Shots["Screenshots Volume (/app/screenshots)"]
  Server -->|"Optional HTTPS / Local"| AI["AI Providers (Gemini / OpenAI / Ollama / Fallback)"]
```

## Components

| Component | Path | Stack | Responsibility |
| --- | --- | --- | --- |
| Client SPA | `client/` | React 18, Vite 6, React Router 6 | Auth flows, KPI bug list, structured step editor, AI assistant panel, run history & authenticated screenshot viewer, developer AI metrics view |
| API Server | `server/` | Node.js (ESM), Express 4, Mongoose 8, Zod, Pino, Helmet | JWT auth + RBAC, Bug CRUD & stats, rate limiting, Prometheus metrics, health probes, Playwright runner orchestration, AI gateway |
| Reproduction Runner | `server/src/runner/` | Playwright (Chromium) | Executes strictly allowlisted actions (`goto`, `click`, `fill`, `expectText`, `expectVisible`) against `DEMO_APP_URL` only, enforces concurrency & timeouts, captures UUID screenshots |
| AI Subsystem | `server/src/ai/` | Native `fetch`, Zod, MongoDB TTL logs | Step generation, triage & duplicate detection, run root-cause analysis, regression step suggestions, PII redaction, prompt-injection defense, caching, circuit breaker |
| Demo App | `demo-app/` | Static HTML/CSS/JS on Nginx | Target storefront (`Repro Shop`) containing 3 documented defects with stable `data-testid` selectors |
| Database | MongoDB 7 | Mongoose 8 | Stores `User`, `Bug` (with embedded `runs` and optional `embedding`), and `AiRunLog` (30-day TTL) |

## Request & Auth Flow

1. Users register or log in via `/api/auth/register` or `/api/auth/login`.
   - Public registration creates a `reporter` account.
   - Supplying a matching `DEVELOPER_INVITE_CODE` grants the `developer` role.
2. The server returns a signed JWT (`JWT_SECRET`, `JWT_EXPIRES_IN`).
3. The SPA keeps the token in `sessionStorage` (`reprofirstToken`) and sends `Authorization: Bearer <token>` on API calls through `/api` (proxied by Nginx in Docker or Vite in local dev).
4. Protected routes enforce RBAC:
   - **Reporters** can create, view, edit, run reproductions on, and delete their own bugs.
   - **Developers** can view all bugs, update `triageNotes` and allowed statuses, trigger reproductions, and inspect `/ai-metrics` (`GET /api/ai/metrics`), but cannot delete another user's bug.
5. Status integrity: `Reproduced` and `Verified fixed` are **runner-only** statuses and cannot be manually spoofed through `PATCH /api/bugs/:id`.

## Reproduction Runner Lifecycle

```mermaid
flowchart TD
  Trigger["POST /api/bugs/:bugId/runs"] --> Guard["Validate ObjectId, RBAC & concurrency slot"]
  Guard --> Validate["Validate structuredSteps allowlist"]
  Validate --> Origin["Origin guard restricts navigation/requests to DEMO_APP_URL"]
  Origin --> Exec["Execute steps sequentially with step & run timeouts"]
  Exec --> Shot["Save PNG as run-<uuid>.png inside SCREENSHOT_DIR"]
  Shot --> Eval{"Determine status"}
  Eval -->|"Non-expectation final step or earlier step failed"| NeedsInfo["Needs info"]
  Eval -->|"Final expectation failed"| Repro["Reproduced"]
  Eval -->|"Final expectation passed & previously Reproduced"| Fixed["Verified fixed"]
  Eval -->|"Final expectation passed otherwise"| NotRepro["Not reproduced"]
  NeedsInfo --> Persist["Persist run subdocument & update bug status"]
  Repro --> Persist
  Fixed --> Persist
  NotRepro --> Persist
```

### Runner Security Controls

- **Strict action allowlist**: Only `goto`, `click`, `fill`, `expectText`, and `expectVisible` are permitted. Arbitrary JS execution (`eval`, `page.evaluate`, `Function`, shell commands) is rejected at validation time.
- **Same-origin enforcement**: `originGuard.js` validates `targetPath` as a local path (no `//`, `\`, `..`, or control chars) and blocks off-origin navigations and requests outside `DEMO_APP_URL`.
- **Resource bounds**: Concurrency semaphore (`MAX_CONCURRENT_RUNS`, default `2`), per-step timeout (`RUNNER_STEP_TIMEOUT_MS`, default `5000`), and overall run timeout (`RUNNER_RUN_TIMEOUT_MS`, default `25000`).
- **Safe artifact streaming**: Screenshots are saved under server-generated UUID filenames (`run-<uuid>.png`). `GET /api/bugs/:bugId/runs/:runId/screenshot` validates the filename regex and resolved directory boundary before streaming `image/png` with `X-Content-Type-Options: nosniff`.

## Observability

- **Structured logging**: `pino` + `pino-http` redact `Authorization`, `password`, and `cookie` headers/fields.
- **Health probes**:
  - `GET /api/health` — liveness check (`200 OK` while process is responsive).
  - `GET /api/health/ready` — readiness check (`200 OK` when MongoDB is connected, `503` otherwise).
- **Metrics**: `GET /api/metrics` exposes Prometheus-formatted HTTP, runner, and AI counters/metrics.
- **Nginx edge headers**: `client/nginx.conf` enforces `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and a restrictive CSP allowing `blob:` images for authenticated screenshot previews.

## Related Documentation

- [AI Subsystem Design](AI_DESIGN.md)
- [Deployment Guide](DEPLOYMENT.md)
