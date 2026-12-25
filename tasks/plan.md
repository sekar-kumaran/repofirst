# ReproFirst — Implementation Plan

## Goal
Build ReproFirst into a production-ready, AI-augmented MERN bug tracker where a bug is confirmed **only** when a safe, sandboxed Playwright browser reproduction executes and proves it.

## Architecture Overview
- **Frontend (`client/`)**: React + Vite SPA with React Router, structured Playwright step builder, AI assistant panel (human-in-the-loop), authenticated screenshot lightbox, developer AI metrics dashboard.
- **Backend (`server/`)**: Plain JS ESM on Node 24, Express 4.21, Mongoose 8.9, Pino structured logging, Helmet security headers, multi-origin CORS, rate limiting, Prometheus metrics (`/api/metrics`), health/readiness probes (`/api/health`, `/api/health/ready`).
- **Reproduction Runner (`server/src/runner/`)**: Safe allowlist-only Playwright runner (`goto`, `click`, `fill`, `expectText`, `expectVisible`). Strict same-origin guard against `DEMO_APP_URL`, step/run timeouts, concurrency semaphore, UUID screenshot storage with path-traversal protection.
- **AI Subsystem (`server/src/ai/`)**: Multi-provider router (`gemini`, `openai`, `ollama`, deterministic `heuristic-fallback`) via native `fetch`, Zod-validated structured outputs, PII/secret redaction, prompt-injection detection, XML untrusted-input boundaries, LRU cache, circuit breaker, retry with backoff, hybrid embedding + Jaccard duplicate detection, `AiRunLog` TTL telemetry.
- **Demo Target (`demo-app/`)**: Deliberately defective e-commerce shop ("Repro Shop") with 3 documented defects and stable `data-testid` selectors.
- **Infrastructure**: Dockerfiles (`server`, `client`, `demo-app`), Compose dev & prod overlays, GitHub Actions CI/CD (lint, audit, server/AI evals, client tests, Playwright E2E, Trivy scan, GHCR publish).

## Data Models
- **User**: `email` (unique, lowercase), `passwordHash` (bcrypt, `select: false`), `role` (`reporter` | `developer`), timestamps.
- **Bug**: `title`, `description`, `targetPath`, `expectedResult`, `status` (`New`, `Reproduced`, `Not reproduced`, `Needs info`, `Verified fixed`), `severity` (`low`, `medium`, `high`, `critical`), `tags`, `steps` (legacy strings), `structuredSteps` (allowlist validated), `triageNotes`, `embedding` (`select: false`), `aiMetadata`, `runs` (subdocuments with outcome, transition, stepResults, UUID screenshotFile, durationMs, triggeredBy, ranAt, aiAnalysis), `createdBy`, timestamps, indexes (createdBy+updatedAt, status+updatedAt, severity+updatedAt, text title+description).
- **AiRunLog**: `feature`, `provider`, `model`, `cacheHit`, `latencyMs`, `inputTokens`, `outputTokens`, `estimatedCostUsd`, `status`, `errorCode`, `promptVersion`, `userId`, `bugId`, `createdAt` (30-day TTL).

## API Contract
- `GET /api/health` — liveness probe (`{ status: "ok" }`)
- `GET /api/health/ready` — readiness probe (`200` when Mongo connected, `503` otherwise)
- `GET /api/metrics` — Prometheus text format metrics
- `POST /api/auth/register` — public reporter signup (optional `DEVELOPER_INVITE_CODE` for developer role)
- `POST /api/auth/login` — credential auth returning `{ token, user }`
- `GET /api/auth/me` — authenticated user profile
- `GET /api/bugs` — paginated, filtered, sorted list returning `{ items, total, page, limit, totalPages, countsByStatus }`
- `GET /api/bugs/stats` — summary counts by status and severity visible to caller
- `POST /api/bugs` — create bug (status locked to `New`)
- `GET /api/bugs/:bugId` — get bug (owner or developer)
- `PATCH /api/bugs/:bugId` — update allowed fields (`Reproduced` and `Verified fixed` locked as runner-only)
- `DELETE /api/bugs/:bugId` — delete bug (owner only)
- `POST /api/bugs/:bugId/runs` — trigger safe Playwright reproduction
- `GET /api/bugs/:bugId/runs` — list run history newest first
- `GET /api/bugs/:bugId/runs/:runId/screenshot` — stream run PNG with `nosniff` and path-traversal protection
- `GET /api/ai/status` — active provider config (no secrets)
- `POST /api/ai/generate-steps` — AI step synthesis (human-in-the-loop)
- `POST /api/ai/triage` — completeness score, severity/tags, duplicate ranking
- `POST /api/ai/bugs/:bugId/analyze-run` — root-cause diagnosis for a run
- `POST /api/ai/bugs/:bugId/suggest-regression` — regression test suggestions
- `GET /api/ai/metrics` — developer-only AI observability aggregation

## Verification Strategy
1. Server unit & route tests (`node --test`): auth, bugs, RBAC, step validation, originGuard, runner status rules, screenshot traversal, AI safety/redaction/evals.
2. Client component tests (Vitest + RTL): AuthPage immediate state update, StepEditor, BugListPage, BugDetailsPage, AiAssistantPanel.
3. End-to-end Playwright suite against live stack reproducing all 3 demo bugs, Needs info flow, cross-reporter developer view, AI Metrics, and CRUD via ConfirmModal.
4. Docker Compose full-stack build, healthchecks, seed, and live API smoke verification.
