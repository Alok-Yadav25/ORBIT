"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { CompactOMMElement } from "@orbit/contracts";
import { OBJECT_CLASSIFICATION_COLORS, type ColorPaletteMode } from "@orbit/design-tokens";
import { useOrbitStore } from "@/stores/orbitStore";
import { Globe2, AlertTriangle } from "lucide-react";

/** Generate 6 local cube-map faces showing a rich starry deep-space universe for Cesium SkyBox. */
function createUniverseSkyBoxSources(): {
  positiveX: string;
  negativeX: string;
  positiveY: string;
  negativeY: string;
  positiveZ: string;
  negativeZ: string;
} | null {
  if (typeof document === "undefined") return null;
  const size = 1024;
  const faceNames = ["positiveX", "negativeX", "positiveY", "negativeY", "positiveZ", "negativeZ"] as const;
  const sources: Record<string, string> = {};

  faceNames.forEach((face, faceIdx) => {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let seed = 1091 + faceIdx * 7919;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Deep pitch-black cosmic gradient with faint azure/emerald nebula tint
    const bg = ctx.createLinearGradient(0, 0, size, size);
    bg.addColorStop(0, "#01030A");
    bg.addColorStop(0.5, faceIdx % 2 === 0 ? "#03091B" : "#020714");
    bg.addColorStop(1, "#01040D");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Soft cosmic dust clouds
    for (let n = 0; n < 3; n++) {
      const nx = rand() * size;
      const ny = rand() * size;
      const nr = 240 + rand() * 280;
      const ng = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
      ng.addColorStop(0, n === 0 ? "rgba(37, 99, 235, 0.085)" : "rgba(45, 212, 191, 0.055)");
      ng.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = ng;
      ctx.fillRect(0, 0, size, size);
    }

    // Crisp multi-temperature stars scaled cleanly for 1024px cube-map faces
    const colors = ["#FFFFFF", "#E0F2FE", "#BFDBFE", "#FEF3C7", "#DDD6FE"];
    for (let s = 0; s < 680; s++) {
      const sx = rand() * size;
      const sy = rand() * size;
      const bright = rand() > 0.89;
      const r = bright ? 1.2 + rand() * 1.1 : 0.45 + rand() * 0.7;
      ctx.globalAlpha = bright ? 0.8 + rand() * 0.2 : 0.35 + rand() * 0.45;
      ctx.fillStyle = colors[s % colors.length];
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    sources[face] = canvas.toDataURL("image/png");
  });

  return sources as {
    positiveX: string;
    negativeX: string;
    positiveY: string;
    negativeY: string;
    positiveZ: string;
    negativeZ: string;
  };
}

export interface SelectedLiveTelemetry {
  noradCatId: number;
  latitudeDeg: number;
  longitudeDeg: number;
  altitudeKm: number;
  speedKmS: number;
  timestampMs: number;
}

export interface TrajectoryExtremaSample {
  latitude_deg: number;
  longitude_deg: number;
  altitude_km: number;
}

interface CesiumGlobeProps {
  objects: CompactOMMElement[];
  selectedTrajectoryEcefKm?: Array<[number, number, number]>;
  secondaryTrajectoryEcefKm?: Array<[number, number, number]>;
  selectedGroundTrackSegments?: Array<Array<{ latitude_deg: number; longitude_deg: number }>>;
  selectedExtrema?: {
    min_altitude_sample?: TrajectoryExtremaSample | null;
    max_altitude_sample?: TrajectoryExtremaSample | null;
  };
  focusNonce?: number;
  onSelectObject?: (noradCatId: number) => void;
  onTelemetryUpdate?: (telemetry: SelectedLiveTelemetry | null) => void;
  onFpsSample?: (fps: number, workerMs: number) => void;
}

function build2DFallbackProjection(
  canvas: HTMLCanvasElement,
  objects: CompactOMMElement[],
  positions: Float64Array | null,
  selectedNoradId: number | null,
  paletteKey: ColorPaletteMode,
  groundTrackSegments?: Array<Array<{ latitude_deg: number; longitude_deg: number }>>,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Dark scientific backdrop + lat/lon grid
  ctx.fillStyle = "#05070D";
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = "rgba(36, 49, 73, 0.55)";
  ctx.lineWidth = 1;
  for (let lon = -150; lon <= 150; lon += 30) {
    const x = ((lon + 180) / 360) * w;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = ((90 - lat) / 180) * h;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Ground track segments (antimeridian-safe)
  if (groundTrackSegments && groundTrackSegments.length > 0) {
    ctx.strokeStyle = "#22D3EE";
    ctx.lineWidth = 1.6;
    for (const seg of groundTrackSegments) {
      ctx.beginPath();
      seg.forEach((pt, idx) => {
        const x = ((pt.longitude_deg + 180) / 360) * w;
        const y = ((90 - pt.latitude_deg) / 180) * h;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
  }

  if (!positions) return;
  const palette = OBJECT_CLASSIFICATION_COLORS[paletteKey];
  const stride = 8;
  for (let i = 0; i < objects.length; i++) {
    const base = i * stride;
    if (positions[base + 7] < 0.5) continue;
    const lat = positions[base + 3];
    const lon = positions[base + 4];
    const x = ((lon + 180) / 360) * w;
    const y = ((90 - lat) / 180) * h;
    const obj = objects[i];
    const isSel = obj.noradCatId === selectedNoradId;
    ctx.fillStyle = isSel
      ? palette.SELECTED.hex
      : palette[obj.classification]?.hex || palette.UNKNOWN.hex;
    ctx.beginPath();
    ctx.arc(x, y, isSel ? 5 : 2.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function CesiumGlobe({
  objects,
  selectedTrajectoryEcefKm,
  secondaryTrajectoryEcefKm,
  selectedGroundTrackSegments,
  selectedExtrema,
  focusNonce = 0,
  onSelectObject,
  onTelemetryUpdate,
  onFpsSample,
}: CesiumGlobeProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fallbackCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const workerGenerationRef = useRef(0);
  const positionsRef = useRef<Float64Array | null>(null);
  const objectsRef = useRef<CompactOMMElement[]>(objects);
  objectsRef.current = objects;

  const onTelemetryUpdateRef = useRef(onTelemetryUpdate);
  onTelemetryUpdateRef.current = onTelemetryUpdate;
  const onFpsSampleRef = useRef(onFpsSample);
  onFpsSampleRef.current = onFpsSample;
  const selectedGroundTrackRef = useRef(selectedGroundTrackSegments);
  selectedGroundTrackRef.current = selectedGroundTrackSegments;
  const trajectorySignatureRef = useRef<string>("");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const paletteColorCacheRef = useRef<{ mode: ColorPaletteMode; map: Record<string, any> } | null>(null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const viewerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handlerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pointsRef = useRef<any>(null);
  const simClockMsRef = useRef<number>(useOrbitStore.getState().clockTimeMs);
  const lastCommittedClockRef = useRef<number>(simClockMsRef.current);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cesiumRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const trajectoryEntitiesRef = useRef<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const xrayEntitiesRef = useRef<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const graticuleEntitiesRef = useRef<any[]>([]);

  const [webglError, setWebglError] = useState<string | null>(null);
  const [cesiumReady, setCesiumReady] = useState(false);
  const [hoveredObj, setHoveredObj] = useState<{
    name: string;
    noradCatId: number;
    classification: string;
    x: number;
    y: number;
  } | null>(null);

  const selectedNoradId = useOrbitStore((s) => s.selectedNoradId);
  const colorPalette = useOrbitStore((s) => s.colorPalette);
  const pointSizePx = useOrbitStore((s) => s.pointSizePx);
  const isPlaying = useOrbitStore((s) => s.isPlaying);
  const playbackSpeed = useOrbitStore((s) => s.playbackSpeed);
  const playbackDirection = useOrbitStore((s) => s.playbackDirection);
  const showGraticule = useOrbitStore((s) => s.showGraticule);
  const is2DMapFallback = useOrbitStore((s) => s.is2DMapFallback);
  const xrayMode = useOrbitStore((s) => s.xrayMode);
  const cameraBookmark = useOrbitStore((s) => s.cameraBookmark);
  const renderQuality = useOrbitStore((s) => s.renderQuality);
  const trajectoryFrameMode = useOrbitStore((s) => s.trajectoryFrameMode);

  const objectIndexById = useMemo(() => {
    const map = new Map<number, number>();
    objects.forEach((o, i) => map.set(o.noradCatId, i));
    return map;
  }, [objects]);

  // Initialize SGP4 Web Worker
  useEffect(() => {
    const worker = new Worker(new URL("../../workers/propagation.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data;
      if (msg?.generation !== workerGenerationRef.current) return;
      if (msg?.type === "READY") {
        worker.postMessage({
          type: "PROPAGATE",
          timestampMs: useOrbitStore.getState().clockTimeMs,
        });
      } else if (msg?.type === "POSITIONS") {
        const arr = new Float64Array(msg.buffer);
        positionsRef.current = arr;

        const state = useOrbitStore.getState();
        const curObjects = objectsRef.current;

        // Update Cesium PointPrimitiveCollection without React re-renders
        const points = pointsRef.current;
        const Cesium = cesiumRef.current;
        if (points && Cesium && viewerRef.current && !viewerRef.current.isDestroyed()) {
          if (!paletteColorCacheRef.current || paletteColorCacheRef.current.mode !== state.colorPalette) {
            const raw = OBJECT_CLASSIFICATION_COLORS[state.colorPalette];
            paletteColorCacheRef.current = {
              mode: state.colorPalette,
              map: Object.fromEntries(
                Object.entries(raw).map(([k, v]) => [k, Cesium.Color.fromCssColorString(v.hex)]),
              ),
            };
          }
          const colorMap = paletteColorCacheRef.current.map;
          const stride = 8;
          const count = Math.min(points.length, curObjects.length);
          for (let i = 0; i < count; i++) {
            const pt = points.get(i);
            const base = i * stride;
            if (!(arr[base + 7] > 0.5)) {
              if (pt.show) pt.show = false;
              continue;
            }
            if (!pt.show) pt.show = true;
            pt.position = Cesium.Cartesian3.fromElements(
              arr[base + 0],
              arr[base + 1],
              arr[base + 2],
              pt.position,
            );
            const isSel = curObjects[i].noradCatId === state.selectedNoradId;
            const targetSize = isSel ? Math.max(8, state.pointSizePx + 4) : state.pointSizePx;
            if (pt.pixelSize !== targetSize) pt.pixelSize = targetSize;
            const targetColor = isSel
              ? colorMap.SELECTED
              : colorMap[curObjects[i].classification] || colorMap.UNKNOWN;
            if (targetColor && !pt.color.equals(targetColor)) {
              pt.color = targetColor;
            }
          }
          viewerRef.current.scene.requestRender();
        }

        // Update 2D fallback canvas if active
        if (fallbackCanvasRef.current && (state.is2DMapFallback || webglError)) {
          build2DFallbackProjection(
            fallbackCanvasRef.current,
            curObjects,
            arr,
            state.selectedNoradId,
            state.colorPalette,
            selectedGroundTrackRef.current,
          );
        }

        // Report selected telemetry
        if (state.selectedNoradId != null && onTelemetryUpdateRef.current) {
          const selIdx = curObjects.findIndex((o) => o.noradCatId === state.selectedNoradId);
          if (selIdx >= 0) {
            const base = selIdx * 8;
            if (arr[base + 7] > 0.5) {
              onTelemetryUpdateRef.current({
                noradCatId: state.selectedNoradId,
                latitudeDeg: arr[base + 3],
                longitudeDeg: arr[base + 4],
                altitudeKm: arr[base + 5],
                speedKmS: arr[base + 6],
                timestampMs: msg.timestampMs,
              });
            }
          }
        }

        if (onFpsSampleRef.current) {
          onFpsSampleRef.current(
            Math.round(1000 / Math.max(16, Number(msg.elapsedMs) || 16)),
            Math.round((Number(msg.elapsedMs) || 0) * 10) / 10,
          );
        }
      }
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load Cesium widget stylesheet cleanly in browser head once
  useEffect(() => {
    if (is2DMapFallback) return;
    const id = "cesium-widgets-css";
    if (!document.getElementById(id)) {
      const link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      link.href = "/cesium/Widgets/widgets.css";
      document.head.appendChild(link);
    }
  }, [is2DMapFallback]);

  // Initialize CesiumJS Viewer (token-free Natural Earth II)
  useEffect(() => {
    if (is2DMapFallback) {
      setCesiumReady(false);
      return;
    }
    let cancelled = false;

    async function initCesium() {
      if (!containerRef.current) return;
      try {
        (window as unknown as { CESIUM_BASE_URL: string }).CESIUM_BASE_URL = "/cesium";
        const Cesium = await import("cesium");
        if (cancelled || !containerRef.current) return;
        cesiumRef.current = Cesium;

        const imageryProvider = await Cesium.TileMapServiceImageryProvider.fromUrl(
          "/cesium/Assets/Textures/NaturalEarthII",
        );

        const skySources = createUniverseSkyBoxSources();

        const viewer = new Cesium.Viewer(containerRef.current, {
          baseLayer: new Cesium.ImageryLayer(imageryProvider),
          ...(skySources ? { skyBox: new Cesium.SkyBox({ sources: skySources }) } : {}),
          baseLayerPicker: false,
          geocoder: false,
          homeButton: false,
          infoBox: false,
          navigationHelpButton: false,
          sceneModePicker: false,
          selectionIndicator: false,
          timeline: false,
          animation: false,
          fullscreenButton: false,
          creditContainer: document.createElement("div"),
          requestRenderMode: false,
          msaaSamples: renderQuality === "high" ? 4 : 1,
        });

        viewer.scene.backgroundColor = Cesium.Color.fromCssColorString("#01040D");
        viewer.scene.globe.enableLighting = true;
        viewer.scene.globe.showGroundAtmosphere = true;
        if (viewer.scene.skyAtmosphere) {
          viewer.scene.skyAtmosphere.show = true;
          viewer.scene.skyAtmosphere.saturationShift = 0.16;
          viewer.scene.skyAtmosphere.brightnessShift = 0.14;
        }
        viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#091120");
        viewer.clock.shouldAnimate = false;
        viewer.clock.currentTime = Cesium.JulianDate.fromDate(
          new Date(useOrbitStore.getState().clockTimeMs),
        );

        const points = new Cesium.PointPrimitiveCollection();
        viewer.scene.primitives.add(points);
        pointsRef.current = points;
        viewerRef.current = viewer;

        // Picking handler for click & hover
        const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
        handlerRef.current = handler;
        handler.setInputAction((movement: { position: { x: number; y: number } }) => {
          const picked = viewer.scene.pick(new Cesium.Cartesian2(movement.position.x, movement.position.y));
          if (picked && picked.id && typeof picked.id.noradCatId === "number") {
            useOrbitStore.getState().setSelectedNoradId(picked.id.noradCatId);
            onSelectObject?.(picked.id.noradCatId);
          }
        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

        handler.setInputAction((movement: { endPosition: { x: number; y: number } }) => {
          const picked = viewer.scene.pick(new Cesium.Cartesian2(movement.endPosition.x, movement.endPosition.y));
          if (picked && picked.id && typeof picked.id.noradCatId === "number") {
            setHoveredObj({
              name: picked.id.objectName,
              noradCatId: picked.id.noradCatId,
              classification: picked.id.classification,
              x: movement.endPosition.x,
              y: movement.endPosition.y,
            });
          } else {
            setHoveredObj(null);
          }
        }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

        setWebglError(null);
        setCesiumReady(true);
      } catch (err) {
        if (!cancelled) {
          setWebglError(err instanceof Error ? err.message : "WebGL/Cesium initialization failed.");
          setCesiumReady(false);
        }
      }
    }

    void initCesium();

    return () => {
      cancelled = true;
      if (handlerRef.current && !handlerRef.current.isDestroyed()) {
        handlerRef.current.destroy();
      }
      handlerRef.current = null;
      if (viewerRef.current && !viewerRef.current.isDestroyed()) {
        viewerRef.current.destroy();
      }
      viewerRef.current = null;
      pointsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [is2DMapFallback]);

  // Apply MSAA changes dynamically when renderQuality is toggled without remounting Cesium
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed() || !cesiumReady) return;
    viewer.scene.msaaSamples = renderQuality === "high" ? 4 : 1;
    viewer.scene.requestRender();
  }, [renderQuality, cesiumReady]);

  // Rebuild PointPrimitiveCollection & init Web Worker ONLY when filtered objects list changes
  useEffect(() => {
    const worker = workerRef.current;
    workerGenerationRef.current += 1;
    positionsRef.current = null;
    if (worker) {
      worker.postMessage({ type: "INIT", items: objects, generation: workerGenerationRef.current });
    }

    const points = pointsRef.current;
    const Cesium = cesiumRef.current;
    if (points && Cesium && cesiumReady) {
      const state = useOrbitStore.getState();
      points.removeAll();
      const palette = OBJECT_CLASSIFICATION_COLORS[state.colorPalette];
      for (const obj of objects) {
        const isSel = obj.noradCatId === state.selectedNoradId;
        const hex = isSel
          ? palette.SELECTED.hex
          : palette[obj.classification]?.hex || palette.UNKNOWN.hex;
        points.add({
          id: {
            noradCatId: obj.noradCatId,
            objectName: obj.objectName,
            classification: obj.classification,
          },
          position: Cesium.Cartesian3.fromDegrees(0, 0, 400_000),
          pixelSize: isSel ? Math.max(8, state.pointSizePx + 4) : state.pointSizePx,
          color: Cesium.Color.fromCssColorString(hex),
          show: false,
        });
      }
      if (worker) {
        worker.postMessage({ type: "PROPAGATE", timestampMs: state.clockTimeMs });
      }
    }
  }, [objects, cesiumReady]);

  // Update point style in place on palette, size, or selection changes (prevents point flicker)
  useEffect(() => {
    const points = pointsRef.current;
    const Cesium = cesiumRef.current;
    if (!points || !Cesium || !cesiumReady) return;
    const palette = OBJECT_CLASSIFICATION_COLORS[colorPalette];
    const colorMap: Record<string, ReturnType<typeof Cesium.Color.fromCssColorString>> = Object.fromEntries(
      Object.entries(palette).map(([k, v]) => [k, Cesium.Color.fromCssColorString(v.hex)]),
    );
    paletteColorCacheRef.current = { mode: colorPalette, map: colorMap };

    const count = Math.min(points.length, objects.length);
    for (let i = 0; i < count; i++) {
      const pt = points.get(i);
      const isSel = objects[i].noradCatId === selectedNoradId;
      pt.pixelSize = isSel ? Math.max(8, pointSizePx + 4) : pointSizePx;
      pt.color = isSel ? colorMap.SELECTED : colorMap[objects[i].classification] || colorMap.UNKNOWN;
    }
    viewerRef.current?.scene.requestRender();
  }, [colorPalette, pointSizePx, selectedNoradId, objects, cesiumReady]);

  // Sync external clock scrubs/resets into the local high-frequency RAF accumulator cleanly
  useEffect(() => {
    const unsub = useOrbitStore.subscribe((state) => {
      if (Math.abs(state.clockTimeMs - lastCommittedClockRef.current) > 25) {
        simClockMsRef.current = state.clockTimeMs;
        lastCommittedClockRef.current = state.clockTimeMs;
      }
    });
    return unsub;
  }, []);

  // Monotonic simulation clock & worker propagation loop (syncs store at ~2 Hz to avoid 60 FPS UI churn)
  useEffect(() => {
    let rafId = 0;
    let lastWall = performance.now();
    let lastWorkerTick = 0;
    let lastStoreSyncWall = performance.now();

    const syncStoreClock = () => {
      lastCommittedClockRef.current = simClockMsRef.current;
      useOrbitStore.getState().setClockTimeMs(simClockMsRef.current);
    };

    const tick = (nowWall: number) => {
      const dtWall = Math.min(100, nowWall - lastWall);
      lastWall = nowWall;
      const state = useOrbitStore.getState();

      if (state.isPlaying) {
        simClockMsRef.current += dtWall * state.playbackSpeed * state.playbackDirection;
        if (nowWall - lastStoreSyncWall >= 450) {
          lastStoreSyncWall = nowWall;
          syncStoreClock();
        }
      }

      const throttleMs = state.renderQuality === "high" ? 33 : state.renderQuality === "balanced" ? 66 : 120;
      if (nowWall - lastWorkerTick >= throttleMs) {
        lastWorkerTick = nowWall;
        const curMs = state.isPlaying ? simClockMsRef.current : state.clockTimeMs;
        if (viewerRef.current && cesiumRef.current && !viewerRef.current.isDestroyed()) {
          viewerRef.current.clock.currentTime = cesiumRef.current.JulianDate.fromDate(new Date(curMs));
        }
        workerRef.current?.postMessage({ type: "PROPAGATE", timestampMs: curMs });
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      if (useOrbitStore.getState().isPlaying) {
        syncStoreClock();
      }
    };
  }, [isPlaying, playbackSpeed, playbackDirection, renderQuality]);

  // Render Selected Object Trajectory Polyline (ECEF and/or Surface Ground Track) & Perigee/Apogee Markers
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || viewer.isDestroyed()) return;

    const p0 = selectedTrajectoryEcefKm?.[0];
    const pLast = selectedTrajectoryEcefKm?.[selectedTrajectoryEcefKm.length - 1];
    const s0 = secondaryTrajectoryEcefKm?.[0];
    const g0 = selectedGroundTrackSegments?.[0]?.[0];
    const sig = [
      trajectoryFrameMode,
      selectedTrajectoryEcefKm?.length || 0,
      p0 ? `${p0[0].toFixed(2)},${p0[1].toFixed(2)}` : "",
      pLast ? `${pLast[0].toFixed(2)},${pLast[1].toFixed(2)}` : "",
      secondaryTrajectoryEcefKm?.length || 0,
      s0 ? `${s0[0].toFixed(2)}` : "",
      selectedGroundTrackSegments?.length || 0,
      g0 ? `${g0.latitude_deg.toFixed(2)},${g0.longitude_deg.toFixed(2)}` : "",
      selectedExtrema?.min_altitude_sample?.altitude_km?.toFixed(1) || "",
      selectedExtrema?.max_altitude_sample?.altitude_km?.toFixed(1) || "",
    ].join("|");

    if (trajectorySignatureRef.current === sig && trajectoryEntitiesRef.current.length > 0) {
      return;
    }
    trajectorySignatureRef.current = sig;

    trajectoryEntitiesRef.current.forEach((ent) => viewer.entities.remove(ent));
    trajectoryEntitiesRef.current = [];

    const showEcef = trajectoryFrameMode === "ECEF" || trajectoryFrameMode === "BOTH";
    const showGt = trajectoryFrameMode === "GROUND_TRACK" || trajectoryFrameMode === "BOTH";

    if (showEcef && selectedTrajectoryEcefKm && selectedTrajectoryEcefKm.length >= 2) {
      const positions = selectedTrajectoryEcefKm.map(([x, y, z]) =>
        new Cesium.Cartesian3(x * 1000.0, y * 1000.0, z * 1000.0),
      );
      trajectoryEntitiesRef.current.push(
        viewer.entities.add({
          polyline: {
            positions,
            width: 2.3,
            arcType: Cesium.ArcType.NONE,
            material: Cesium.Color.fromCssColorString("#22D3EE").withAlpha(0.92),
          },
        }),
      );
    }

    if (showEcef && secondaryTrajectoryEcefKm && secondaryTrajectoryEcefKm.length >= 2) {
      const positions2 = secondaryTrajectoryEcefKm.map(([x, y, z]) =>
        new Cesium.Cartesian3(x * 1000.0, y * 1000.0, z * 1000.0),
      );
      trajectoryEntitiesRef.current.push(
        viewer.entities.add({
          polyline: {
            positions: positions2,
            width: 2.0,
            arcType: Cesium.ArcType.NONE,
            material: Cesium.Color.fromCssColorString("#F43F5E").withAlpha(0.88),
          },
        }),
      );
    }

    if (showGt && selectedGroundTrackSegments && selectedGroundTrackSegments.length > 0) {
      for (const seg of selectedGroundTrackSegments) {
        if (seg.length < 2) continue;
        const degs: number[] = [];
        for (const pt of seg) {
          degs.push(pt.longitude_deg, pt.latitude_deg, 12_000);
        }
        trajectoryEntitiesRef.current.push(
          viewer.entities.add({
            polyline: {
              positions: Cesium.Cartesian3.fromDegreesArrayHeights(degs),
              width: 1.6,
              material: new Cesium.PolylineDashMaterialProperty({
                color: Cesium.Color.fromCssColorString("#FBBF24").withAlpha(0.85),
                dashLength: 12,
              }),
            },
          }),
        );
      }
    }

    if (selectedExtrema?.min_altitude_sample) {
      const p = selectedExtrema.min_altitude_sample;
      trajectoryEntitiesRef.current.push(
        viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(p.longitude_deg, p.latitude_deg, p.altitude_km * 1000),
          point: { pixelSize: 7, color: Cesium.Color.fromCssColorString("#34D399") },
          label: {
            text: `PERIGEE ${p.altitude_km.toFixed(0)}km`,
            font: "10px monospace",
            fillColor: Cesium.Color.fromCssColorString("#34D399"),
            pixelOffset: new Cesium.Cartesian2(0, -14),
            showBackground: true,
          },
        }),
      );
    }

    if (selectedExtrema?.max_altitude_sample) {
      const a = selectedExtrema.max_altitude_sample;
      trajectoryEntitiesRef.current.push(
        viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(a.longitude_deg, a.latitude_deg, a.altitude_km * 1000),
          point: { pixelSize: 7, color: Cesium.Color.fromCssColorString("#FBBF24") },
          label: {
            text: `APOGEE ${a.altitude_km.toFixed(0)}km`,
            font: "10px monospace",
            fillColor: Cesium.Color.fromCssColorString("#FBBF24"),
            pixelOffset: new Cesium.Cartesian2(0, -14),
            showBackground: true,
          },
        }),
      );
    }
  }, [selectedTrajectoryEcefKm, secondaryTrajectoryEcefKm, selectedGroundTrackSegments, selectedExtrema, trajectoryFrameMode, cesiumReady]);

  // Render Orbital X-Ray Shells (translucent educational regime bands)
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || viewer.isDestroyed()) return;

    xrayEntitiesRef.current.forEach((ent) => viewer.entities.remove(ent));
    xrayEntitiesRef.current = [];

    const addShell = (altKm: number, colorHex: string, alpha: number) => {
      const rMeters = (6378.137 + altKm) * 1000.0;
      const ent = viewer.entities.add({
        position: Cesium.Cartesian3.ZERO,
        ellipsoid: {
          radii: new Cesium.Cartesian3(rMeters, rMeters, rMeters),
          fill: true,
          material: Cesium.Color.fromCssColorString(colorHex).withAlpha(alpha),
          outline: true,
          outlineColor: Cesium.Color.fromCssColorString(colorHex).withAlpha(0.35),
          slicePartitions: 24,
          stackPartitions: 24,
        },
      });
      xrayEntitiesRef.current.push(ent);
    };

    if (xrayMode === "LEO") addShell(1200, "#397BFF", 0.08);
    else if (xrayMode === "MEO") addShell(20200, "#9D7BFF", 0.05);
    else if (xrayMode === "GEO") addShell(35786, "#34D399", 0.04);
  }, [xrayMode, cesiumReady]);

  // Optional Latitude/Longitude Graticule
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || viewer.isDestroyed()) return;

    graticuleEntitiesRef.current.forEach((ent) => viewer.entities.remove(ent));
    graticuleEntitiesRef.current = [];
    if (!showGraticule) return;

    for (let lat = -60; lat <= 60; lat += 30) {
      const degs: number[] = [];
      for (let lon = -180; lon <= 180; lon += 10) degs.push(lon, lat);
      graticuleEntitiesRef.current.push(
        viewer.entities.add({
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArray(degs),
            width: 1,
            material: Cesium.Color.WHITE.withAlpha(0.18),
          },
        }),
      );
    }
    for (let lon = -150; lon <= 180; lon += 30) {
      const degs: number[] = [];
      for (let lat = -85; lat <= 85; lat += 10) degs.push(lon, lat);
      graticuleEntitiesRef.current.push(
        viewer.entities.add({
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArray(degs),
            width: 1,
            material: Cesium.Color.WHITE.withAlpha(0.18),
          },
        }),
      );
    }
  }, [showGraticule, cesiumReady]);

  // Camera Bookmarks preset transitions
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || viewer.isDestroyed() || !cesiumReady) return;

    if (cameraBookmark === "global") {
      viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(-20, 22, 22_000_000),
        duration: 1.0,
      });
    } else if (cameraBookmark === "geo-belt") {
      viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(0, 8, 95_000_000),
        duration: 1.2,
      });
    } else if (cameraBookmark === "polar-leo") {
      viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(0, 88, 16_000_000),
        duration: 1.2,
      });
    } else if (cameraBookmark === "iss" && selectedNoradId != null && positionsRef.current) {
      const idx = objectIndexById.get(selectedNoradId);
      if (idx !== undefined) {
        const base = idx * 8;
        if (positionsRef.current[base + 7] > 0.5) {
          viewer.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(
              positionsRef.current[base + 4],
              positionsRef.current[base + 3],
              3_200_000,
            ),
            duration: 1.0,
          });
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraBookmark, cesiumReady]);

  // Explicit Focus on Selected Object when focusNonce advances
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || viewer.isDestroyed() || !cesiumReady || focusNonce <= 0) return;
    if (selectedNoradId == null || !positionsRef.current) return;
    const idx = objectIndexById.get(selectedNoradId);
    if (idx === undefined) return;
    const base = idx * 8;
    if (positionsRef.current[base + 7] > 0.5) {
      viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(
          positionsRef.current[base + 4],
          positionsRef.current[base + 3],
          3_600_000,
        ),
        duration: 1.0,
      });
    }
  }, [focusNonce, cesiumReady, objectIndexById, selectedNoradId]);

  const showFallback = is2DMapFallback || Boolean(webglError);

  return (
    <div className="relative w-full h-full bg-[#05070D] overflow-hidden select-none">
      {!showFallback ? (
        <div ref={containerRef} className="w-full h-full" />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center p-4">
          {webglError && (
            <div className="mb-2 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>3D WebGL unavailable ({webglError}). Showing 2D Equirectangular Fallback.</span>
            </div>
          )}
          <canvas
            ref={fallbackCanvasRef}
            width={1024}
            height={512}
            className="w-full max-w-5xl aspect-[2/1] rounded-xl border border-[var(--border)] shadow-xl"
          />
        </div>
      )}

      {hoveredObj && !showFallback && (
        <div
          className="pointer-events-none absolute z-30 rounded-lg border border-[var(--border)] bg-[#0D1424]/95 px-2.5 py-1.5 text-xs shadow-lg"
          style={{ left: Math.min(hoveredObj.x + 14, 760), top: Math.max(hoveredObj.y - 36, 12) }}
        >
          <div className="font-semibold text-slate-100">{hoveredObj.name}</div>
          <div className="font-mono text-[10px] text-cyan-300">
            NORAD #{hoveredObj.noradCatId} · {hoveredObj.classification}
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-700/80 bg-[#0D1424]/85 px-2.5 py-1 text-[11px] font-mono text-slate-200">
          <Globe2 className="h-3.5 w-3.5 text-cyan-400" />
          Natural Earth II (Token-Free) · Markers Not Physically Scaled
        </span>
      </div>
    </div>
  );
}
