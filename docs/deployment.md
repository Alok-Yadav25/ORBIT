# Zero-Cost Deployment Guide (Prepared Locally — Not Deployed)

ORBIT is designed for zero-cost personal non-commercial hosting using:

- **Frontend:** Vercel Hobby (`apps/web`)
- **Backend API:** Render Free Web Service (`services/api` via `infrastructure/render.yaml`)
- **Durable Database:** Supabase Free PostgreSQL

> **Notice:** No Oracle Cloud services are used. No automatic deployments are enabled. Deploy only after explicit authorization.

## 1. Supabase Free PostgreSQL

1. Create a free Supabase project and copy its connection string from **Connect**. For a persistent backend on an IPv4-only network, select **Session pooler** on port 5432 and use the provided `postgres.<project-ref>` username and pooler hostname, with `postgresql+psycopg://` and `sslmode=require`. A direct `db.<ref>.supabase.co:5432` connection requires IPv6 support or the IPv4 add-on. See [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres).
2. Run Alembic migrations from local or CI before/during startup:
   ```bash
   cd services/api
   DATABASE_URL="<SUPABASE_URL>" alembic upgrade head
   ```
3. Maintain `DATA_RETENTION_DAYS=30` and `HOSTED_DB_BUDGET_MB=350` to stay safely inside Supabase's 500 MB free database quota.
4. ORBIT uses its FastAPI backend for all database access. Its PostgreSQL migration enables RLS on application tables and revokes direct table access from Supabase's `anon` and `authenticated` roles. Use the table-owning backend role for `DATABASE_URL`; no browser RLS policies are needed. Keep database credentials server-side. The Supabase Data API can also be disabled when unused. See [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

## 2. Render Free Web Service (`services/api`)

Configuration is pre-authored in `infrastructure/render.yaml`:
- **Build Command:** `pip install -e "./services/api"`
- **Start Command:** `cd services/api && alembic upgrade head && python ../../scripts/seed_local_db.py && exec uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Health Check:** `/api/v1/ready` (`/api/v1/health` remains a liveness endpoint)
- **Python Runtime:** `.python-version` selects Python 3.12; Render resolves its latest patch release. Remove any conflicting `PYTHON_VERSION` override. See [Render Python versions](https://render.com/docs/python-version).
- **Auto Deploy:** Disabled explicitly with `autoDeployTrigger: "off"`
- **Database Readiness Check:** `/api/v1/ready`
- **Initial Catalog:** An empty database is seeded with the bundled, labeled educational fixtures. Subsequent starts preserve existing snapshots. Authenticated provider refreshes can add current CelesTrak data.
- **Required Env Vars:**
  - `APP_ENV=production`
  - `ALLOW_PUBLIC_DEPLOYMENT=true`
  - `DATABASE_URL=<Supabase PostgreSQL URI>`
  - `ORBIT_ADMIN_TOKEN=<random 32+ char secret>`
  - `CORS_ORIGINS=https://<your-vercel-app>.vercel.app`
  - Optional: `GROQ_ENABLED=true`, `GROQ_API_KEY=<secret>`

## 3. Vercel Hobby (`apps/web`)

Configuration is pre-authored in `apps/web/vercel.json`:
- **Root Directory:** `apps/web`
- **Install Command:** `cd ../.. && corepack enable pnpm && pnpm install --frozen-lockfile`
- **Build Command:** `pnpm run build`
- **Environment Variable:**
  - `NEXT_PUBLIC_API_URL=https://<your-render-service>.onrender.com`
  - `NEXT_PUBLIC_CESIUM_ION_TOKEN=` (leave empty — Natural Earth II tiles are bundled locally under `/public/cesium`)

Use the Node 22 runtime (22.17 or newer) and the pnpm version pinned in the repository. Hosted Vercel builds fail early if `NEXT_PUBLIC_API_URL` is missing. Standard `postgres://` and `postgresql://` database URLs are normalized to the bundled psycopg 3 driver.

## Browser Workspaces and Catalog Imports

The frontend creates a random workspace token in localStorage and sends it as `X-ORBIT-Workspace-Token` for watchlists and saved settings. These records are scoped to that token; keep it private. Production clients must provide it. This is an anonymous browser workspace, without account recovery or cross-device login. Legacy unscoped development records remain in the database and are not exposed through hosted browser workspaces.

Hosted historical imports change shared catalog metadata and require `ORBIT_ADMIN_TOKEN`, even when public deployment is enabled. Enter the token in the History page's import field or use the `X-ORBIT-Admin-Token` request header. Report generation and bounded simulations remain available in public mode.

## 4. Cold-Start & Offline Resilience

- Render free services sleep after inactivity. Never send synthetic traffic pings to bypass sleep policies.
- ORBIT's frontend caches the last loaded catalog in IndexedDB (`Dexie`), displaying an `Offline Cached` indicator while allowing continued globe exploration and Web Worker propagation during backend cold starts.

## 5. Troubleshooting

- **CORS Errors:** Verify `CORS_ORIGINS` on Render matches the exact `https://` origin of your Vercel deployment (no trailing slash).
- **Empty Initial Hosted DB:** Trigger an authenticated initial refresh (`POST /api/v1/admin/data/refresh` with header `X-ORBIT-Admin-Token: <token>`) or run `scripts/seed_local_db.py` pointing `DATABASE_URL` at Supabase.
- **Database Budget:** Imports check PostgreSQL database size or SQLite database plus WAL size against `HOSTED_DB_BUDGET_MB`; the check is a guard, not a quota reservation for concurrent writes. Monitor actual database growth and prune snapshots as needed.
- **429 / Halted CelesTrak Refresh:** Inspect `/api/v1/data/status`; do not repeatedly retry until investigating the provider response.

## Verification on 4 December 2026

The local pre-deployment review completed with:

- 42 backend tests and 11 frontend unit tests passing.
- Three Playwright tests passing against a production Next.js build and a temporary migrated database: the complete application workflow, isolated watchlists in two browsers, and offline catalog recovery during backend 503 responses.
- Ruff, TypeScript, ESLint, and the production build passing.
- Zero known vulnerabilities reported by pnpm audit and pip-audit for the installed project dependencies.
- Render Blueprint validation against Render's published JSON Schema, plus verified rejection of a Vercel build without its API URL.
- SQLite migration and schema drift checks, and execution of the complete PostgreSQL migration SQL in an embedded PostgreSQL engine. All 16 application/migration tables had RLS enabled; client grants were revoked; owner writes worked; anonymous reads, inserts, and updates were denied.
- Rendered PDF report inspection and regression checks for escaped PDF labels, CSV formula protection, bounded uploads/downloads, explicit UTC dates, station group fixtures, worker index stability, and browser workspace isolation.

The GitHub workflow also includes native PostgreSQL migration checks and browser tests. See [GitHub Actions](https://github.com/Alok-Yadav25/ORBIT/actions) for current hosted CI results. No application was deployed. Before release, configure the real database credentials, admin token, frontend/API origins, and verify database connectivity, readiness, provider refresh, and resource usage on the target hosts. Optional Groq requests require a configured key and were not exercised.
