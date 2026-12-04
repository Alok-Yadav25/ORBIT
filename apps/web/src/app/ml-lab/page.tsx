"use client";

import React, { useMemo, useState } from "react";
import type * as echarts from "echarts";
import { useMutation } from "@tanstack/react-query";
import { Cpu, AlertTriangle, Play } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { EChartBox } from "@/components/charts/EChartBox";
import { ProvenanceInspector, type ProvenanceData } from "@/components/workspace/ProvenanceInspector";
import { apiFetch } from "@/lib/api";

interface MLResult {
  experimental: boolean;
  algorithm: string;
  sample_size: number;
  silhouette_score: number | null;
  pca_explained_variance_ratio: number[];
  clusters: Array<{
    cluster_id: number;
    label: string;
    count: number;
    mean_inclination_deg: number;
    mean_period_min: number;
    mean_altitude_km: number;
    sample_objects: string[];
  }>;
  points: Array<{
    norad_cat_id: number;
    object_name: string;
    cluster_id: number;
    pca_x: number;
    pca_y: number;
    regime: string;
  }>;
  scientific_limitations: string[];
  provenance: ProvenanceData;
}

export default function MLLabPage() {
  const [algorithm, setAlgorithm] = useState<"kmeans" | "dbscan" | "isolation_forest">("kmeans");
  const [nClusters, setNClusters] = useState(5);
  const [sampleLimit, setSampleLimit] = useState(1200);

  const mlMutation = useMutation({
    mutationFn: () =>
      apiFetch<MLResult>("/api/v1/ml/cluster", {
        method: "POST",
        body: JSON.stringify({
          algorithm,
          n_clusters: nClusters,
          sample_limit: sampleLimit,
        }),
      }),
  });

  const scatterOption: echarts.EChartsOption = useMemo(() => {
    const pts = mlMutation.data?.points || [];
    const groups = new Map<number, Array<[number, number, string]>>();
    for (const p of pts) {
      if (!groups.has(p.cluster_id)) groups.set(p.cluster_id, []);
      groups.get(p.cluster_id)!.push([p.pca_x, p.pca_y, `${p.object_name} (#${p.norad_cat_id}, ${p.regime})`]);
    }
    return {
      tooltip: {
        trigger: "item",
        formatter: (params) => {
          const item = Array.isArray(params) ? params[0] : params;
          const val = item?.value as [number, number, string] | undefined;
          return val?.[2] || "";
        },
      },
      legend: { bottom: 0 },
      xAxis: { type: "value", name: "PCA Component 1" },
      yAxis: { type: "value", name: "PCA Component 2" },
      series: Array.from(groups.entries()).map(([cid, data]) => ({
        name: cid === -1 ? "Outlier / Noise" : `Cluster ${cid}`,
        type: "scatter",
        symbolSize: cid === -1 ? 8 : 6,
        data,
      })),
    };
  }, [mlMutation.data]);

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--violet)]">
            <Cpu className="h-3.5 w-3.5" /> EXPERIMENTAL ML LAB
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Orbital Population Clustering & Outlier Exploration</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Exploratory scikit-learn clustering over standardized inclination, log(period), eccentricity, and log(altitude).
          </p>
        </div>

        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <p>
            Exploratory analytics only. Statistical outliers reflect uncommon orbital parameters (such as transfer orbits or HEO), NOT damaged spacecraft, operational danger, or collision risk.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 grid sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="text-xs text-[var(--text-secondary)]">Algorithm</label>
            <select
              value={algorithm}
              onChange={(e) => setAlgorithm(e.target.value as "kmeans" | "dbscan" | "isolation_forest")}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs"
            >
              <option value="kmeans">K-Means Clustering</option>
              <option value="dbscan">DBSCAN Density Clustering</option>
              <option value="isolation_forest">Isolation Forest Outliers</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-[var(--text-secondary)]">Clusters (K-Means)</label>
            <input
              type="number"
              min={2}
              max={10}
              disabled={algorithm !== "kmeans"}
              value={nClusters}
              onChange={(e) => setNClusters(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs font-mono disabled:opacity-40"
            />
          </div>
          <div>
            <label className="text-xs text-[var(--text-secondary)]">Sample Limit</label>
            <input
              type="number"
              min={100}
              max={3000}
              step={100}
              value={sampleLimit}
              onChange={(e) => setSampleLimit(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs font-mono"
            />
          </div>
          <button
            type="button"
            onClick={() => mlMutation.mutate()}
            disabled={mlMutation.isPending}
            className="orbit-mint-pill inline-flex items-center justify-center gap-2 rounded-full px-5 py-2 text-sm"
          >
            <Play className="h-4 w-4" />
            <span>{mlMutation.isPending ? "Running..." : "Run Clustering"}</span>
          </button>
        </div>

        {mlMutation.data && (
          <div className="space-y-6">
            <div className="grid sm:grid-cols-3 gap-4 text-xs">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="text-[var(--text-secondary)]">Objects Analyzed</div>
                <div className="font-mono text-2xl font-bold mt-1">{mlMutation.data.sample_size.toLocaleString()}</div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="text-[var(--text-secondary)]">Silhouette Score</div>
                <div className="font-mono text-2xl font-bold text-[var(--cyan)] mt-1">
                  {mlMutation.data.silhouette_score ?? "N/A"}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="text-[var(--text-secondary)]">PCA Explained Variance</div>
                <div className="font-mono text-lg font-bold mt-1">
                  {mlMutation.data.pca_explained_variance_ratio.map((v) => `${(v * 100).toFixed(1)}%`).join(" + ")}
                </div>
              </div>
            </div>

            <EChartBox
              title="PCA 2D Projection of Orbital Parameter Clusters"
              option={scatterOption}
              height={360}
              exportName="orbit-ml-clusters"
            />

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border)] font-mono text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5">Cluster</th>
                    <th className="px-4 py-2.5">Count</th>
                    <th className="px-4 py-2.5">Mean Inc</th>
                    <th className="px-4 py-2.5">Mean Period</th>
                    <th className="px-4 py-2.5">Mean Altitude</th>
                    <th className="px-4 py-2.5">Sample Objects</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {mlMutation.data.clusters.map((c) => (
                    <tr key={c.cluster_id}>
                      <td className="px-4 py-2 font-semibold">{c.label}</td>
                      <td className="px-4 py-2 font-mono">{c.count}</td>
                      <td className="px-4 py-2 font-mono">{c.mean_inclination_deg}°</td>
                      <td className="px-4 py-2 font-mono">{c.mean_period_min} min</td>
                      <td className="px-4 py-2 font-mono">{c.mean_altitude_km} km</td>
                      <td className="px-4 py-2 text-[var(--text-secondary)]">{c.sample_objects.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ProvenanceInspector provenance={mlMutation.data.provenance} />
          </div>
        )}
      </div>
    </AppShell>
  );
}
