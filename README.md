<img width="1383" height="841" alt="Screenshot 2026-12-04 at 5 43 32 PM" src="https://github.com/user-attachments/assets/9ab4186a-18a7-4452-83e9-f9f019ca0d8f" />
<img width="1374" height="848" alt="Screenshot 2026-12-04 at 5 44 23 PM" src="https://github.com/user-attachments/assets/a59a0a2d-3eeb-4bb2-98f0-d563f14d06b8" />
<img width="1367" height="832" alt="Screenshot 2026-12-04 at 5 43 46 PM" src="https://github.com/user-attachments/assets/5157d582-72dd-48fc-9382-5b2dc9fbf066" />

# ORBIT - Space Debris Intelligence Platform

**Beyond the atmosphere. Into the intelligence of space.**

[![Continuous integration](https://github.com/Alok-Yadav25/ORBIT/actions/workflows/ci.yml/badge.svg)](https://github.com/Alok-Yadav25/ORBIT/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)

ORBIT is a personal, educational space-debris and orbital-mechanics workstation. It brings public orbital catalogs, a 3D Earth explorer, satellite propagation, debris analytics, close-approach analysis, and physics simulations into one research workspace.

The core application runs locally with SQLite and included fixtures. **No API keys, paid globe service, cloud database, or Docker installation are required for the default local setup.** An optional Groq integration adds AI explanations; deterministic reference answers remain available without it.

> Positions are orbital model estimates, not live radar measurements. ORBIT is for education and research, not spacecraft navigation or operational collision avoidance.

## Live deployment

**[Open ORBIT](https://orbit-ebon-seven.vercel.app)** · **[API documentation](https://orbit-api-yqca.onrender.com/docs)** · **[API readiness](https://orbit-api-yqca.onrender.com/api/v1/ready)**

| Component | Provider and plan | Location / link |
| --- | --- | --- |
| Next.js frontend | Vercel Hobby | [orbit-ebon-seven.vercel.app](https://orbit-ebon-seven.vercel.app) |
| FastAPI backend | Render Free Web Service | Singapore · [orbit-api-yqca.onrender.com](https://orbit-api-yqca.onrender.com/docs) |
| Durable PostgreSQL database | Supabase Free | Singapore · private backend connection |

The public demo starts with **560 labeled educational fixture objects** and two snapshots. Provider refreshes require the administrator token. Render Free sleeps after inactivity, so the first API request can take about a minute. The browser can reuse a previously cached catalog while the API wakes up. All three components use free plans; no paid add-ons are configured.

## Contents

- [Live deployment](#live-deployment)
- [What you can do](#what-you-can-do)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Repository structure](#repository-structure)
- [Run locally](#run-locally)
- [Configuration](#configuration)
- [Typical research workflow](#typical-research-workflow)
- [API examples](#api-examples)
- [Tests and development workflow](#tests-and-development-workflow)
- [Optional Docker setup](#optional-docker-setup)
- [Deployment](#deployment)
- [Troubleshooting](#troubleshooting)
- [Scientific limitations](#scientific-limitations)
- [Documentation and credits](#documentation-and-credits)

## What you can do

| Workspace | Features | Route |
| --- | --- | --- |
| Orbital explorer | Rotate a Cesium Earth, filter catalog objects, inspect propagated position and speed, display orbital paths, and move the simulation clock forward or backward. A 2D fallback is available. | `/explore` |
| Object catalog and profiles | Search names or NORAD IDs; filter orbital populations; inspect elements, provenance, epoch age, and object history. | `/catalog`, `/objects/[id]` |
| Ground tracks and passes | Plot Earth-fixed tracks, inspect observer geometry, predict overhead passes, and export an iCalendar schedule. | `/ground-tracks` |
| Debris intelligence | Explore debris populations, altitude shells, fragmentation groups, and Gabbard diagrams. | `/debris` |
| Population analytics | Compare altitude, inclination, orbital regimes, catalog composition, and data quality. | `/analytics` |
| Orbit comparison | Compare selected objects and their orbital characteristics. | `/compare` |
| Close approaches | Refine pairwise minimum separation, screen a target against a bounded catalog subset, and inspect encounter geometry. | `/conjunctions` |
| CDM inspection | Import CCSDS CDM KVN/XML or load a sample; inspect covariance ellipsoids and the simplified educational probability model. | `/conjunctions` |
| Physics simulator | Change orbital elements; explore LEO, MEO, GEO, and highly elliptical presets; try approximate J2/drag effects and Hohmann maneuver planning. | `/simulator` |
| Snapshot time machine | Compare stored element snapshots and import historical TLE or OMM CSV/JSON files. Hosted imports require an admin token. | `/history` |
| Experimental ML | Explore K-means, DBSCAN, and Isolation Forest results for orbital features. These results do not predict collisions. | `/ml-lab` |
| Research reports | Download catalog, debris, or object-profile reports as JSON, CSV, or PDF. | `/reports` |
| Personal workspace | Save watchlists, notes, theme, accessibility palette, time format, and rendering preferences. | `/watchlist`, `/settings` |
| Reference and assistant | Read curated orbital-mechanics articles and ask context-grounded questions, with optional Groq responses. | `/knowledge`, `/assistant` |

Help, methodology, data-source, documentation, and privacy pages are included in the application.

## How it works

```mermaid
flowchart TD
    Public["CelesTrak GP / SATCAT / SOCRATES"] --> Provider["Allowlisted provider client: refresh cadence and failure halt"]
    Provider --> Cache["Server CSV cache"]
    Fixtures["Included educational fixtures"] --> Ingest
    Upload["Historical TLE / OMM imports"] --> Ingest
    Cache --> Ingest["Validate, deduplicate elements, and save snapshots"]
    Ingest --> DB[("SQLite locally / PostgreSQL when hosted")]
    DB --> API["FastAPI REST API"]
    API --> Science["SGP4, Skyfield, analytics, conjunctions, simulations, and ML"]
    Science --> API
    API --> Web["Next.js research workspace"]
    Web --> Worker["satellite.js Web Worker"]
    Worker --> Globe["CesiumJS Earth and object positions"]
    Web <--> Offline["Dexie / IndexedDB catalog cache"]
    API --> Export["JSON / CSV / PDF reports"]
    API --> Assistant["Reference answers and optional Groq"]
```

1. **Acquire and validate data.** The backend loads included fixtures, imports user files, or downloads public CelesTrak data. Provider requests follow configured refresh intervals and halt after unsuccessful responses. Browsers contact ORBIT, not CelesTrak directly.
2. **Preserve orbital snapshots.** SQLAlchemy stores catalog objects, deduplicated orbital elements, snapshot membership, provenance, and analysis records. Alembic manages schema migrations.
3. **Calculate orbital states.** Python SGP4 and Skyfield provide backend propagation and coordinate transformations. Results identify their frame, units, source epoch, and limitations.
4. **Keep the globe responsive.** A browser Web Worker propagates catalog elements with `satellite.js` and transfers `Float64Array` position buffers to the globe. Updating every marker does not require React to render them again.
5. **Support research tools.** API endpoints power analytics, pass predictions, close approaches, simulations, ML exploration, reports, and reference answers.
6. **Recover from backend outages.** The explorer caches a bounded catalog in IndexedDB. Previously cached objects can still be explored and propagated during network failures or backend cold starts. Features requiring backend calculations still need the API.

### Browser workspace isolation

The frontend creates a random workspace token and stores it in localStorage. Watchlists and saved settings are scoped to that token on the backend. This is an anonymous browser workspace, without account recovery or cross-device login: clearing browser storage removes access to that workspace, and anyone possessing the token can access it.

Hosted catalog imports and provider refreshes are administrator operations. PostgreSQL migrations enable row-level security and revoke direct Supabase browser-role access to backend tables.

## Tech stack

| Area | Technologies | Purpose |
| --- | --- | --- |
| Web application | Next.js 15 App Router, React 19, TypeScript | Routing, application UI, and typed client code |
| Styling and interaction | Tailwind CSS 4, shared design tokens, Radix UI, Lucide, Motion, GSAP | Themes, controls, icons, and animation |
| Earth and 3D scenes | CesiumJS, Three.js, React Three Fiber, Drei | Earth visualization, orbital scenes, and simulations |
| Charts | Apache ECharts, D3.js | Scientific charts and data visualization |
| Browser state and data | Zustand, TanStack Query, Dexie | Workspace state, API caching, and IndexedDB persistence |
| Browser orbital computation | satellite.js, Web Workers | SGP4 propagation outside the main UI thread |
| API | Python 3.12, FastAPI, Uvicorn, Pydantic | Validated REST endpoints and configuration |
| Orbital science | python-sgp4, Skyfield, NumPy, SciPy | Propagation, coordinate frames, numerical analysis, and simulation |
| Database | SQLAlchemy 2, Alembic, SQLite, PostgreSQL, psycopg 3 | Persistence and schema migrations |
| Experimental ML | scikit-learn | Clustering and statistical outlier exploration |
| Reports and assistant | ReportLab, curated reference articles, optional Groq SDK | Report generation and contextual explanations |
| Quality and CI | pytest, Ruff, Vitest, Testing Library, ESLint, Playwright, GitHub Actions | Scientific, API, UI, browser, build, and migration checks |

JavaScript dependencies are recorded in `pnpm-lock.yaml`. The root `package.json` pins pnpm, `.nvmrc` selects Node 22, and `.python-version` selects Python 3.12.

## Repository structure

```text
ORBIT/
├── apps/web/                  # Next.js application
│   ├── src/app/               # Research pages and routes
│   ├── src/components/        # Globe, charts, simulations, and UI
│   ├── src/lib/               # API client and IndexedDB cache
│   ├── src/stores/            # Zustand workspace and clock state
│   ├── src/workers/           # Browser SGP4 propagation worker
│   └── tests/                 # Vitest and Playwright tests
├── services/api/
│   ├── app/                   # API, ingestion, orbital science, and reports
│   ├── migrations/            # Alembic database migrations
│   └── tests/                 # Backend tests and scientific regressions
├── packages/contracts/        # Shared TypeScript contracts
├── packages/design-tokens/    # Shared theme and classification colors
├── fixtures/                  # Curated catalog and synthetic test scenarios
├── scripts/                   # Asset preparation, seeding, and benchmarks
├── infrastructure/render.yaml # Prepared Render backend configuration
├── docs/                      # Architecture, science, sources, and deployment
├── .github/workflows/ci.yml   # Automated verification
├── .env.example               # Safe configuration template
├── docker-compose.yml         # Optional container setup
└── Makefile                   # Local development commands
```

Local databases, downloaded provider caches, dependencies, generated Cesium assets, browser test artifacts, and real `.env` files are excluded from Git.

## Run locally

### Prerequisites

- **Git** to clone the repository.
- **Node.js 22.17 or newer within the Node 22 release line.** If using nvm, run `nvm install` and `nvm use` in the repository.
- **pnpm 10.34.9**, selected by the root `packageManager` field. Corepack can activate it.
- **Python 3.12** and **uv** for the backend environment. `uv python install 3.12` can install the Python runtime.
- **Make** and a POSIX shell on macOS/Linux, or WSL on Windows. Manual commands are provided below.

Installation references: [Node.js](https://nodejs.org/en/download), [pnpm](https://pnpm.io/installation), and [uv](https://docs.astral.sh/uv/getting-started/installation/).

### Quick start

```bash
git clone https://github.com/Alok-Yadav25/ORBIT.git
cd ORBIT

# If using nvm:
nvm install
nvm use

# If using Corepack to manage pnpm:
corepack enable
pnpm --version

uv python install 3.12
make setup
make dev
```

If the required Node and pnpm versions are already installed, skip the nvm/Corepack commands.

`make setup` creates `.venv`, installs Python and JavaScript dependencies, copies Cesium assets into the frontend's public directory, creates `.env` if absent, runs migrations, and seeds the local database. A fresh checkout starts with the included educational fixtures; live downloaded catalogs are not committed.

| Service | Local address |
| --- | --- |
| Application | <http://localhost:3000> |
| Backend API | <http://127.0.0.1:8000> |
| Interactive API documentation | <http://127.0.0.1:8000/docs> |
| Liveness | <http://127.0.0.1:8000/api/v1/health> |
| Database readiness | <http://127.0.0.1:8000/api/v1/ready> |

Stop development processes with `Ctrl+C`. You can also run `make dev-api` and `make dev-web` in separate terminals.

### Manual setup without Make

Run these commands from the repository root in a POSIX shell:

```bash
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -e "./services/api[dev]"
pnpm install --frozen-lockfile
node scripts/prepare_cesium_assets.mjs
mkdir -p .data .cache/orbital-data

# Copy the example only if there is no existing configuration.
if [ ! -f .env ]; then cp .env.example .env; fi

(cd services/api && ../../.venv/bin/alembic upgrade head)
.venv/bin/python scripts/seed_local_db.py
```

Start the backend in one terminal:

```bash
.venv/bin/uvicorn app.main:app --app-dir services/api --host 127.0.0.1 --port 8000 --reload
```

Start the frontend in another:

```bash
pnpm --filter @orbit/web dev
```

These commands also work in WSL. Native Windows virtual environments use different executable paths; WSL avoids those path differences.

## Configuration

The backend reads the root `.env`; start with [.env.example](.env.example). Default settings support local SQLite development.

| Variable | Default / example | Use |
| --- | --- | --- |
| `APP_ENV` | `development` | Runtime mode: development, test, or production |
| `DATABASE_URL` | `sqlite:///./.data/orbit.db` | Local SQLite or hosted PostgreSQL connection |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Allowed frontend origins |
| `ORBITAL_DATA_CACHE_DIR` | `./.cache/orbital-data` | Downloaded provider data |
| `ORBIT_ADMIN_TOKEN` | Empty locally | Required for hosted admin operations and historical imports |
| `GP_REFRESH_MIN_HOURS` | `2` | Minimum GP refresh interval |
| `SATCAT_REFRESH_MIN_HOURS` | `24` | Minimum SATCAT refresh interval |
| `SOCRATES_REFRESH_MIN_HOURS` | `8` | Minimum SOCRATES refresh interval |
| `MAX_PROPAGATION_OBJECTS` | `2000` | Backend batch propagation cap |
| `MAX_VISIBLE_OBJECTS` | `10000` | Server catalog response cap; the browser defaults to 2,000 visible objects |
| `MAX_CONCURRENT_ANALYSIS_JOBS` | `1` | Heavy analysis concurrency limit |
| `MAX_UPLOAD_BYTES` | `5242880` | Historical-file upload limit: 5 MiB |
| `DATA_RETENTION_DAYS` | `30` | Snapshot retention configuration |
| `HOSTED_DB_BUDGET_MB` | `350` | Import database-size guard |
| `ML_LAB_ENABLED` | `true` | Enables experimental clustering |
| `GROQ_ENABLED` | `false` | Enables optional external AI responses |
| `GROQ_API_KEY` | Empty | Optional server-side Groq credential |
| `ALLOW_PUBLIC_DEPLOYMENT` | `false` | Controls public persistent writes in production; deployment itself is a separate step |

### Configure a different API address

Next.js reads frontend variables from its process environment or `apps/web/.env.local`, rather than the backend's root `.env`. For a custom API, create:

```dotenv
# apps/web/.env.local
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
```

Restart the development frontend after changing it. Production `NEXT_PUBLIC_*` values are embedded at build time, so changing the API origin requires rebuilding. Keep database passwords, admin tokens, and `GROQ_API_KEY` out of `NEXT_PUBLIC_*` variables.

`NEXT_PUBLIC_CESIUM_ION_TOKEN` is not required: the explorer uses locally bundled Natural Earth II imagery.

### Optional AI assistant

Set `GROQ_ENABLED=true` and `GROQ_API_KEY` in the backend environment to enable the external model. Without them, the assistant returns deterministic answers grounded in the reference library and available orbital context. When enabled, the question, structured context, and relevant reference articles are sent to Groq. See the in-app privacy page for workspace storage details.

## Typical research workflow

1. **Start with the included dataset.** Open the home page, then launch the explorer. Check the dataset label and epoch to identify the snapshot being shown.
2. **Find an object.** Search for `25544` (ISS) or filter by classification, catalog group, altitude, or inclination. Open its profile for orbital elements and provenance.
3. **Explore time.** Pause playback, adjust its speed, or choose another time. Future positions remain model estimates, and stale-element warnings matter.
4. **Inspect populations.** Use Analytics and Debris to compare regimes, altitude shells, inclination distributions, and fragmentation groups.
5. **Study geometry.** Open Ground Tracks for observer passes, Compare for orbital characteristics, or Conjunctions for pair analysis and bounded catalog screening.
6. **Experiment with physics.** Change a simulated orbit, compare presets, and try the educational maneuver planner. Simulation parameters describe hypothetical orbits.
7. **Save research.** Add objects and notes to a watchlist, inspect historical snapshots, and export a JSON, CSV, or PDF report.
8. **Refresh public data when needed.** In Settings, choose a provider group and run a policy-compliant refresh. Supply the admin token when configured. Imports are available in History; hosted imports require admin authorization.

The fixture baseline used by snapshot comparisons is a deliberately modified educational baseline, not an independently observed historical measurement.

## API examples

All routes are under `/api/v1`. The running backend's [OpenAPI documentation](http://127.0.0.1:8000/docs) is the complete, generated endpoint reference.

Check readiness and search the catalog:

```bash
curl http://127.0.0.1:8000/api/v1/ready
curl "http://127.0.0.1:8000/api/v1/catalog?q=25544&limit=10"
```

Calculate an object's trajectory:

```bash
curl --request POST http://127.0.0.1:8000/api/v1/orbits/trajectory \
  --header "Content-Type: application/json" \
  --data '{"norad_cat_id":25544,"duration_minutes":95,"step_seconds":60}'
```

Refresh the station group and SATCAT metadata on a default local setup with no admin token configured:

```bash
curl --request POST http://127.0.0.1:8000/api/v1/admin/data/refresh \
  --header "Content-Type: application/json" \
  --data '{"groups":["stations"],"include_satcat":true}'
```

If `ORBIT_ADMIN_TOKEN` is configured, also send `X-ORBIT-Admin-Token` with the token. Hosted admin operations always require it. Watchlist/settings clients in production additionally need a private `X-ORBIT-Workspace-Token`; the web frontend manages that token automatically.

| API area | Representative endpoints |
| --- | --- |
| Catalog and data | `GET /catalog`, `GET /catalog/{id}`, `GET /data/status`, `GET /data/snapshots` |
| Orbital mechanics | `POST /orbits/propagate`, `/orbits/trajectory`, `/orbits/ground-track`, `/orbits/passes` |
| Analytics | `GET /analytics/overview`, `/analytics/altitudes`, `/analytics/debris`, `/analytics/data-quality` |
| Conjunctions | `POST /conjunctions/educational-analysis`, `/conjunctions/screen-catalog`, `/conjunctions/cdm/analyze` |
| Simulation | `POST /simulation/orbit`, `/simulation/compare`, `/simulation/maneuver` |
| Research tools | `POST /snapshots/compare`, `/ml/cluster`, `/assistant/chat`, `/reports/generate` |
| Workspace | `GET/POST /watchlists`, `GET/PUT /settings` |

## Tests and development workflow

| Command | What it does |
| --- | --- |
| `make setup` | Install dependencies, prepare assets, migrate, and seed local data |
| `make dev` | Start the API and web development servers |
| `make dev-api` / `make dev-web` | Run one development service |
| `make migrate` | Upgrade the configured database to the latest Alembic revision |
| `make seed-fixtures` | Seed an empty database with fixtures and any available local provider cache |
| `make lint` | Run Ruff, TypeScript, and ESLint |
| `make test` | Run backend pytest and frontend Vitest suites |
| `make test-api` / `make test-web` | Run one test suite |
| `make build` | Prepare Cesium assets and build the production frontend |
| `make test-e2e` | Run Playwright against isolated API data and a production frontend |

Install a browser before the first end-to-end run:

```bash
pnpm --filter @orbit/web exec playwright install chromium
# On Linux, use --with-deps when system browser dependencies are needed.
make test-e2e
```

Stop `make dev` first: the default browser harness needs ports **3000** and **8000**. It starts its own servers and creates a temporary migrated fixture database, leaving the local research database untouched. `PLAYWRIGHT_BASE_URL` is an optional override for testing an already running environment.

### Verification and CI

The pre-deployment review on **4 December 2026** passed **42 backend tests, 11 frontend unit tests, and 3 browser workflows**, along with lint, type checks, production build, migration checks, and dependency audits. These are recorded local results; the CI badge shows the current GitHub workflow status.

After deployment, **all three browser workflows also passed against the public Vercel application**: the research workflow, private browser watchlists, and offline catalog recovery. The hosted API passed database readiness and access-control checks. See the [hosted verification details](docs/deployment.md#hosted-verification).

GitHub Actions runs three jobs for pushes and pull requests targeting `main`:

1. **Backend:** install Python dependencies, lint, run pytest, migrate a PostgreSQL service, and check schema drift.
2. **Frontend:** install the frozen pnpm lockfile, typecheck/lint, run Vitest, and build Next.js.
3. **Browser:** install Chromium, start the isolated production test environment, and exercise the research workflow, browser workspace isolation, and offline recovery. Failure artifacts are uploaded for inspection.

There are no deployment jobs in the workflow. A normal contribution workflow is to create a branch, make a focused change, run the relevant checks, and open a pull request against `main`.

## Optional Docker setup

The default local workflow does not need Docker. To use the provided development Compose stack:

```bash
mkdir -p .data .cache/orbital-data
docker compose up --build
```

On a fresh database, seed fixtures from another terminal:

```bash
docker compose exec api python /app/scripts/seed_local_db.py
```

The frontend is available at `http://localhost:3000` and the API at `http://127.0.0.1:8000`. Compose mounts the local database/cache directories and runs the frontend in development mode. Stop it with `docker compose down`.

## Deployment

ORBIT is deployed on **Vercel Hobby + Render Free + Supabase Free**. The live links and hosting locations are listed [above](#live-deployment). The API and database share the Singapore region; the frontend is served through Vercel's CDN.

See the [deployment guide](docs/deployment.md) for the running configuration, setup instructions, environment variables, database connection modes, migrations, row-level security, readiness checks, verification results, and free-plan limitations.

Vercel deploys frontend changes pushed to `main`. Render automatic deployments are disabled: trigger its API deployment manually after backend changes pass CI. API startup runs current Alembic migrations and seeds fixtures only when the catalog is empty. Vercel builds reject a missing `NEXT_PUBLIC_API_URL`. Keep database credentials and the admin token in Render's environment settings.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Unsupported Node version or native dependency errors | Run Node 22.17+ within the 22 release line, then reinstall with the pinned pnpm version. |
| `uv`, `pnpm`, or `make` is missing | Install the prerequisites above, or use the manual setup commands where applicable. |
| Empty catalog on a fresh installation | Run `make migrate` and `make seed-fixtures`; check `/api/v1/data/status`. A provider refresh is a separate action. |
| Backend unreachable or CORS error | Confirm port 8000 is running, verify `CORS_ORIGINS`, and check the frontend API address. |
| Editing root `.env` does not change the frontend API | Use `apps/web/.env.local` or the frontend process environment; restart or rebuild Next.js. |
| Missing globe assets | Run `node scripts/prepare_cesium_assets.mjs`; check WebGL support or use the 2D fallback. |
| Provider refresh returns 429 or is halted | Inspect `/api/v1/data/status`, observe the refresh interval, and investigate provider failures before clearing a halt. |
| Hosted import returns 401/403 | Enter the configured admin token in History or send the admin header. |
| Production startup reports missing migrations | Run `alembic upgrade head` from `services/api` against the intended database. |
| Playwright cannot find a browser or bind a port | Install Chromium and stop local services using ports 3000/8000 before the default end-to-end run. |
| Offline mode has no objects | Visit the explorer while the API is available first so a catalog can be cached. |

## Scientific limitations

- Public GP elements are analytical orbital fits. Propagated positions are estimates, and accuracy decreases as the target time moves away from the source epoch.
- A close-approach distance is not a collision probability. GP elements do not provide the covariance and object geometry needed for operational risk assessment.
- The CDM probability display uses an educational R-N projection with stated frame and relative-velocity assumptions; it is not a general operational CDM risk calculation.
- The simulator models hypothetical orbits. Its optional J2 and drag effects are approximations rather than a complete mission dynamics model.
- Snapshot absence does not establish decay or destruction. Names and SATCAT classifications use current shared metadata, so historical classification-change counts are unavailable.
- Experimental ML clusters and outliers describe feature distributions; they do not identify hazardous objects or forecast collisions.

Read the full [scientific limitations](docs/scientific-limitations.md) and [orbital mechanics notes](docs/orbital-mechanics.md) before interpreting results.

## Documentation and credits

- [System architecture](docs/architecture.md)
- [Orbital mechanics and coordinate frames](docs/orbital-mechanics.md)
- [Data sources and provider policies](docs/data-sources.md)
- [Scientific limitations](docs/scientific-limitations.md)
- [Measured performance](docs/performance.md)
- [Deployment and pre-deployment verification](docs/deployment.md)

Public orbital data comes from **CelesTrak GP/OMM, SATCAT, and SOCRATES**. The globe uses **Natural Earth II** imagery bundled with CesiumJS. Computation and visualization build on the open-source projects listed in the tech stack; their respective licenses and credits apply.

**Plus Jakarta Sans, Space Grotesk, and JetBrains Mono** are bundled locally from the [Google Fonts repository](https://github.com/google/fonts) so builds do not need to download fonts. Their SIL Open Font License notices are included alongside the font files in [`apps/web/src/assets/fonts`](apps/web/src/assets/fonts).

Created by [Alok Yadav](https://github.com/Alok-Yadav25).

## License

ORBIT's source code is available under the [MIT License](LICENSE). Provider data and third-party assets remain subject to their own terms and licenses. The project is intended as a personal, educational, non-commercial research workstation.
