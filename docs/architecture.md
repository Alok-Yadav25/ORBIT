# ORBIT System Architecture

ORBIT is implemented as a clean modular monolith connecting a scientific Python backend (`services/api`) with an interactive Next.js frontend (`apps/web`).

## Architectural Separation

1. **Frontend Rendering & High-Frequency Propagation (`apps/web`)**
   - **CesiumJS** renders Earth (locally bundled Natural Earth II tiles, token-free), atmospheric lighting, GPU `PointPrimitiveCollection` markers, orbital paths, and Orbital X-Ray shells.
   - **Browser Web Workers** (`src/workers/propagation.worker.ts`) run `satellite.js` (`json2satrec`) off the main UI thread and transfer `Float64Array` position buffers directly into CesiumJS without triggering React re-renders.
   - **Three.js + React Three Fiber** powers the landing-page Earth scene and the interactive Two-Body Physics Laboratory (`/simulator`).
   - **Apache ECharts** renders stacked altitude shell histograms, heatmaps, inclination histograms, radar comparisons, and close-approach separation curves.
   - **Dexie IndexedDB** caches bounded snapshots locally for offline continuity when the backend is unavailable or sleeping.

2. **Backend Scientific & Data Engine (`services/api`)**
   - **Ingestion & Policy Layer (`app/providers/`, `app/ingestion/`)**: Fetches compressed CCSDS OMM CSV, SATCAT metadata, and SOCRATES CSVs into `.cache/orbital-data`, validates records individually, deduplicates orbital element hashes, and persists snapshots in SQLite (local) or PostgreSQL (hosted).
   - **Orbital & Coordinate Layer (`app/orbital/`, `app/coordinates/`)**: Runs `python-sgp4` and `Skyfield` ITRS transformations (`TEME` → `ITRF/ECEF` → `WGS-84` geodetic), keeping frames explicit.
   - **Analytics, Conjunctions & ML (`app/analytics/`, `app/conjunctions/`, `app/machine_learning/`)**: Bounded population statistics, SciPy scalar close-approach distance refinement, and optional `scikit-learn` exploratory clustering.
   - **Optional Grounded Assistant & Reports (`app/assistant/`, `app/reports/`)**: Deterministic educational reference retrieval + optional Groq LLM grounded strictly in computed backend JSON, plus ReportLab PDF/CSV/JSON exports.
