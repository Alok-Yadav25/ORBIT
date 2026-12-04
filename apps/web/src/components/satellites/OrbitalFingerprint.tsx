"use client";

import React, { useMemo } from "react";
import * as d3 from "d3";

interface FingerprintProps {
  objectName: string;
  inclinationDeg: number;
  eccentricity: number;
  meanAltitudeKm: number;
  periodMin: number;
  meanMotion: number;
}

export function OrbitalFingerprint({
  objectName,
  inclinationDeg,
  eccentricity,
  meanAltitudeKm,
  periodMin,
  meanMotion,
}: FingerprintProps) {
  const geometry = useMemo(() => {
    const cx = 120;
    const cy = 120;
    const maxR = 88;
    const axes = [
      { label: "INC", value: Math.min(1, inclinationDeg / 180), display: `${inclinationDeg.toFixed(1)}°` },
      { label: "ECC", value: Math.min(1, Math.log10(1 + eccentricity * 99) / 2), display: eccentricity.toFixed(4) },
      { label: "ALT", value: Math.min(1, Math.log10(Math.max(100, meanAltitudeKm) / 100) / Math.log10(400)), display: `${Math.round(meanAltitudeKm)} km` },
      { label: "PER", value: Math.min(1, Math.log10(Math.max(85, periodMin) / 85) / Math.log10(20)), display: `${periodMin.toFixed(0)} m` },
      { label: "REV/D", value: Math.min(1, meanMotion / 16.5), display: `${meanMotion.toFixed(2)}/d` },
    ];

    const angleSlice = (Math.PI * 2) / axes.length;
    const pts = axes.map((a, idx) => {
      const ang = idx * angleSlice - Math.PI / 2;
      const r = 18 + a.value * (maxR - 18);
      return {
        ...a,
        x: cx + r * Math.cos(ang),
        y: cy + r * Math.sin(ang),
        lx: cx + (maxR + 18) * Math.cos(ang),
        ly: cy + (maxR + 18) * Math.sin(ang),
        ax: cx + maxR * Math.cos(ang),
        ay: cy + maxR * Math.sin(ang),
      };
    });

    const lineGen = d3
      .lineRadial<{ r: number; angle: number }>()
      .radius((d) => d.r)
      .angle((d) => d.angle)
      .curve(d3.curveCardinalClosed.tension(0.55));

    const pathD =
      lineGen(
        axes.map((a, idx) => ({
          r: 18 + a.value * (maxR - 18),
          angle: idx * angleSlice,
        })),
      ) || "";

    return { cx, cy, maxR, pts, pathD };
  }, [inclinationDeg, eccentricity, meanAltitudeKm, periodMin, meanMotion]);

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-semibold text-[var(--text-primary)]">Orbital Fingerprint</span>
        <span className="text-[10px] font-mono text-[var(--text-secondary)]">Geometric Signature</span>
      </div>
      <div className="flex justify-center">
        <svg viewBox="0 0 240 240" className="w-52 h-52" role="img" aria-label={`Orbital fingerprint for ${objectName}`}>
          {[0.33, 0.66, 1.0].map((frac) => (
            <circle
              key={frac}
              cx={geometry.cx}
              cy={geometry.cy}
              r={18 + frac * (geometry.maxR - 18)}
              fill="none"
              stroke="var(--border)"
              strokeDasharray="2 3"
              strokeWidth="0.9"
            />
          ))}
          {geometry.pts.map((p) => (
            <g key={p.label}>
              <line
                x1={geometry.cx}
                y1={geometry.cy}
                x2={p.ax}
                y2={p.ay}
                stroke="var(--border)"
                strokeWidth="0.8"
              />
              <text
                x={p.lx}
                y={p.ly - 2}
                textAnchor="middle"
                fill="var(--text-secondary)"
                fontSize="8.5"
                fontFamily="monospace"
              >
                {p.label}
              </text>
              <text
                x={p.lx}
                y={p.ly + 8}
                textAnchor="middle"
                fill="var(--text-primary)"
                fontSize="8"
                fontFamily="monospace"
              >
                {p.display}
              </text>
            </g>
          ))}
          <g transform={`translate(${geometry.cx}, ${geometry.cy})`}>
            <path
              d={geometry.pathD}
              fill="rgba(34, 211, 238, 0.16)"
              stroke="#22D3EE"
              strokeWidth="1.8"
            />
          </g>
          {geometry.pts.map((p) => (
            <circle key={`${p.label}-dot`} cx={p.x} cy={p.y} r="3" fill="#397BFF" stroke="#22D3EE" strokeWidth="1" />
          ))}
        </svg>
      </div>
      <p className="text-[10px] text-[var(--text-secondary)] text-center">
        Illustrative geometric summary of orbital parameters — not an operational classification certificate.
      </p>
    </div>
  );
}
