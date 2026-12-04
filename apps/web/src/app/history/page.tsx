"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitCompare, Upload, AlertTriangle, History } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { EChartBox } from "@/components/charts/EChartBox";
import { API_BASE_URL, apiFetch, parseApiErrorResponse } from "@/lib/api";

interface SnapshotItem {
  id: number;
  label: string;
  source_key: string;
  is_fixture: boolean;
  retrieved_at: string;
  valid_count: number;
  rejected_count: number;
  groups_included: string[];
  metrics: {
    total_objects: number;
    payload_count: number;
    debris_count: number;
    rocket_body_count: number;
    unknown_count: number;
  } | null;
}

export default function HistoryTimeMachinePage() {
  const qc = useQueryClient();
  const [snapA, setSnapA] = useState<number | null>(null);
  const [snapB, setSnapB] = useState<number | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState("");

  const snapshotsQuery = useQuery({
    queryKey: ["snapshots-history"],
    queryFn: () => apiFetch<{ snapshots: SnapshotItem[] }>("/api/v1/data/snapshots"),
  });

  const snapshots = useMemo(() => snapshotsQuery.data?.snapshots || [], [snapshotsQuery.data]);
  const selectedA = snapA ?? (snapshots.length >= 2 ? snapshots[1].id : snapshots[0]?.id ?? null);
  const selectedB = snapB ?? (snapshots[0]?.id ?? null);

  const compareMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        snapshot_a: { id: number; label: string; retrieved_at: string };
        snapshot_b: { id: number; label: string; retrieved_at: string };
        summary: {
          objects_in_a: number;
          objects_in_b: number;
          common_objects: number;
          added_objects_count: number;
          absent_from_newer_count: number;
          changed_elements_count: number;
          classification_changes_count: number | null;
        };
        added_sample: Array<{ norad_cat_id: number; object_name: string; classification: string }>;
        absent_sample: Array<{ norad_cat_id: number; object_name: string; classification: string }>;
        top_changed_elements: Array<{
          norad_cat_id: number;
          object_name: string;
          delta_altitude_km: number;
          delta_inclination_deg: number;
        }>;
        scientific_limitations: string[];
      }>("/api/v1/snapshots/compare", {
        method: "POST",
        body: JSON.stringify({ snapshot_a_id: selectedA, snapshot_b_id: selectedB }),
      }),
  });

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setUploadStatus("File exceeds the 5 MB upload limit.");
      e.target.value = "";
      return;
    }
    const form = new FormData();
    form.append("file", file);
    form.append("label", `Uploaded: ${file.name}`.slice(0, 128));
    setUploadStatus("Uploading and validating orbital elements...");
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/data/upload`, {
        method: "POST", body: form,
        headers: adminToken.trim() ? { "X-ORBIT-Admin-Token": adminToken.trim() } : undefined,
      });
      if (!res.ok) throw new Error(await parseApiErrorResponse(res, "Upload failed"));
      const data = await res.json();
      setUploadStatus(`Created snapshot #${data.snapshot_id} (${data.valid_count} valid, ${data.rejected_count} rejected).`);
      void qc.invalidateQueries({ queryKey: ["snapshots-history"] });
    } catch (err) {
      setUploadStatus((err as Error).message);
    } finally {
      e.target.value = "";
    }
  };

  const trendOption = useMemo(() => {
    const ordered = [...snapshots].reverse();
    return {
      tooltip: { trigger: "axis" as const },
      legend: { bottom: 0 },
      grid: { left: 52, right: 20, top: 20, bottom: 48 },
      xAxis: { type: "category" as const, data: ordered.map((s) => `#${s.id}`) },
      yAxis: { type: "value" as const },
      series: [
        { name: "Total", type: "bar" as const, data: ordered.map((s) => s.metrics?.total_objects ?? s.valid_count), itemStyle: { color: "#397BFF" } },
        { name: "Debris", type: "bar" as const, data: ordered.map((s) => s.metrics?.debris_count ?? 0), itemStyle: { color: "#FF5B6E" } },
      ],
    };
  }, [snapshots]);

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">Orbital Snapshot Time Machine</h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Compare deduplicated historical snapshots, inspect orbital element evolution, or import compatible historical TLE / OMM files.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium cursor-pointer hover:border-[var(--primary)]">
            <Upload className="h-3.5 w-3.5 text-[var(--cyan)]" />
            <span>Import Historical TLE / OMM</span>
            <input type="file" accept=".csv,.txt,.tle,.json" onChange={handleUpload} className="hidden" />
          </label>
        </div>

        <label className="block text-xs text-[var(--text-secondary)]">
          Admin token for hosted catalog imports
          <input type="password" autoComplete="off" value={adminToken} onChange={(e) => setAdminToken(e.target.value)}
            className="ml-3 rounded border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>

        {uploadStatus && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-xs font-mono text-[var(--cyan)]">
            {uploadStatus}
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex items-center gap-2 font-semibold text-sm">
              <History className="h-4 w-4 text-[var(--primary)]" />
              <span>Stored Snapshots ({snapshots.length})</span>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {snapshots.map((s) => (
                <div key={s.id} className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold">
                      #{s.id} · {s.label}
                    </div>
                    <div className="font-mono text-[10px] text-[var(--text-secondary)]">
                      {s.retrieved_at} · {s.source_key} {s.is_fixture ? "(Fixture)" : ""}
                    </div>
                  </div>
                  <div className="font-mono text-[var(--cyan)] shrink-0">{s.valid_count.toLocaleString()} obj</div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6">
            <EChartBox title="Collected Snapshot Sizes" option={trendOption} height={290} exportName="orbit-snapshot-history" />
          </div>
        </div>

        {/* Snapshot Comparison */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-[var(--cyan)]" />
            <h2 className="font-display text-lg font-semibold">Compare Two Snapshots</h2>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="text-xs text-[var(--text-secondary)]">Baseline Snapshot A</label>
              <select
                value={selectedA ?? ""}
                onChange={(e) => setSnapA(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs"
              >
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    #{s.id} · {s.label} ({s.valid_count})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-[var(--text-secondary)]">Target Snapshot B</label>
              <select
                value={selectedB ?? ""}
                onChange={(e) => setSnapB(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs"
              >
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    #{s.id} · {s.label} ({s.valid_count})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={!selectedA || !selectedB || compareMutation.isPending}
              onClick={() => compareMutation.mutate()}
              className="orbit-mint-pill rounded-full px-5 py-2 text-sm disabled:opacity-50"
            >
              {compareMutation.isPending ? "Comparing..." : "Compare Snapshots"}
            </button>
          </div>

          {compareMutation.data && (
            <div className="space-y-4 pt-3 border-t border-[var(--border)]">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                  <div className="text-[var(--text-secondary)]">Added in B</div>
                  <div className="font-mono text-xl font-bold text-emerald-400">
                    +{compareMutation.data.summary.added_objects_count.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                  <div className="text-[var(--text-secondary)]">Absent from B</div>
                  <div className="font-mono text-xl font-bold text-amber-400">
                    {compareMutation.data.summary.absent_from_newer_count.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                  <div className="text-[var(--text-secondary)]">Changed Elements</div>
                  <div className="font-mono text-xl font-bold text-[var(--cyan)]">
                    {compareMutation.data.summary.changed_elements_count.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                  <div className="text-[var(--text-secondary)]">Common Objects</div>
                  <div className="font-mono text-xl font-bold">
                    {compareMutation.data.summary.common_objects.toLocaleString()}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <div>{compareMutation.data.scientific_limitations.join(" ")}</div>
              </div>

              {compareMutation.data.top_changed_elements.length > 0 && (
                <div className="overflow-x-auto text-xs">
                  <table className="w-full text-left">
                    <thead className="border-b border-[var(--border)] font-mono text-[var(--text-secondary)]">
                      <tr>
                        <th className="py-2">NORAD</th>
                        <th className="py-2">Name</th>
                        <th className="py-2">Δ Mean Altitude</th>
                        <th className="py-2">Δ Inclination</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {compareMutation.data.top_changed_elements.slice(0, 12).map((row) => (
                        <tr key={row.norad_cat_id}>
                          <td className="py-1.5 font-mono text-[var(--cyan)]">#{row.norad_cat_id}</td>
                          <td className="py-1.5">{row.object_name}</td>
                          <td className="py-1.5 font-mono">{row.delta_altitude_km.toFixed(3)} km</td>
                          <td className="py-1.5 font-mono">{row.delta_inclination_deg.toFixed(4)}°</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
