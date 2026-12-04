import React from "react";
import { AppShell } from "@/components/workspace/AppShell";

export default function PrivacyPage() {
  return (
    <AppShell>
      <div className="space-y-6 max-w-3xl mx-auto">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Privacy, Licensing & Asset Credits</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Personal, educational, non-commercial portfolio project operating without user tracking or mandatory accounts.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-3 text-xs text-[var(--text-secondary)] leading-relaxed">
          <h2 className="font-display text-base font-bold text-[var(--text-primary)]">Privacy Policy</h2>
          <p>
            ORBIT does not collect personal analytics, third-party advertising cookies, or user telemetry. Your browser stores theme and workspace preferences, an offline catalog cache, and a random workspace token. Watchlists and saved settings are stored in the operator&apos;s application database, scoped to that token. Clearing browser storage removes access to that workspace; it does not delete its server records. Anyone with the token can access that workspace. If the optional Groq AI assistant is enabled by the operator, the user&apos;s question, structured orbital context, and relevant reference articles are transmitted to Groq.
          </p>

          <h2 className="font-display text-base font-bold text-[var(--text-primary)] pt-2">Open-Source & Data Credits</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li><strong>Orbital Data:</strong> Public General Perturbations (GP/OMM), SATCAT, and SOCRATES datasets provided by CelesTrak (Dr. T.S. Kelso).</li>
            <li><strong>Earth Imagery:</strong> Natural Earth II public-domain imagery bundled with CesiumJS (Apache-2.0).</li>
            <li><strong>Orbital Computation:</strong> Skyfield (MIT), python-sgp4 (MIT), satellite.js (MIT), SciPy &amp; NumPy (BSD).</li>
            <li><strong>Visualization & UI:</strong> CesiumJS, Three.js, React Three Fiber, Apache ECharts, D3.js, Next.js, and FastAPI.</li>
          </ul>
        </div>
      </div>
    </AppShell>
  );
}
