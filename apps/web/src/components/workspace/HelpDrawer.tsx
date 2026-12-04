"use client";

import React from "react";
import Link from "next/link";
import {
  X,
  Globe2,
  Compass,
  Orbit,
  Radio,
  ShieldAlert,
  Sparkles,
  FileDown,
  Keyboard,
  ArrowUpRight,
} from "lucide-react";

const QUICK_STEPS = [
  {
    icon: Globe2,
    title: "1. Jump Straight to Any Satellite",
    href: "/explore",
    desc: "Hit ⌘K or search ISS #25544 directly in the Explorer. Scrub UTC time, flip between ECEF curves and Ground Tracks, and check live SGP4 altitude.",
  },
  {
    icon: Compass,
    title: "2. Screen Close Approaches & CDMs",
    href: "/conjunctions",
    desc: "Run 1-vs-Catalog shell screening across debris bands, inspect 3D pair geometry, or upload a CCSDS CDM file to visualize 3σ ellipsoids.",
  },
  {
    icon: Orbit,
    title: "3. Simulate Perturbations & Burns",
    href: "/simulator",
    desc: "Toggle J2 nodal precession & atmospheric drag, or calculate Hohmann transfer Δv maneuvers and preview transfer orbits in 3D.",
  },
  {
    icon: Radio,
    title: "4. Predict Sunlit Ground Passes",
    href: "/ground-tracks",
    desc: "Set your latitude/longitude on Earth to forecast 7-day sunlit overhead passes and export schedules as .ics calendar files.",
  },
  {
    icon: ShieldAlert,
    title: "5. Inspect Debris Families",
    href: "/debris",
    desc: "Analyze fragmentation clouds (Fengyun-1C, Cosmos-2251, Iridium-33) with interactive Gabbard period-vs-altitude diagrams.",
  },
  {
    icon: Sparkles,
    title: "6. Export Reports & Optional AI",
    href: "/reports",
    desc: "Download PDF research reports with vector charts, CSVs, or ask questions on /assistant (deterministic offline, Groq-ready via .env).",
  },
];

export function HelpDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="How to Use ORBIT"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-[var(--surface)] border-l border-[var(--border)] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <div>
            <h2 className="font-display text-base font-bold">How to Use ORBIT</h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Quick workflow guide & keyboard controls
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="Close help drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/70 p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
              <Keyboard className="h-3.5 w-3.5 text-[var(--cyan)]" />
              <span>Shortcuts</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px] text-[var(--text-secondary)]">
              <div className="flex items-center justify-between rounded-lg border border-[var(--border)] px-2.5 py-1.5">
                <span>Command Search</span>
                <kbd className="font-mono text-[10px] text-[var(--text-primary)]">⌘K</kbd>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-[var(--border)] px-2.5 py-1.5">
                <span>Close Overlays</span>
                <kbd className="font-mono text-[10px] text-[var(--text-primary)]">Esc</kbd>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {QUICK_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onClose}
                  className="group block rounded-xl border border-[var(--border)] bg-[var(--background)]/50 p-3.5 hover:border-[var(--primary)]/50 hover:bg-[var(--surface-elevated)]/60 transition-all"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                      <Icon className="h-3.5 w-3.5 text-[var(--cyan)] shrink-0" />
                      <span>{item.title}</span>
                    </div>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-secondary)] group-hover:text-[var(--primary)] transition-colors" />
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    {item.desc}
                  </p>
                </Link>
              );
            })}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border)] flex items-center justify-between bg-[var(--background)]/50">
          <span className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5">
            <FileDown className="h-3.5 w-3.5 text-[var(--primary)]" />
            Educational SGP4 Research Platform
          </span>
          <Link
            href="/help"
            onClick={onClose}
            className="text-xs font-medium text-[var(--cyan)] hover:underline"
          >
            Full User Guide →
          </Link>
        </div>
      </div>
    </div>
  );
}
