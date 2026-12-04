"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, Play, Compass, Radar, Upload, Globe2 } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { EChartBox } from "@/components/charts/EChartBox";
import { Encounter3DView } from "@/components/conjunctions/Encounter3DView";
import { ProvenanceInspector, type ProvenanceData } from "@/components/workspace/ProvenanceInspector";
import { apiFetch, API_BASE_URL, parseApiErrorResponse } from "@/lib/api";

interface PairAnalysisResult {
  object_a: { norad_cat_id: number; object_name: string; epoch_utc: string; days_since_epoch_at_midpoint: number };
  object_b: { norad_cat_id: number; object_name: string; epoch_utc: string; days_since_epoch_at_midpoint: number };
  analysis_window: { start_utc: string; end_utc: string; duration_hours: number; coarse_step_seconds: number; coarse_samples: number };
  closest_approach: {
    tca_utc: string;
    min_separation_km: number;
    relative_speed_km_s: number;
    position_a_teme_km: [number, number, number];
    position_b_teme_km: [number, number, number];
  };
  collision_probability_status: string;
  distance_series: Array<{ t_utc: string; hours_from_start: number; separation_km: number; relative_speed_km_s: number }>;
  local_encounter_tracks: {
    object_a_teme: Array<{ t_offset_s: number; xyz_km: [number, number, number] }>;
    object_b_teme: Array<{ t_offset_s: number; xyz_km: [number, number, number] }>;
  };
  duration_ms: number;
  provenance: ProvenanceData;
}

interface CatalogScreenResult {
  target: { norad_cat_id: number; object_name: string; regime: string; perigee_km: number; apogee_km: number };
  screening_parameters: {
    window_hours: number;
    threshold_km: number;
    shell_overlap_candidates_checked: number;
  };
  matches_found: number;
  encounters: Array<{
    norad_cat_id: number;
    object_name: string;
    classification: string;
    regime: string;
    tca_utc: string;
    min_separation_km: number;
    relative_speed_km_s: number;
    candidate_epoch_age_days: number;
  }>;
  duration_ms: number;
  provenance: ProvenanceData;
}

interface CDMAnalysisResult {
  message_id: string;
  originator: string;
  tca_utc: string;
  miss_distance_m: number;
  relative_speed_m_s: number | null;
  relative_position_rtn_m: [number, number, number];
  hard_body_radius_m: number;
  covariance_available: boolean;
  collision_probability_2d: number | null;
  collision_probability_status: string;
  combined_1sigma_axes_m: { sigma_minor_m: number; sigma_mid_m: number; sigma_major_m: number } | null;
  combined_3sigma_axes_m: { sigma_minor_m: number; sigma_mid_m: number; sigma_major_m: number } | null;
  combined_3sigma_principal_axes_rtn?: number[][] | null;
  object1: { designator: string; name: string; object_type: string; has_covariance: boolean };
  object2: { designator: string; name: string; object_type: string; has_covariance: boolean };
  provenance: ProvenanceData;
}

function ConjunctionsContent() {
  const searchParams = useSearchParams();
  const initialPrimary = searchParams.get("primary") || "25544";
  const initialSecondary = searchParams.get("secondary") || "48274";
  const [noradA, setNoradA] = useState(initialPrimary);
  const [noradB, setNoradB] = useState(initialSecondary);
  const [windowHours, setWindowHours] = useState(24);
  const [searchTerm, setSearchTerm] = useState("");

  // One-vs-Catalog state
  const [screenTarget, setScreenTarget] = useState(initialPrimary);

  useEffect(() => {
    const primary = searchParams.get("primary");
    const secondary = searchParams.get("secondary");
    if (primary && /^\d+$/.test(primary)) {
      setNoradA(primary);
      setScreenTarget(primary);
    }
    if (secondary && /^\d+$/.test(secondary)) {
      setNoradB(secondary);
    }
  }, [searchParams]);
  const [screenWindowH, setScreenWindowH] = useState(24);
  const [screenThreshKm, setScreenThreshKm] = useState(75);

  // CDM Covariance state
  const [cdmText, setCdmText] = useState("");
  const [cdmRadiusM, setCdmRadiusM] = useState(15);
  const [cdmResult, setCdmResult] = useState<CDMAnalysisResult | null>(null);
  const [cdmError, setCdmError] = useState<string | null>(null);

  const socratesQuery = useQuery({
    queryKey: ["socrates-reports", searchTerm],
    queryFn: () =>
      apiFetch<{
        count: number;
        reports: Array<{
          id: number;
          norad_cat_id_1: number;
          object_name_1: string;
          dse_1: number | null;
          norad_cat_id_2: number;
          object_name_2: string;
          dse_2: number | null;
          tca_utc: string;
          tca_range_km: number;
          tca_relative_speed_km_s: number | null;
          max_prob: number | null;
        }>;
      }>(`/api/v1/conjunctions/reports?limit=40${searchTerm ? `&q=${encodeURIComponent(searchTerm)}` : ""}`),
  });

  const pairMutation = useMutation({
    mutationFn: () =>
      apiFetch<PairAnalysisResult>("/api/v1/conjunctions/educational-analysis", {
        method: "POST",
        body: JSON.stringify({
          norad_cat_id_a: Number(noradA),
          norad_cat_id_b: Number(noradB),
          window_hours: windowHours,
          coarse_step_seconds: 30,
        }),
      }),
  });

  const screenMutation = useMutation({
    mutationFn: () =>
      apiFetch<CatalogScreenResult>("/api/v1/conjunctions/screen-catalog", {
        method: "POST",
        body: JSON.stringify({
          target_norad_cat_id: Number(screenTarget),
          window_hours: screenWindowH,
          threshold_km: screenThreshKm,
        }),
      }),
  });

  const loadSampleCdm = async () => {
    setCdmError(null);
    try {
      const res = await apiFetch<{ raw_kvn: string; analysis: CDMAnalysisResult }>("/api/v1/conjunctions/cdm/sample");
      setCdmText(res.raw_kvn);
      setCdmResult(res.analysis);
    } catch (e) {
      setCdmError((e as Error).message);
    }
  };

  const analyzeCdmText = async () => {
    setCdmError(null);
    try {
      const analysis = await apiFetch<CDMAnalysisResult>("/api/v1/conjunctions/cdm/analyze", {
        method: "POST",
        body: JSON.stringify({ raw_text: cdmText, hard_body_radius_m: cdmRadiusM }),
      });
      setCdmResult(analysis);
    } catch (e) {
      setCdmError((e as Error).message);
    }
  };

  const handleCdmUpload = async (file: File) => {
    setCdmError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("hard_body_radius_m", String(cdmRadiusM));
      const res = await fetch(`${API_BASE_URL}/api/v1/conjunctions/cdm/upload`, { method: "POST", body: fd });
      if (!res.ok) throw new Error(await parseApiErrorResponse(res, "CDM upload failed"));
      const data = await res.json();
      setCdmResult(data);
    } catch (e) {
      setCdmError((e as Error).message);
    }
  };

  const chartOption = useMemo(() => {
    const series = pairMutation.data?.distance_series || [];
    return {
      tooltip: { trigger: "axis" as const },
      grid: { left: 56, right: 24, top: 20, bottom: 36 },
      xAxis: {
        type: "category" as const,
        data: series.map((s) => `+${s.hours_from_start.toFixed(1)}h`),
        name: "Hours",
      },
      yAxis: { type: "value" as const, name: "Separation (km)" },
      series: [
        {
          name: "Relative Separation (km)",
          type: "line" as const,
          smooth: true,
          showSymbol: false,
          data: series.map((s) => s.separation_km),
          lineStyle: { color: "#38BDF8", width: 2 },
        },
      ],
    };
  }, [pairMutation.data]);

  return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">Close-Approach Explorer</h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
              Pairwise SGP4 screening, 1-vs-catalog shell search, SOCRATES digests, and CCSDS CDM covariance analysis.
            </p>
          </div>
          <Link
            href={`/explore?pair=${noradA},${noradB}`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium hover:border-[var(--cyan)]/60 transition-colors"
          >
            <Globe2 className="h-3.5 w-3.5 text-[var(--cyan)]" />
            <span>Open Pair in 3D Globe</span>
          </Link>
        </div>

        {/* Concise Scientific Disclaimer */}
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 flex items-center gap-3 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
          <span>
            Minimum separation from GP elements is NOT collision probability; GP catalogs omit state covariance matrices. Collision probability (Pc) appears only when analyzing a CCSDS CDM containing RTN covariance.
          </span>
        </div>

        {/* Pairwise Close-Approach Analyzer */}
        <div className="orbit-glass rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-[var(--cyan)]" />
              <h2 className="font-display text-base font-semibold">Pairwise SGP4 Refinement</h2>
            </div>
            <span className="font-mono text-[11px] text-[var(--text-secondary)]">Vectorized sgp4_array + SciPy Brent</span>
          </div>

          <div className="grid sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="text-xs text-[var(--text-secondary)]">Object A (NORAD ID)</label>
              <input
                type="number"
                value={noradA}
                onChange={(e) => setNoradA(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-[var(--text-secondary)]">Object B (NORAD ID)</label>
              <input
                type="number"
                value={noradB}
                onChange={(e) => setNoradB(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-[var(--text-secondary)]">Window (Hours, max 168)</label>
              <input
                type="number"
                min={1}
                max={168}
                value={windowHours}
                onChange={(e) => setWindowHours(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm font-mono"
              />
            </div>
            <button
              type="button"
              onClick={() => pairMutation.mutate()}
              disabled={pairMutation.isPending}
              className="orbit-mint-pill inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              <span>{pairMutation.isPending ? "Refining..." : "Analyze Pair"}</span>
            </button>
          </div>

          {pairMutation.isError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              {(pairMutation.error as Error).message}
            </div>
          )}

          {pairMutation.data && (
            <div className="space-y-4 pt-3 border-t border-[var(--border)]">
              <div className="grid sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/70 p-3">
                  <div className="text-[var(--text-secondary)]">Estimated Min Separation</div>
                  <div className="font-mono text-xl font-bold text-[var(--cyan)]">
                    {pairMutation.data.closest_approach.min_separation_km.toFixed(2)} km
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/70 p-3">
                  <div className="text-[var(--text-secondary)]">Relative Speed at TCA</div>
                  <div className="font-mono text-xl font-bold">
                    {pairMutation.data.closest_approach.relative_speed_km_s.toFixed(3)} km/s
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/70 p-3">
                  <div className="text-[var(--text-secondary)]">Estimated TCA (UTC)</div>
                  <div className="font-mono text-xs font-semibold">{pairMutation.data.closest_approach.tca_utc}</div>
                </div>
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3">
                  <div className="text-amber-700 dark:text-amber-300 font-medium">Collision Probability</div>
                  <div className="text-xs text-amber-800 dark:text-amber-200 mt-0.5">{pairMutation.data.collision_probability_status}</div>
                </div>
              </div>

              <div className="grid lg:grid-cols-2 gap-4">
                <EChartBox
                  title={`Separation Distance (${pairMutation.data.object_a.object_name} vs. ${pairMutation.data.object_b.object_name})`}
                  option={chartOption}
                  height={280}
                  exportName="orbit-close-approach"
                />
                {pairMutation.data.local_encounter_tracks && (
                  <Encounter3DView
                    objectAName={pairMutation.data.object_a.object_name}
                    objectBName={pairMutation.data.object_b.object_name}
                    trackA={pairMutation.data.local_encounter_tracks.object_a_teme}
                    trackB={pairMutation.data.local_encounter_tracks.object_b_teme}
                    posATcaKm={pairMutation.data.closest_approach.position_a_teme_km}
                    posBTcaKm={pairMutation.data.closest_approach.position_b_teme_km}
                    minSeparationKm={pairMutation.data.closest_approach.min_separation_km}
                  />
                )}
              </div>

              <ProvenanceInspector provenance={pairMutation.data.provenance} />
            </div>
          )}
        </div>

        {/* One-vs-Catalog Altitude-Overlap Screening */}
        <div className="orbit-glass rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Radar className="h-4 w-4 text-[var(--primary)]" />
              <h2 className="font-display text-base font-semibold">One-vs-Catalog Altitude-Overlap Pre-Screener</h2>
            </div>
            <span className="font-mono text-[11px] text-[var(--text-secondary)]">Screens target against overlapping shell objects</span>
          </div>

          <div className="grid sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="text-xs text-[var(--text-secondary)]">Target NORAD ID</label>
              <input
                type="number"
                value={screenTarget}
                onChange={(e) => setScreenTarget(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-[var(--text-secondary)]">Horizon (Hours)</label>
              <input
                type="number"
                min={1}
                max={72}
                value={screenWindowH}
                onChange={(e) => setScreenWindowH(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-[var(--text-secondary)]">Miss Threshold (km)</label>
              <input
                type="number"
                min={5}
                max={500}
                value={screenThreshKm}
                onChange={(e) => setScreenThreshKm(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm font-mono"
              />
            </div>
            <button
              type="button"
              onClick={() => screenMutation.mutate()}
              disabled={screenMutation.isPending}
              className="rounded-xl border border-[var(--primary)]/50 bg-[var(--primary)]/15 px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--primary)]/25 disabled:opacity-50 transition-colors"
            >
              {screenMutation.isPending ? "Scanning..." : "Screen Catalog"}
            </button>
          </div>

          {screenMutation.data && (
            <div className="space-y-3 pt-2 border-t border-[var(--border)]">
              <div className="text-xs font-mono text-[var(--text-secondary)]">
                Checked {screenMutation.data.screening_parameters.shell_overlap_candidates_checked.toLocaleString()} shell-overlapping candidates in {screenMutation.data.duration_ms} ms · Matches &lt;= {screenMutation.data.screening_parameters.threshold_km} km:{" "}
                <strong className="text-[var(--cyan)]">{screenMutation.data.matches_found}</strong>
              </div>
              {screenMutation.data.encounters.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--border)] font-mono text-[var(--text-secondary)]">
                      <tr>
                        <th className="py-2 pr-3">Secondary Object</th>
                        <th className="py-2 pr-3">Type</th>
                        <th className="py-2 pr-3">Est. TCA (UTC)</th>
                        <th className="py-2 pr-3">Min Separation</th>
                        <th className="py-2 pr-3">Rel. Speed</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {screenMutation.data.encounters.map((enc) => (
                        <tr key={`${enc.norad_cat_id}-${enc.tca_utc}`}>
                          <td className="py-2 pr-3 font-medium">
                            {enc.object_name} <span className="font-mono text-[var(--cyan)]">#{enc.norad_cat_id}</span>
                          </td>
                          <td className="py-2 pr-3 font-mono text-[10px]">{enc.classification}</td>
                          <td className="py-2 pr-3 font-mono">{enc.tca_utc.slice(0, 19).replace("T", " ")}</td>
                          <td className="py-2 pr-3 font-mono text-[var(--cyan)]">{enc.min_separation_km.toFixed(2)} km</td>
                          <td className="py-2 pr-3 font-mono">{enc.relative_speed_km_s.toFixed(2)} km/s</td>
                          <td className="py-2 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() => {
                                setNoradA(screenTarget);
                                setNoradB(String(enc.norad_cat_id));
                                pairMutation.mutate();
                              }}
                              className="rounded-lg border border-[var(--border)] px-2 py-1 text-[11px] hover:border-[var(--cyan)]"
                            >
                              Refine Pair
                            </button>
                            <Link
                              href={`/explore?pair=${screenTarget},${enc.norad_cat_id}`}
                              className="inline-block rounded-lg border border-[var(--border)] px-2 py-1 text-[11px] hover:border-[var(--primary)]"
                            >
                              3D View
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* CCSDS CDM Covariance Mode */}
        <div className="orbit-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold">CCSDS CDM Parser & Covariance Pc Mode</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Import KVN/XML CDM files or load the sample CDM to compute 2D B-plane collision probability and 3σ ellipsoids.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={loadSampleCdm}
                className="rounded-xl border border-[var(--cyan)]/40 bg-[var(--cyan)]/10 px-3 py-1.5 text-xs font-medium text-[var(--cyan)] hover:bg-[var(--cyan)]/20"
              >
                Load Sample CDM with Covariance
              </button>
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs cursor-pointer hover:border-[var(--primary)]">
                <Upload className="h-3.5 w-3.5" />
                <span>Upload .kvn / .xml</span>
                <input
                  type="file"
                  accept=".kvn,.txt,.cdm,.xml"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleCdmUpload(f);
                  }}
                />
              </label>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-5 space-y-2">
              <textarea
                rows={6}
                value={cdmText}
                onChange={(e) => setCdmText(e.target.value)}
                placeholder="Paste CCSDS CDM (KVN or XML) or click 'Load Sample CDM with Covariance'..."
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 font-mono text-[11px]"
              />
              <div className="flex items-center gap-2">
                <label className="text-xs text-[var(--text-secondary)]">Hard-body Radius (m):</label>
                <input
                  type="number"
                  min={1}
                  max={250}
                  value={cdmRadiusM}
                  onChange={(e) => setCdmRadiusM(Number(e.target.value))}
                  className="w-20 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={analyzeCdmText}
                  disabled={!cdmText.trim()}
                  className="ml-auto rounded-full bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] disabled:opacity-40"
                >
                  Parse CDM
                </button>
              </div>
              {cdmError && <div className="text-xs text-rose-400">{cdmError}</div>}
            </div>

            <div className="lg:col-span-7">
              {cdmResult ? (
                <div className="space-y-3">
                  <div className="grid sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/70 p-3">
                      <div className="text-[var(--text-secondary)]">Miss Distance</div>
                      <div className="font-mono text-lg font-bold text-[var(--cyan)]">{cdmResult.miss_distance_m.toFixed(1)} m</div>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/70 p-3">
                      <div className="text-[var(--text-secondary)]">2D Encounter Pc</div>
                      <div className="font-mono text-lg font-bold text-violet-400">
                        {cdmResult.collision_probability_2d !== null
                          ? cdmResult.collision_probability_2d.toExponential(2)
                          : "N/A"}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/70 p-3">
                      <div className="text-[var(--text-secondary)]">3σ Ellipsoid Axes</div>
                      <div className="font-mono text-xs font-semibold">
                        {cdmResult.combined_3sigma_axes_m
                          ? `${cdmResult.combined_3sigma_axes_m.sigma_minor_m} / ${cdmResult.combined_3sigma_axes_m.sigma_mid_m} / ${cdmResult.combined_3sigma_axes_m.sigma_major_m} m`
                          : "Covariance omitted"}
                      </div>
                    </div>
                  </div>
                  {cdmResult.combined_3sigma_axes_m && (
                    <Encounter3DView
                      objectAName={cdmResult.object1.name}
                      objectBName={cdmResult.object2.name}
                      trackA={[
                        { t_offset_s: -1, xyz_km: [-0.8, 0, 0] },
                        { t_offset_s: 0, xyz_km: [0, 0, 0] },
                        { t_offset_s: 1, xyz_km: [0.8, 0, 0] },
                      ]}
                      trackB={[
                        { t_offset_s: -1, xyz_km: [0, -0.8, cdmResult.relative_position_rtn_m[2] / 1000] },
                        { t_offset_s: 0, xyz_km: [cdmResult.relative_position_rtn_m[0] / 1000, cdmResult.relative_position_rtn_m[1] / 1000, cdmResult.relative_position_rtn_m[2] / 1000] },
                        { t_offset_s: 1, xyz_km: [0, 0.8, cdmResult.relative_position_rtn_m[2] / 1000] },
                      ]}
                      posATcaKm={[0, 0, 0]}
                      posBTcaKm={[
                        cdmResult.relative_position_rtn_m[0] / 1000,
                        cdmResult.relative_position_rtn_m[1] / 1000,
                        cdmResult.relative_position_rtn_m[2] / 1000,
                      ]}
                      minSeparationKm={cdmResult.miss_distance_m / 1000}
                      covariance3SigmaAxesM={cdmResult.combined_3sigma_axes_m}
                      principalAxesRtn={cdmResult.combined_3sigma_principal_axes_rtn}
                    />
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[var(--border)] p-8 text-center text-xs text-[var(--text-secondary)]">
                  Load the sample CDM or upload a .kvn / .xml file to inspect covariance-backed collision probability and 3σ geometry.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Public Provider SOCRATES Reports */}
        <div className="orbit-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold">CelesTrak SOCRATES 7-Day Reports</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Public conjunction screening digest. Load any pair to run independent SGP4 verification.
              </p>
            </div>
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter SOCRATES by name or NORAD ID..."
              className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs w-64"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border)] font-mono text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 pr-3">Object 1</th>
                  <th className="py-2 pr-3">Object 2</th>
                  <th className="py-2 pr-3">TCA (UTC)</th>
                  <th className="py-2 pr-3">Min Range</th>
                  <th className="py-2 pr-3">Rel. Speed</th>
                  <th className="py-2 pr-3">Provider Max Prob</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {(socratesQuery.data?.reports || []).map((r) => (
                  <tr key={r.id} className="hover:bg-[var(--surface-elevated)]/40">
                    <td className="py-2 pr-3">
                      <div className="font-medium">{r.object_name_1}</div>
                      <div className="font-mono text-[10px] text-[var(--cyan)]">#{r.norad_cat_id_1} (DSE {r.dse_1 ?? "—"})</div>
                    </td>
                    <td className="py-2 pr-3">
                      <div className="font-medium">{r.object_name_2}</div>
                      <div className="font-mono text-[10px] text-[var(--cyan)]">#{r.norad_cat_id_2} (DSE {r.dse_2 ?? "—"})</div>
                    </td>
                    <td className="py-2 pr-3 font-mono">{r.tca_utc.replace("T", " ").slice(0, 19)}</td>
                    <td className="py-2 pr-3 font-mono text-[var(--cyan)]">{r.tca_range_km.toFixed(3)} km</td>
                    <td className="py-2 pr-3 font-mono">{r.tca_relative_speed_km_s?.toFixed(2) ?? "—"} km/s</td>
                    <td className="py-2 pr-3 font-mono">{r.max_prob !== null ? r.max_prob.toExponential(2) : "—"}</td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setNoradA(String(r.norad_cat_id_1));
                          setNoradB(String(r.norad_cat_id_2));
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        className="rounded-lg border border-[var(--border)] px-2 py-1 text-[11px] hover:border-[var(--primary)]"
                      >
                        Load Pair
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
  );
}

export default function ConjunctionsPage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="p-8 text-sm font-mono">Loading conjunction explorer...</div>}>
        <ConjunctionsContent />
      </Suspense>
    </AppShell>
  );
}
