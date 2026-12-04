import React from "react";
import Link from "next/link";
import { AppShell } from "@/components/workspace/AppShell";

export default function DocumentationPage() {
  return (
    <AppShell>
      <div className="space-y-6 max-w-4xl mx-auto">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Technical Documentation</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            System architecture, versioned API endpoints, Web Worker propagation, and local workstation setup.
          </p>
        </div>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-3 text-sm">
          <h2 className="font-display text-lg font-bold">Modular Monolith Architecture</h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            ORBIT separates high-frequency visual propagation from authoritative scientific computations:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-xs text-[var(--text-secondary)]">
            <li><strong>Frontend (Next.js App Router + CesiumJS + Three.js + ECharts):</strong> Renders Natural Earth II 3D Earth with off-main-thread <code className="font-mono">satellite.js</code> Web Workers updating GPU <code className="font-mono">PointPrimitiveCollection</code> buffers via transferable <code className="font-mono">Float64Array</code>s.</li>
            <li><strong>Backend (FastAPI + Skyfield + SGP4 + NumPy/SciPy + scikit-learn):</strong> Handles CelesTrak GP/SATCAT/SOCRATES ingestion, SQLite/PostgreSQL snapshot deduplication, bounded pairwise close-approach optimization, two-body educational simulation, optional Groq AI grounding, and PDF/CSV/JSON report generation.</li>
            <li><strong>Offline Continuity (Dexie IndexedDB):</strong> Stores bounded catalog snapshots locally in the browser so exploration continues transparently if the API is sleeping or unreachable.</li>
          </ul>
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-3 text-sm">
          <h2 className="font-display text-lg font-bold">Key Versioned API Endpoints</h2>
          <pre className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 font-mono text-xs overflow-x-auto">
{`GET  /api/v1/health | /ready | /capabilities
GET  /api/v1/catalog, /catalog/groups, /catalog/{id}, /catalog/{id}/elements, /catalog/{id}/history
GET  /api/v1/data/status, /data/snapshots, /data/snapshots/{id}
POST /api/v1/data/upload | /api/v1/admin/data/refresh
POST /api/v1/orbits/propagate | /trajectory | /ground-track | /compare | /passes | /passes/ics
GET  /api/v1/analytics/overview | /altitudes | /inclinations | /regimes | /debris | /data-quality
GET  /api/v1/conjunctions/reports | /conjunctions/cdm/sample
POST /api/v1/conjunctions/educational-analysis | /screen-catalog | /cdm/analyze | /cdm/upload
POST /api/v1/simulation/orbit | /simulation/compare | /simulation/maneuver
POST /api/v1/snapshots/compare | /ml/cluster | /assistant/chat | /reports/generate`}
          </pre>
          <p className="text-xs text-[var(--text-secondary)]">
            Interactive OpenAPI Swagger UI is available locally at <code className="font-mono text-[var(--cyan)]">http://127.0.0.1:8000/docs</code>.
          </p>
        </section>

        <div className="flex flex-wrap gap-3 text-xs">
          <Link href="/methodology" className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 hover:border-[var(--primary)]">
            Scientific Methodology
          </Link>
          <Link href="/data-sources" className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 hover:border-[var(--primary)]">
            Data Sources & Policy
          </Link>
          <Link href="/knowledge" className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 hover:border-[var(--primary)]">
            Space Knowledge Library
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
