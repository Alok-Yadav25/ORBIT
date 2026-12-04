"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Search,
  Globe2,
  Database,
  ShieldAlert,
  BarChart3,
  Orbit,
  History,
  GitCompare,
  Sparkles,
  BookOpen,
  FileDown,
  Settings,
  Sun,
  Moon,
  Compass,
  Bookmark,
  Cpu,
  X,
} from "lucide-react";
import { useOrbitStore } from "@/stores/orbitStore";
import { fetchCatalogWithOfflineFallback } from "@/lib/api";
import type { CompactOMMElement } from "@orbit/contracts";

const ROUTES = [
  { href: "/explore", label: "3D Earth Globe Explorer", group: "Workspaces", icon: Globe2 },
  { href: "/catalog", label: "Orbital Object Catalog", group: "Workspaces", icon: Database },
  { href: "/debris", label: "Space Debris Intelligence", group: "Analytics", icon: ShieldAlert },
  { href: "/analytics", label: "Orbital Population Analytics", group: "Analytics", icon: BarChart3 },
  { href: "/conjunctions", label: "Close-Approach Explorer", group: "Analytics", icon: Compass },
  { href: "/simulator", label: "Orbital Physics Laboratory", group: "Simulations", icon: Orbit },
  { href: "/ground-tracks", label: "Ground-Track Explorer", group: "Simulations", icon: Globe2 },
  { href: "/history", label: "Snapshot Time Machine", group: "History & Tools", icon: History },
  { href: "/compare", label: "Object & Snapshot Comparison", group: "History & Tools", icon: GitCompare },
  { href: "/ml-lab", label: "Experimental ML Lab", group: "History & Tools", icon: Cpu },
  { href: "/watchlist", label: "Saved Watchlist", group: "History & Tools", icon: Bookmark },
  { href: "/assistant", label: "AI Space Assistant", group: "Knowledge", icon: Sparkles },
  { href: "/knowledge", label: "Space Knowledge Library", group: "Knowledge", icon: BookOpen },
  { href: "/reports", label: "Research Report Generator", group: "Knowledge", icon: FileDown },
  { href: "/help", label: "How to Use ORBIT (User Guide)", group: "Documentation", icon: BookOpen },
  { href: "/methodology", label: "Scientific Methodology", group: "Documentation", icon: BookOpen },
  { href: "/data-sources", label: "Data Sources & Provenance", group: "Documentation", icon: Database },
  { href: "/documentation", label: "Technical Documentation", group: "Documentation", icon: BookOpen },
  { href: "/settings", label: "Application Settings", group: "System", icon: Settings },
];

export function CommandPalette() {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const open = useOrbitStore((s) => s.commandPaletteOpen);
  const setOpen = useOrbitStore((s) => s.setCommandPaletteOpen);
  const setSelectedNoradId = useOrbitStore((s) => s.setSelectedNoradId);
  const setXrayMode = useOrbitStore((s) => s.setXrayMode);
  const resetClockToNow = useOrbitStore((s) => s.resetClockToNow);

  const [query, setQuery] = useState("");
  const [objectHits, setObjectHits] = useState<CompactOMMElement[]>([]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setObjectHits([]);
      return;
    }
    const timer = setTimeout(() => {
      fetchCatalogWithOfflineFallback({ q: trimmed, limit: 6 })
        .then((res) => setObjectHits(res.items || []))
        .catch(() => setObjectHits([]));
    }, 180);
    return () => clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  const trimmed = query.trim().toLowerCase();
  const matchingRoutes = ROUTES.filter(
    (r) => !trimmed || r.label.toLowerCase().includes(trimmed) || r.group.toLowerCase().includes(trimmed),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 backdrop-blur-sm pt-20 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="ORBIT Command Palette"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-3.5 py-3">
          <Search className="h-4 w-4 text-[var(--text-secondary)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search NORAD ID, object name, workspace, or action..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
            aria-label="Close command palette"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 space-y-3">
          {objectHits.length > 0 && (
            <div>
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Space Objects
              </div>
              {objectHits.map((obj) => (
                <button
                  key={obj.noradCatId}
                  type="button"
                  onClick={() => {
                    setSelectedNoradId(obj.noradCatId);
                    setOpen(false);
                    router.push(`/objects/${obj.noradCatId}`);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-elevated)] transition-colors"
                >
                  <div>
                    <span className="font-medium text-[var(--text-primary)]">{obj.objectName}</span>{" "}
                    <span className="font-mono text-[var(--cyan)]">#{obj.noradCatId}</span>
                  </div>
                  <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                    {obj.classification} · {obj.regime}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div>
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Quick Actions
            </div>
            <div className="grid grid-cols-2 gap-1.5 px-1">
              <button
                type="button"
                onClick={() => {
                  setTheme(theme === "dark" ? "light" : "dark");
                  setOpen(false);
                }}
                className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs hover:bg-[var(--surface-elevated)]"
              >
                {theme === "dark" ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5 text-sky-500" />}
                <span>Switch Theme</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  resetClockToNow();
                  setOpen(false);
                }}
                className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs hover:bg-[var(--surface-elevated)]"
              >
                <History className="h-3.5 w-3.5 text-[var(--cyan)]" />
                <span>Reset UTC Clock</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setXrayMode("DEBRIS");
                  setOpen(false);
                  router.push("/explore");
                }}
                className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs hover:bg-[var(--surface-elevated)]"
              >
                <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                <span>X-Ray: Debris Only</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setXrayMode("ALL");
                  setOpen(false);
                  router.push("/explore");
                }}
                className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs hover:bg-[var(--surface-elevated)]"
              >
                <Globe2 className="h-3.5 w-3.5 text-sky-400" />
                <span>X-Ray: Show All</span>
              </button>
            </div>
          </div>

          <div>
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Workspaces & Documentation
            </div>
            <div className="space-y-0.5">
              {matchingRoutes.map((route) => {
                const Icon = route.icon;
                return (
                  <button
                    key={route.href}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      router.push(route.href);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-elevated)] transition-colors"
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className="h-3.5 w-3.5 text-[var(--primary)]" />
                      <span className="text-[var(--text-primary)]">{route.label}</span>
                    </div>
                    <span className="text-[10px] text-[var(--text-secondary)]">{route.group}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
