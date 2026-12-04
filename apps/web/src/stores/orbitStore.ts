"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ClockMode, ObjectClassification, OrbitalRegime } from "@orbit/contracts";
import type { ColorPaletteMode } from "@orbit/design-tokens";

export type XRayFilterMode =
  | "ALL"
  | "LEO"
  | "MEO"
  | "GEO"
  | "HEO"
  | "PAYLOADS"
  | "DEBRIS"
  | "ROCKET_BODIES";

export type TimeFormatMode = "UTC" | "LOCAL";
export type RenderQuality = "balanced" | "high" | "lite";
export type TrajectoryFrameMode = "ECEF" | "GROUND_TRACK" | "BOTH";
export type TrajectoryDurationMode = "ONE_ORBIT" | "THREE_HOURS" | "SIX_HOURS";

interface OrbitState {
  // Simulation Clock
  clockTimeMs: number;
  isPlaying: boolean;
  playbackSpeed: number;
  playbackDirection: 1 | -1;
  clockMode: ClockMode;

  // Selection & Comparison
  selectedNoradId: number | null;
  hoveredNoradId: number | null;
  compareNoradIds: number[];

  // Filters
  searchQuery: string;
  visibleClassifications: ObjectClassification[];
  visibleRegimes: OrbitalRegime[];
  selectedGroup: string | null;
  altitudeRangeKm: [number, number];
  inclinationRangeDeg: [number, number];
  xrayMode: XRayFilterMode;

  // Rendering & UI Preferences
  colorPalette: ColorPaletteMode;
  timeFormat: TimeFormatMode;
  renderQuality: RenderQuality;
  maxVisibleObjects: number;
  pointSizePx: number;
  showOrbitTracks: boolean;
  showGroundTrack: boolean;
  trajectoryFrameMode: TrajectoryFrameMode;
  trajectoryDurationMode: TrajectoryDurationMode;
  showGraticule: boolean;
  is2DMapFallback: boolean;
  cameraBookmark: "global" | "iss" | "geo-belt" | "polar-leo";

  // Dataset & Status
  activeSnapshotId: number | null;
  isOfflineCached: boolean;
  commandPaletteOpen: boolean;

  // Actions
  setClockTimeMs: (ms: number) => void;
  advanceClockMs: (deltaSimMs: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setPlaybackSpeed: (speed: number) => void;
  setPlaybackDirection: (dir: 1 | -1) => void;
  resetClockToNow: () => void;
  setSelectedNoradId: (id: number | null) => void;
  setHoveredNoradId: (id: number | null) => void;
  toggleCompareNoradId: (id: number) => void;
  setSearchQuery: (q: string) => void;
  toggleClassification: (cls: ObjectClassification) => void;
  toggleRegime: (reg: OrbitalRegime) => void;
  setSelectedGroup: (grp: string | null) => void;
  setAltitudeRangeKm: (range: [number, number]) => void;
  setInclinationRangeDeg: (range: [number, number]) => void;
  setXrayMode: (mode: XRayFilterMode) => void;
  setColorPalette: (palette: ColorPaletteMode) => void;
  setTimeFormat: (fmt: TimeFormatMode) => void;
  setRenderQuality: (q: RenderQuality) => void;
  setMaxVisibleObjects: (count: number) => void;
  setPointSizePx: (px: number) => void;
  setShowOrbitTracks: (v: boolean) => void;
  setShowGroundTrack: (v: boolean) => void;
  setTrajectoryFrameMode: (mode: TrajectoryFrameMode) => void;
  setTrajectoryDurationMode: (mode: TrajectoryDurationMode) => void;
  setShowGraticule: (v: boolean) => void;
  setIs2DMapFallback: (v: boolean) => void;
  setCameraBookmark: (bm: "global" | "iss" | "geo-belt" | "polar-leo") => void;
  setActiveSnapshotId: (id: number | null) => void;
  setIsOfflineCached: (v: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  resetFilters: () => void;
}

const ALL_CLASSES: ObjectClassification[] = [
  "SPACE_STATION",
  "ACTIVE_PAYLOAD",
  "INACTIVE_PAYLOAD",
  "ROCKET_BODY",
  "DEBRIS",
  "UNKNOWN",
];

const ALL_REGIMES: OrbitalRegime[] = [
  "LEO",
  "MEO",
  "GEO",
  "GEOSTATIONARY_LIKE",
  "HEO",
  "OTHER",
];

function deriveClockMode(ms: number): ClockMode {
  const diffMin = (ms - Date.now()) / 60000;
  if (diffMin < -30) return "HISTORICAL_SNAPSHOT";
  if (diffMin > 30) return "FUTURE_MODEL_ESTIMATE";
  return "CURRENT_TIME_PROPAGATION";
}

export const useOrbitStore = create<OrbitState>()(
  persist(
    (set) => ({
      clockTimeMs: Date.now(),
      isPlaying: true,
      playbackSpeed: 1,
      playbackDirection: 1,
      clockMode: "CURRENT_TIME_PROPAGATION",

      selectedNoradId: 25544,
      hoveredNoradId: null,
      compareNoradIds: [25544, 48274],

      searchQuery: "",
      visibleClassifications: ALL_CLASSES,
      visibleRegimes: ALL_REGIMES,
      selectedGroup: null,
      altitudeRangeKm: [0, 50000],
      inclinationRangeDeg: [0, 180],
      xrayMode: "ALL",

      colorPalette: "golden-swarm",
      timeFormat: "UTC",
      renderQuality: "balanced",
      maxVisibleObjects: 2000,
      pointSizePx: 4,
      showOrbitTracks: true,
      showGroundTrack: true,
      trajectoryFrameMode: "BOTH",
      trajectoryDurationMode: "ONE_ORBIT",
      showGraticule: false,
      is2DMapFallback: false,
      cameraBookmark: "global",

      activeSnapshotId: null,
      isOfflineCached: false,
      commandPaletteOpen: false,

      setClockTimeMs: (ms) => set({ clockTimeMs: ms, clockMode: deriveClockMode(ms) }),
      advanceClockMs: (deltaSimMs) =>
        set((state) => {
          const next = state.clockTimeMs + deltaSimMs;
          return { clockTimeMs: next, clockMode: deriveClockMode(next) };
        }),
      setIsPlaying: (isPlaying) => set({ isPlaying }),
      togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),
      setPlaybackSpeed: (playbackSpeed) => set({ playbackSpeed }),
      setPlaybackDirection: (playbackDirection) => set({ playbackDirection }),
      resetClockToNow: () =>
        set({
          clockTimeMs: Date.now(),
          playbackSpeed: 1,
          playbackDirection: 1,
          isPlaying: true,
          clockMode: "CURRENT_TIME_PROPAGATION",
        }),
      setSelectedNoradId: (selectedNoradId) => set({ selectedNoradId }),
      setHoveredNoradId: (hoveredNoradId) => set({ hoveredNoradId }),
      toggleCompareNoradId: (id) =>
        set((s) => {
          if (s.compareNoradIds.includes(id)) {
            return { compareNoradIds: s.compareNoradIds.filter((x) => x !== id) };
          }
          return { compareNoradIds: [...s.compareNoradIds.slice(-3), id] };
        }),
      setSearchQuery: (searchQuery) => set({ searchQuery }),
      toggleClassification: (cls) =>
        set((s) => {
          const exists = s.visibleClassifications.includes(cls);
          return {
            visibleClassifications: exists
              ? s.visibleClassifications.filter((c) => c !== cls)
              : [...s.visibleClassifications, cls],
          };
        }),
      toggleRegime: (reg) =>
        set((s) => {
          const exists = s.visibleRegimes.includes(reg);
          return {
            visibleRegimes: exists
              ? s.visibleRegimes.filter((r) => r !== reg)
              : [...s.visibleRegimes, reg],
          };
        }),
      setSelectedGroup: (selectedGroup) => set({ selectedGroup }),
      setAltitudeRangeKm: (altitudeRangeKm) => set({ altitudeRangeKm }),
      setInclinationRangeDeg: (inclinationRangeDeg) => set({ inclinationRangeDeg }),
      setXrayMode: (xrayMode) => set({ xrayMode }),
      setColorPalette: (colorPalette) => set({ colorPalette }),
      setTimeFormat: (timeFormat) => set({ timeFormat }),
      setRenderQuality: (renderQuality) => set({ renderQuality }),
      setMaxVisibleObjects: (maxVisibleObjects) => set({ maxVisibleObjects }),
      setPointSizePx: (pointSizePx) => set({ pointSizePx }),
      setShowOrbitTracks: (showOrbitTracks) => set({ showOrbitTracks }),
      setShowGroundTrack: (showGroundTrack) => set({ showGroundTrack }),
      setTrajectoryFrameMode: (trajectoryFrameMode) => set({ trajectoryFrameMode }),
      setTrajectoryDurationMode: (trajectoryDurationMode) => set({ trajectoryDurationMode }),
      setShowGraticule: (showGraticule) => set({ showGraticule }),
      setIs2DMapFallback: (is2DMapFallback) => set({ is2DMapFallback }),
      setCameraBookmark: (cameraBookmark) => set({ cameraBookmark }),
      setActiveSnapshotId: (activeSnapshotId) => set({ activeSnapshotId }),
      setIsOfflineCached: (isOfflineCached) => set({ isOfflineCached }),
      setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
      resetFilters: () =>
        set({
          searchQuery: "",
          visibleClassifications: ALL_CLASSES,
          visibleRegimes: ALL_REGIMES,
          selectedGroup: null,
          altitudeRangeKm: [0, 50000],
          inclinationRangeDeg: [0, 180],
          xrayMode: "ALL",
        }),
    }),
    {
      name: "orbit-workspace-preferences",
      partialize: (state) => ({
        colorPalette: state.colorPalette,
        timeFormat: state.timeFormat,
        renderQuality: state.renderQuality,
        maxVisibleObjects: state.maxVisibleObjects,
        pointSizePx: state.pointSizePx,
        showOrbitTracks: state.showOrbitTracks,
        showGroundTrack: state.showGroundTrack,
        showGraticule: state.showGraticule,
      }),
    },
  ),
);
