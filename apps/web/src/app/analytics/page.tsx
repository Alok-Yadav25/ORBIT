"use client";

import React, { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/workspace/AppShell";
import { EChartBox } from "@/components/charts/EChartBox";
import { apiFetch } from "@/lib/api";

export default function AnalyticsPage() {
  const overviewQuery = useQuery({
    queryKey: ["analytics-overview"],
    queryFn: () =>
      apiFetch<{
        available: boolean;
        snapshot: { id: number; label: string; retrieved_at: string; valid_count: number; rejected_count: number };
        totals: {
          total_objects: number;
          total_payloads: number;
          debris: number;
          rocket_bodies: number;
          unknown: number;
        };
        regime_distribution: Array<{ regime: string; count: number }>;
        launch_year_distribution: Array<{ year: string; count: number }>;
        epoch_age_distribution: Array<{ bucket: string; count: number }>;
        propagation_health_sample: { sample_size: number; propagated_ok: number; propagated_failed: number };
      }>("/api/v1/analytics/overview"),
  });

  const altQuery = useQuery({
    queryKey: ["analytics-altitudes"],
    queryFn: () =>
      apiFetch<{
        macro_altitude_bands: Array<{ band: string; total: number }>;
        eccentricity_distribution: Array<{ bucket: string; count: number }>;
        period_distribution: Array<{ bucket: string; count: number }>;
      }>("/api/v1/analytics/altitudes"),
  });

  const incQuery = useQuery({
    queryKey: ["analytics-inclinations"],
    queryFn: () =>
      apiFetch<{
        inclination_histogram: Array<{ band_deg: string; total: number }>;
      }>("/api/v1/analytics/inclinations"),
  });

  const qualityQuery = useQuery({
    queryKey: ["analytics-data-quality"],
    queryFn: () =>
      apiFetch<{
        available: boolean;
        validation_warnings: string[];
      }>("/api/v1/analytics/data-quality"),
  });

  const snapshotsQuery = useQuery({
    queryKey: ["analytics-snapshots-series"],
    queryFn: () =>
      apiFetch<{
        snapshots: Array<{
          id: number;
          label: string;
          retrieved_at: string;
          metrics: { total_objects: number; debris_count: number; payload_count: number } | null;
        }>;
      }>("/api/v1/data/snapshots"),
  });

  const regimeOption = useMemo(() => {
    const items = overviewQuery.data?.regime_distribution || [];
    return {
      tooltip: { trigger: "item" as const },
      series: [
        {
          type: "pie" as const,
          radius: ["45%", "72%"],
          data: items.map((r) => ({ name: r.regime, value: r.count })),
        },
      ],
    };
  }, [overviewQuery.data]);

  const launchYearOption = useMemo(() => {
    const yrs = overviewQuery.data?.launch_year_distribution || [];
    return {
      tooltip: { trigger: "axis" as const },
      grid: { left: 48, right: 20, top: 20, bottom: 40 },
      xAxis: { type: "category" as const, data: yrs.map((y) => y.year) },
      yAxis: { type: "value" as const },
      series: [
        {
          name: "Cataloged Objects",
          type: "line" as const,
          areaStyle: { opacity: 0.2 },
          data: yrs.map((y) => y.count),
          itemStyle: { color: "#397BFF" },
        },
      ],
    };
  }, [overviewQuery.data]);

  const incOption = useMemo(() => {
    const bins = incQuery.data?.inclination_histogram || [];
    return {
      tooltip: { trigger: "axis" as const },
      grid: { left: 48, right: 20, top: 20, bottom: 48 },
      xAxis: { type: "category" as const, data: bins.map((b) => `${b.band_deg}°`), axisLabel: { rotate: 35 } },
      yAxis: { type: "value" as const },
      series: [{ type: "bar" as const, data: bins.map((b) => b.total), itemStyle: { color: "#22D3EE" } }],
    };
  }, [incQuery.data]);

  const epochAgeOption = useMemo(() => {
    const buckets = overviewQuery.data?.epoch_age_distribution || [];
    return {
      tooltip: { trigger: "axis" as const },
      grid: { left: 48, right: 20, top: 20, bottom: 32 },
      xAxis: { type: "category" as const, data: buckets.map((b) => b.bucket) },
      yAxis: { type: "value" as const },
      series: [{ type: "bar" as const, data: buckets.map((b) => b.count), itemStyle: { color: "#34D399" } }],
    };
  }, [overviewQuery.data]);

  const snapshotSeriesOption = useMemo(() => {
    const snaps = [...(snapshotsQuery.data?.snapshots || [])].reverse();
    return {
      tooltip: { trigger: "axis" as const },
      legend: { bottom: 0 },
      grid: { left: 52, right: 20, top: 20, bottom: 48 },
      xAxis: {
        type: "category" as const,
        data: snaps.map((s) => `#${s.id} (${s.retrieved_at.slice(5, 10)})`),
      },
      yAxis: { type: "value" as const },
      series: [
        {
          name: "Total Cataloged",
          type: "line" as const,
          data: snaps.map((s) => s.metrics?.total_objects ?? 0),
          itemStyle: { color: "#397BFF" },
        },
        {
          name: "Debris",
          type: "line" as const,
          data: snaps.map((s) => s.metrics?.debris_count ?? 0),
          itemStyle: { color: "#FF5B6E" },
        },
      ],
    };
  }, [snapshotsQuery.data]);

  const ov = overviewQuery.data;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">Orbital Population Analytics</h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Exact statistical distributions across orbital regimes, inclinations, launch years, and GP epoch freshness.
            </p>
          </div>
          {ov?.snapshot && (
            <span className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-mono text-xs text-[var(--cyan)]">
              Snapshot #{ov.snapshot.id} · {ov.snapshot.label}
            </span>
          )}
        </div>

        {ov?.available && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="text-xs text-[var(--text-secondary)]">Total Objects</div>
                <div className="font-mono text-xl font-bold mt-1">{ov.totals.total_objects.toLocaleString()}</div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="text-xs text-[var(--text-secondary)]">Payloads & Stations</div>
                <div className="font-mono text-xl font-bold text-[#397BFF] mt-1">{ov.totals.total_payloads.toLocaleString()}</div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="text-xs text-[var(--text-secondary)]">Cataloged Debris</div>
                <div className="font-mono text-xl font-bold text-[#FF5B6E] mt-1">{ov.totals.debris.toLocaleString()}</div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="text-xs text-[var(--text-secondary)]">Rocket Bodies</div>
                <div className="font-mono text-xl font-bold text-[#FBBF24] mt-1">{ov.totals.rocket_bodies.toLocaleString()}</div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="text-xs text-[var(--text-secondary)]">SGP4 Sample OK</div>
                <div className="font-mono text-xl font-bold text-[#34D399] mt-1">
                  {ov.propagation_health_sample.propagated_ok}/{ov.propagation_health_sample.sample_size}
                </div>
              </div>
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
              <EChartBox title="Orbital Regime Distribution" option={regimeOption} height={300} exportName="orbit-regimes" />
              <EChartBox title="Inclination Distribution (5° Bins)" option={incOption} height={300} exportName="orbit-inclinations" />
              <EChartBox title="Cataloged Launch-Year Distribution" option={launchYearOption} height={300} exportName="orbit-launch-years" />
              <EChartBox title="GP Element Data-Age Freshness" option={epochAgeOption} height={300} exportName="orbit-epoch-age" />
            </div>

            {altQuery.data && (
              <div className="grid md:grid-cols-3 gap-4">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
                  <h3 className="text-sm font-semibold">Macro Altitude Bands</h3>
                  {altQuery.data.macro_altitude_bands.map((b) => (
                    <div key={b.band} className="flex justify-between text-xs border-b border-[var(--border)]/40 pb-1">
                      <span>{b.band}</span>
                      <span className="font-mono">{b.total.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
                  <h3 className="text-sm font-semibold">Eccentricity Profile</h3>
                  {altQuery.data.eccentricity_distribution.map((e) => (
                    <div key={e.bucket} className="flex justify-between text-xs border-b border-[var(--border)]/40 pb-1">
                      <span>{e.bucket}</span>
                      <span className="font-mono">{e.count.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
                  <h3 className="text-sm font-semibold">Orbital Period Profile</h3>
                  {altQuery.data.period_distribution.map((p) => (
                    <div key={p.bucket} className="flex justify-between text-xs border-b border-[var(--border)]/40 pb-1">
                      <span>{p.bucket}</span>
                      <span className="font-mono">{p.count.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid lg:grid-cols-2 gap-6">
              {(snapshotsQuery.data?.snapshots.length || 0) >= 2 ? (
                <EChartBox
                  title="Collected Historical Snapshot Trend (Actual Stored Snapshots)"
                  option={snapshotSeriesOption}
                  height={280}
                  exportName="orbit-historical-trend"
                />
              ) : (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 text-xs text-[var(--text-secondary)]">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">Historical Snapshot Trend</h3>
                  Collect or import at least two snapshots in Snapshot Time Machine to view real longitudinal trends. ORBIT never fabricates historical trends.
                </div>
              )}

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-2 text-xs">
                <h3 className="text-sm font-semibold">Snapshot Data Quality & Validation</h3>
                <div className="font-mono text-[var(--text-secondary)]">
                  Rejected records in snapshot: {ov.snapshot.rejected_count}
                </div>
                {(qualityQuery.data?.validation_warnings || []).length === 0 ? (
                  <p className="text-emerald-400 font-mono">All ingested records in this snapshot passed OMM schema validation.</p>
                ) : (
                  <ul className="list-disc pl-4 max-h-40 overflow-y-auto text-amber-700 dark:text-amber-300 space-y-0.5 font-mono">
                    {qualityQuery.data?.validation_warnings.slice(0, 10).map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
