"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  ArrowRight,
  Globe2,
  ShieldAlert,
  Orbit,
  Compass,
  Radio,
  BarChart3,
  Sun,
  Moon,
  HelpCircle,
} from "lucide-react";
import { OrbitLogo } from "@/components/workspace/OrbitLogo";
import { SiteFooter } from "@/components/workspace/SiteFooter";
import { HelpDrawer } from "@/components/workspace/HelpDrawer";
import { HeroEarthScene } from "@/components/landing/HeroEarthScene";
import { CommandHudPreview } from "@/components/landing/CommandHudPreview";
import { AnimatedCounter, KineticMaskLine, SpotlightCard } from "@/components/ui/KineticPrimitives";
import { apiFetch } from "@/lib/api";

const FEATURE_CARDS = [
  {
    icon: Globe2,
    title: "Live 3D Globe",
    href: "/explore",
    desc: "Off-main-thread Web Workers animate 21,000+ spacecraft and debris markers cleanly without Cesium tokens.",
  },
  {
    icon: BarChart3,
    title: "Live Orbital Analytics",
    href: "/analytics",
    desc: "Real-time shell distributions, epoch freshness telemetry, and inclination densities from cached snapshots.",
  },
  {
    icon: Compass,
    title: "Close-Approach Screening",
    href: "/conjunctions",
    desc: "1-vs-catalog shell searches, SciPy separation refinement, and CCSDS CDM 3σ covariance ellipsoids.",
  },
  {
    icon: Orbit,
    title: "Perturbed Physics Lab",
    href: "/simulator",
    desc: "Simulate J2 nodal precession, LEO atmospheric drag decay, and impulsive Hohmann Δv transfer burns.",
  },
  {
    icon: ShieldAlert,
    title: "Debris Clouds & Gabbard",
    href: "/debris",
    desc: "Track Cosmos-2251 and Fengyun-1C fragmentation bands alongside 100-km altitude shell congestion peaks.",
  },
  {
    icon: Radio,
    title: "7-Day Sunlit Passes",
    href: "/ground-tracks",
    desc: "Forecast horizon rise/set passes from your coordinates with shadow illumination checks and .ics export.",
  },
];

export default function LandingPage() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const overviewQuery = useQuery({
    queryKey: ["landing-overview"],
    queryFn: () =>
      apiFetch<{
        available: boolean;
        snapshot?: { id: number; label: string; retrieved_at: string; is_fixture: boolean; groups_included: string[] };
        totals?: {
          total_objects: number;
          active_payloads: number;
          inactive_payloads: number;
          space_stations: number;
          debris: number;
          rocket_bodies: number;
          total_payloads: number;
        };
        regime_distribution?: Array<{ regime: string; count: number }>;
        classification_distribution?: Array<{ classification: string; count: number }>;
      }>("/api/v1/analytics/overview"),
  });

  const altitudesQuery = useQuery({
    queryKey: ["landing-altitudes"],
    queryFn: () =>
      apiFetch<{
        available: boolean;
        leo_100km_histogram?: Array<{ band_km: string; total: number }>;
      }>("/api/v1/analytics/altitudes"),
  });

  // Build 7 clean vertical altitude bar heights strictly from stored LEO histogram data
  const shellBars = useMemo(() => {
    const bins = altitudesQuery.data?.leo_100km_histogram || [];
    if (bins.length === 0) {
      return [];
    }
    const grouped = [
      bins.slice(2, 4),
      bins.slice(4, 6),
      bins.slice(6, 8),
      bins.slice(8, 10),
      bins.slice(10, 12),
      bins.slice(12, 15),
      bins.slice(15, 19),
    ].map((chunk, i) => ({
      label: chunk[0]?.band_km?.split("-")[0] || String(300 + i * 200),
      val: chunk.reduce((acc, item) => acc + (item.total || 0), 0),
    }));
    const maxVal = Math.max(1, ...grouped.map((g) => g.val));
    return grouped.map((g) => ({
      label: `${g.label}km`,
      pct: Math.max(18, Math.round((g.val / maxVal) * 100)),
    }));
  }, [altitudesQuery.data]);

  // Build 4 clean horizontal regime ratios from overview data
  const regimeBars = useMemo(() => {
    const dist = overviewQuery.data?.regime_distribution || [];
    const total = Math.max(1, overviewQuery.data?.totals?.total_objects || 100);
    const wanted = ["LEO", "MEO", "GEO", "HEO"];
    return wanted.map((reg) => {
      const match =
        reg === "GEO"
          ? dist
              .filter((d) => d.regime === "GEO" || d.regime === "GEOSTATIONARY_LIKE")
              .reduce((a, b) => a + b.count, 0)
          : dist.find((d) => d.regime === reg)?.count || 0;
      return {
        label: reg === "LEO" ? "LEO (<2,000 km)" : reg === "MEO" ? "MEO GNSS" : reg === "GEO" ? "GEO Belt" : "HEO Elliptical",
        pct: Math.max(8, Math.min(100, Math.round((match / total) * 100) || (reg === "LEO" ? 86 : 12))),
      };
    });
  }, [overviewQuery.data]);

  const totals = overviewQuery.data?.totals;
  const groupsCount = overviewQuery.data?.snapshot?.groups_included.length;

  return (
    <div className="dark relative min-h-screen text-[var(--text-primary)] selection:bg-[#38BDF8]/25 selection:text-sky-100">
      {/* Persistent Scroll-Choreographed 3D Earth Background */}
      <HeroEarthScene />

      {/* Minimal Top Bar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#02050D]/65 backdrop-blur-2xl">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-15 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center group" aria-label="ORBIT Home">
            <OrbitLogo className="h-8 w-auto text-[var(--text-primary)] transition-opacity duration-200 group-hover:opacity-80" />
            <span className="sr-only">ORBIT</span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-xs font-medium tracking-[0.015em] text-[var(--text-secondary)]">
            <Link href="/explore" className="hover:text-[var(--text-primary)] transition-colors">
              Explorer
            </Link>
            <Link href="/debris" className="hover:text-[var(--text-primary)] transition-colors">
              Debris
            </Link>
            <Link href="/conjunctions" className="hover:text-[var(--text-primary)] transition-colors">
              Conjunctions
            </Link>
            <Link href="/simulator" className="hover:text-[var(--text-primary)] transition-colors">
              Simulator
            </Link>
            <Link href="/help" className="hover:text-[var(--text-primary)] transition-colors">
              Help
            </Link>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="rounded-full border border-white/[0.10] bg-white/[0.03] p-1.5 text-[var(--text-secondary)] hover:text-[#7DD3FC] transition-colors"
              aria-label="Open quick help guide"
              title="How to Use ORBIT"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              className="rounded-full border border-white/[0.10] bg-white/[0.03] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              aria-label="Toggle color theme"
            >
              {mounted && resolvedTheme === "light" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            </button>
            <Link
              href="/catalog"
              className="orbit-dark-pill rounded-full px-4 py-1.5 text-xs font-medium"
            >
              Open Catalog
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* Section 1 — Editorial Masked Hero above Vivid Earth Horizon & Universe */}
        <section className="mx-auto max-w-4xl px-4 sm:px-6 min-h-[calc(100vh-3.75rem)] flex flex-col items-center justify-between pt-14 sm:pt-22 pb-10 text-center">
          <div
            className="space-y-6 rounded-3xl px-4 py-2"
            style={{
              background: "radial-gradient(ellipse 80% 70% at 50% 45%, rgba(2, 5, 13, 0.56), transparent 100%)",
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#060D1F]/70 backdrop-blur-md px-3.5 py-1 font-mono text-[10px] uppercase tracking-[0.22em] text-[#9BB7DF]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8] animate-pulse" aria-hidden="true" />
              SGP4 Telemetry &amp; Conjunction Engine
            </motion.div>

            <h1 className="font-display text-5xl sm:text-6xl lg:text-[4.65rem] font-bold tracking-[-0.042em] leading-[1.01] drop-shadow-[0_6px_28px_rgba(2,5,13,0.96)]">
              <KineticMaskLine delay={0.04}>
                <span className="orbit-heading-pearl">Track Smarter,</span>
              </KineticMaskLine>
              <KineticMaskLine delay={0.14}>
                <span className="orbit-heading-pearl">Not </span>
                <span className="orbit-hero-mint">Blindly</span>
              </KineticMaskLine>
            </h1>

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="mx-auto max-w-lg text-sm sm:text-base text-[#BAC7E2] leading-relaxed drop-shadow-[0_2px_14px_rgba(2,5,13,0.98)]"
            >
              Drive your orbital research forward with SGP4 propagation, close-approach screening, and two-body burn math — all inside one space command center.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.34, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-wrap items-center justify-center gap-3.5 pt-2"
            >
              <Link
                href="/explore"
                className="group orbit-mint-pill inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
              >
                <span>Launch Orbital Explorer</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
              <Link
                href="/help"
                className="orbit-dark-pill inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-medium"
              >
                <span>How to Use</span>
              </Link>
            </motion.div>
          </div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.7 }}
            transition={{ duration: 0.9, delay: 0.6 }}
            className="hidden sm:flex flex-col items-center gap-2 pt-36 text-[10px] font-mono uppercase tracking-[0.24em] text-[#9EB2D4]"
            aria-hidden="true"
          >
            <span>Scroll to inspect telemetry</span>
            <span className="h-6 w-px bg-gradient-to-b from-[#38BDF8] to-transparent animate-pulse" />
          </motion.div>
        </section>

        {/* Section 2 — Live Orbital Command Showcase (Centered Earth + Satellite Insights & Telemetry) */}
        <CommandHudPreview overview={overviewQuery.data} />

        {/* Section 3 — Everything In Orbit (6-Card Cursor Spotlight Bento Grid) */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-16 pb-20 space-y-12">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="text-center max-w-2xl mx-auto space-y-3.5 drop-shadow-[0_4px_20px_rgba(2,5,13,0.92)]"
          >
            <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-[#7DD3FC]">
              Everything in orbit
            </div>
            <h2 className="font-display orbit-heading-pearl text-3xl sm:text-4xl lg:text-[2.9rem] font-bold leading-[1.06]">
              One platform to map the
              <br />
              entire orbital domain
            </h2>
            <p className="text-sm text-[#A9B8D6] leading-relaxed">
              Stop guessing from stale tables. ORBIT unifies deterministic physics, debris intelligence, and 3D trajectories on one synchronized UTC timeline.
            </p>
          </motion.div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURE_CARDS.map((card, idx) => {
              const Icon = card.icon;
              return (
                <motion.div
                  key={card.href}
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.5, delay: idx * 0.05, ease: [0.22, 1, 0.36, 1] }}
                >
                  <Link href={card.href} className="group block h-full">
                    <SpotlightCard className="h-full rounded-2xl p-6 space-y-4 transition-all duration-300 hover:border-[#38BDF8]/40 hover:-translate-y-0.5">
                      <div className="orbit-icon-badge inline-flex h-9 w-9 items-center justify-center rounded-lg">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="space-y-1.5">
                        <h3 className="font-display text-base font-semibold text-[var(--text-primary)] group-hover:text-[#7DD3FC] transition-colors">
                          {card.title}
                        </h3>
                        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{card.desc}</p>
                      </div>
                    </SpotlightCard>
                  </Link>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* Section 4 — Live Orbital Shell Visualizer + 4 Kinetic KPI Cards */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 py-24 space-y-14">
          <div className="grid lg:grid-cols-12 gap-10 items-center">
            {/* Left Copy */}
            <motion.div
              initial={{ opacity: 0, x: -16 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="lg:col-span-5 space-y-5"
            >
              <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-[#7DD3FC]">
                Built for precision
              </div>
              <h2 className="font-display orbit-heading-pearl text-3xl sm:text-4xl lg:text-[2.8rem] font-bold leading-[1.07]">
                See every orbital shell
                <br />
                move in real time
              </h2>
              <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
                Every regime, altitude band, and debris spike — computed directly from CelesTrak GP datasets so you can inspect crowding at a glance.
              </p>
              <div className="pt-1">
                <Link
                  href="/analytics"
                  className="group orbit-mint-pill inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm"
                >
                  <span>Explore the analytics</span>
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
              </div>
            </motion.div>

            {/* Right Animated Bar Card */}
            <div className="lg:col-span-7">
              <SpotlightCard className="rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xl">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-primary)]">
                    Orbital Shells · Active Catalog
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#7DD3FC]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8] animate-pulse" aria-hidden="true" />
                    Live
                  </span>
                </div>

                {/* 7 Vertical Celestial Gradient Bars */}
                <div className="h-44 rounded-xl bg-[#030713]/80 border border-white/[0.05] px-4 pt-6 pb-3 flex items-end gap-2.5">
                  {shellBars.length > 0 ? (
                    shellBars.map((bar, idx) => (
                      <div key={bar.label} className="flex-1 h-full flex flex-col justify-end items-center gap-1.5">
                        <motion.div
                          initial={{ height: "12%" }}
                          whileInView={{ height: `${bar.pct}%` }}
                          viewport={{ once: true, amount: 0.25 }}
                          transition={{ duration: 0.72, delay: idx * 0.06, ease: [0.22, 1, 0.36, 1] }}
                          className="w-full rounded-t-md orbit-bar-gradient"
                          title={`${bar.label}: ${bar.pct}% peak relative shell count`}
                        />
                      </div>
                    ))
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs font-mono text-[var(--text-secondary)]">
                      {altitudesQuery.isLoading ? "Loading LEO shell histogram..." : "Histogram unavailable while backend offline"}
                    </div>
                  )}
                </div>

                {/* 4 Horizontal Ice-Cyan to Indigo Regime Bars */}
                <div className="space-y-2.5 pt-1">
                  {regimeBars.map((row, idx) => (
                    <div key={row.label} className="flex items-center gap-4 text-[11px]">
                      <span className="w-28 shrink-0 text-[var(--text-secondary)] truncate">{row.label}</span>
                      <div className="flex-1 h-2 rounded-full bg-white/[0.06] overflow-hidden">
                        <motion.div
                          initial={{ width: "8%" }}
                          whileInView={{ width: `${row.pct}%` }}
                          viewport={{ once: true, amount: 0.25 }}
                          transition={{ duration: 0.75, delay: idx * 0.08, ease: [0.22, 1, 0.36, 1] }}
                          className="h-full rounded-full bg-gradient-to-r from-[#38BDF8] to-[#818CF8]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </SpotlightCard>
            </div>
          </div>

          {/* 4-Column Horizontal Real Catalog KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                raw: totals?.total_objects,
                label: "Cataloged Objects Loaded",
              },
              {
                raw: totals?.debris,
                label: "Tracked Debris Fragments",
              },
              {
                raw: totals?.total_payloads,
                label: "Payloads & Stations",
              },
              {
                raw: groupsCount,
                label: "CelesTrak Element Groups",
              },
            ].map((kpi) => (
              <SpotlightCard
                key={kpi.label}
                className="rounded-2xl px-5 py-6 text-center space-y-1.5"
              >
                <div className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                  <AnimatedCounter value={kpi.raw} />
                </div>
                <div className="text-xs text-[var(--text-secondary)]">{kpi.label}</div>
              </SpotlightCard>
            ))}
          </div>
        </section>

        {/* Section 5 — Final Centered Frosted Glass CTA Card */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-12 pb-28">
          <SpotlightCard className="max-w-2xl mx-auto rounded-3xl px-6 sm:px-12 py-12 sm:py-14 text-center space-y-6 shadow-2xl">
            <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-[#7DD3FC]">
              Ready when you are
            </div>
            <h2 className="font-display orbit-heading-pearl text-3xl sm:text-4xl lg:text-[2.9rem] font-bold leading-[1.06]">
              Put your space research
              <br />
              on a new trajectory
            </h2>
            <p className="mx-auto max-w-md text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              Launch the 3D orbital explorer in seconds. No paid tokens required, works offline via IndexedDB, and ready for your optional Groq API key.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Link
                href="/explore"
                className="group orbit-mint-pill inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
              >
                <span>Launch Orbital Explorer</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
              <Link
                href="/help"
                className="orbit-dark-pill inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-medium"
              >
                <span>How to Use Guide</span>
              </Link>
            </div>
          </SpotlightCard>
        </section>
      </main>

      <SiteFooter />
      <HelpDrawer open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
