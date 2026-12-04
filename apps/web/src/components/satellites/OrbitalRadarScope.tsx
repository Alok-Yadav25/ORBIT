"use client";

import React, { useMemo } from "react";
import type { CompactOMMElement } from "@orbit/contracts";

const MU_EARTH_KM3_S2 = 398600.4418;
const EARTH_RADIUS_KM = 6378.137;

const CLASSIFICATION_LABELS: Record<string, string> = {
  SPACE_STATION: "Crew Station",
  ACTIVE_PAYLOAD: "Active Satellite",
  INACTIVE_PAYLOAD: "Retired Payload",
  ROCKET_BODY: "Upper Stage",
  DEBRIS: "Tracked Debris",
  UNKNOWN: "Unclassified",
};

export interface OrbitalDisplaySummary {
  meanAltKm: number;
  speedKmS: number;
  periodMin: number;
  orbitType: string;
  purposeLabel: string;
  epochAgeDays: number | null;
}

/** Derive clean display telemetry from compact OMM elements using two-body vis-viva physics. */
export function computeOrbitalDisplaySummary(
  obj: CompactOMMElement,
  liveTelemetry?: { altitudeKm: number; speedKmS: number } | null,
): OrbitalDisplaySummary {
  const catalogMeanAlt = Math.max(120, 0.5 * (obj.perigeeKm + obj.apogeeKm));
  const meanAltKm = liveTelemetry ? liveTelemetry.altitudeKm : catalogMeanAlt;
  const speedKmS = liveTelemetry
    ? liveTelemetry.speedKmS
    : Math.sqrt(MU_EARTH_KM3_S2 / (EARTH_RADIUS_KM + meanAltKm));

  let orbitType: string = obj.regime;
  if (obj.regime === "LEO" && obj.inclinationDeg >= 95 && obj.inclinationDeg <= 102 && obj.eccentricity < 0.05) {
    orbitType = "SSO";
  } else if (obj.regime === "GEOSTATIONARY_LIKE") {
    orbitType = "GEO";
  }

  const epochMs = Date.parse(obj.epoch);
  const epochAgeDays = Number.isFinite(epochMs)
    ? Math.max(0, (Date.now() - epochMs) / (1000 * 60 * 60 * 24))
    : null;

  return {
    meanAltKm,
    speedKmS,
    periodMin: obj.periodMin,
    orbitType,
    purposeLabel: CLASSIFICATION_LABELS[obj.classification] || "Tracked Object",
    epochAgeDays,
  };
}

interface OrbitalRadarScopeProps {
  objectName: string;
  altitudeKm: number;
  inclinationDeg: number;
  eccentricity: number;
  latitudeDeg?: number | null;
  longitudeDeg?: number | null;
  className?: string;
}

/** Circular polar/orbital sweep radar scope styled for dark command HUD cards. */
export function OrbitalRadarScope({
  objectName,
  altitudeKm,
  inclinationDeg,
  eccentricity,
  latitudeDeg,
  longitudeDeg,
  className = "",
}: OrbitalRadarScopeProps) {
  const { markerX, markerY, rx, ry, tiltDeg } = useMemo(() => {
    const clampedNormAlt = Math.min(1, Math.max(0.18, Math.log10(Math.max(150, altitudeKm) / 100) / Math.log10(420)));
    const radius = 16 + clampedNormAlt * 46;
    const phaseDeg =
      typeof longitudeDeg === "number" && Number.isFinite(longitudeDeg)
        ? longitudeDeg
        : (inclinationDeg * 2.3 + altitudeKm * 0.17) % 360;
    const phaseRad = (phaseDeg * Math.PI) / 180;
    const minorFactor = Math.max(0.45, 1 - eccentricity * 0.85);
    return {
      markerX: 80 + radius * Math.cos(phaseRad),
      markerY: 80 + radius * minorFactor * Math.sin(phaseRad),
      rx: radius,
      ry: radius * minorFactor,
      tiltDeg: inclinationDeg - 90,
    };
  }, [altitudeKm, eccentricity, inclinationDeg, longitudeDeg]);

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-[#38BDF8]/22 p-3.5 ${className}`}
      style={{
        background:
          "radial-gradient(circle at 50% 42%, rgba(56, 189, 248, 0.18) 0%, rgba(15, 29, 60, 0.72) 48%, rgba(4, 8, 19, 0.96) 100%)",
      }}
    >
      {/* Subtle perspective coordinate mesh */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(148, 197, 255, 0.2) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 197, 255, 0.2) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
      />

      <div className="relative flex items-center justify-between text-[10px] font-mono text-sky-200/80 mb-1">
        <span className="uppercase tracking-[0.18em]">Orbital Radar</span>
        <span className="truncate max-w-[110px] text-sky-100/90" title={objectName}>
          {typeof latitudeDeg === "number" ? `${latitudeDeg.toFixed(1)}°N` : `${inclinationDeg.toFixed(1)}° INC`}
        </span>
      </div>

      <div className="relative mx-auto flex h-36 w-36 items-center justify-center">
        {/* Soft rotating sweep beam */}
        <div
          className="pointer-events-none absolute inset-3 rounded-full animate-[spin_9s_linear_infinite]"
          style={{
            background:
              "conic-gradient(from 0deg, rgba(103, 232, 249, 0.34) 0deg, rgba(129, 140, 248, 0.10) 44deg, transparent 82deg, transparent 360deg)",
          }}
        />

        <svg viewBox="0 0 160 160" className="relative h-full w-full" role="img" aria-label={`Orbital radar scope for ${objectName}`}>
          <circle cx="80" cy="80" r="66" fill="rgba(4, 9, 21, 0.74)" stroke="rgba(125, 211, 252, 0.3)" strokeWidth="1" />
          <circle cx="80" cy="80" r="46" fill="none" stroke="rgba(125, 211, 252, 0.2)" strokeWidth="0.9" strokeDasharray="3 3" />
          <circle cx="80" cy="80" r="26" fill="none" stroke="rgba(125, 211, 252, 0.22)" strokeWidth="0.9" />
          <circle cx="80" cy="80" r="9" fill="rgba(56, 189, 248, 0.24)" stroke="rgba(186, 230, 253, 0.45)" strokeWidth="0.8" />

          {/* Crosshair grid */}
          <line x1="14" y1="80" x2="146" y2="80" stroke="rgba(125, 211, 252, 0.14)" strokeWidth="0.8" />
          <line x1="80" y1="14" x2="80" y2="146" stroke="rgba(125, 211, 252, 0.14)" strokeWidth="0.8" />

          {/* Tilted object orbit ellipse */}
          <ellipse
            cx="80"
            cy="80"
            rx={rx}
            ry={ry}
            transform={`rotate(${tiltDeg.toFixed(1)} 80 80)`}
            fill="none"
            stroke="#38BDF8"
            strokeOpacity="0.65"
            strokeWidth="1.25"
          />

          {/* Tracked object blip */}
          <circle cx={markerX} cy={markerY} r="7.5" fill="rgba(56, 189, 248, 0.24)" />
          <circle cx={markerX} cy={markerY} r="3.2" fill="#F8FAFC" stroke="#38BDF8" strokeWidth="1.25" />
        </svg>
      </div>
    </div>
  );
}
