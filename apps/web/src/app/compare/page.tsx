"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { GitCompare, Plus, X } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { EChartBox } from "@/components/charts/EChartBox";
import { OrbitalFingerprint } from "@/components/satellites/OrbitalFingerprint";
import { apiFetch } from "@/lib/api";
import { useOrbitStore } from "@/stores/orbitStore";
import { useShallow } from "zustand/react/shallow";
import type { CompactOMMElement } from "@orbit/contracts";

export default function CompareStudioPage() {
  const { compareNoradIds, toggleCompareNoradId } = useOrbitStore(
    useShallow((s) => ({
      compareNoradIds: s.compareNoradIds,
      toggleCompareNoradId: s.toggleCompareNoradId,
    })),
  );
  const [addInput, setAddInput] = useState("");
  const activeIds = compareNoradIds.length >= 2 ? compareNoradIds : [25544, 48274];

  const compareQuery = useQuery({
    queryKey: ["compare-studio", activeIds.join(",")],
    queryFn: () =>
      apiFetch<{
        objects: Array<{
          object: CompactOMMElement;
          propagated_state: { altitude_km: number; speed_km_s: number; timestamp_utc: string };
        }>;
      }>("/api/v1/orbits/compare", {
        method: "POST",
        body: JSON.stringify({ norad_cat_ids: activeIds }),
      }),
  });

  const radarOption = useMemo(() => {
    const objs = compareQuery.data?.objects || [];
    return {
      tooltip: {},
      legend: { bottom: 0 },
      radar: {
        indicator: [
          { name: "Inclination (°)", max: 180 },
          { name: "Period (min)", max: 1500 },
          { name: "Mean Alt (km)", max: 36000 },
          { name: "Speed (km/s)", max: 11 },
          { name: "Eccentricity×100", max: 100 },
        ],
      },
      series: [
        {
          type: "radar" as const,
          data: objs.map((item) => ({
            name: `${item.object.objectName} (#${item.object.noradCatId})`,
            value: [
              item.object.inclinationDeg,
              Math.min(1500, item.object.periodMin),
              Math.min(36000, 0.5 * (item.object.perigeeKm + item.object.apogeeKm)),
              item.propagated_state.speed_km_s,
              Math.min(100, item.object.eccentricity * 100),
            ],
          })),
        },
      ],
    };
  }, [compareQuery.data]);

  const handleAddId = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(addInput.trim());
    if (Number.isInteger(num) && num > 0 && !activeIds.includes(num)) {
      toggleCompareNoradId(num);
      setAddInput("");
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">Object Comparison Studio</h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Side-by-side comparison of orbital periods, altitudes, inclinations, eccentricities, and visual fingerprints.
            </p>
          </div>
          <form onSubmit={handleAddId} className="flex gap-2">
            <input
              type="number"
              value={addInput}
              onChange={(e) => setAddInput(e.target.value)}
              placeholder="Add NORAD ID..."
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-mono w-36"
            />
            <button
              type="submit"
              className="orbit-mint-pill inline-flex items-center gap-1 rounded-full px-4 py-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </form>
        </div>

        <div className="flex flex-wrap gap-2">
          {activeIds.map((id) => (
            <span
              key={id}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-mono"
            >
              <GitCompare className="h-3 w-3 text-[var(--cyan)]" />
              #{id}
              {activeIds.length > 2 && (
                <button type="button" onClick={() => toggleCompareNoradId(id)} aria-label={`Remove ${id}`}>
                  <X className="h-3 w-3 text-[var(--text-secondary)] hover:text-rose-400" />
                </button>
              )}
            </span>
          ))}
        </div>

        {compareQuery.data && (
          <>
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6">
                <EChartBox
                  title="Educational Orbital Characteristics Radar"
                  option={radarOption}
                  height={340}
                  exportName="orbit-comparison-radar"
                />
              </div>

              <div className="lg:col-span-6 grid sm:grid-cols-2 gap-4">
                {compareQuery.data.objects.map((item) => (
                  <OrbitalFingerprint
                    key={item.object.noradCatId}
                    objectName={item.object.objectName}
                    inclinationDeg={item.object.inclinationDeg}
                    eccentricity={item.object.eccentricity}
                    meanAltitudeKm={0.5 * (item.object.perigeeKm + item.object.apogeeKm)}
                    periodMin={item.object.periodMin}
                    meanMotion={item.object.meanMotion}
                  />
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border)] font-mono text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-3">Object</th>
                    <th className="px-4 py-3">Class</th>
                    <th className="px-4 py-3">Regime</th>
                    <th className="px-4 py-3">Period</th>
                    <th className="px-4 py-3">Perigee × Apogee</th>
                    <th className="px-4 py-3">Inclination</th>
                    <th className="px-4 py-3">Eccentricity</th>
                    <th className="px-4 py-3">Current Speed</th>
                    <th className="px-4 py-3">Epoch (UTC)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {compareQuery.data.objects.map(({ object: o, propagated_state: p }) => (
                    <tr key={o.noradCatId}>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold">{o.objectName}</div>
                        <div className="font-mono text-[10px] text-[var(--cyan)]">#{o.noradCatId}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono">{o.classification}</td>
                      <td className="px-4 py-2.5 font-mono">{o.regime}</td>
                      <td className="px-4 py-2.5 font-mono">{o.periodMin.toFixed(2)} min</td>
                      <td className="px-4 py-2.5 font-mono">{o.perigeeKm.toFixed(0)} × {o.apogeeKm.toFixed(0)} km</td>
                      <td className="px-4 py-2.5 font-mono">{o.inclinationDeg.toFixed(2)}°</td>
                      <td className="px-4 py-2.5 font-mono">{o.eccentricity.toFixed(6)}</td>
                      <td className="px-4 py-2.5 font-mono">{p.speed_km_s.toFixed(3)} km/s</td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{o.epoch.slice(0, 19)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
