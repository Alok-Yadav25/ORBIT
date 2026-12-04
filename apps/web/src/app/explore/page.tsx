"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Bookmark,
  ExternalLink,
  Maximize2,
  Minimize2,
  Layers,
  SlidersHorizontal,
  GitCompare,
  Sparkles,
  RefreshCw,
  ArrowUpRight,
  AlertTriangle,
  Info,
  Plus,
} from "lucide-react";
import type { CompactOMMElement, ObjectClassification, OrbitalRegime } from "@orbit/contracts";
import { OBJECT_CLASSIFICATION_COLORS, type ColorPaletteMode } from "@orbit/design-tokens";
import { AppShell } from "@/components/workspace/AppShell";
import { SimulationClockBar } from "@/components/timeline/SimulationClockBar";
import { ProvenanceInspector } from "@/components/workspace/ProvenanceInspector";
import { OrbitalFingerprint } from "@/components/satellites/OrbitalFingerprint";
import { OrbitalRadarScope, computeOrbitalDisplaySummary } from "@/components/satellites/OrbitalRadarScope";
import { SatelliteCardArtwork, buildRealCatalogInsights } from "@/components/satellites/SatelliteCardArtwork";
import { ScrollableSatelliteFleet } from "@/components/satellites/ScrollableSatelliteFleet";
import type { SelectedLiveTelemetry, TrajectoryExtremaSample } from "@/components/globe/CesiumGlobe";
import { apiFetch, fetchCatalogWithOfflineFallback } from "@/lib/api";
import {
  useOrbitStore,
  type TrajectoryDurationMode,
  type TrajectoryFrameMode,
  type XRayFilterMode,
} from "@/stores/orbitStore";
import { useShallow } from "zustand/react/shallow";

const CesiumGlobe = dynamic(
  () => import("@/components/globe/CesiumGlobe").then((m) => m.CesiumGlobe),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center bg-[#05070D] text-xs font-mono text-slate-400">
        Initializing CesiumJS 3D Orbital Globe...
      </div>
    ),
  },
);

const CLASS_ITEMS: Array<{ key: ObjectClassification; label: string }> = [
  { key: "SPACE_STATION", label: "Space Stations" },
  { key: "ACTIVE_PAYLOAD", label: "Active Payloads" },
  { key: "INACTIVE_PAYLOAD", label: "Inactive Payloads" },
  { key: "ROCKET_BODY", label: "Rocket Bodies" },
  { key: "DEBRIS", label: "Cataloged Debris" },
  { key: "UNKNOWN", label: "Unknown" },
];

const REGIME_ITEMS: OrbitalRegime[] = [
  "LEO",
  "MEO",
  "GEO",
  "GEOSTATIONARY_LIKE",
  "HEO",
  "OTHER",
];

function ExploreWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [leftTab, setLeftTab] = useState<"filters" | "insights">("filters");
  const [aiPrompt, setAiPrompt] = useState("");
  const [mobileTab, setMobileTab] = useState<"globe" | "filters" | "inspector">("globe");
  const [focusNonce, setFocusNonce] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [liveTelemetry, setLiveTelemetry] = useState<SelectedLiveTelemetry | null>(null);
  const [perfStats, setPerfStats] = useState({ fps: 60, workerMs: 0 });
  const [watchlistSaved, setWatchlistSaved] = useState(false);
  const [secondaryNoradId, setSecondaryNoradId] = useState<number | null>(null);
  const lastTelemetryPushRef = useRef<{ ts: number; norad: number | null }>({ ts: 0, norad: null });
  const lastFpsPushRef = useRef(0);

  const {
    selectedNoradId,
    setSelectedNoradId,
    visibleClassifications,
    toggleClassification,
    visibleRegimes,
    toggleRegime,
    selectedGroup,
    setSelectedGroup,
    searchQuery,
    setSearchQuery,
    altitudeRangeKm,
    setAltitudeRangeKm,
    inclinationRangeDeg,
    setInclinationRangeDeg,
    xrayMode,
    setXrayMode,
    colorPalette,
    setColorPalette,
    maxVisibleObjects,
    setMaxVisibleObjects,
    pointSizePx,
    setPointSizePx,
    showOrbitTracks,
    setShowOrbitTracks,
    trajectoryFrameMode,
    setTrajectoryFrameMode,
    trajectoryDurationMode,
    setTrajectoryDurationMode,
    showGraticule,
    setShowGraticule,
    is2DMapFallback,
    setIs2DMapFallback,
    cameraBookmark,
    setCameraBookmark,
    activeSnapshotId,
    setActiveSnapshotId,
    setIsOfflineCached,
    toggleCompareNoradId,
    compareNoradIds,
    resetFilters,
  } = useOrbitStore(
    useShallow((s) => ({
      selectedNoradId: s.selectedNoradId,
      setSelectedNoradId: s.setSelectedNoradId,
      visibleClassifications: s.visibleClassifications,
      toggleClassification: s.toggleClassification,
      visibleRegimes: s.visibleRegimes,
      toggleRegime: s.toggleRegime,
      selectedGroup: s.selectedGroup,
      setSelectedGroup: s.setSelectedGroup,
      searchQuery: s.searchQuery,
      setSearchQuery: s.setSearchQuery,
      altitudeRangeKm: s.altitudeRangeKm,
      setAltitudeRangeKm: s.setAltitudeRangeKm,
      inclinationRangeDeg: s.inclinationRangeDeg,
      setInclinationRangeDeg: s.setInclinationRangeDeg,
      xrayMode: s.xrayMode,
      setXrayMode: s.setXrayMode,
      colorPalette: s.colorPalette,
      setColorPalette: s.setColorPalette,
      maxVisibleObjects: s.maxVisibleObjects,
      setMaxVisibleObjects: s.setMaxVisibleObjects,
      pointSizePx: s.pointSizePx,
      setPointSizePx: s.setPointSizePx,
      showOrbitTracks: s.showOrbitTracks,
      setShowOrbitTracks: s.setShowOrbitTracks,
      trajectoryFrameMode: s.trajectoryFrameMode,
      setTrajectoryFrameMode: s.setTrajectoryFrameMode,
      trajectoryDurationMode: s.trajectoryDurationMode,
      setTrajectoryDurationMode: s.setTrajectoryDurationMode,
      showGraticule: s.showGraticule,
      setShowGraticule: s.setShowGraticule,
      is2DMapFallback: s.is2DMapFallback,
      setIs2DMapFallback: s.setIs2DMapFallback,
      cameraBookmark: s.cameraBookmark,
      setCameraBookmark: s.setCameraBookmark,
      activeSnapshotId: s.activeSnapshotId,
      setActiveSnapshotId: s.setActiveSnapshotId,
      setIsOfflineCached: s.setIsOfflineCached,
      toggleCompareNoradId: s.toggleCompareNoradId,
      compareNoradIds: s.compareNoradIds,
      resetFilters: s.resetFilters,
    })),
  );

  const snapshotsQuery = useQuery({
    queryKey: ["snapshots-list"],
    queryFn: () =>
      apiFetch<{
        snapshots: Array<{ id: number; label: string; is_fixture: boolean; valid_count: number; retrieved_at: string }>;
      }>("/api/v1/data/snapshots"),
  });

  const catalogQuery = useQuery({
    queryKey: ["explore-catalog", maxVisibleObjects, activeSnapshotId],
    queryFn: async () => {
      const res = await fetchCatalogWithOfflineFallback({
        limit: maxVisibleObjects,
        snapshotId: activeSnapshotId,
        cacheForOffline: true,
      });
      setIsOfflineCached(Boolean(res.offlineFallback));
      return res;
    },
  });

  const groupsQuery = useQuery({
    queryKey: ["catalog-groups", activeSnapshotId],
    queryFn: () =>
      apiFetch<{ snapshot_groups: Array<{ group: string; count: number }> }>(
        `/api/v1/catalog/groups${activeSnapshotId ? `?snapshot_id=${activeSnapshotId}` : ""}`,
      ),
  });

  const allItems = useMemo(() => catalogQuery.data?.items || [], [catalogQuery.data]);

  // Support URL query selection (?norad=ID or ?pair=A,B) from Catalog/Conjunctions
  useEffect(() => {
    const noradParam = searchParams.get("norad");
    const pairParam = searchParams.get("pair");
    if (pairParam) {
      const parts = pairParam.split(",").map((p) => Number(p.trim())).filter((n) => Number.isFinite(n) && n > 0);
      if (parts.length >= 2) {
        setSelectedNoradId(parts[0]);
        setSecondaryNoradId(parts[1]);
        setShowOrbitTracks(true);
        setFocusNonce((n) => n + 1);
        return;
      }
    }
    if (noradParam) {
      const nid = Number(noradParam);
      if (Number.isFinite(nid) && nid > 0) {
        setSelectedNoradId(nid);
        setFocusNonce((n) => n + 1);
      }
    }
  }, [searchParams, setSelectedNoradId, setShowOrbitTracks]);

  // Server-backed catalog query when user searches or picks a specific catalog group so full 21k+ dataset is searchable
  const trimmedSearch = searchQuery.trim();
  const useServerFilter = trimmedSearch.length >= 2 || Boolean(selectedGroup);
  const serverFilterQuery = useQuery({
    queryKey: ["explore-server-filter", trimmedSearch, selectedGroup, activeSnapshotId],
    enabled: useServerFilter,
    queryFn: () =>
      fetchCatalogWithOfflineFallback({
        q: trimmedSearch.length >= 2 ? trimmedSearch : undefined,
        group: selectedGroup || undefined,
        snapshotId: activeSnapshotId,
        limit: 1000,
      }),
  });

  // On-demand fallback when selectedNoradId lies outside the loaded 2,000-object slice
  const isSelectedInBase = useMemo(() => {
    if (!selectedNoradId) return true;
    return (
      allItems.some((o) => o.noradCatId === selectedNoradId) ||
      (serverFilterQuery.data?.items || []).some((o) => o.noradCatId === selectedNoradId)
    );
  }, [allItems, serverFilterQuery.data, selectedNoradId]);

  const missingSelectedQuery = useQuery({
    queryKey: ["explore-missing-object", selectedNoradId, activeSnapshotId],
    enabled: Boolean(selectedNoradId && !isSelectedInBase && catalogQuery.isSuccess),
    queryFn: () =>
      apiFetch<{ object: CompactOMMElement }>(
        `/api/v1/catalog/${selectedNoradId}${activeSnapshotId ? `?snapshot_id=${activeSnapshotId}` : ""}`,
      ),
  });

  const mergedItems = useMemo(() => {
    const byId = new Map<number, CompactOMMElement>();
    for (const item of allItems) byId.set(item.noradCatId, item);
    for (const item of serverFilterQuery.data?.items || []) byId.set(item.noradCatId, item);
    if (missingSelectedQuery.data?.object) {
      byId.set(missingSelectedQuery.data.object.noradCatId, missingSelectedQuery.data.object);
    }
    return Array.from(byId.values());
  }, [allItems, serverFilterQuery.data, missingSelectedQuery.data]);

  const currentSelectedPeriod = useMemo(() => {
    const found = mergedItems.find((o) => o.noradCatId === selectedNoradId);
    return found ? Math.min(1440, Math.max(45, Math.round(found.periodMin))) : 105;
  }, [mergedItems, selectedNoradId]);

  const trajectoryMinutes =
    trajectoryDurationMode === "SIX_HOURS"
      ? 360
      : trajectoryDurationMode === "THREE_HOURS"
        ? 180
        : currentSelectedPeriod;

  const selectedTrajectoryQuery = useQuery({
    queryKey: ["selected-trajectory", selectedNoradId, activeSnapshotId, showOrbitTracks, trajectoryMinutes],
    enabled: Boolean(selectedNoradId && showOrbitTracks),
    queryFn: () =>
      apiFetch<{
        frames: {
          earth_fixed_ecef: { points: Array<{ xyz_km: [number, number, number] }> };
          ground_track_wgs84: { segments: Array<Array<{ latitude_deg: number; longitude_deg: number }>> };
        };
        extrema?: {
          min_altitude_sample?: TrajectoryExtremaSample | null;
          max_altitude_sample?: TrajectoryExtremaSample | null;
        };
        provenance: Record<string, unknown>;
      }>("/api/v1/orbits/trajectory", {
        method: "POST",
        body: JSON.stringify({
          norad_cat_id: selectedNoradId,
          duration_minutes: trajectoryMinutes,
          step_seconds: trajectoryMinutes > 240 ? 90 : 60,
          snapshot_id: activeSnapshotId,
        }),
      }),
  });

  const secondaryTrajectoryQuery = useQuery({
    queryKey: ["secondary-trajectory", secondaryNoradId, activeSnapshotId, showOrbitTracks, trajectoryMinutes],
    enabled: Boolean(secondaryNoradId && showOrbitTracks),
    queryFn: () =>
      apiFetch<{
        frames: {
          earth_fixed_ecef: { points: Array<{ xyz_km: [number, number, number] }> };
        };
      }>("/api/v1/orbits/trajectory", {
        method: "POST",
        body: JSON.stringify({
          norad_cat_id: secondaryNoradId,
          duration_minutes: trajectoryMinutes,
          step_seconds: trajectoryMinutes > 240 ? 90 : 60,
          snapshot_id: activeSnapshotId,
        }),
      }),
  });

  const filteredObjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const classSet = new Set(visibleClassifications);
    const regimeSet = new Set(visibleRegimes);
    const sourcePool = useServerFilter && serverFilterQuery.data?.items?.length
      ? serverFilterQuery.data.items
      : mergedItems;

    return sourcePool.filter((obj) => {
      if (obj.noradCatId === selectedNoradId || obj.noradCatId === secondaryNoradId) {
        if (!q) return true;
      }
      if (!classSet.has(obj.classification)) return false;
      if (!regimeSet.has(obj.regime)) return false;
      if (selectedGroup && obj.catalogGroup !== selectedGroup) return false;
      const meanAlt = 0.5 * (obj.perigeeKm + obj.apogeeKm);
      if (meanAlt < altitudeRangeKm[0] || meanAlt > altitudeRangeKm[1]) return false;
      if (obj.inclinationDeg < inclinationRangeDeg[0] || obj.inclinationDeg > inclinationRangeDeg[1]) return false;

      if (xrayMode === "DEBRIS" && obj.classification !== "DEBRIS") return false;
      if (xrayMode === "ROCKET_BODIES" && obj.classification !== "ROCKET_BODY") return false;
      if (
        xrayMode === "PAYLOADS" &&
        !["ACTIVE_PAYLOAD", "INACTIVE_PAYLOAD", "SPACE_STATION"].includes(obj.classification)
      ) {
        return false;
      }
      if (xrayMode === "LEO" && obj.regime !== "LEO") return false;
      if (xrayMode === "MEO" && obj.regime !== "MEO") return false;
      if (xrayMode === "GEO" && !["GEO", "GEOSTATIONARY_LIKE"].includes(obj.regime)) return false;
      if (xrayMode === "HEO" && obj.regime !== "HEO") return false;

      if (q) {
        return (
          obj.objectName.toLowerCase().includes(q) ||
          String(obj.noradCatId).includes(q) ||
          (obj.objectId || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [
    mergedItems,
    serverFilterQuery.data,
    useServerFilter,
    selectedNoradId,
    secondaryNoradId,
    searchQuery,
    visibleClassifications,
    visibleRegimes,
    selectedGroup,
    altitudeRangeKm,
    inclinationRangeDeg,
    xrayMode,
  ]);

  const selectedObject: CompactOMMElement | null = useMemo(() => {
    if (!selectedNoradId) return mergedItems[0] || null;
    return mergedItems.find((o) => o.noradCatId === selectedNoradId) || mergedItems[0] || null;
  }, [mergedItems, selectedNoradId]);

  useEffect(() => {
    if (!selectedNoradId && allItems.length > 0) {
      const iss = allItems.find((o) => o.noradCatId === 25544) || allItems[0];
      setSelectedNoradId(iss.noradCatId);
    }
  }, [allItems, selectedNoradId, setSelectedNoradId]);

  const handleSaveWatchlist = async () => {
    if (!selectedObject) return;
    try {
      await apiFetch("/api/v1/watchlists", {
        method: "POST",
        body: JSON.stringify({ norad_cat_id: selectedObject.noradCatId }),
      });
      setWatchlistSaved(true);
      setTimeout(() => setWatchlistSaved(false), 2000);
    } catch {
      // ignore when offline
    }
  };

  const selectedSummary = useMemo(
    () => (selectedObject ? computeOrbitalDisplaySummary(selectedObject, liveTelemetry) : null),
    [selectedObject, liveTelemetry],
  );
  const exploreInsights = useMemo(() => buildRealCatalogInsights(allItems), [allItems]);
  const exploreCategoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of allItems) {
      counts.set(item.classification, (counts.get(item.classification) || 0) + 1);
    }
    const maxVal = Math.max(1, ...Array.from(counts.values()));
    return CLASS_ITEMS.filter((c) => c.key !== "UNKNOWN").map((c) => {
      const count = counts.get(c.key) || 0;
      return {
        label: c.label,
        count,
        pct: count > 0 ? Math.max(8, Math.round((count / maxVal) * 100)) : 4,
      };
    });
  }, [allItems]);

  const paletteColors = OBJECT_CLASSIFICATION_COLORS[colorPalette];

  const trajEcefPoints = useMemo(() => {
    if (!showOrbitTracks) return undefined;
    return selectedTrajectoryQuery.data?.frames?.earth_fixed_ecef?.points?.map((p) => p.xyz_km);
  }, [showOrbitTracks, selectedTrajectoryQuery.data]);

  const secondaryEcefPoints = useMemo(() => {
    if (!showOrbitTracks || !secondaryNoradId) return undefined;
    return secondaryTrajectoryQuery.data?.frames?.earth_fixed_ecef?.points?.map((p) => p.xyz_km);
  }, [showOrbitTracks, secondaryNoradId, secondaryTrajectoryQuery.data]);

  const groundSegments = useMemo(() => {
    if (!showOrbitTracks) return undefined;
    return selectedTrajectoryQuery.data?.frames?.ground_track_wgs84?.segments;
  }, [showOrbitTracks, selectedTrajectoryQuery.data]);

  const trajExtrema = useMemo(() => {
    if (!showOrbitTracks) return undefined;
    return selectedTrajectoryQuery.data?.extrema;
  }, [showOrbitTracks, selectedTrajectoryQuery.data]);

  // Throttle high-frequency worker UI readouts (~4 Hz) so React avoids 15 Hz tree churn
  const handleTelemetryUpdate = useCallback((telemetry: SelectedLiveTelemetry | null) => {
    const now = performance.now();
    const nextNorad = telemetry?.noradCatId ?? null;
    if (
      nextNorad !== lastTelemetryPushRef.current.norad ||
      now - lastTelemetryPushRef.current.ts >= 240
    ) {
      lastTelemetryPushRef.current = { ts: now, norad: nextNorad };
      setLiveTelemetry(telemetry);
    }
  }, []);

  const handleFpsSample = useCallback((fps: number, workerMs: number) => {
    const now = performance.now();
    if (now - lastFpsPushRef.current >= 350) {
      lastFpsPushRef.current = now;
      setPerfStats({ fps, workerMs });
    }
  }, []);

  return (
    <AppShell fullBleed>
      <div className={`flex-1 flex flex-col min-h-0 ${isFullscreen ? "fixed inset-0 z-50 bg-[var(--background)]" : "h-[calc(100vh-3.25rem)]"}`}>
        {/* Top Mission-Control Toolbar */}
        <div className="border-b border-[var(--border)] bg-[var(--surface)]/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLeftOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-xs hover:bg-[var(--surface-elevated)]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--primary)]" />
              <span className="hidden sm:inline">Filters</span>
            </button>

            <div className="relative">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter globe by name, NORAD ID, COSPAR..."
                className="w-44 sm:w-64 rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-xs focus:outline-none focus:border-[var(--primary)]"
              />
              {searchQuery.trim().length >= 2 && filteredObjects.length > 0 && (
                <div className="absolute left-0 top-8 z-40 w-72 rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-xl max-h-56 overflow-y-auto divide-y divide-[var(--border)]">
                  {filteredObjects.slice(0, 6).map((hit) => (
                    <button
                      key={hit.noradCatId}
                      type="button"
                      onClick={() => {
                        setSelectedNoradId(hit.noradCatId);
                        setFocusNonce((n) => n + 1);
                      }}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[var(--surface-elevated)]"
                    >
                      <span className="truncate font-medium">{hit.objectName}</span>
                      <span className="ml-2 shrink-0 font-mono text-[10px] text-[var(--cyan)]">
                        #{hit.noradCatId} · Focus
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <select
              value={activeSnapshotId ?? ""}
              onChange={(e) => setActiveSnapshotId(e.target.value ? Number(e.target.value) : null)}
              className="hidden md:block rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs"
              aria-label="Select dataset snapshot"
            >
              <option value="">Latest Snapshot</option>
              {(snapshotsQuery.data?.snapshots || []).map((s) => (
                <option key={s.id} value={s.id}>
                  #{s.id} · {s.label} ({s.valid_count})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Orbital X-Ray Selector */}
            <div className="hidden lg:flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] p-0.5">
              {(["ALL", "LEO", "MEO", "GEO", "HEO", "DEBRIS", "ROCKET_BODIES"] as XRayFilterMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setXrayMode(mode)}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono transition-colors ${
                    xrayMode === mode
                      ? "bg-[var(--cyan)]/20 text-[var(--cyan)] border border-[var(--cyan)]/40"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {mode === "ROCKET_BODIES" ? "R/B" : mode}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setIs2DMapFallback(!is2DMapFallback)}
              className={`rounded-md border px-2 py-1 text-xs font-mono ${
                is2DMapFallback
                  ? "border-[var(--cyan)] bg-[var(--cyan)]/15 text-[var(--cyan)]"
                  : "border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
              }`}
            >
              {is2DMapFallback ? "3D Globe" : "2D Map"}
            </button>

            <button
              type="button"
              onClick={() => setShowOrbitTracks(!showOrbitTracks)}
              className={`rounded-md border px-2 py-1 text-xs ${
                showOrbitTracks
                  ? "border-[var(--primary)]/50 bg-[var(--primary)]/15 text-[var(--primary)]"
                  : "border-[var(--border)] text-[var(--text-secondary)]"
              }`}
            >
              Orbit Path
            </button>

            {showOrbitTracks && (
              <>
                <select
                  value={trajectoryFrameMode}
                  onChange={(e) => setTrajectoryFrameMode(e.target.value as TrajectoryFrameMode)}
                  className="hidden sm:block rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-[11px] font-mono"
                  aria-label="Trajectory coordinate representation"
                >
                  <option value="BOTH">ECEF + Track</option>
                  <option value="ECEF">Earth-Fixed ECEF</option>
                  <option value="GROUND_TRACK">Ground Track</option>
                </select>
                <select
                  value={trajectoryDurationMode}
                  onChange={(e) => setTrajectoryDurationMode(e.target.value as TrajectoryDurationMode)}
                  className="hidden sm:block rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-[11px] font-mono"
                  aria-label="Trajectory path duration"
                >
                  <option value="ONE_ORBIT">1 Orbit</option>
                  <option value="THREE_HOURS">3 Hours</option>
                  <option value="SIX_HOURS">6 Hours</option>
                </select>
              </>
            )}

            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              className="rounded-md border border-[var(--border)] p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
              aria-label="Toggle fullscreen globe"
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setRightOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-xs hover:bg-[var(--surface-elevated)]"
            >
              <span className="hidden sm:inline">Inspector</span>
              {rightOpen ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* Mobile Compact Sheet Switcher (< lg) */}
        <div className="lg:hidden border-b border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 flex gap-1.5">
          {(["globe", "filters", "inspector"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setMobileTab(tab)}
              className={`flex-1 rounded-md py-1 text-xs font-medium capitalize ${
                mobileTab === tab
                  ? "bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold"
                  : "border border-[var(--border)] text-[var(--text-secondary)]"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Main 3-Column Console Body */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 relative overflow-hidden">
          {/* Left Filter / Insights Rail */}
          {leftOpen && (
            <aside className={`${mobileTab === "filters" ? "block flex-1" : "hidden"} lg:block w-full lg:w-76 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--border)] bg-[var(--surface)]/92 dark:bg-[#050A17]/88 backdrop-blur-xl overflow-y-auto p-3 space-y-4`}>
              <div className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] dark:bg-[#040814] p-1">
                <button
                  type="button"
                  onClick={() => setLeftTab("filters")}
                  className={`flex-1 rounded-md py-1 text-[11px] font-medium transition-colors ${
                    leftTab === "filters"
                      ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs dark:bg-[#111D35] dark:text-white"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] dark:hover:text-white"
                  }`}
                >
                  Filters
                </button>
                <button
                  type="button"
                  onClick={() => setLeftTab("insights")}
                  className={`flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium transition-colors ${
                    leftTab === "insights"
                      ? "bg-[var(--surface)] text-[var(--primary)] shadow-xs dark:bg-[#111D35] dark:text-[#7DD3FC]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] dark:hover:text-white"
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>AI Insights</span>
                </button>
              </div>

              {leftTab === "insights" ? (
                <div className="space-y-4">
                  <div className="space-y-2.5">
                    {exploreInsights.map((card) => {
                      const active = selectedObject?.noradCatId === card.object.noradCatId;
                      return (
                        <div
                          key={card.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            setSelectedNoradId(card.object.noradCatId);
                            setFocusNonce((n) => n + 1);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              setSelectedNoradId(card.object.noradCatId);
                              setFocusNonce((n) => n + 1);
                            }
                          }}
                          className={`rounded-xl border p-2.5 space-y-2 cursor-pointer transition-all ${
                            active
                              ? "border-[var(--primary)]/55 bg-[var(--primary)]/10 dark:bg-[#091529]/90"
                              : "border-[var(--border)] bg-[var(--background)]/80 dark:bg-[#070E1E]/80 hover:border-[var(--primary)]/40"
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-secondary)]">
                            <span>{card.sectionLabel}</span>
                            <Link
                              href={card.actionHref}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                              aria-label={`Open ${card.object.objectName} details`}
                            >
                              <ArrowUpRight className="h-3 w-3" />
                            </Link>
                          </div>
                          <SatelliteCardArtwork variant={card.artwork} />
                          <div>
                            <div className="font-display text-xs font-semibold text-[var(--text-primary)] truncate">
                              {card.object.objectName}
                            </div>
                            <div className="mt-1 flex items-start gap-1.5 text-[11px] leading-snug text-[var(--text-secondary)]">
                              {card.severity === "warning" ? (
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--warning)] mt-0.5" />
                              ) : (
                                <Info className="h-3.5 w-3.5 shrink-0 text-[var(--primary)] mt-0.5" />
                              )}
                              <span>{card.summaryText}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/80 dark:bg-[#040916]/80 p-3 space-y-2.5">
                    <div className="text-[11px] font-semibold text-[var(--text-primary)]">Loaded Catalog Categories</div>
                    <div className="space-y-2">
                      {exploreCategoryCounts.map((row) => (
                        <div key={row.label} className="flex items-center gap-2 text-[10px]">
                          <span className="w-24 shrink-0 truncate text-[var(--text-secondary)]">{row.label}</span>
                          <div className="flex-1 h-1.5 rounded-full bg-[var(--surface-elevated)] dark:bg-white/[0.07] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#38BDF8] to-[#818CF8]"
                              style={{ width: `${row.pct}%` }}
                            />
                          </div>
                          <span className="w-9 shrink-0 text-right font-mono text-[var(--text-primary)] tabular-nums">
                            {row.count}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <ScrollableSatelliteFleet
                    items={filteredObjects}
                    selectedNoradId={selectedObject?.noradCatId ?? null}
                    onSelect={(obj) => {
                      setSelectedNoradId(obj.noradCatId);
                      setFocusNonce((n) => n + 1);
                    }}
                    maxHeightClassName="h-60"
                    title="Browse Catalog Objects"
                  />
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Orbital Filters
                    </span>
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="text-[11px] text-[var(--primary)] hover:underline"
                    >
                      Reset
                    </button>
                  </div>

                  <ScrollableSatelliteFleet
                    items={filteredObjects}
                    selectedNoradId={selectedObject?.noradCatId ?? null}
                    onSelect={(obj) => {
                      setSelectedNoradId(obj.noradCatId);
                      setFocusNonce((n) => n + 1);
                    }}
                    maxHeightClassName="h-44"
                    showFilterTabs={false}
                    title="Quick Satellite List"
                  />

              {/* Classification Toggles */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[var(--text-secondary)]">Object Categories</div>
                {CLASS_ITEMS.map((item) => {
                  const active = visibleClassifications.includes(item.key);
                  const swatch = paletteColors[item.key]?.hex || "#64748B";
                  return (
                    <label
                      key={item.key}
                      className="flex items-center justify-between rounded-md px-2 py-1 text-xs hover:bg-[var(--surface-elevated)] cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() => toggleClassification(item.key)}
                          className="accent-[var(--primary)]"
                        />
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: swatch }} />
                        <span>{item.label}</span>
                      </span>
                    </label>
                  );
                })}
              </div>

              {/* Regimes */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[var(--text-secondary)]">Orbital Regimes</div>
                <div className="flex flex-wrap gap-1.5">
                  {REGIME_ITEMS.map((reg) => {
                    const active = visibleRegimes.includes(reg);
                    return (
                      <button
                        key={reg}
                        type="button"
                        onClick={() => toggleRegime(reg)}
                        className={`px-2 py-0.5 rounded border text-[10px] font-mono ${
                          active
                            ? "border-[var(--primary)]/50 bg-[var(--primary)]/15 text-[var(--text-primary)]"
                            : "border-[var(--border)] text-[var(--text-secondary)] opacity-60"
                        }`}
                      >
                        {reg === "GEOSTATIONARY_LIKE" ? "GEO-LIKE" : reg}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Group Filter */}
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-secondary)]">Catalog Group</label>
                <select
                  value={selectedGroup || ""}
                  onChange={(e) => setSelectedGroup(e.target.value || null)}
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-xs"
                >
                  <option value="">All Snapshot Groups</option>
                  {(groupsQuery.data?.snapshot_groups || []).map((g) => (
                    <option key={g.group} value={g.group}>
                      {g.group} ({g.count})
                    </option>
                  ))}
                </select>
              </div>

              {/* Altitude & Inclination */}
              <div className="space-y-2">
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>Max Mean Altitude</span>
                    <span className="font-mono">{altitudeRangeKm[1].toLocaleString()} km</span>
                  </div>
                  <input
                    type="range"
                    min={500}
                    max={50000}
                    step={500}
                    value={altitudeRangeKm[1]}
                    onChange={(e) => setAltitudeRangeKm([0, Number(e.target.value)])}
                    className="w-full accent-[var(--primary)]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>Max Inclination</span>
                    <span className="font-mono">{inclinationRangeDeg[1]}°</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={180}
                    step={5}
                    value={inclinationRangeDeg[1]}
                    onChange={(e) => setInclinationRangeDeg([0, Number(e.target.value)])}
                    className="w-full accent-[var(--primary)]"
                  />
                </div>
              </div>

              {/* Rendering & Accessibility Controls */}
              <div className="space-y-2 border-t border-[var(--border)] pt-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  <Layers className="h-3.5 w-3.5" />
                  <span>Globe & Rendering</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCameraBookmark("global")}
                    className={`rounded border px-2 py-1 text-[11px] ${cameraBookmark === "global" ? "border-[var(--cyan)] text-[var(--cyan)]" : "border-[var(--border)]"}`}
                  >
                    Global
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraBookmark("iss")}
                    className={`rounded border px-2 py-1 text-[11px] ${cameraBookmark === "iss" ? "border-[var(--cyan)] text-[var(--cyan)]" : "border-[var(--border)]"}`}
                  >
                    Focus Selected
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraBookmark("geo-belt")}
                    className={`rounded border px-2 py-1 text-[11px] ${cameraBookmark === "geo-belt" ? "border-[var(--cyan)] text-[var(--cyan)]" : "border-[var(--border)]"}`}
                  >
                    GEO Ring
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraBookmark("polar-leo")}
                    className={`rounded border px-2 py-1 text-[11px] ${cameraBookmark === "polar-leo" ? "border-[var(--cyan)] text-[var(--cyan)]" : "border-[var(--border)]"}`}
                  >
                    Polar LEO
                  </button>
                </div>

                <label className="flex items-center justify-between text-xs pt-1">
                  <span>Lat/Lon Grid Overlay</span>
                  <input
                    type="checkbox"
                    checked={showGraticule}
                    onChange={(e) => setShowGraticule(e.target.checked)}
                    className="accent-[var(--primary)]"
                  />
                </label>

                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>Object Limit</span>
                    <span className="font-mono">{maxVisibleObjects.toLocaleString()}</span>
                  </div>
                  <select
                    value={maxVisibleObjects}
                    onChange={(e) => setMaxVisibleObjects(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs font-mono"
                  >
                    <option value={500}>500 (Mobile / Lite)</option>
                    <option value={2000}>2,000 (Default Balanced)</option>
                    <option value={5000}>5,000 (Extended)</option>
                    <option value={10000}>10,000 (Desktop High)</option>
                  </select>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>Marker Size</span>
                    <span className="font-mono">{pointSizePx} px</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={8}
                    step={1}
                    value={pointSizePx}
                    onChange={(e) => setPointSizePx(Number(e.target.value))}
                    className="w-full accent-[var(--primary)]"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-[var(--text-secondary)]">Color Palette</label>
                  <select
                    value={colorPalette}
                    onChange={(e) => setColorPalette(e.target.value as ColorPaletteMode)}
                    className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs"
                  >
                    <option value="golden-swarm">Golden Orbital Swarm</option>
                    <option value="standard">Standard Scientific</option>
                    <option value="deuteranopia">Colorblind-Safe (Okabe)</option>
                    <option value="high-contrast">High Contrast</option>
                  </select>
                </div>
              </div>
                </>
              )}
            </aside>
          )}

          {/* Center Interactive Globe */}
          <div className={`${mobileTab === "globe" ? "flex-1" : "hidden"} lg:block lg:flex-1 relative min-h-[340px]`}>
            <CesiumGlobe
              objects={filteredObjects}
              selectedTrajectoryEcefKm={trajEcefPoints}
              secondaryTrajectoryEcefKm={secondaryEcefPoints}
              selectedGroundTrackSegments={groundSegments}
              selectedExtrema={trajExtrema}
              focusNonce={focusNonce}
              onTelemetryUpdate={handleTelemetryUpdate}
              onFpsSample={handleFpsSample}
            />
            {secondaryNoradId && (
              <div className="pointer-events-auto absolute bottom-3 left-3 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-[var(--surface)]/95 dark:bg-[#080B14]/90 backdrop-blur px-3 py-1.5 text-[11px] font-mono text-rose-700 dark:text-rose-200">
                <span>Pair Overlay: #{selectedNoradId} (Cyan) & #{secondaryNoradId} (Rose)</span>
                <button
                  type="button"
                  onClick={() => setSecondaryNoradId(null)}
                  className="rounded border border-rose-400/40 px-1.5 py-0.5 text-[10px] hover:bg-rose-500/20"
                >
                  Clear
                </button>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const q = aiPrompt.trim();
                const params = new URLSearchParams();
                if (selectedObject) params.set("norad", String(selectedObject.noradCatId));
                if (q) params.set("q", q);
                router.push(`/assistant?${params.toString()}`);
              }}
              className="hidden md:flex pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(420px,calc(100%-2rem))] items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)]/92 dark:bg-[#040916]/82 backdrop-blur-2xl px-3.5 py-1.5 shadow-xl focus-within:border-[var(--primary)]/50"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--primary)] dark:text-[#7DD3FC]" />
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder={
                  selectedObject
                    ? `Ask ORBIT about ${selectedObject.objectName} or orbits...`
                    : "Tell me what you want to know about satellites..."
                }
                aria-label="Ask ORBIT assistant from 3D explorer"
                className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-full bg-[var(--primary)]/15 border border-[var(--primary)]/40 px-2.5 py-0.5 text-[10px] font-medium text-[var(--primary)] dark:bg-[#38BDF8]/20 dark:border-[#38BDF8]/40 dark:text-[#7DD3FC] hover:bg-[#38BDF8] hover:text-[#03111E] transition-colors"
              >
                Ask
              </button>
            </form>
          </div>

          {/* Right Object Inspector */}
          {rightOpen && (
            <aside className={`${mobileTab === "inspector" ? "block flex-1" : "hidden"} lg:block w-full lg:w-88 shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--border)] bg-[var(--surface)]/92 dark:bg-[#040814]/88 backdrop-blur-2xl overflow-y-auto p-3.5 space-y-3`}>
              {selectedObject ? (
                <>
                  {/* Hero Telemetry Summary Card styled after Command HUD */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--background)]/85 dark:bg-[#070E1F]/90 p-3.5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-mono text-[var(--cyan)]">
                          NORAD #{selectedObject.noradCatId}
                          {selectedObject.objectId ? ` · ${selectedObject.objectId}` : ""}
                        </div>
                        <h2 className="font-display text-lg font-bold text-[var(--text-primary)] truncate" title={selectedObject.objectName}>
                          {selectedObject.objectName}
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={handleSaveWatchlist}
                        aria-label="Add to watchlist"
                        title={watchlistSaved ? "Saved to Watchlist" : "Add to Watchlist"}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${
                          watchlistSaved
                            ? "border-[var(--primary)] bg-[var(--primary)]/20 text-[var(--primary)]"
                            : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                        }`}
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>

                    {selectedSummary && (
                      <div className="grid grid-cols-2 gap-x-3 gap-y-3 pt-1">
                        <div>
                          <div className="text-[10px] text-[var(--text-secondary)]">Current altitude</div>
                          <div className="font-display text-lg font-bold text-[var(--text-primary)] tabular-nums">
                            {selectedSummary.meanAltKm.toFixed(0)} KM
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--text-secondary)]">Orbital velocity</div>
                          <div className="font-display text-lg font-bold text-[var(--text-primary)] tabular-nums">
                            {selectedSummary.speedKmS.toFixed(2)} KM/S
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--text-secondary)]">Orbital period</div>
                          <div className="font-display text-lg font-bold text-[var(--text-primary)] tabular-nums">
                            {Math.round(selectedSummary.periodMin)} min
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--text-secondary)]">Type of orbit</div>
                          <div className="font-display text-lg font-bold text-[var(--text-primary)]">
                            {selectedSummary.orbitType}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] text-xs">
                      <span className="text-[var(--text-secondary)]">Category</span>
                      <span
                        className="rounded-full px-2.5 py-0.5 text-[10px] font-mono border"
                        style={{
                          borderColor: paletteColors[selectedObject.classification]?.hex,
                          color: paletteColors[selectedObject.classification]?.hex,
                        }}
                      >
                        {selectedSummary?.purposeLabel || selectedObject.classification.replace("_", " ")}
                      </span>
                    </div>
                  </div>

                  {/* Circular Orbital Radar Scope */}
                  <OrbitalRadarScope
                    objectName={selectedObject.objectName}
                    altitudeKm={selectedSummary?.meanAltKm ?? 418}
                    inclinationDeg={selectedObject.inclinationDeg}
                    eccentricity={selectedObject.eccentricity}
                    latitudeDeg={liveTelemetry?.latitudeDeg}
                    longitudeDeg={liveTelemetry?.longitudeDeg}
                  />

                  {/* Quick Actions */}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={handleSaveWatchlist}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2.5 py-1 text-[11px] hover:bg-[var(--surface-elevated)]"
                    >
                      <Bookmark className="h-3 w-3 text-amber-400" />
                      <span>{watchlistSaved ? "Saved!" : "Watchlist"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleCompareNoradId(selectedObject.noradCatId)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] ${
                        compareNoradIds.includes(selectedObject.noradCatId)
                          ? "border-[var(--cyan)] bg-[var(--cyan)]/15 text-[var(--cyan)]"
                          : "border-[var(--border)] hover:bg-[var(--surface-elevated)]"
                      }`}
                    >
                      <GitCompare className="h-3 w-3" />
                      <span>Compare</span>
                    </button>
                    <Link
                      href={`/objects/${selectedObject.noradCatId}`}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2.5 py-1 text-[11px] text-[var(--primary)] hover:bg-[var(--surface-elevated)]"
                    >
                      <span>Profile</span>
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                    <Link
                      href={`/assistant?norad=${selectedObject.noradCatId}`}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2.5 py-1 text-[11px] text-[var(--violet)] hover:bg-[var(--surface-elevated)]"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>Ask AI</span>
                    </Link>
                  </div>

                  {/* Live Propagated State */}
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                      <span>Propagated Display State (SGP4)</span>
                      <span className="font-mono text-[var(--cyan)]">{selectedObject.regime}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <div className="text-[10px] text-[var(--text-secondary)]">Altitude (WGS-84)</div>
                        <div className="font-mono font-semibold text-[var(--text-primary)]">
                          {liveTelemetry ? `${liveTelemetry.altitudeKm.toFixed(2)} km` : "Computing..."}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--text-secondary)]">Orbital Speed</div>
                        <div className="font-mono font-semibold text-[var(--text-primary)]">
                          {liveTelemetry ? `${liveTelemetry.speedKmS.toFixed(3)} km/s` : "Computing..."}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--text-secondary)]">Latitude</div>
                        <div className="font-mono">
                          {liveTelemetry ? `${liveTelemetry.latitudeDeg.toFixed(3)}°` : "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--text-secondary)]">Longitude</div>
                        <div className="font-mono">
                          {liveTelemetry ? `${liveTelemetry.longitudeDeg.toFixed(3)}°` : "—"}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Mean Orbital Characteristics */}
                  <div className="grid grid-cols-2 gap-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--background)] p-2.5">
                    <div>
                      <div className="text-[10px] text-[var(--text-secondary)]">Inclination</div>
                      <div className="font-mono">{selectedObject.inclinationDeg.toFixed(2)}°</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-secondary)]">Eccentricity</div>
                      <div className="font-mono">{selectedObject.eccentricity.toFixed(6)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-secondary)]">Period (1440/n)</div>
                      <div className="font-mono">{selectedObject.periodMin.toFixed(2)} min</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-secondary)]">Mean Motion</div>
                      <div className="font-mono">{selectedObject.meanMotion.toFixed(4)} rev/d</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-secondary)]">Approx. Perigee</div>
                      <div className="font-mono">{selectedObject.perigeeKm.toFixed(1)} km</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-secondary)]">Approx. Apogee</div>
                      <div className="font-mono">{selectedObject.apogeeKm.toFixed(1)} km</div>
                    </div>
                    <div className="col-span-2">
                      <div className="text-[10px] text-[var(--text-secondary)]">Element Epoch (UTC)</div>
                      <div className="font-mono text-[11px]">{selectedObject.epoch}</div>
                    </div>
                  </div>

                  <OrbitalFingerprint
                    objectName={selectedObject.objectName}
                    inclinationDeg={selectedObject.inclinationDeg}
                    eccentricity={selectedObject.eccentricity}
                    meanAltitudeKm={0.5 * (selectedObject.perigeeKm + selectedObject.apogeeKm)}
                    periodMin={selectedObject.periodMin}
                    meanMotion={selectedObject.meanMotion}
                  />

                  <ProvenanceInspector
                    provenance={{
                      source: selectedObject.dataSource,
                      data_epoch_utc: selectedObject.epoch,
                      retrieved_at_utc: selectedObject.retrievedAtUtc,
                      calculation_time_utc: new Date(liveTelemetry?.timestampMs || Date.now()).toISOString(),
                      propagation_model: "Browser Web Worker SGP4 (satellite.js json2satrec)",
                      coordinate_frame: "TEME -> ECEF (Simplified GMST) & WGS-84",
                      units: "km, km/s, degrees",
                      value_origin: "CALCULATED_MODEL_ESTIMATE",
                      limitations: [
                        "Calculated model estimate from public GP elements, not live radar tracking.",
                        "Browser real-time rendering uses simplified GMST Earth rotation; backend inspector uses Skyfield ITRS.",
                      ],
                    }}
                  />
                </>
              ) : (
                <div className="flex flex-col items-center justify-center h-48 text-center text-xs text-[var(--text-secondary)] gap-2">
                  <RefreshCw className="h-5 w-5 animate-spin text-[var(--primary)]" />
                  <span>Loading orbital catalog...</span>
                </div>
              )}
            </aside>
          )}
        </div>

        <SimulationClockBar />

        {/* Mission-Control Status Bar */}
        <div className="border-t border-[var(--border)] bg-[var(--background)] px-3 py-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              Dataset:{" "}
              <strong className="text-[var(--text-primary)]">
                {catalogQuery.data?.snapshot?.label || "Loading..."}
              </strong>
            </span>
            <span>Model: SGP4/OMM</span>
            <span>
              Visible:{" "}
              <strong className="text-[var(--cyan)]">
                {filteredObjects.length.toLocaleString()}
              </strong>{" "}
              / {(catalogQuery.data?.total || 0).toLocaleString()}
            </span>
          </div>
          <div className="flex items-center gap-4">
            <span>Worker: {perfStats.workerMs} ms</span>
            <span>Rate: {perfStats.fps} Hz</span>
            <span className={catalogQuery.data?.offlineFallback ? "text-amber-400" : "text-emerald-400"}>
              {catalogQuery.data?.offlineFallback ? "OFFLINE CACHE" : "API ONLINE"}
            </span>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export default function ExploreWorkspacePage() {
  return (
    <Suspense
      fallback={
        <AppShell fullBleed>
          <div className="flex-1 flex items-center justify-center text-xs font-mono text-[var(--text-secondary)]">
            Loading 3D Orbital Explorer...
          </div>
        </AppShell>
      }
    >
      <ExploreWorkspaceInner />
    </Suspense>
  );
}
