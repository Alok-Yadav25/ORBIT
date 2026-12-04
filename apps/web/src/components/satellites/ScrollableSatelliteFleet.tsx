"use client";

import React, { useMemo, useState } from "react";
import type { CompactOMMElement } from "@orbit/contracts";

type FleetFilterTab = "ALL" | "STATIONS" | "PAYLOADS" | "DEBRIS" | "HIGH";

const FILTER_TABS: Array<{ key: FleetFilterTab; label: string }> = [
  { key: "ALL", label: "All" },
  { key: "STATIONS", label: "Stations" },
  { key: "PAYLOADS", label: "Payloads" },
  { key: "DEBRIS", label: "Debris" },
  { key: "HIGH", label: "MEO/GEO" },
];

function dotColorForObject(obj: CompactOMMElement): string {
  if (obj.classification === "SPACE_STATION") return "#38BDF8";
  if (obj.classification === "DEBRIS") return "#FACC15";
  if (obj.classification === "ROCKET_BODY") return "#FB923C";
  if (["MEO", "GEO", "GEOSTATIONARY_LIKE", "HEO"].includes(obj.regime)) return "#818CF8";
  return "#E2E8F0";
}

interface ScrollableSatelliteFleetProps {
  items: CompactOMMElement[];
  selectedNoradId: number | null;
  onSelect: (obj: CompactOMMElement) => void;
  maxHeightClassName?: string;
  showFilterTabs?: boolean;
  title?: string;
}

/** Shared scrollable satellite fleet selector with category pills and visible scrollbar. */
export function ScrollableSatelliteFleet({
  items,
  selectedNoradId,
  onSelect,
  maxHeightClassName = "h-56",
  showFilterTabs = true,
  title = "Satellite Fleet",
}: ScrollableSatelliteFleetProps) {
  const [activeTab, setActiveTab] = useState<FleetFilterTab>("ALL");
  const [searchFilter, setSearchFilter] = useState("");
  const [displayLimit, setDisplayLimit] = useState(150);

  const filtered = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return items.filter((obj) => {
      if (activeTab === "STATIONS" && obj.classification !== "SPACE_STATION") return false;
      if (
        activeTab === "PAYLOADS" &&
        obj.classification !== "ACTIVE_PAYLOAD" &&
        obj.classification !== "INACTIVE_PAYLOAD"
      ) {
        return false;
      }
      if (
        activeTab === "DEBRIS" &&
        obj.classification !== "DEBRIS" &&
        obj.classification !== "ROCKET_BODY"
      ) {
        return false;
      }
      if (
        activeTab === "HIGH" &&
        !["MEO", "GEO", "GEOSTATIONARY_LIKE", "HEO"].includes(obj.regime)
      ) {
        return false;
      }
      if (q) {
        return (
          obj.objectName.toLowerCase().includes(q) ||
          String(obj.noradCatId).includes(q) ||
          (obj.objectId || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, activeTab, searchFilter]);

  const visibleItems = filtered.slice(0, displayLimit);
  const isTruncated = filtered.length > visibleItems.length;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-secondary)]">
          {title}
        </span>
        <span className="rounded-full border border-[var(--border)] bg-[var(--surface-elevated)]/65 px-2 py-0.5 text-[10px] font-mono text-[var(--cyan)] tabular-nums">
          {isTruncated ? `${visibleItems.length} / ${filtered.length}` : `${filtered.length} objects`}
        </span>
      </div>

      {showFilterTabs && (
        <div className="orbit-scrollbar flex items-center gap-1 overflow-x-auto pb-1">
          {FILTER_TABS.map((tab) => {
            const isCurrent = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActiveTab(tab.key);
                  setDisplayLimit(150);
                }}
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-medium transition-colors ${
                  isCurrent
                    ? "bg-[var(--primary)]/18 text-[var(--primary)] border border-[var(--primary)]/45"
                    : "border border-[var(--border)] bg-[var(--surface)]/50 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      <input
        type="search"
        value={searchFilter}
        onChange={(e) => {
          setSearchFilter(e.target.value);
          setDisplayLimit(150);
        }}
        placeholder="Filter fleet by name or NORAD ID..."
        aria-label="Filter satellite fleet"
        className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-[var(--primary)]"
      />

      <div
        role="listbox"
        aria-label={title}
        className={`orbit-scrollbar overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--background)]/75 p-1.5 space-y-1 ${maxHeightClassName}`}
      >
        {visibleItems.length > 0 ? (
          <>
            {visibleItems.map((obj) => {
              const isSelected = obj.noradCatId === selectedNoradId;
              const meanAltKm = Math.max(120, Math.round(0.5 * (obj.perigeeKm + obj.apogeeKm)));
              return (
                <button
                  key={obj.noradCatId}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => onSelect(obj)}
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-all ${
                    isSelected
                      ? "border border-[var(--primary)]/55 bg-[var(--primary)]/15 text-[var(--text-primary)] shadow-[0_0_16px_rgba(56,189,248,0.12)]"
                      : "border border-transparent hover:border-[var(--border)] hover:bg-[var(--surface-elevated)]/65 text-[var(--text-secondary)]"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: dotColorForObject(obj) }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-[11px] font-medium text-[var(--text-primary)]">{obj.objectName}</span>
                  </span>
                  <span className="shrink-0 flex items-center gap-1.5 font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                    <span>{meanAltKm.toLocaleString()}km</span>
                    <span className="text-[var(--cyan)]">#{obj.noradCatId}</span>
                  </span>
                </button>
              );
            })}
            {isTruncated && (
              <button
                type="button"
                onClick={() => setDisplayLimit((prev) => prev + 250)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)]/80 py-1.5 text-[10px] font-mono text-[var(--cyan)] hover:border-[var(--primary)]"
              >
                Show More ({Math.min(250, filtered.length - visibleItems.length)} more of {filtered.length - visibleItems.length} remaining)
              </button>
            )}
          </>
        ) : (
          <div className="h-full flex items-center justify-center text-[11px] font-mono text-[var(--text-secondary)] px-3 text-center">
            No satellites match this category in loaded slice.
          </div>
        )}
      </div>
    </div>
  );
}
