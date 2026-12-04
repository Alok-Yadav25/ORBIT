"use client";

import React from "react";
import type { CompactOMMElement } from "@orbit/contracts";
import { computeOrbitalDisplaySummary } from "./OrbitalRadarScope";

export type InsightVariant = "comsat" | "observatory" | "craft";

export interface CatalogInsightCardData {
  id: string;
  sectionLabel: string;
  badgeText: string;
  severity: "warning" | "info";
  object: CompactOMMElement;
  summaryText: string;
  artwork: InsightVariant;
  actionHref: string;
}

/** Build grounded insight cards strictly from real loaded catalog OMM items. */
export function buildRealCatalogInsights(items: CompactOMMElement[]): CatalogInsightCardData[] {
  if (!items || items.length === 0) return [];

  const stationOrPrimary =
    items.find((o) => o.noradCatId === 25544) ||
    items.find((o) => o.classification === "SPACE_STATION") ||
    items[0];

  const crowdedLeoObj =
    items.find(
      (o) =>
        o.noradCatId !== stationOrPrimary.noradCatId &&
        (o.objectName.includes("STARLINK") || o.classification === "DEBRIS") &&
        o.perigeeKm >= 300 &&
        o.perigeeKm <= 850,
    ) ||
    items.find((o) => o.noradCatId !== stationOrPrimary.noradCatId && o.regime === "LEO") ||
    stationOrPrimary;

  const agingOrLowObj =
    items
      .filter((o) => o.noradCatId !== stationOrPrimary.noradCatId && o.noradCatId !== crowdedLeoObj.noradCatId)
      .sort((a, b) => Date.parse(a.epoch) - Date.parse(b.epoch))[0] ||
    items[Math.min(2, items.length - 1)];

  const crowdedSummary = computeOrbitalDisplaySummary(crowdedLeoObj);
  const agingSummary = computeOrbitalDisplaySummary(agingOrLowObj);
  const primarySummary = computeOrbitalDisplaySummary(stationOrPrimary);

  return [
    {
      id: "risk-watch",
      sectionLabel: "Conjunction Watch",
      badgeText: crowdedSummary.purposeLabel,
      severity: "warning",
      object: crowdedLeoObj,
      summaryText: `${crowdedLeoObj.regime} shell (${Math.round(crowdedLeoObj.perigeeKm)}–${Math.round(
        crowdedLeoObj.apogeeKm,
      )} km) at ${crowdedLeoObj.inclinationDeg.toFixed(1)}° inc.`,
      artwork: "comsat",
      actionHref: `/conjunctions?primary=${crowdedLeoObj.noradCatId}`,
    },
    {
      id: "epoch-watch",
      sectionLabel: "Epoch & Decay Watch",
      badgeText: agingSummary.purposeLabel,
      severity: "warning",
      object: agingOrLowObj,
      summaryText:
        agingSummary.epochAgeDays !== null
          ? `Element epoch ${agingSummary.epochAgeDays.toFixed(1)}d ago · Perigee ${Math.round(
              agingOrLowObj.perigeeKm,
            )} km`
          : `Perigee ${Math.round(agingOrLowObj.perigeeKm)} km · Period ${agingSummary.periodMin.toFixed(0)} min`,
      artwork: "observatory",
      actionHref: `/objects/${agingOrLowObj.noradCatId}`,
    },
    {
      id: "recommendation",
      sectionLabel: "Recommended Screening",
      badgeText: primarySummary.purposeLabel,
      severity: "info",
      object: stationOrPrimary,
      summaryText: `Inspect ${stationOrPrimary.objectName} (${primarySummary.meanAltKm.toFixed(
        0,
      )} km · ${primarySummary.speedKmS.toFixed(2)} km/s)`,
      artwork: "craft",
      actionHref: `/explore?norad=${stationOrPrimary.noradCatId}`,
    },
  ];
}

/** Crisp dark-space vector spacecraft visual for floating command cards. */
export function SatelliteCardArtwork({ variant }: { variant: InsightVariant }) {
  return (
    <div
      className="relative h-22 w-full overflow-hidden rounded-xl border border-white/[0.08]"
      style={{
        background:
          variant === "comsat"
            ? "radial-gradient(circle at 65% 25%, rgba(56, 189, 248, 0.24), rgba(6, 12, 26, 0.96) 72%)"
            : variant === "observatory"
              ? "radial-gradient(circle at 35% 30%, rgba(129, 140, 248, 0.24), rgba(6, 11, 24, 0.96) 72%)"
              : "radial-gradient(circle at 50% 25%, rgba(103, 232, 249, 0.2), rgba(6, 12, 25, 0.96) 72%)",
      }}
    >
      <svg viewBox="0 0 240 100" className="h-full w-full" aria-hidden="true">
        {/* Background star flecks */}
        <circle cx="28" cy="20" r="1" fill="#E2E8F0" fillOpacity="0.65" />
        <circle cx="72" cy="14" r="1.2" fill="#BAE6FD" fillOpacity="0.55" />
        <circle cx="194" cy="24" r="1" fill="#FDE68A" fillOpacity="0.6" />
        <circle cx="212" cy="72" r="1.1" fill="#E2E8F0" fillOpacity="0.5" />
        <circle cx="44" cy="80" r="1" fill="#93C5FD" fillOpacity="0.45" />

        {variant === "comsat" && (
          <g transform="translate(120,50) rotate(-18)">
            <rect x="-66" y="-12" width="46" height="24" rx="2" fill="#1E3A8A" stroke="#60A5FA" strokeWidth="1" />
            <line x1="-54" y1="-12" x2="-54" y2="12" stroke="#93C5FD" strokeOpacity="0.45" strokeWidth="0.8" />
            <line x1="-42" y1="-12" x2="-42" y2="12" stroke="#93C5FD" strokeOpacity="0.45" strokeWidth="0.8" />
            <line x1="-30" y1="-12" x2="-30" y2="12" stroke="#93C5FD" strokeOpacity="0.45" strokeWidth="0.8" />
            <rect x="20" y="-12" width="46" height="24" rx="2" fill="#1E3A8A" stroke="#60A5FA" strokeWidth="1" />
            <line x1="32" y1="-12" x2="32" y2="12" stroke="#93C5FD" strokeOpacity="0.45" strokeWidth="0.8" />
            <line x1="44" y1="-12" x2="44" y2="12" stroke="#93C5FD" strokeOpacity="0.45" strokeWidth="0.8" />
            <line x1="56" y1="-12" x2="56" y2="12" stroke="#93C5FD" strokeOpacity="0.45" strokeWidth="0.8" />
            <rect x="-20" y="-15" width="40" height="30" rx="5" fill="#CBD5E1" stroke="#F8FAFC" strokeWidth="1" />
            <ellipse cx="0" cy="-15" rx="11" ry="4" fill="#94A3B8" stroke="#E2E8F0" strokeWidth="0.8" />
            <circle cx="0" cy="4" r="5" fill="#38BDF8" fillOpacity="0.7" />
          </g>
        )}

        {variant === "observatory" && (
          <g transform="translate(120,52)">
            <rect x="-62" y="-7" width="42" height="14" rx="2" fill="#1E40AF" stroke="#7DD3FC" strokeWidth="0.9" />
            <rect x="20" y="-7" width="42" height="14" rx="2" fill="#1E40AF" stroke="#7DD3FC" strokeWidth="0.9" />
            <path d="M -14 20 L -14 -14 C -14 -24 14 -24 14 -14 L 14 20 Z" fill="#94A3B8" stroke="#E2E8F0" strokeWidth="1" />
            <ellipse cx="0" cy="-14" rx="14" ry="5" fill="#1E293B" stroke="#BAE6FD" strokeWidth="1" />
            <rect x="-18" y="14" width="36" height="9" rx="3" fill="#FDE047" fillOpacity="0.8" />
          </g>
        )}

        {variant === "craft" && (
          <g transform="translate(120,50) rotate(12)">
            <rect x="-64" y="-10" width="42" height="20" rx="2" fill="#0F3568" stroke="#67E8F9" strokeWidth="0.9" />
            <rect x="22" y="-10" width="42" height="20" rx="2" fill="#0F3568" stroke="#67E8F9" strokeWidth="0.9" />
            <circle cx="0" cy="0" r="18" fill="#64748B" stroke="#E2E8F0" strokeWidth="1.2" />
            <circle cx="-4" cy="-4" r="7" fill="#CBD5E1" fillOpacity="0.4" />
            <path d="M -8 18 L 8 18 L 12 28 L -12 28 Z" fill="#334155" stroke="#94A3B8" strokeWidth="0.9" />
          </g>
        )}
      </svg>
    </div>
  );
}
