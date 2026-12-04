"use client";

import React, { useMemo, useState } from "react";
import { useTheme } from "next-themes";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { EChartBox } from "@/components/charts/EChartBox";
import { apiFetch } from "@/lib/api";

interface GabbardPoint {
  norad_cat_id: number;
  object_name: string;
  classification: string;
  family: string;
  period_min: number;
  perigee_km: number;
  apogee_km: number;
  inclination_deg: number;
}

export default function DebrisIntelligencePage() {
  const [selectedFamily, setSelectedFamily] = useState("ALL");
  const { resolvedTheme } = useTheme();

  const debrisQuery = useQuery({
    queryKey: ["analytics-debris"],
    queryFn: () =>
      apiFetch<{
        available: boolean;
        snapshot_id: number;
        snapshot_label: string;
        summary: {
          cataloged_debris: number;
          rocket_bodies: number;
          inactive_payloads: number;
          non_operational_total: number;
          total_cataloged_in_snapshot: number;
        };
        fragmentation_event_groups: Array<{ group: string; count: number }>;
        non_operational_shell_concentration: Array<{ shell: string; count: number }>;
        leo_100km_histogram: Array<{
          band_km: string;
          DEBRIS: number;
          ROCKET_BODY: number;
          INACTIVE_PAYLOAD: number;
          ACTIVE_PAYLOAD: number;
        }>;
        gabbard_points?: GabbardPoint[];
        scientific_limitations: string[];
      }>("/api/v1/analytics/debris"),
  });

  const incQuery = useQuery({
    queryKey: ["analytics-inclinations"],
    queryFn: () =>
      apiFetch<{
        available: boolean;
        leo_altitude_inclination_heatmap: Array<{
          altitude_bin_km: number;
          inclination_bin_deg: number;
          count: number;
        }>;
      }>("/api/v1/analytics/inclinations"),
  });

  const leoChartOption = useMemo(() => {
    const bins = debrisQuery.data?.leo_100km_histogram || [];
    return {
      tooltip: { trigger: "axis" as const, axisPointer: { type: "shadow" as const } },
      legend: { bottom: 0 },
      grid: { left: 52, right: 20, top: 20, bottom: 52 },
      xAxis: { type: "category" as const, data: bins.map((b) => b.band_km), axisLabel: { rotate: 35 } },
      yAxis: { type: "value" as const, name: "Cataloged Objects" },
      series: [
        { name: "Debris", type: "bar" as const, stack: "total", itemStyle: { color: "#F43F5E" }, data: bins.map((b) => b.DEBRIS) },
        { name: "Rocket Bodies", type: "bar" as const, stack: "total", itemStyle: { color: "#F59E0B" }, data: bins.map((b) => b.ROCKET_BODY) },
        { name: "Inactive Payloads", type: "bar" as const, stack: "total", itemStyle: { color: "#94A3B8" }, data: bins.map((b) => b.INACTIVE_PAYLOAD) },
        { name: "Active Payloads", type: "bar" as const, stack: "total", itemStyle: { color: "#4F8BFF" }, data: bins.map((b) => b.ACTIVE_PAYLOAD) },
      ],
    };
  }, [debrisQuery.data]);

  const heatmapOption = useMemo(() => {
    const cells = incQuery.data?.leo_altitude_inclination_heatmap || [];
    const altBins = Array.from(new Set(cells.map((c) => c.altitude_bin_km))).sort((a, b) => a - b);
    const incBins = Array.from(new Set(cells.map((c) => c.inclination_bin_deg))).sort((a, b) => a - b);
    const maxVal = Math.max(1, ...cells.map((c) => c.count));
    return {
      tooltip: { position: "top" as const },
      grid: { left: 60, right: 24, top: 20, bottom: 52 },
      xAxis: { type: "category" as const, data: altBins.map((a) => `${a} km`), name: "Mean Altitude" },
      yAxis: { type: "category" as const, data: incBins.map((i) => `${i}°`), name: "Inclination" },
      visualMap: {
        min: 0,
        max: maxVal,
        calculable: true,
        orient: "horizontal" as const,
        left: "center",
        bottom: 0,
        inRange: {
          color:
            resolvedTheme === "light"
              ? ["#E2E8F0", "#38BDF8", "#2563EB", "#F43F5E"]
              : ["#0B0F19", "#4F8BFF", "#38BDF8", "#F43F5E"],
        },
      },
      series: [
        {
          name: "Cataloged Objects",
          type: "heatmap" as const,
          data: cells.map((c) => [altBins.indexOf(c.altitude_bin_km), incBins.indexOf(c.inclination_bin_deg), c.count]),
        },
      ],
    };
  }, [incQuery.data, resolvedTheme]);

  const gabbardOption = useMemo(() => {
    const pts = (debrisQuery.data?.gabbard_points || []).filter(
      (p) => p.period_min <= 220 && (selectedFamily === "ALL" || p.family === selectedFamily),
    );
    return {
      tooltip: {
        trigger: "item" as const,
      },
      legend: { bottom: 0 },
      grid: { left: 56, right: 20, top: 20, bottom: 50 },
      xAxis: { type: "value" as const, name: "Orbital Period (min)", min: 80 },
      yAxis: { type: "value" as const, name: "Altitude (km)" },
      series: [
        {
          name: "Apogee (km)",
          type: "scatter" as const,
          symbolSize: 5,
          itemStyle: { color: "#F43F5E", opacity: 0.72 },
          data: pts.map((p) => [p.period_min, p.apogee_km, p.object_name]),
        },
        {
          name: "Perigee (km)",
          type: "scatter" as const,
          symbolSize: 5,
          itemStyle: { color: "#38BDF8", opacity: 0.72 },
          data: pts.map((p) => [p.period_min, p.perigee_km, p.object_name]),
        },
      ],
    };
  }, [debrisQuery.data, selectedFamily]);

  const d = debrisQuery.data;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">Space Debris Intelligence</h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
              Fragmentation families, Gabbard dispersion diagrams, and LEO 100-km shell congestion.
            </p>
          </div>
          {d?.snapshot_label && (
            <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 font-mono text-xs text-[var(--cyan)]">
              {d.snapshot_label}
            </span>
          )}
        </div>

        {d?.available && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="orbit-glass rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">Cataloged Debris</div>
                <div className="font-mono text-2xl font-bold text-rose-400 mt-1">
                  {d.summary.cataloged_debris.toLocaleString()}
                </div>
              </div>
              <div className="orbit-glass rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">Rocket Bodies (R/B)</div>
                <div className="font-mono text-2xl font-bold text-amber-400 mt-1">
                  {d.summary.rocket_bodies.toLocaleString()}
                </div>
              </div>
              <div className="orbit-glass rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">Inactive Payloads</div>
                <div className="font-mono text-2xl font-bold text-slate-300 mt-1">
                  {d.summary.inactive_payloads.toLocaleString()}
                </div>
              </div>
              <div className="orbit-glass rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">Non-Operational Total</div>
                <div className="font-mono text-2xl font-bold text-[var(--cyan)] mt-1">
                  {d.summary.non_operational_total.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="grid lg:grid-cols-2 gap-5">
              <EChartBox
                title="LEO 100-km Altitude Shell Composition"
                option={leoChartOption}
                height={330}
                exportName="orbit-leo-debris-shells"
              />
              <EChartBox
                title="LEO Altitude × Inclination Density Heatmap"
                option={heatmapOption}
                height={330}
                exportName="orbit-altitude-inclination-heatmap"
              />
            </div>

            {/* Fragmentation Gabbard Diagram */}
            <div className="orbit-glass rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold">Fragmentation Cloud Gabbard Diagram (LEO Period vs. Apogee/Perigee)</h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Classic V-shaped orbital spread caused by differential breakup Δv impulses across atmospheric drag zones.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {["ALL", "FENGYUN-1C", "COSMOS-2251", "IRIDIUM-33", "ROCKET_BODY"].map((fam) => (
                    <button
                      key={fam}
                      type="button"
                      onClick={() => setSelectedFamily(fam)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors ${
                        selectedFamily === fam
                          ? "border-[var(--cyan)] bg-[var(--cyan)]/15 text-[var(--cyan)]"
                          : "border-[var(--border)] bg-[var(--background)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {fam}
                    </button>
                  ))}
                </div>
              </div>
              <EChartBox
                title={`Gabbard Plot (${selectedFamily})`}
                option={gabbardOption}
                height={300}
                exportName={`orbit-gabbard-${selectedFamily.toLowerCase()}`}
              />
            </div>

            <div className="grid md:grid-cols-2 gap-5">
              <div className="orbit-glass rounded-2xl p-5 space-y-3">
                <h2 className="font-display text-base font-semibold">Fragmentation Event Groups</h2>
                <div className="space-y-2">
                  {d.fragmentation_event_groups.map((item) => (
                    <div key={item.group} className="flex items-center justify-between text-xs border-b border-[var(--border)]/50 pb-1.5">
                      <span className="font-mono">{item.group}</span>
                      <span className="font-mono font-semibold text-rose-400">{item.count.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="orbit-glass rounded-2xl p-5 space-y-3">
                <h2 className="font-display text-base font-semibold">Non-Operational Shell Concentration</h2>
                <div className="space-y-2">
                  {d.non_operational_shell_concentration.map((item) => (
                    <div key={item.shell} className="flex items-center justify-between text-xs border-b border-[var(--border)]/50 pb-1.5">
                      <span>{item.shell}</span>
                      <span className="font-mono font-semibold text-[var(--cyan)]">{item.count.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <ul className="space-y-1 list-disc pl-4">
                {d.scientific_limitations.map((lim, i) => (
                  <li key={i}>{lim}</li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
