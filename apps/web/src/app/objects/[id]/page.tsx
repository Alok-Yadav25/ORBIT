"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Globe2, Bookmark, FileDown, ExternalLink, Sparkles } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { EChartBox } from "@/components/charts/EChartBox";
import { OrbitalFingerprint } from "@/components/satellites/OrbitalFingerprint";
import { ProvenanceInspector, type ProvenanceData } from "@/components/workspace/ProvenanceInspector";
import { API_BASE_URL, apiFetch, parseApiErrorResponse } from "@/lib/api";
import { useOrbitStore } from "@/stores/orbitStore";
import type { CompactOMMElement } from "@orbit/contracts";

interface ObjectDetailResponse {
  object: CompactOMMElement;
  propagated_state: {
    timestamp_utc: string;
    days_from_epoch: number;
    teme_position_km: [number, number, number];
    teme_velocity_km_s: [number, number, number];
    ecef_position_km: [number, number, number];
    latitude_deg: number;
    longitude_deg: number;
    altitude_km: number;
    speed_km_s: number;
    valid: boolean;
    error: string | null;
    provenance: ProvenanceData;
  };
  source_links: {
    celestrak_gp_omm: string;
    celestrak_satcat: string;
  };
}

export default function ObjectDetailPage() {
  const params = useParams<{ id: string }>();
  const noradId = Number(params.id);
  const setSelectedNoradId = useOrbitStore((s) => s.setSelectedNoradId);

  const detailQuery = useQuery({
    queryKey: ["object-detail", noradId],
    enabled: Number.isFinite(noradId),
    queryFn: () => apiFetch<ObjectDetailResponse>(`/api/v1/catalog/${noradId}`),
  });

  const historyQuery = useQuery({
    queryKey: ["object-history", noradId],
    enabled: Number.isFinite(noradId),
    queryFn: () =>
      apiFetch<{
        records: Array<{
          id: number;
          epoch_utc: string;
          mean_motion: number;
          eccentricity: number;
          inclination_deg: number;
          period_min: number;
          perigee_km: number;
          apogee_km: number;
          source_format: string;
        }>;
      }>(`/api/v1/catalog/${noradId}/history`),
  });

  const trajQuery = useQuery({
    queryKey: ["object-detail-trajectory", noradId],
    enabled: Number.isFinite(noradId),
    queryFn: () =>
      apiFetch<{
        frames: {
          ground_track_wgs84: {
            segments: Array<Array<{ t: string; altitude_km: number; speed_km_s: number }>>;
          };
        };
      }>("/api/v1/orbits/trajectory", {
        method: "POST",
        body: JSON.stringify({ norad_cat_id: noradId, duration_minutes: 105, step_seconds: 120 }),
      }),
  });

  const altProfileOption = useMemo(() => {
    const pts = (trajQuery.data?.frames.ground_track_wgs84.segments || []).flat();
    return {
      tooltip: { trigger: "axis" as const },
      grid: { left: 52, right: 52, top: 20, bottom: 28 },
      xAxis: { type: "category" as const, data: pts.map((p) => p.t.slice(11, 16)) },
      yAxis: [
        { type: "value" as const, name: "Alt (km)", scale: true },
        { type: "value" as const, name: "Speed (km/s)", scale: true },
      ],
      series: [
        { name: "Altitude (km)", type: "line" as const, smooth: true, showSymbol: false, data: pts.map((p) => p.altitude_km), itemStyle: { color: "#22D3EE" } },
        { name: "Speed (km/s)", type: "line" as const, yAxisIndex: 1, smooth: true, showSymbol: false, data: pts.map((p) => p.speed_km_s), itemStyle: { color: "#397BFF" } },
      ],
    };
  }, [trajQuery.data]);

  const [actionMsg, setActionMsg] = React.useState<string | null>(null);

  const handleDownloadReport = async (format: "pdf" | "json" | "csv") => {
    setActionMsg(null);
    const res = await fetch(`${API_BASE_URL}/api/v1/reports/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        report_type: "object_profile",
        export_format: format,
        norad_cat_id: noradId,
      }),
    });
    if (!res.ok) {
      setActionMsg(await parseApiErrorResponse(res, `Report failed (${res.status})`));
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `orbit-object-${noradId}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    setActionMsg(`Downloaded orbit-object-${noradId}.${format}`);
  };

  if (detailQuery.isLoading) {
    return (
      <AppShell>
        <div className="py-12 text-center text-sm font-mono text-[var(--text-secondary)]">
          Propagating object NORAD #{noradId}...
        </div>
      </AppShell>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <AppShell>
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 space-y-3">
          <h1 className="font-display text-xl font-bold">Object Not Found</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {(detailQuery.error as Error)?.message || `NORAD #${noradId} is not in the active snapshot.`}
          </p>
          <Link href="/catalog" className="inline-flex items-center gap-1.5 text-sm text-[var(--primary)]">
            <ArrowLeft className="h-4 w-4" /> Back to Catalog
          </Link>
        </div>
      </AppShell>
    );
  }

  const { object: obj, propagated_state: prop, source_links } = detailQuery.data;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <Link href="/catalog" className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--primary)]">
              <ArrowLeft className="h-3.5 w-3.5" /> Catalog
            </Link>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="font-display text-2xl sm:text-3xl font-bold">{obj.objectName}</h1>
              <span className="rounded-md border border-[var(--cyan)]/40 bg-[var(--cyan)]/10 px-2.5 py-0.5 font-mono text-xs text-[var(--cyan)]">
                NORAD #{obj.noradCatId}
              </span>
              <span className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 font-mono text-xs">
                {obj.classification}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href={`/explore?norad=${obj.noradCatId}`}
              onClick={() => setSelectedNoradId(obj.noradCatId)}
              className="orbit-mint-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs"
            >
              <Globe2 className="h-3.5 w-3.5" /> View on 3D Globe
            </Link>
            <button
              type="button"
              onClick={async () => {
                try {
                  await apiFetch("/api/v1/watchlists", {
                    method: "POST",
                    body: JSON.stringify({ norad_cat_id: obj.noradCatId }),
                  });
                  setActionMsg(`Saved NORAD #${obj.noradCatId} to watchlist.`);
                } catch (err) {
                  setActionMsg((err as Error).message || "Unable to save watchlist.");
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
            >
              <Bookmark className="h-3.5 w-3.5 text-amber-400" /> Save Watchlist
            </button>
            <button
              type="button"
              onClick={() => handleDownloadReport("pdf")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
            >
              <FileDown className="h-3.5 w-3.5" /> PDF
            </button>
            <button
              type="button"
              onClick={() => handleDownloadReport("csv")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
            >
              CSV
            </button>
            <button
              type="button"
              onClick={() => handleDownloadReport("json")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
            >
              JSON
            </button>
            <Link
              href={`/assistant?norad=${obj.noradCatId}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--violet)]"
            >
              <Sparkles className="h-3.5 w-3.5" /> Explain Orbit
            </Link>
          </div>
        </div>

        {actionMsg && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-mono text-[var(--cyan)]">
            {actionMsg}
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            {/* Propagated Position & Coordinate Frames */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold">SGP4 Propagated State (UTC)</h2>
                <span className="font-mono text-xs text-[var(--text-secondary)]">{prop.timestamp_utc}</span>
              </div>
              <div className="grid sm:grid-cols-4 gap-4 text-xs">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                  <div className="text-[var(--text-secondary)]">WGS-84 Altitude</div>
                  <div className="font-mono text-lg font-bold text-[var(--cyan)]">{prop.altitude_km.toFixed(2)} km</div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                  <div className="text-[var(--text-secondary)]">Orbital Speed</div>
                  <div className="font-mono text-lg font-bold">{prop.speed_km_s.toFixed(4)} km/s</div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                  <div className="text-[var(--text-secondary)]">Latitude</div>
                  <div className="font-mono text-lg font-bold">{prop.latitude_deg.toFixed(4)}°</div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                  <div className="text-[var(--text-secondary)]">Longitude</div>
                  <div className="font-mono text-lg font-bold">{prop.longitude_deg.toFixed(4)}°</div>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs font-mono">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                  <div className="text-[10px] text-[var(--text-secondary)] mb-1">TEME Inertial Vector (km)</div>
                  <div>[{prop.teme_position_km.map((n) => n.toFixed(2)).join(", ")}]</div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                  <div className="text-[10px] text-[var(--text-secondary)] mb-1">ITRF / ECEF Vector (km)</div>
                  <div>[{prop.ecef_position_km.map((n) => n.toFixed(2)).join(", ")}]</div>
                </div>
              </div>
            </div>

            {/* Orbital Elements & Metadata */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
              <h2 className="font-display text-base font-semibold">Orbital Elements & Catalog Metadata</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <div className="text-[var(--text-secondary)]">Int&apos;l Designator</div>
                  <div className="font-mono">{obj.objectId || "Unavailable"}</div>
                </div>
                <div>
                  <div className="text-[var(--text-secondary)]">Regime</div>
                  <div className="font-mono">{obj.regime}</div>
                </div>
                <div>
                  <div className="text-[var(--text-secondary)]">Owner / Country</div>
                  <div className="font-mono">{obj.owner || "Unspecified"}</div>
                </div>
                <div>
                  <div className="text-[var(--text-secondary)]">Launch Date / Site</div>
                  <div className="font-mono">{obj.launchDate || "—"} {obj.launchSite ? `(${obj.launchSite})` : ""}</div>
                </div>
                <div>
                  <div className="text-[var(--text-secondary)]">Ops Status Code</div>
                  <div className="font-mono">{obj.opsStatusCode || "Unspecified (not inferred)"}</div>
                </div>
                <div>
                  <div className="text-[var(--text-secondary)]">Inclination</div>
                  <div className="font-mono">{obj.inclinationDeg.toFixed(4)}°</div>
                </div>
                <div>
                  <div className="text-[var(--text-secondary)]">Eccentricity</div>
                  <div className="font-mono">{obj.eccentricity.toFixed(7)}</div>
                </div>
                <div>
                  <div className="text-[var(--text-secondary)]">Period (1440 / n)</div>
                  <div className="font-mono">{obj.periodMin.toFixed(3)} min</div>
                </div>
                <div>
                  <div className="text-[var(--text-secondary)]">Perigee × Apogee</div>
                  <div className="font-mono">{obj.perigeeKm.toFixed(1)} × {obj.apogeeKm.toFixed(1)} km</div>
                </div>
                <div>
                  <div className="text-[var(--text-secondary)]">RAAN / Arg. Perigee</div>
                  <div className="font-mono">{obj.raOfAscNodeDeg.toFixed(2)}° / {obj.argOfPericenterDeg.toFixed(2)}°</div>
                </div>
                <div>
                  <div className="text-[var(--text-secondary)]">B-Star Drag Term</div>
                  <div className="font-mono">{obj.bstar.toExponential(4)}</div>
                </div>
                <div>
                  <div className="text-[var(--text-secondary)]">Element Epoch</div>
                  <div className="font-mono text-[11px]">{obj.epoch}</div>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap gap-3 text-xs">
                <a
                  href={source_links.celestrak_gp_omm}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--primary)] hover:underline"
                >
                  CelesTrak GP OMM CSV <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={source_links.celestrak_satcat}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--primary)] hover:underline"
                >
                  CelesTrak SATCAT Entry <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <ProvenanceInspector provenance={prop.provenance} defaultExpanded />

            {trajQuery.data && (
              <EChartBox
                title="Forward Altitude & Speed Profile (105-min SGP4 Window)"
                option={altProfileOption}
                height={240}
                exportName={`orbit-object-${noradId}-profile`}
              />
            )}
          </div>

          <div className="lg:col-span-4 space-y-4">
            <OrbitalFingerprint
              objectName={obj.objectName}
              inclinationDeg={obj.inclinationDeg}
              eccentricity={obj.eccentricity}
              meanAltitudeKm={0.5 * (obj.perigeeKm + obj.apogeeKm)}
              periodMin={obj.periodMin}
              meanMotion={obj.meanMotion}
            />

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5">
              <h3 className="text-sm font-semibold">Stored Element History</h3>
              <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
                {(historyQuery.data?.records || []).map((rec) => (
                  <div key={rec.id} className="rounded border border-[var(--border)] bg-[var(--background)] p-2 font-mono">
                    <div className="text-[11px] text-[var(--cyan)]">{rec.epoch_utc}</div>
                    <div className="text-[10px] text-[var(--text-secondary)]">
                      {rec.perigee_km.toFixed(1)}×{rec.apogee_km.toFixed(1)} km · i={rec.inclination_deg.toFixed(2)}° · {rec.source_format}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
