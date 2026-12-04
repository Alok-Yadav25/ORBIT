import React from "react";
import Link from "next/link";
import {
  Globe2,
  Compass,
  Orbit,
  Radio,
  ShieldAlert,
  Sparkles,
  FileDown,
  Database,
  Clock,
  ArrowRight,
  KeyRound,
  AlertCircle,
} from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";

const WORKFLOWS = [
  {
    icon: Globe2,
    step: "01",
    title: "Search & Explore Orbits in 3D",
    href: "/explore",
    cta: "Open 3D Explorer",
    points: [
      "Press ⌘K anywhere or use the Explorer search box to jump to any cataloged object across all 21,000+ entries.",
      "Switch between Earth-fixed (ECEF), WGS-84 Ground Track, or combined orbit curves and scrub UTC time forward or backward.",
      "Inspect perigee/apogee markers, X-Ray regime shells, or open a dual-satellite pair directly from Conjunctions.",
    ],
  },
  {
    icon: Compass,
    step: "02",
    title: "Conjunction Screening & CCSDS CDMs",
    href: "/conjunctions",
    cta: "Open Close-Approach Explorer",
    points: [
      "Browse public 7-day CelesTrak SOCRATES screening summaries or screen one target NORAD ID against shell-overlapping catalog objects.",
      "Inspect any pair visually in local ±15 min 3D encounter geometry alongside SciPy minimum-separation curves.",
      "Load or upload a CCSDS CDM (KVN or XML) to compute 2D encounter-plane probability and render 3σ uncertainty ellipsoids when covariance is present.",
    ],
  },
  {
    icon: Orbit,
    step: "03",
    title: "Orbital Physics, J2 & Hohmann Δv Lab",
    href: "/simulator",
    cta: "Open Physics Simulator",
    points: [
      "Test circular, Sun-Synchronous, GTO, or Molniya orbits with live 3D velocity vectors and Kepler's Second Law speed profiles.",
      "Toggle analytical J2 nodal precession and thermospheric drag estimates to observe RAAN drift and orbital decay trends.",
      "Plan Hohmann transfers and plane-change burns to inspect Δv1, Δv2, transfer duration, and half-ellipse 3D transfer paths.",
    ],
  },
  {
    icon: Radio,
    step: "04",
    title: "7-Day Sunlit Pass Forecasts",
    href: "/ground-tracks",
    cta: "Open Ground Tracks & Passes",
    points: [
      "View past vs. forward ground tracks over the live astronomical Earth-shadow night terminator.",
      "Enter your ground station coordinates to generate 7-day rise/peak/set pass tables with Earth-shadow sunlit vs. eclipsed checks.",
      "Export predicted passes directly to .ics calendar files.",
    ],
  },
  {
    icon: ShieldAlert,
    step: "05",
    title: "Debris Clouds & Gabbard Diagrams",
    href: "/debris",
    cta: "Open Debris Intelligence",
    points: [
      "Inspect fragmentation event groups (Cosmos-2251, Fengyun-1C, Iridium-33) and LEO 100 km congestion peaks.",
      "Explore non-operational apogee/perigee dispersion on interactive Gabbard period diagrams.",
    ],
  },
  {
    icon: FileDown,
    step: "06",
    title: "Snapshots, Reports & Optional AI",
    href: "/reports",
    cta: "Open Reports",
    points: [
      "Compare historical snapshots (/history), export vector-charted PDF / CSV / JSON reports, or run exploratory ML clustering (/ml-lab).",
      "Offline IndexedDB resilience keeps the last loaded catalog working smoothly if the backend restarts.",
    ],
  },
];

export default function HelpPage() {
  return (
    <AppShell>
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Clean Minimal Hero */}
        <section className="orbit-glass rounded-2xl p-6 sm:p-8 space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--background)]/70 px-3 py-1 text-[11px] font-mono uppercase tracking-[0.16em] text-[var(--primary)]">
            ORBIT User Guide
          </div>
          <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight">
            How to Use ORBIT
          </h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-2xl leading-relaxed">
            Skip the guesswork. Here&apos;s how to track real satellites like ISS (#25544), inspect fragmentation clouds from Cosmos-2251 or Fengyun-1C, and read every model warning properly.
          </p>
          <div className="flex flex-wrap gap-3 pt-2 text-xs">
            <Link
              href="/explore"
              className="orbit-mint-pill inline-flex items-center gap-2 rounded-full px-5 py-2.5"
            >
              <span>Start in 3D Explorer</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/methodology"
              className="orbit-dark-pill inline-flex items-center gap-2 rounded-full px-5 py-2.5 font-medium"
            >
              <span>Scientific Methodology</span>
            </Link>
          </div>
        </section>

        {/* Workflow Cards */}
        <section className="grid md:grid-cols-2 gap-4">
          {WORKFLOWS.map((wf) => {
            const Icon = wf.icon;
            return (
              <div
                key={wf.step}
                className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]/75 p-5 flex flex-col justify-between gap-4 hover:border-[var(--primary)]/40 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-2 text-[var(--cyan)]">
                        <Icon className="h-4 w-4" />
                      </div>
                      <h2 className="font-display text-base font-bold">{wf.title}</h2>
                    </div>
                    <span className="font-mono text-xs text-[var(--text-secondary)]">{wf.step}</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                    {wf.points.map((pt) => (
                      <li key={pt} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1 w-1 rounded-full bg-[var(--cyan)] shrink-0" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href={wf.href}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--cyan)] hover:underline pt-1"
                >
                  <span>{wf.cta}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            );
          })}
        </section>

        {/* Reading Telemetry & AI Key Guide */}
        <section className="grid md:grid-cols-3 gap-4 text-xs">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]/75 p-5 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
              <Database className="h-4 w-4 text-[var(--primary)]" />
              <span>Provenance & Models</span>
            </div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              Positions shown on the globe come from SGP4/SDP4 General Perturbations models — not live radar feeds. Always check element epoch age warnings for multi-week intervals.
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]/75 p-5 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
              <AlertCircle className="h-4 w-4 text-amber-400" />
              <span>Covariance vs. GP Screening</span>
            </div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              Public GP catalogs do not include state covariance, so pair screening reports geometric miss distance only. Collision probability (Pc) is calculated strictly when you provide a CDM with RTN covariance.
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]/75 p-5 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
              <KeyRound className="h-4 w-4 text-emerald-400" />
              <span>Enabling Optional Groq AI</span>
            </div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              Set <code className="font-mono text-[var(--text-primary)]">GROQ_ENABLED=true</code> and{" "}
              <code className="font-mono text-[var(--text-primary)]">GROQ_API_KEY</code> inside root{" "}
              <code className="font-mono text-[var(--text-primary)]">.env</code> and restart the API to switch{" "}
              <Link href="/assistant" className="text-[var(--cyan)] hover:underline">
                AI Assistant
              </Link>{" "}
              from grounded local reference mode to Groq LLM synthesis.
            </p>
          </div>
        </section>

        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]/60 p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-3">
            <Clock className="h-4 w-4 text-[var(--cyan)] shrink-0" />
            <span className="text-[var(--text-secondary)]">
              Tip: Press <kbd className="font-mono px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--text-primary)]">⌘K</kbd> anytime to search objects or jump between all 22 routes.
            </span>
          </div>
          <Link href="/data-sources" className="inline-flex items-center gap-1 text-[var(--cyan)] hover:underline font-medium">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Inspect Data Sources & Refresh Policy</span>
          </Link>
        </section>
      </div>
    </AppShell>
  );
}
