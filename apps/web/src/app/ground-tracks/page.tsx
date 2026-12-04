"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Eye, MapPin, Sun, Calendar, Download } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { ProvenanceInspector, type ProvenanceData } from "@/components/workspace/ProvenanceInspector";
import { API_BASE_URL, apiFetch, parseApiErrorResponse } from "@/lib/api";
import { useOrbitStore } from "@/stores/orbitStore";

interface GroundTrackResponse {
  norad_cat_id: number;
  object_name: string;
  current_state: {
    timestamp_utc: string;
    latitude_deg: number;
    longitude_deg: number;
    altitude_km: number;
    speed_km_s: number;
  };
  ground_track_wgs84: {
    segments: Array<Array<{ t: string; latitude_deg: number; longitude_deg: number; altitude_km: number }>>;
  };
  observer_visibility?: {
    geometric_line_of_sight: boolean;
    elevation_deg: number;
    azimuth_deg: number;
    slant_range_km: number;
    naked_eye_visibility_status: string;
    visibility_caveats: string[];
  } | null;
  provenance: ProvenanceData;
}

function computeNightTerminatorPolygon(
  timestampIso: string,
  toX: (lon: number) => number,
  toY: (lat: number) => number,
): { polygonPoints: string; sunLatDeg: number; sunLonDeg: number } {
  const dt = new Date(timestampIso);
  const jd = dt.getTime() / 86400000 + 2440587.5;
  const d = jd - 2451545.0;

  // Low-precision solar ephemeris (Meeus) for educational day/night shading
  const g = ((357.529 + 0.98560028 * d) % 360) * (Math.PI / 180);
  const q = (280.459 + 0.98564736 * d) % 360;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * (Math.PI / 180);
  const eps = (23.439 - 0.00000036 * d) * (Math.PI / 180);

  const sinDec = Math.sin(eps) * Math.sin(L);
  const decRad = Math.asin(sinDec);
  const decDeg = (decRad * 180) / Math.PI;

  const raRad = Math.atan2(Math.cos(eps) * Math.sin(L), Math.cos(L));
  const raDeg = ((raRad * 180) / Math.PI + 360) % 360;
  const gmstDeg = ((280.46061837 + 360.98564736629 * d) % 360 + 360) % 360;
  let subsolarLon = raDeg - gmstDeg;
  while (subsolarLon > 180) subsolarLon -= 360;
  while (subsolarLon < -180) subsolarLon += 360;

  const tanDec = Math.abs(Math.tan(decRad)) < 1e-4 ? 1e-4 : Math.tan(decRad);
  const pts: string[] = [];
  for (let lon = -180; lon <= 180; lon += 4) {
    const dLonRad = ((lon - subsolarLon) * Math.PI) / 180;
    const latRad = Math.atan(-Math.cos(dLonRad) / tanDec);
    const latDeg = (latRad * 180) / Math.PI;
    pts.push(`${toX(lon).toFixed(1)},${toY(latDeg).toFixed(1)}`);
  }

  // Close night polygon toward pole opposite the Sun's hemisphere
  const nightPoleLat = decDeg >= 0 ? -90 : 90;
  pts.push(`${toX(180).toFixed(1)},${toY(nightPoleLat).toFixed(1)}`);
  pts.push(`${toX(-180).toFixed(1)},${toY(nightPoleLat).toFixed(1)}`);
  return { polygonPoints: pts.join(" "), sunLatDeg: decDeg, sunLonDeg: subsolarLon };
}

function GroundTracksContent() {
  const searchParams = useSearchParams();
  const initialNoradParam = Number(searchParams.get("norad"));
  const [noradId, setNoradId] = useState(
    Number.isFinite(initialNoradParam) && initialNoradParam > 0 ? initialNoradParam : 25544,
  );
  const [durationMin, setDurationMin] = useState(190);
  const [obsLat, setObsLat] = useState(28.6139);
  const [obsLon, setObsLon] = useState(77.209);
  const [showTerminator, setShowTerminator] = useState(true);
  const [useClockTime, setUseClockTime] = useState(false);
  const [passDays, setPassDays] = useState(5);
  const [minElevDeg, setMinElevDeg] = useState(10);
  const [icsError, setIcsError] = useState<string | null>(null);

  // Only subscribe to simulation clock seconds when synced, avoiding 60 FPS re-renders otherwise.
  const clockSecondMs = useOrbitStore((s) => (useClockTime ? Math.floor(s.clockTimeMs / 1000) * 1000 : 0));

  useEffect(() => {
    const raw = searchParams.get("norad");
    if (!raw) return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      setNoradId(parsed);
    }
  }, [searchParams]);

  const queryTimestampIso = useMemo(
    () => (useClockTime ? new Date(clockSecondMs).toISOString() : undefined),
    [useClockTime, clockSecondMs],
  );

  // Past 45-min history track + forward model track
  const historyStartIso = useMemo(() => {
    const baseMs = useClockTime ? clockSecondMs : Date.now();
    return new Date(baseMs - 45 * 60_000).toISOString();
  }, [useClockTime, clockSecondMs]);

  const gtQuery = useQuery({
    queryKey: ["ground-track", noradId, durationMin, obsLat, obsLon, queryTimestampIso],
    queryFn: () =>
      apiFetch<GroundTrackResponse>("/api/v1/orbits/ground-track", {
        method: "POST",
        body: JSON.stringify({
          norad_cat_id: noradId,
          start_time_utc: queryTimestampIso,
          duration_minutes: durationMin,
          step_seconds: 60,
          observer_lat_deg: obsLat,
          observer_lon_deg: obsLon,
        }),
      }),
  });

  const pastQuery = useQuery({
    queryKey: ["ground-track-past", noradId, historyStartIso],
    queryFn: () =>
      apiFetch<GroundTrackResponse>("/api/v1/orbits/ground-track", {
        method: "POST",
        body: JSON.stringify({
          norad_cat_id: noradId,
          start_time_utc: historyStartIso,
          duration_minutes: 45,
          step_seconds: 60,
        }),
      }),
  });

  const passesQuery = useQuery({
    queryKey: ["observer-passes", noradId, obsLat, obsLon, passDays, minElevDeg, queryTimestampIso],
    queryFn: () =>
      apiFetch<{
        passes_found: number;
        passes: Array<{
          pass_index: number;
          aos_utc: string;
          tca_utc: string;
          los_utc: string;
          duration_sec: number;
          max_elevation_deg: number;
          aos_azimuth_deg: number;
          tca_azimuth_deg: number;
          los_azimuth_deg: number;
          min_slant_range_km: number;
          satellite_sunlit: boolean;
          sunlit_fraction?: number;
          illumination_status?: string;
          ground_sky_condition: string;
          likely_visually_favorable: boolean;
        }>;
      }>("/api/v1/orbits/passes", {
        method: "POST",
        body: JSON.stringify({
          norad_cat_id: noradId,
          observer_lat_deg: obsLat,
          observer_lon_deg: obsLon,
          start_time_utc: queryTimestampIso,
          days: passDays,
          min_elevation_deg: minElevDeg,
        }),
      }),
  });

  const handleDownloadIcs = async () => {
    setIcsError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/orbits/passes/ics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          norad_cat_id: noradId,
          observer_lat_deg: obsLat,
          observer_lon_deg: obsLon,
          start_time_utc: queryTimestampIso,
          days: passDays,
          min_elevation_deg: minElevDeg,
        }),
      });
      if (!res.ok) {
        setIcsError(await parseApiErrorResponse(res, `Failed to export .ics (${res.status})`));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `orbit-passes-${noradId}.ics`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setIcsError((err as Error).message || "Unable to export .ics schedule.");
    }
  };

  const toX = (lon: number) => ((lon + 180) / 360) * 900;
  const toY = (lat: number) => ((90 - lat) / 180) * 450;

  const terminator = useMemo(() => {
    const ts = gtQuery.data?.current_state.timestamp_utc || new Date().toISOString();
    return computeNightTerminatorPolygon(ts, toX, toY);
  }, [gtQuery.data?.current_state.timestamp_utc]);

  return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">Ground-Track Explorer</h1>
            <p className="text-sm text-[var(--text-secondary)]">
              WGS-84 historical &amp; forward sub-satellite tracks, solar day/night terminator, and geometric observer line-of-sight analysis.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showTerminator}
                onChange={(e) => setShowTerminator(e.target.checked)}
                className="accent-[var(--primary)]"
              />
              <Sun className="h-3.5 w-3.5 text-amber-400" />
              <span>Day/Night Terminator</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={useClockTime}
                onChange={(e) => setUseClockTime(e.target.checked)}
                className="accent-[var(--cyan)]"
              />
              <span>Sync Sim Clock</span>
            </label>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 grid sm:grid-cols-4 gap-3">
          <div>
            <label className="text-xs text-[var(--text-secondary)]">NORAD Catalog ID</label>
            <input
              type="number"
              value={noradId}
              onChange={(e) => setNoradId(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-sm font-mono"
            />
          </div>
          <div>
            <label className="text-xs text-[var(--text-secondary)]">Forward Duration (min)</label>
            <input
              type="number"
              min={30}
              max={720}
              value={durationMin}
              onChange={(e) => setDurationMin(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-sm font-mono"
            />
          </div>
          <div>
            <label className="text-xs text-[var(--text-secondary)]">Observer Latitude (°)</label>
            <input
              type="number"
              step={0.1}
              min={-90}
              max={90}
              value={obsLat}
              onChange={(e) => setObsLat(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-sm font-mono"
            />
          </div>
          <div>
            <label className="text-xs text-[var(--text-secondary)]">Observer Longitude (°)</label>
            <input
              type="number"
              step={0.1}
              min={-180}
              max={180}
              value={obsLon}
              onChange={(e) => setObsLon(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-sm font-mono"
            />
          </div>
        </div>

        {gtQuery.data && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[var(--text-secondary)]">
                <span>{gtQuery.data.object_name} (#{gtQuery.data.norad_cat_id})</span>
                <span>{gtQuery.data.current_state.timestamp_utc}</span>
              </div>

              <svg viewBox="0 0 900 450" className="w-full h-auto rounded-lg border border-slate-800 bg-[#070C18]">
                <image
                  href="/textures/earth_natural_earth_2k.jpg"
                  x="0"
                  y="0"
                  width="900"
                  height="450"
                  opacity="0.78"
                  preserveAspectRatio="none"
                />

                {/* Solar Night Terminator Shading */}
                {showTerminator && (
                  <polygon points={terminator.polygonPoints} fill="rgba(5, 7, 13, 0.56)" />
                )}

                {/* Lat/Lon Grid */}
                {[-60, -30, 0, 30, 60].map((lat) => (
                  <line
                    key={`lat-${lat}`}
                    x1={0}
                    y1={toY(lat)}
                    x2={900}
                    y2={toY(lat)}
                    stroke="rgba(148,163,184,0.22)"
                    strokeDasharray={lat === 0 ? undefined : "3 3"}
                  />
                ))}
                {[-120, -60, 0, 60, 120].map((lon) => (
                  <line
                    key={`lon-${lon}`}
                    x1={toX(lon)}
                    y1={0}
                    x2={toX(lon)}
                    y2={450}
                    stroke="rgba(148,163,184,0.22)"
                    strokeDasharray={lon === 0 ? undefined : "3 3"}
                  />
                ))}

                {/* Past 45-min Model Track (Dashed Amber) */}
                {(pastQuery.data?.ground_track_wgs84.segments || []).map((seg, i) => (
                  <polyline
                    key={`past-${i}`}
                    fill="none"
                    stroke="#FBBF24"
                    strokeWidth="1.6"
                    strokeDasharray="5 4"
                    opacity="0.85"
                    points={seg.map((pt) => `${toX(pt.longitude_deg)},${toY(pt.latitude_deg)}`).join(" ")}
                  />
                ))}

                {/* Forward Antimeridian-Split Ground Track (Solid Cyan) */}
                {gtQuery.data.ground_track_wgs84.segments.map((seg, i) => (
                  <polyline
                    key={`fwd-${i}`}
                    fill="none"
                    stroke="#22D3EE"
                    strokeWidth="2.2"
                    points={seg.map((pt) => `${toX(pt.longitude_deg)},${toY(pt.latitude_deg)}`).join(" ")}
                  />
                ))}

                {/* Subsolar Marker */}
                {showTerminator && (
                  <circle
                    cx={toX(terminator.sunLonDeg)}
                    cy={toY(terminator.sunLatDeg)}
                    r="5"
                    fill="#FDE047"
                    opacity="0.8"
                  />
                )}

                {/* Observer Pin */}
                <circle cx={toX(obsLon)} cy={toY(obsLat)} r="5" fill="#FBBF24" stroke="#05070D" strokeWidth="1.5" />

                {/* Sub-satellite current marker */}
                <circle
                  cx={toX(gtQuery.data.current_state.longitude_deg)}
                  cy={toY(gtQuery.data.current_state.latitude_deg)}
                  r="6"
                  fill="#34D399"
                  stroke="#05070D"
                  strokeWidth="1.5"
                />
              </svg>

              <div className="flex flex-wrap gap-4 text-[10px] font-mono text-slate-400">
                <span className="text-amber-300">--- Past 45m Model Track</span>
                <span className="text-cyan-300">━━ Forward Model Track</span>
                <span className="text-emerald-400">● Sub-Satellite Point</span>
                <span className="text-yellow-300">● Subsolar / Observer</span>
              </div>
            </div>

            <div className="lg:col-span-4 space-y-4">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3 text-xs">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <MapPin className="h-4 w-4 text-emerald-400" />
                  <span>Current Sub-Satellite Point</span>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono">
                  <div>
                    <div className="text-[var(--text-secondary)]">Latitude</div>
                    <div>{gtQuery.data.current_state.latitude_deg.toFixed(3)}°</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-secondary)]">Longitude</div>
                    <div>{gtQuery.data.current_state.longitude_deg.toFixed(3)}°</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-secondary)]">Altitude</div>
                    <div>{gtQuery.data.current_state.altitude_km.toFixed(2)} km</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-secondary)]">Speed</div>
                    <div>{gtQuery.data.current_state.speed_km_s.toFixed(3)} km/s</div>
                  </div>
                </div>
              </div>

              {gtQuery.data.observer_visibility && (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Eye className="h-4 w-4 text-amber-400" />
                    <span>Educational Geometric Line-of-Sight</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono">
                    <div>
                      <div className="text-[var(--text-secondary)]">Above Horizon</div>
                      <div className={gtQuery.data.observer_visibility.geometric_line_of_sight ? "text-emerald-400" : "text-slate-400"}>
                        {gtQuery.data.observer_visibility.geometric_line_of_sight ? "YES (Geometric LOS)" : "NO (Below Horizon)"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-secondary)]">Elevation / Az</div>
                      <div>
                        {gtQuery.data.observer_visibility.elevation_deg}° / {gtQuery.data.observer_visibility.azimuth_deg}°
                      </div>
                    </div>
                    <div className="col-span-2">
                      <div className="text-[var(--text-secondary)]">Slant Range</div>
                      <div>{gtQuery.data.observer_visibility.slant_range_km} km</div>
                    </div>
                  </div>
                  <div className="border-t border-[var(--border)] pt-2 text-[11px] text-[var(--text-secondary)] space-y-1">
                    {gtQuery.data.observer_visibility.visibility_caveats.map((c, idx) => (
                      <p key={idx}>{c}</p>
                    ))}
                  </div>
                </div>
              )}

              <ProvenanceInspector provenance={gtQuery.data.provenance} />
            </div>
          </div>
        )}

        {/* Multi-Day Sunlit Ground-Station Pass Predictions */}
        <section className="orbit-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[var(--cyan)]" />
              <div>
                <h2 className="font-display text-base font-semibold">Ground-Station Overhead Pass Predictions</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Topocentric rise/culmination/set windows with cylindrical Earth-shadow solar illumination check.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="text-[var(--text-secondary)]">Days:</label>
              <select
                value={passDays}
                onChange={(e) => setPassDays(Number(e.target.value))}
                className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 font-mono"
              >
                <option value={1}>1d</option>
                <option value={3}>3d</option>
                <option value={5}>5d</option>
                <option value={7}>7d</option>
              </select>
              <label className="text-[var(--text-secondary)]">Min El:</label>
              <select
                value={minElevDeg}
                onChange={(e) => setMinElevDeg(Number(e.target.value))}
                className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 font-mono"
              >
                <option value={5}>5°</option>
                <option value={10}>10°</option>
                <option value={20}>20°</option>
                <option value={30}>30°</option>
              </select>
              <button
                type="button"
                onClick={() => void handleDownloadIcs()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cyan)]/40 bg-[var(--cyan)]/10 px-3 py-1 font-medium text-[var(--cyan)] hover:bg-[var(--cyan)]/20"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export .ics</span>
              </button>
            </div>
          </div>

          {icsError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {icsError}
            </div>
          )}

          {passesQuery.data && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border)] font-mono text-[var(--text-secondary)]">
                  <tr>
                    <th className="py-2 pr-3">AOS (UTC)</th>
                    <th className="py-2 pr-3">Peak TCA (UTC)</th>
                    <th className="py-2 pr-3">Max El</th>
                    <th className="py-2 pr-3">Az (AOS → LOS)</th>
                    <th className="py-2 pr-3">Range</th>
                    <th className="py-2 pr-3">Target Shadow</th>
                    <th className="py-2">Site Sky</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {passesQuery.data.passes.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-4 text-center text-[var(--text-secondary)]">
                        No overhead passes above {minElevDeg}° within {passDays} days for this site.
                      </td>
                    </tr>
                  ) : (
                    passesQuery.data.passes.map((p) => (
                      <tr key={p.pass_index} className="hover:bg-[var(--surface-elevated)]/40">
                        <td className="py-2 pr-3 font-mono">{p.aos_utc.slice(0, 19).replace("T", " ")}</td>
                        <td className="py-2 pr-3 font-mono">{p.tca_utc.slice(11, 19)}</td>
                        <td className="py-2 pr-3 font-mono font-semibold text-[var(--cyan)]">{p.max_elevation_deg}°</td>
                        <td className="py-2 pr-3 font-mono">
                          {p.aos_azimuth_deg}° → {p.los_azimuth_deg}°
                        </td>
                        <td className="py-2 pr-3 font-mono">{p.min_slant_range_km} km</td>
                        <td className="py-2 pr-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-mono ${
                              p.illumination_status === "Partially Sunlit"
                                ? "bg-sky-500/15 text-sky-400 border border-sky-500/30"
                                : p.satellite_sunlit
                                  ? "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                                  : "bg-slate-500/15 text-[var(--text-secondary)] border border-slate-500/30"
                            }`}
                          >
                            {p.illumination_status || (p.satellite_sunlit ? "Sunlit" : "Eclipsed")}
                          </span>
                        </td>
                        <td className="py-2 text-[var(--text-secondary)]">
                          {p.ground_sky_condition}
                          {p.likely_visually_favorable ? " · Optical Window" : ""}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
  );
}

export default function GroundTracksPage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="p-8 text-sm font-mono">Loading ground tracks...</div>}>
        <GroundTracksContent />
      </Suspense>
    </AppShell>
  );
}
