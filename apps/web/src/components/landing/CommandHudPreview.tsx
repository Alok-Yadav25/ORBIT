"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, AlertTriangle, Info, Plus, Sparkles, HelpCircle, LayoutGrid, X } from "lucide-react";
import type { CompactOMMElement } from "@orbit/contracts";
import { apiFetch } from "@/lib/api";
import { OrbitalRadarScope, computeOrbitalDisplaySummary } from "@/components/satellites/OrbitalRadarScope";
import { SatelliteCardArtwork, buildRealCatalogInsights } from "@/components/satellites/SatelliteCardArtwork";
import { ScrollableSatelliteFleet } from "@/components/satellites/ScrollableSatelliteFleet";
import { SpotlightCard } from "@/components/ui/KineticPrimitives";

interface OverviewSnapshotProp {
  totals?: {
    total_objects: number;
    active_payloads: number;
    inactive_payloads: number;
    space_stations: number;
    debris: number;
    rocket_bodies: number;
    total_payloads: number;
  };
  classification_distribution?: Array<{ classification: string; count: number }>;
}

export function CommandHudPreview({ overview }: { overview?: OverviewSnapshotProp }) {
  const router = useRouter();
  const [selectedNoradId, setSelectedNoradId] = useState<number | null>(null);
  const [promptText, setPromptText] = useState("");

  const catalogSampleQuery = useQuery({
    queryKey: ["landing-hud-catalog-featured"],
    queryFn: async () => {
      const [issRes, stationsRes, starlinkRes, gpsRes, cosmosRes, baseRes] = await Promise.allSettled([
        apiFetch<{ items: CompactOMMElement[] }>("/api/v1/catalog?q=25544&limit=5"),
        apiFetch<{ items: CompactOMMElement[] }>("/api/v1/catalog?group=stations&limit=25"),
        apiFetch<{ items: CompactOMMElement[] }>("/api/v1/catalog?q=STARLINK&limit=20"),
        apiFetch<{ items: CompactOMMElement[] }>("/api/v1/catalog?q=GPS&limit=15"),
        apiFetch<{ items: CompactOMMElement[] }>("/api/v1/catalog?q=COSMOS&limit=20"),
        apiFetch<{ items: CompactOMMElement[]; total: number }>("/api/v1/catalog?limit=80"),
      ]);

      const merged: CompactOMMElement[] = [];
      const seen = new Set<number>();
      const pushUnique = (item?: CompactOMMElement | null) => {
        if (item && Number.isFinite(item.inclinationDeg) && !seen.has(item.noradCatId)) {
          seen.add(item.noradCatId);
          merged.push(item);
        }
      };

      for (const res of [issRes, stationsRes, starlinkRes, gpsRes, cosmosRes, baseRes]) {
        if (res.status === "fulfilled") res.value.items.forEach(pushUnique);
      }

      return { items: merged };
    },
  });

  const groupsQuery = useQuery({
    queryKey: ["landing-hud-groups"],
    queryFn: () =>
      apiFetch<{ snapshot_groups: Array<{ group: string; count: number }> }>("/api/v1/catalog/groups"),
  });

  const items = useMemo(() => catalogSampleQuery.data?.items || [], [catalogSampleQuery.data]);
  const insights = useMemo(() => buildRealCatalogInsights(items), [items]);

  const activeObj = useMemo(() => {
    if (items.length === 0) return null;
    if (selectedNoradId) {
      const found = items.find((o) => o.noradCatId === selectedNoradId);
      if (found) return found;
    }
    return items.find((o) => o.noradCatId === 25544) || items.find((o) => o.classification === "SPACE_STATION") || items[0];
  }, [items, selectedNoradId]);

  const activeSummary = useMemo(
    () => (activeObj ? computeOrbitalDisplaySummary(activeObj) : null),
    [activeObj],
  );

  const categoryRows = useMemo(() => {
    const breakdown = overview?.classification_distribution || [];
    const byKey = new Map(breakdown.map((b) => [b.classification, b.count]));
    const rows = [
      { label: "Active Payloads", count: byKey.get("ACTIVE_PAYLOAD") ?? overview?.totals?.active_payloads ?? 0 },
      { label: "Cataloged Debris", count: byKey.get("DEBRIS") ?? overview?.totals?.debris ?? 0 },
      { label: "Rocket Bodies", count: byKey.get("ROCKET_BODY") ?? overview?.totals?.rocket_bodies ?? 0 },
      { label: "Inactive Payloads", count: byKey.get("INACTIVE_PAYLOAD") ?? overview?.totals?.inactive_payloads ?? 0 },
      { label: "Space Stations", count: byKey.get("SPACE_STATION") ?? overview?.totals?.space_stations ?? 0 },
    ];
    const maxCount = Math.max(1, ...rows.map((r) => r.count));
    return rows.map((r) => ({
      ...r,
      pct: r.count > 0 ? Math.max(8, Math.round((r.count / maxCount) * 100)) : 4,
    }));
  }, [overview]);

  const groups = useMemo(
    () => (groupsQuery.data?.snapshot_groups || []).slice(0, 6),
    [groupsQuery.data],
  );

  const handleAskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = promptText.trim();
    const target = activeObj ? `?norad=${activeObj.noradCatId}${clean ? `&q=${encodeURIComponent(clean)}` : ""}` : clean ? `?q=${encodeURIComponent(clean)}` : "";
    router.push(`/assistant${target}`);
  };

  return (
    <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-10 pb-20 space-y-5">
      <div className="text-center max-w-2xl mx-auto space-y-3 drop-shadow-[0_4px_24px_rgba(2,6,18,0.98)]">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#38BDF8]/30 bg-[#030816]/85 px-4 py-1 font-mono text-[10px] uppercase tracking-[0.22em] text-[#7DD3FC] backdrop-blur-md">
          <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8] animate-pulse" aria-hidden="true" />
          Live Orbital Command View
        </div>
        <h2
          className="font-display orbit-heading-pearl text-3xl sm:text-4xl lg:text-[2.75rem] font-bold leading-tight rounded-2xl px-4 py-1"
          style={{
            background: "radial-gradient(ellipse 75% 75% at 50% 50%, rgba(2, 5, 13, 0.56), transparent 100%)",
          }}
        >
          Every spacecraft and shell in one view
        </h2>
      </div>

      {/* Horizontal Scrollable Quick-Select Satellite Bar */}
      {items.length > 0 && (
        <div className="orbit-scrollbar flex items-center gap-2 overflow-x-auto pb-2 pt-1">
          {items.slice(0, 28).map((sat) => {
            const isActive = activeObj?.noradCatId === sat.noradCatId;
            return (
              <button
                key={sat.noradCatId}
                type="button"
                onClick={() => setSelectedNoradId(sat.noradCatId)}
                className={`shrink-0 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[11px] font-medium transition-all ${
                  isActive
                    ? "border border-[#38BDF8]/65 bg-[#091834]/95 text-white shadow-[0_0_20px_rgba(56,189,248,0.2)]"
                    : "border border-white/[0.1] bg-[#040916]/78 text-[#B6C4DE] hover:border-[#38BDF8]/40 hover:text-white"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    sat.classification === "DEBRIS"
                      ? "bg-[#FACC15]"
                      : sat.classification === "SPACE_STATION"
                        ? "bg-[#38BDF8]"
                        : "bg-[#818CF8]"
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate max-w-[140px]">{sat.objectName}</span>
                <span className="font-mono text-[10px] text-[#7DD3FC]">#{sat.noradCatId}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* 12-Column Flanking Command Grid with Center Open Window over Earth & Universe */}
      <div className="grid lg:grid-cols-12 gap-4 items-stretch">
        {/* Left Column: AI Insights + Scrollable Satellite Selector */}
        <SpotlightCard className="lg:col-span-3 rounded-2xl p-3.5 space-y-3.5 bg-[#040916]/78">
          <div className="text-center font-display text-sm font-semibold text-[var(--text-primary)] pt-0.5 tracking-tight">
            AI Insights &amp; Fleet
          </div>

          {insights.length > 0 ? (
            <div className="space-y-3">
              {insights.slice(0, 2).map((card) => {
                const isSelected = activeObj?.noradCatId === card.object.noradCatId;
                return (
                  <div key={card.id} className="space-y-1">
                    <div className="text-center text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                      {card.sectionLabel}
                    </div>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedNoradId(card.object.noradCatId)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") setSelectedNoradId(card.object.noradCatId);
                      }}
                      className={`group relative rounded-xl border p-2 space-y-1.5 cursor-pointer transition-all duration-200 ${
                        isSelected
                          ? "border-[#38BDF8]/55 bg-[#09142A]/90 shadow-[0_0_24px_rgba(56,189,248,0.14)]"
                          : "border-white/[0.08] bg-[#060D1E]/75 hover:border-[#38BDF8]/40"
                      }`}
                    >
                      <div className="relative">
                        <SatelliteCardArtwork variant={card.artwork} />
                        <Link
                          href={card.actionHref}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Open details for ${card.object.objectName}`}
                          className="absolute top-1.5 right-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-[#040914]/75 text-white/80 hover:border-[#38BDF8] hover:text-[#7DD3FC] transition-colors"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>

                      <div className="space-y-0.5 px-0.5">
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[var(--text-secondary)]">
                          <span>{card.badgeText}</span>
                          <span>#{card.object.noradCatId}</span>
                        </div>
                        <div className="font-display text-xs font-semibold text-[var(--text-primary)] truncate">
                          {card.object.objectName}
                        </div>
                        <div className="flex items-start gap-1.5 text-[10px] leading-snug text-[#B6C4DE]">
                          {card.severity === "warning" ? (
                            <AlertTriangle className="h-3 w-3 shrink-0 text-[#F5C451] mt-0.5" />
                          ) : (
                            <Info className="h-3 w-3 shrink-0 text-[#38BDF8] mt-0.5" />
                          )}
                          <span>{card.summaryText}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              <div className="pt-1 border-t border-white/[0.08]">
                <ScrollableSatelliteFleet
                  items={items}
                  selectedNoradId={activeObj?.noradCatId ?? null}
                  onSelect={(obj) => setSelectedNoradId(obj.noradCatId)}
                  maxHeightClassName="h-44"
                  title="Browse Fleet"
                />
              </div>
            </div>
          ) : (
            <div className="h-72 flex items-center justify-center text-xs font-mono text-[var(--text-secondary)] text-center px-3">
              {catalogSampleQuery.isLoading ? "Loading live orbital insights..." : "Connect backend API for live satellite cards"}
            </div>
          )}
        </SpotlightCard>

        {/* Center Celestial Stage — Open Frame Over Spinning Earth & Universe */}
        <div className="lg:col-span-6 relative min-h-[340px] lg:min-h-[520px] flex flex-col justify-end items-center pb-3 pt-40">
          <div className="w-full max-w-md space-y-3 px-2">
            <div className="flex justify-center">
              <div className="orbit-beam-wrap shadow-[0_14px_34px_-10px_rgba(56,189,248,0.42)]">
                <Link
                  href={activeObj ? `/explore?norad=${activeObj.noradCatId}` : "/explore"}
                  className="orbit-beam-inner inline-flex items-center gap-2 px-7 py-2.5 text-sm font-medium text-white hover:text-[#7DD3FC] transition-colors"
                >
                  <span>Explore</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            <form
              onSubmit={handleAskSubmit}
              className="flex items-center gap-2 rounded-full border border-white/[0.14] bg-[#040917]/82 backdrop-blur-2xl px-4 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_20px_40px_-15px_rgba(0,0,0,0.85)] focus-within:border-[#38BDF8]/50 transition-colors"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-[#7DD3FC]" />
              <input
                type="text"
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder="Tell me what you want to know about satellites..."
                aria-label="Ask ORBIT AI assistant"
                className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder:text-[#8C9AB4] focus:outline-none"
              />
              <Link
                href="/help"
                aria-label="Open help guide"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.04] text-[#B6C4DE] hover:text-white transition-colors"
              >
                <HelpCircle className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/catalog"
                aria-label="Open full object catalog"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.04] text-[#B6C4DE] hover:text-[#7DD3FC] transition-colors"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </Link>
            </form>
          </div>
        </div>

        {/* Right Column: Live Object Telemetry + Circular Radar Scope */}
        <div className="lg:col-span-3 flex flex-col gap-4">
          <SpotlightCard className="rounded-2xl p-4 space-y-4 bg-[#040916]/82 flex-1">
            {activeObj && activeSummary ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-[#7DD3FC]">
                      NORAD #{activeObj.noradCatId}
                    </div>
                    <h3 className="font-display text-lg font-bold text-[var(--text-primary)] truncate" title={activeObj.objectName}>
                      {activeObj.objectName}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedNoradId(null)}
                    aria-label="Reset preview target to ISS"
                    title="Reset to default object"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.04] text-[var(--text-secondary)] hover:text-white transition-colors"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-4">
                  <div>
                    <div className="text-[11px] text-[var(--text-secondary)] leading-tight">
                      Current altitude
                    </div>
                    <div className="font-display text-xl font-bold tracking-tight text-[var(--text-primary)] mt-1 tabular-nums">
                      {Math.round(activeSummary.meanAltKm).toLocaleString()} KM
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-secondary)] leading-tight">
                      Orbital velocity
                    </div>
                    <div className="font-display text-xl font-bold tracking-tight text-[var(--text-primary)] mt-1 tabular-nums">
                      {activeSummary.speedKmS.toFixed(1)} KM/S
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-secondary)] leading-tight">
                      Orbital period
                    </div>
                    <div className="font-display text-xl font-bold tracking-tight text-[var(--text-primary)] mt-1 tabular-nums">
                      {Math.round(activeSummary.periodMin)} min
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-secondary)] leading-tight">
                      Type of orbit
                    </div>
                    <div className="font-display text-xl font-bold tracking-tight text-[var(--text-primary)] mt-1">
                      {activeSummary.orbitType}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                  <div>
                    <div className="text-[10px] text-[var(--text-secondary)]">Inclination</div>
                    <div className="font-mono font-medium text-[var(--text-primary)] tabular-nums">
                      {activeObj.inclinationDeg.toFixed(2)}°
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-secondary)]">Eccentricity</div>
                    <div className="font-mono font-medium text-[var(--text-primary)] tabular-nums">
                      {activeObj.eccentricity.toFixed(5)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-secondary)]">Perigee / Apogee</div>
                    <div className="font-mono font-medium text-[var(--text-primary)] tabular-nums">
                      {Math.round(activeObj.perigeeKm)}–{Math.round(activeObj.apogeeKm)} km
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-secondary)]">Element Age</div>
                    <div className="font-mono font-medium text-[var(--text-primary)] tabular-nums">
                      {activeSummary.epochAgeDays !== null ? `${activeSummary.epochAgeDays.toFixed(1)} days` : "GP"}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href={`/ground-tracks?norad=${activeObj.noradCatId}`}
                    className="rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-center text-[11px] font-medium text-[#B6C4DE] hover:border-[#38BDF8]/50 hover:text-white transition-colors"
                  >
                    Pass Forecast
                  </Link>
                  <Link
                    href={`/conjunctions?primary=${activeObj.noradCatId}`}
                    className="rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-center text-[11px] font-medium text-[#B6C4DE] hover:border-[#818CF8]/55 hover:text-[#A5B4FC] transition-colors"
                  >
                    Risk Screen
                  </Link>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                  <div>
                    <div className="text-[10px] text-[var(--text-secondary)]">Category</div>
                    <div className="font-display text-sm font-semibold text-[var(--text-primary)]">
                      {activeSummary.purposeLabel}
                    </div>
                  </div>
                  <Link
                    href={`/objects/${activeObj.noradCatId}`}
                    aria-label={`Inspect ${activeObj.objectName} full profile`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.05] text-white hover:border-[#38BDF8] hover:text-[#7DD3FC] transition-colors"
                  >
                    <Plus className="h-4 w-4" />
                  </Link>
                </div>
              </>
            ) : (
              <div className="h-48 flex items-center justify-center text-xs font-mono text-[var(--text-secondary)]">
                Awaiting live satellite state...
              </div>
            )}
          </SpotlightCard>

          <OrbitalRadarScope
            objectName={activeObj?.objectName || "ORBIT Target"}
            altitudeKm={activeSummary?.meanAltKm ?? 418}
            inclinationDeg={activeObj?.inclinationDeg ?? 51.6}
            eccentricity={activeObj?.eccentricity ?? 0.0005}
          />
        </div>
      </div>

      {/* Bottom 2-Card Real Data Row (Snapshot Groups & Classification Distribution) */}
      <div className="grid lg:grid-cols-12 gap-4">
        <SpotlightCard className="lg:col-span-6 rounded-2xl p-4 sm:p-5 space-y-4 bg-[#040916]/82">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
              Active CelesTrak Catalog Groups
            </h3>
            <Link
              href="/catalog"
              aria-label="Open full object catalog"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.04] text-[var(--text-secondary)] hover:text-[#7DD3FC] transition-colors"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {groups.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {groups.map((g) => (
                <Link
                  key={g.group}
                  href={`/catalog?group=${encodeURIComponent(g.group)}`}
                  className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 hover:border-[#38BDF8]/45 transition-colors space-y-1.5"
                >
                  <div className="font-mono text-lg font-bold text-[var(--text-primary)] tabular-nums">
                    {g.count.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-[#8C9AB4] truncate">{g.group}</div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] text-[#B6C4DE]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8]" aria-hidden="true" />
                    GP Element Set
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="py-6 text-xs font-mono text-[var(--text-secondary)]">
              Catalog group counts load when backend API is online.
            </div>
          )}
        </SpotlightCard>

        <SpotlightCard className="lg:col-span-6 rounded-2xl p-4 sm:p-5 space-y-3.5 bg-[#040916]/82">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
              Objects by Classification
            </h3>
            <Link
              href="/analytics"
              aria-label="Open population analytics"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.04] text-[var(--text-secondary)] hover:text-[#7DD3FC] transition-colors"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="space-y-2.5">
            {categoryRows.map((row) => (
              <div key={row.label} className="flex items-center gap-3 text-xs">
                <span className="w-32 shrink-0 text-[#B6C4DE] truncate">{row.label}</span>
                <div className="flex-1 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#38BDF8] to-[#818CF8] transition-all duration-700"
                    style={{ width: `${row.pct}%` }}
                  />
                </div>
                <span className="w-16 shrink-0 text-right font-mono text-[var(--text-primary)] tabular-nums">
                  {row.count > 0 ? row.count.toLocaleString() : "—"}
                </span>
              </div>
            ))}
          </div>
        </SpotlightCard>
      </div>
    </section>
  );
}
