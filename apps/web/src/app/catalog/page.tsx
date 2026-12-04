"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Search, Bookmark, GitCompare, ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { apiFetch, fetchCatalogWithOfflineFallback } from "@/lib/api";
import { useOrbitStore } from "@/stores/orbitStore";
import { useShallow } from "zustand/react/shallow";

function CatalogContent() {
  const searchParams = useSearchParams();
  const initialQ = searchParams.get("q") || "";
  const initialGroup = searchParams.get("group") || "";
  const [q, setQ] = useState(initialQ);
  const [group, setGroup] = useState(initialGroup);
  const [classification, setClassification] = useState("");
  const [regime, setRegime] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = 50;

  useEffect(() => {
    const qParam = searchParams.get("q") || "";
    const gParam = searchParams.get("group") || "";
    setQ(qParam);
    setGroup(gParam);
    setPage(0);
  }, [searchParams]);

  const { setSelectedNoradId, toggleCompareNoradId, compareNoradIds, setIsOfflineCached } = useOrbitStore(
    useShallow((s) => ({
      setSelectedNoradId: s.setSelectedNoradId,
      toggleCompareNoradId: s.toggleCompareNoradId,
      compareNoradIds: s.compareNoradIds,
      setIsOfflineCached: s.setIsOfflineCached,
    })),
  );

  const query = useQuery({
    queryKey: ["catalog-page", q, group, classification, regime, page],
    queryFn: async () => {
      const res = await fetchCatalogWithOfflineFallback({
        q: q.trim() || undefined,
        group: group.trim() || undefined,
        classification: classification || undefined,
        regime: regime || undefined,
        limit: pageSize,
        offset: page * pageSize,
      });
      setIsOfflineCached(Boolean(res.offlineFallback));
      return res;
    },
  });

  const handleWatchlist = async (noradCatId: number) => {
    try {
      await apiFetch("/api/v1/watchlists", {
        method: "POST",
        body: JSON.stringify({ norad_cat_id: noradCatId }),
      });
    } catch {
      // ignore if offline
    }
  };

  const total = query.data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Orbital Object Catalog</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Search satellites, crewed stations, rocket bodies, and fragmentation debris across 5-to-9 digit NORAD IDs.
          </p>
        </div>
        {query.data?.snapshot && (
          <div className="text-xs font-mono text-[var(--cyan)] border border-[var(--border)] rounded-md px-3 py-1.5 bg-[var(--surface)]">
            {query.data.snapshot.label} · {total.toLocaleString()} matches
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div className="grid sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-secondary)]" />
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(0);
              }}
              placeholder="Name, NORAD Catalog ID (e.g. 25544 or 100057), COSPAR..."
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] pl-9 pr-3 py-2 text-sm focus:outline-none focus:border-[var(--primary)]"
            />
          </div>

          <select
            value={classification}
            onChange={(e) => {
              setClassification(e.target.value);
              setPage(0);
            }}
            className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            aria-label="Filter by object classification"
          >
            <option value="">All Classifications</option>
            <option value="SPACE_STATION">Space Stations</option>
            <option value="ACTIVE_PAYLOAD">Active Payloads</option>
            <option value="INACTIVE_PAYLOAD">Inactive Payloads</option>
            <option value="ROCKET_BODY">Rocket Bodies</option>
            <option value="DEBRIS">Debris</option>
            <option value="UNKNOWN">Unknown</option>
          </select>

          <select
            value={regime}
            onChange={(e) => {
              setRegime(e.target.value);
              setPage(0);
            }}
            className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            aria-label="Filter by orbital regime"
          >
            <option value="">All Orbital Regimes</option>
            <option value="LEO">LEO</option>
            <option value="MEO">MEO</option>
            <option value="GEO">GEO</option>
            <option value="GEOSTATIONARY_LIKE">Geostationary-Like</option>
            <option value="HEO">HEO</option>
            <option value="OTHER">Other</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-[var(--text-secondary)]">Catalog Group:</label>
          <select
            value={group}
            onChange={(e) => {
              setGroup(e.target.value);
              setPage(0);
            }}
            aria-label="Filter by CelesTrak catalog group"
            className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs font-mono"
          >
            <option value="">All Groups</option>
            <option value="stations">stations</option>
            <option value="active">active</option>
            <option value="weather">weather</option>
            <option value="science">science</option>
            <option value="gnss">gnss</option>
            <option value="geo">geo</option>
            <option value="last-30-days">last-30-days</option>
            <option value="cosmos-2251-debris">cosmos-2251-debris</option>
            <option value="fengyun-1c-debris">fengyun-1c-debris</option>
            <option value="iridium-33-debris">iridium-33-debris</option>
            <option value="analyst">analyst</option>
            <option value="gpz-plus">gpz-plus</option>
            <option value="fixture-curated">fixture-curated</option>
            <option value="user-upload">user-upload</option>
          </select>
          {group && (
            <button
              type="button"
              onClick={() => {
                setGroup("");
                setPage(0);
              }}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--cyan)]/40 bg-[var(--cyan)]/10 px-2.5 py-0.5 text-[11px] font-mono text-[var(--cyan)]"
            >
              <span>group={group}</span>
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border)] bg-[var(--surface-elevated)]/60 text-[var(--text-secondary)] font-mono uppercase">
              <tr>
                <th className="px-4 py-3">NORAD ID</th>
                <th className="px-4 py-3">Object Name</th>
                <th className="px-4 py-3">Class</th>
                <th className="px-4 py-3">Regime</th>
                <th className="px-4 py-3">Perigee / Apogee</th>
                <th className="px-4 py-3">Inclination</th>
                <th className="px-4 py-3">Period</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {query.isLoading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[var(--text-secondary)]">
                    Loading catalog records...
                  </td>
                </tr>
              ) : (query.data?.items || []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[var(--text-secondary)]">
                    No orbital objects match your filters.
                  </td>
                </tr>
              ) : (
                (query.data?.items || []).map((obj) => (
                  <tr key={obj.noradCatId} className="hover:bg-[var(--surface-elevated)]/40 transition-colors">
                    <td className="px-4 py-2.5 font-mono text-[var(--cyan)]">#{obj.noradCatId}</td>
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/objects/${obj.noradCatId}`}
                        className="font-medium text-[var(--text-primary)] hover:text-[var(--primary)]"
                      >
                        {obj.objectName}
                      </Link>
                      {obj.objectId && (
                        <div className="font-mono text-[10px] text-[var(--text-secondary)]">{obj.objectId}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">{obj.classification}</td>
                    <td className="px-4 py-2.5 font-mono">{obj.regime}</td>
                    <td className="px-4 py-2.5 font-mono">
                      {obj.perigeeKm.toFixed(0)} × {obj.apogeeKm.toFixed(0)} km
                    </td>
                    <td className="px-4 py-2.5 font-mono">{obj.inclinationDeg.toFixed(2)}°</td>
                    <td className="px-4 py-2.5 font-mono">{obj.periodMin.toFixed(1)} min</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/explore?norad=${obj.noradCatId}`}
                          onClick={() => setSelectedNoradId(obj.noradCatId)}
                          className="rounded border border-[var(--border)] px-2 py-1 text-[11px] hover:bg-[var(--surface-elevated)]"
                        >
                          Globe
                        </Link>
                        <button
                          type="button"
                          onClick={() => toggleCompareNoradId(obj.noradCatId)}
                          className={`rounded border p-1 ${
                            compareNoradIds.includes(obj.noradCatId)
                              ? "border-[var(--cyan)] text-[var(--cyan)]"
                              : "border-[var(--border)] text-[var(--text-secondary)]"
                          }`}
                          title="Add/remove comparison"
                        >
                          <GitCompare className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleWatchlist(obj.noradCatId)}
                          className="rounded border border-[var(--border)] p-1 text-[var(--text-secondary)] hover:text-amber-400"
                          title="Save to watchlist"
                        >
                          <Bookmark className="h-3.5 w-3.5" />
                        </button>
                        <Link
                          href={`/objects/${obj.noradCatId}`}
                          className="rounded border border-[var(--border)] p-1 text-[var(--text-secondary)] hover:text-[var(--primary)]"
                          title="Object profile"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="border-t border-[var(--border)] px-4 py-3 flex items-center justify-between text-xs">
          <span className="font-mono text-[var(--text-secondary)]">
            Page {page + 1} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2.5 py-1 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2.5 py-1 disabled:opacity-40"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CatalogPage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="text-sm font-mono p-8">Loading catalog...</div>}>
        <CatalogContent />
      </Suspense>
    </AppShell>
  );
}
