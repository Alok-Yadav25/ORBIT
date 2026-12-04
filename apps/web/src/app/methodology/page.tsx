import React from "react";
import { AppShell } from "@/components/workspace/AppShell";

export default function MethodologyPage() {
  return (
    <AppShell>
      <div className="space-y-6 max-w-4xl mx-auto">
        <div>
          <div className="text-xs font-mono text-[var(--cyan)]">SCIENTIFIC TRANSPARENCY</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Scientific Methodology & Limitations</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            How ORBIT computes orbital positions, coordinate frames, regimes, close approaches, and where public GP catalogs have inherent limits.
          </p>
        </div>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-3 text-sm">
          <h2 className="font-display text-lg font-bold">1. SGP4 Propagation & Two-Body Mathematics</h2>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            ORBIT propagates CCSDS Orbit Mean-elements Message (OMM) records using NORAD SGP4/SDP4 via{" "}
            <code className="font-mono text-[var(--cyan)]">python-sgp4</code> &amp;{" "}
            <code className="font-mono text-[var(--cyan)]">Skyfield</code> on the backend and{" "}
            <code className="font-mono text-[var(--cyan)]">satellite.js</code> (<code className="font-mono">json2satrec</code>) inside browser Web Workers.
            Approximate two-body descriptive attributes are clearly separated from SGP4 Brouwer mean elements:
          </p>
          <pre className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 font-mono text-xs overflow-x-auto">
{`Orbital Period:      T = 1440 / mean_motion (minutes, n in rev/day)
Semi-major Axis:     a = (mu / n_rad_s^2)^(1/3),  mu = 398600.4418 km^3/s^2
Perigee Radius:      r_p = a * (1 - e)
Apogee Radius:       r_a = a * (1 + e)
WGS-84 Altitudes:    h_p = r_p - 6378.137 km,  h_a = r_a - 6378.137 km`}
          </pre>
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-3 text-sm">
          <h2 className="font-display text-lg font-bold">2. Coordinate Reference Frames</h2>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            SGP4 directly outputs state vectors in the <strong>True Equator Mean Equinox (TEME)</strong> inertial frame. ORBIT never treats raw TEME coordinates as Earth-fixed coordinates. Backend calculations transform TEME to <strong>ITRF/ECEF</strong> and <strong>WGS-84 geodetic latitude/longitude/altitude</strong> using Skyfield&apos;s ITRS frame and built-in Earth orientation parameters. Browser Web Workers use simplified GMST rotation (<code className="font-mono">satellite.gstime</code>) for real-time globe display, yielding sub-kilometer agreement (~30–40 m Earth-rotation offset vs full nutation/polar-motion ITRS).
          </p>
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-3 text-sm">
          <h2 className="font-display text-lg font-bold">3. Educational Orbital Regime Boundaries</h2>
          <ul className="list-disc pl-5 space-y-1.5 text-[var(--text-secondary)] text-xs">
            <li><strong>HEO:</strong> Eccentricity ≥ 0.25 with apogee ≥ 10,000 km or perigee ≤ 2,000 km.</li>
            <li><strong>LEO:</strong> Perigee &lt; 2,000 km and apogee ≤ 2,500 km (or period ≤ 128 min and apogee &lt; 2,000 km).</li>
            <li><strong>Geostationary-Like:</strong> Period within ±15 min of sidereal day (1,436.07 min), inclination ≤ 5°, and eccentricity &lt; 0.01.</li>
            <li><strong>GEO (Geosynchronous):</strong> Period between 1,380 and 1,500 min and eccentricity &lt; 0.02 (outside geostationary inclination/eccentricity box).</li>
            <li><strong>MEO:</strong> 2,000 km ≤ perigee &lt; 33,000 km and period &lt; 1,380 min.</li>
          </ul>
        </section>

        <section className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-6 space-y-2 text-xs text-amber-800 dark:text-amber-200">
          <h2 className="font-display text-base font-bold text-amber-700 dark:text-amber-300">4. Mandatory Scientific Limitations</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>Public GP orbital elements are periodic analytical orbital fits, NOT live radar or optical telemetry feeds.</li>
            <li>Propagating far from an element&apos;s epoch introduces growing atmospheric drag and maneuver uncertainty; ORBIT flags caution beyond 7 days and staleness beyond 30 days.</li>
            <li>Public catalogs omit hundreds of thousands of sub-catalog small debris fragments (&lt; ~10 cm).</li>
            <li>Close-approach miss distance does NOT establish collision probability because covariance and object attitude/geometry are absent.</li>
            <li>ORBIT is strictly educational and is NOT an operational spacecraft navigation, targeting, or collision-avoidance system.</li>
          </ul>
        </section>
      </div>
    </AppShell>
  );
}
