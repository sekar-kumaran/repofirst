# ReproFirst Deployment Guide

This guide covers deploying ReproFirst using Docker Compose, as well as blueprints for managed platforms (Render, Railway, Fly.io) and a hardened single VPS.

## 1. Required Environment Variables Checklist

| Variable | Required in Prod | Default | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | Set to `production` |
| `PORT` | No | `5000` | Express listen port |
| `TRUST_PROXY` | Yes (behind proxy) | `0` | Set to `1` behind Nginx / PaaS load balancer |
| `LOG_LEVEL` | No | `info` | `fatal`, `error`, `warn`, `info`, `debug` |
| `MONGODB_URI` | Yes | `mongodb://mongo:27017/reprofirst` | Use authenticated URI or MongoDB Atlas SRV string |
| `MONGO_ROOT_USERNAME` | Prod Compose | *(empty)* | Required by `docker-compose.prod.yml` |
| `MONGO_ROOT_PASSWORD` | Prod Compose | *(empty)* | Required by `docker-compose.prod.yml` |
| `JWT_SECRET` | Yes | *(none)* | Random secret >= 32 characters |
| `JWT_EXPIRES_IN` | No | `7d` | Token TTL |
| `CLIENT_ORIGINS` | Yes | `http://localhost:8080,http://localhost:5173` | Comma-separated exact HTTPS origins |
| `VITE_API_BASE_URL` | Build-time | `/api` | Use `/api` when reverse-proxied or full API URL if split |
| `DEMO_APP_URL` | Yes | `http://demo-app:4173` | Target origin allowed by the Playwright origin guard |
| `SCREENSHOT_DIR` | No | `/app/screenshots` | Back with persistent volume |
| `RUNNER_STEP_TIMEOUT_MS` | No | `5000` | Per-step Playwright timeout |
| `RUNNER_RUN_TIMEOUT_MS` | No | `25000` | Overall run timeout |
| `MAX_CONCURRENT_RUNS` | No | `2` | Size according to container RAM (approx. 350–512 MB per concurrent browser) |
| `DEVELOPER_INVITE_CODE` | Optional | *(empty)* | Required to self-register as `developer` |
| `SEED_PASSWORD` | Dev only | *(empty)* | Seed script refuses to run with defaults in `NODE_ENV=production` |
| `AI_ENABLED` | No | `true` | Toggle AI endpoints on/off |
| `AI_PROVIDER` | No | `auto` | `auto` \| `gemini` \| `openai` \| `ollama` \| `fallback` |
| `AI_MODEL_FAST` | Optional | Provider default | Override fast-tier model |
| `AI_MODEL_SMART` | Optional | Provider default | Override smart-tier model |
| `AI_EMBEDDING_MODEL` | Optional | Provider default | Override embedding model |
| `GEMINI_API_KEY` | Optional | *(empty)* | Enables Gemini provider |
| `OPENAI_API_KEY` | Optional | *(empty)* | Enables OpenAI provider |
| `OLLAMA_BASE_URL` | Optional | *(empty)* | Enables self-hosted Ollama (e.g. `http://ollama:11434`) |

Generate a strong `JWT_SECRET`:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

## 2. Docker Compose (Local & Production VPS)

### Local

```bash
cp .env.example .env
# Edit .env and set JWT_SECRET and SEED_PASSWORD
docker compose config -q
docker compose up --build -d
docker compose ps
docker compose exec -T server node src/scripts/seed.js
```

### Hardened Production VPS (Docker Compose v2.24+)

`docker-compose.prod.yml` adds `restart: unless-stopped`, CPU/memory resource limits, JSON log rotation, `no-new-privileges`, `/tmp` tmpfs, disables `SEED_PASSWORD`, enforces required Mongo/JWT secrets, and removes direct host port exposure on MongoDB (`ports: !reset []`).

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d
```

Place a TLS-terminating reverse proxy (Caddy, Traefik, or host Nginx + Certbot) in front of the `client` container (`127.0.0.1:8080`) so external traffic uses HTTPS. Do not expose port `27017` or `5000` publicly on the firewall.

## 3. Managed Platform Blueprints

### Render

Create a Blueprint (`render.yaml`) or configure 3 services plus MongoDB Atlas:

1. **`reprofirst-demo`** (Static Site):
   - Root directory: `demo-app`
   - Publish directory: `.`
2. **`reprofirst-server`** (Web Service — Docker):
   - Root directory: `server`
   - Dockerfile path: `Dockerfile`
   - Instance size: at least **1 GB–2 GB RAM** (Chromium needs headroom)
   - Health check path: `/api/health/ready`
   - Persistent disk: mount at `/app/screenshots` (1 GB+)
   - Set `DEMO_APP_URL` to the `reprofirst-demo` HTTPS URL, `TRUST_PROXY=1`, `CLIENT_ORIGINS` to the client URL, and `MONGODB_URI` to MongoDB Atlas.
3. **`reprofirst-client`** (Static Site or Docker Web Service):
   - Build command: `npm ci && npm run build` (root: `client`)
   - Publish directory: `dist`
   - Build env: `VITE_API_BASE_URL=https://<server-host>/api`
   - Add SPA rewrite rule `/* -> /index.html` (200).

### Railway

1. Provision a **MongoDB** plugin (or MongoDB Atlas).
2. Add services from the same repo using root Dockerfiles:
   - `demo-app/Dockerfile` (internal networking or public URL)
   - `server/Dockerfile` (attach volume at `/app/screenshots`, health check `/api/health/ready`, internal `DEMO_APP_URL=http://demo-app.railway.internal:4173`)
   - `client/Dockerfile` (set `VITE_API_BASE_URL` build arg; note that `client/nginx.conf` proxies `/api/` to `http://server:5000`—update upstream hostname if Railway service name differs, or pass the server's public URL as `VITE_API_BASE_URL`).

### Fly.io

1. Launch `demo-app`: `fly launch --dockerfile demo-app/Dockerfile --internal-port 4173`
2. Launch `server`:
   - `fly launch --dockerfile server/Dockerfile --internal-port 5000`
   - Create a volume: `fly volumes create screenshots_data --size 1` and mount at `/app/screenshots` in `fly.toml`.
   - Scale VM memory to at least `1024mb` (`shared-cpu-2x`).
   - Configure HTTP health check on `/api/health/ready`.
   - Set secrets with `fly secrets set JWT_SECRET=... MONGODB_URI=... DEMO_APP_URL=http://<demo-app>.internal:4173 CLIENT_ORIGINS=...`.
3. Launch `client`: `fly launch --dockerfile client/Dockerfile --internal-port 80 --build-arg VITE_API_BASE_URL=https://<server>.fly.dev/api`.

## 4. CI/CD Integration

- **CI (`.github/workflows/ci.yml`)**: Runs on pushes and PRs to `main` — ESLint + `npm audit`, server tests & AI evals (with `mongo:7` service), client tests & build, full Playwright E2E suite (uploading `playwright-report/` on failure), Docker Compose validation, and Docker image builds scanned by Trivy.
- **CD (`.github/workflows/cd.yml`)**: Runs after CI succeeds on `main` or on `v*.*.*` tags — builds and pushes GHCR images:
  - `ghcr.io/<owner>/<repo>-server`
  - `ghcr.io/<owner>/<repo>-client`
  - `ghcr.io/<owner>/<repo>-demo-app`
- Optional GitHub Environment (`production`) configuration:
  - Secret: `PRODUCTION_DEPLOY_WEBHOOK_URL`
  - Variable: `PRODUCTION_API_URL` (for automatic `/api/health/ready` smoke testing after deploy)
  - Variable: `PRODUCTION_URL`
