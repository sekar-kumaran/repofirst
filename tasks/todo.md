# ReproFirst — Task Checklist

## Backend Foundation (`backend-core`)
- [x] Write implementation plan (`tasks/plan.md`) and checklist (`tasks/todo.md`)
- [x] Install server dependencies (`helmet`, `pino`, `pino-http`, `zod`, `playwright`)
- [x] Document all environment variables in `server/.env.example`
- [x] Implement `server/src/config/env.js`, `logger.js`, and `db.js`
- [x] Implement `server/src/middleware/rateLimit.js`, `authRateLimit.js`, `metrics.js`, `errorHandler.js`, `authenticate.js`
- [x] Update `server/src/validators/authValidation.js` and `bugValidation.js`
- [x] Update `server/src/routes/authRoutes.js` and `bugRoutes.js` (RBAC, filters, pagination, stats)
- [x] Update `server/src/app.js` and `server/src/server.js` (health, readiness, metrics, graceful shutdown)
- [x] Add idempotent seed script `server/src/scripts/seed.js` with 3 demo-app bugs
- [x] Check off `.code0/tasks/` items

## Safe Playwright Runner (`runner-eng`)
- [ ] `server/src/validators/stepValidation.js`
- [ ] `server/src/models/Bug.js`
- [ ] `server/src/runner/originGuard.js`
- [ ] `server/src/runner/playwrightRunner.js`
- [ ] `server/src/routes/runRoutes.js`

## AI Subsystem (`ai-eng`)
- [ ] `server/src/models/AiRunLog.js`
- [ ] `server/src/ai/safety.js`, `demoCatalog.js`, `cache.js`, `providers.js`, `aiService.js`
- [ ] `server/src/routes/aiRoutes.js`

## Frontend (`frontend-eng`)
- [ ] Fix AuthPage -> App user state sync bug
- [ ] Build shared API client, StatusBadge/SeverityBadge, ConfirmModal, StepEditor, AiAssistantPanel, RunHistoryPanel
- [ ] Upgrade BugListPage, BugCreatePage, BugDetailsPage, AiMetricsPage, and design system CSS

## DevOps & Docs (`devops-eng`)
- [ ] Root `package.json`, `eslint.config.js`, `.dockerignore`, `.env.example`
- [ ] Dockerfiles & nginx configs (`demo-app`, `server`, `client`)
- [ ] `docker-compose.yml` & `docker-compose.prod.yml`
- [ ] GitHub Actions `ci.yml` & `cd.yml`
- [ ] `docs/ARCHITECTURE.md`, `docs/DEPLOYMENT.md`, `docs/AI_DESIGN.md`, `README.md`

## QA & Launch (`qa-verifier` & `launch-verifier`)
- [ ] Server unit/route/AI safety/eval test suites pass
- [ ] Client Vitest suites and production Vite build pass
- [ ] Root ESLint passes
- [ ] Docker Compose full-stack build, healthchecks, seed, live smoke & E2E verification
