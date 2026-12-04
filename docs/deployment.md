# Free Deployment Guide

ORBIT is designed for zero-cost personal non-commercial hosting using:

- **Frontend:** Vercel Hobby (`apps/web`)
- **Backend API:** Render Free Web Service (`services/api` via `infrastructure/render.yaml`)
- **Durable Database:** Supabase Free PostgreSQL

## Running deployment

Deployed on **4 December 2026** using the free plans above:

| Component | Public URL | Hosting |
| --- | --- | --- |
| Web application | https://orbit-ebon-seven.vercel.app | Vercel Hobby, project `orbit` |
| API documentation | https://orbit-api-yqca.onrender.com/docs | Render Free, `orbit-api`, Singapore |
| API readiness | https://orbit-api-yqca.onrender.com/api/v1/ready | Checks database connectivity and snapshots |
| PostgreSQL | No public application endpoint | Supabase Free, `ORBIT`, Singapore |

The API uses a dedicated `orbit_api` database login over the IPv4-compatible session pooler with TLS. This role owns the application tables and can run Alembic migrations; it has no superuser, role-creation, or database-creation privileges. Passwords and the administrator token are server-side environment secrets and are not included here.

Vercel automatically deploys pushes to `main`. Render's Git auto-deploy is disabled; backend changes require a manual deployment. No Oracle Cloud services, paid database instances, disks, workers, or paid add-ons are used.

## 1. Supabase Free PostgreSQL

1. Create a free Supabase project and copy its connection string from **Connect**. For a persistent backend on an IPv4-only network, select **Session pooler** on port 5432 and use the provided pooler hostname, with `postgresql+psycopg://` and `sslmode=require`. A dedicated backend role uses `<role>.<project-ref>` as its pooler username. Grant it `CONNECT` on the database and `USAGE, CREATE` on the application schema before running migrations. A direct `db.<ref>.supabase.co:5432` connection requires IPv6 support or the IPv4 add-on. See [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres) and [database roles](https://supabase.com/docs/guides/database/postgres/roles).
2. Run Alembic migrations from local or CI before/during startup:
   ```bash
   cd services/api
   DATABASE_URL="<SUPABASE_URL>" alembic upgrade head
   ```
3. Maintain `DATA_RETENTION_DAYS=30` and `HOSTED_DB_BUDGET_MB=350` to stay safely inside Supabase's 500 MB free database quota.
4. ORBIT uses its FastAPI backend for all database access. Its PostgreSQL migration enables RLS on application tables and revokes direct table access from Supabase's `anon` and `authenticated` roles. Use the table-owning backend role for `DATABASE_URL`; no browser RLS policies are needed. Keep database credentials server-side. The Supabase Data API can also be disabled when unused. See [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

## 2. Render Free Web Service (`services/api`)

Configuration is pre-authored in `infrastructure/render.yaml`:

The running service was created with the Render connector using these same build, start, environment, and Free-plan settings. Its HTTP health-check path was then configured in the Render Dashboard. The Blueprint remains a reusable template; it is not attached as the running service's infrastructure controller.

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
  - The running service uses `CORS_ORIGINS=https://orbit-ebon-seven.vercel.app` and `OMP_NUM_THREADS=1`, `OPENBLAS_NUM_THREADS=1` to bound numerical library threads.
  - Optional: `GROQ_ENABLED=true`, `GROQ_API_KEY=<secret>`

## 3. Vercel Hobby (`apps/web`)

Configuration is pre-authored in `apps/web/vercel.json`:
- **Root Directory:** `apps/web`
- **Install Command:** `cd ../.. && corepack enable pnpm && pnpm install --frozen-lockfile`
- **Build Command:** `pnpm run build`
- **Environment Variable:**
  - `NEXT_PUBLIC_API_URL=https://<your-render-service>.onrender.com`
  - The running frontend uses `NEXT_PUBLIC_API_URL=https://orbit-api-yqca.onrender.com`.
  - `NEXT_PUBLIC_CESIUM_ION_TOKEN=` (leave empty — Natural Earth II tiles are bundled locally under `/public/cesium`)

Use the Node 22 runtime (22.17 or newer) and the pnpm version pinned in the repository. Hosted Vercel builds fail early if `NEXT_PUBLIC_API_URL` is missing. Standard `postgres://` and `postgresql://` database URLs are normalized to the bundled psycopg 3 driver.

## Browser Workspaces and Catalog Imports

The frontend creates a random workspace token in localStorage and sends it as `X-ORBIT-Workspace-Token` for watchlists and saved settings. These records are scoped to that token; keep it private. Production clients must provide it. This is an anonymous browser workspace, without account recovery or cross-device login. Legacy unscoped development records remain in the database and are not exposed through hosted browser workspaces.

Hosted historical imports change shared catalog metadata and require `ORBIT_ADMIN_TOKEN`, even when public deployment is enabled. Enter the token in the History page's import field or use the `X-ORBIT-Admin-Token` request header. Report generation and bounded simulations remain available in public mode.

## 4. Cold-Start & Offline Resilience

- Render Free services sleep after 15 minutes of inactivity and share a workspace allowance of 750 free instance hours per month. The first API request can take about a minute. No keep-alive pings are configured. See [Render Free limits](https://render.com/docs/free).
- Render's filesystem is ephemeral. Database records persist in Supabase; downloaded provider caches may be rebuilt after a restart. Supabase Free has a 500 MB database limit and may pause after a week of inactivity. Back up research data separately. See [Supabase billing](https://supabase.com/docs/guides/platform/billing-on-supabase).
- Vercel Hobby is for personal, non-commercial use. All services remain subject to their providers' free-plan quotas and availability; this is a personal demo with no uptime guarantee. See [Vercel Hobby](https://vercel.com/docs/plans/hobby).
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

### Hosted verification

- Vercel reported the production deployment ready; the public homepage returned HTTP 200.
- Render reported the API live on the Free plan in Singapore. `/api/v1/ready` returned HTTP 200 with a connected database and two snapshots.
- All three Playwright workflows passed against the public Vercel URL: the complete research workflow (including report download and mobile explorer), isolated browser watchlists, and cached exploration during a simulated API 503. No uncaught page errors occurred in the main workflow.
- The API accepted the exact frontend origin and rejected an unrelated CORS origin. Anonymous admin refresh and workspace requests returned HTTP 401.
- PostgreSQL reached migration `0004_foreign_key_indexes`. All 16 application/migration tables have RLS enabled; `anon` and `authenticated` have no direct SELECT grants. The dedicated backend role has no superuser privileges.
- Supabase completed its security, performance, and health checks with no warning or critical findings. Seven missing foreign-key indexes were added. Informational notices for RLS without browser policies are intentional for this backend-only database; newly created indexes may also be reported as unused until their query paths run.
- The database initially occupied approximately 13 MB. Initial Render memory samples stayed below its 512 MiB limit; these are point-in-time observations, not a load-test capacity guarantee.
- GitHub CI passed all three jobs after the database index change, including native PostgreSQL migrations and schema drift validation. See [the verified run](https://github.com/Alok-Yadav25/ORBIT/actions/runs/47331830005) and [current GitHub Actions](https://github.com/Alok-Yadav25/ORBIT/actions).

The demo deliberately retains the included educational fixtures; no automatic live-provider refresh is scheduled. Optional Groq requests remain disabled and were not exercised. To add current provider data, use an authenticated refresh and follow the documented cadence and failure-halt policy.
