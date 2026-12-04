"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Globe2,
  Database,
  ShieldAlert,
  BarChart3,
  Compass,
  Orbit,
  History,
  GitCompare,
  Cpu,
  Bookmark,
  Sparkles,
  BookOpen,
  FileDown,
  Settings,
  Search,
  Sun,
  Moon,
  Menu,
  X,
  WifiOff,
  ChevronDown,
  HelpCircle,
} from "lucide-react";
import { OrbitLogo } from "./OrbitLogo";
import { SiteFooter } from "./SiteFooter";
import { HelpDrawer } from "./HelpDrawer";
import { useOrbitStore } from "@/stores/orbitStore";

const PRIMARY_LINKS = [
  { href: "/explore", label: "Explore", icon: Globe2 },
  { href: "/catalog", label: "Catalog", icon: Database },
  { href: "/debris", label: "Debris", icon: ShieldAlert },
  { href: "/conjunctions", label: "Conjunctions", icon: Compass },
  { href: "/simulator", label: "Simulator", icon: Orbit },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
];

const MORE_LINKS = [
  { href: "/ground-tracks", label: "Ground Tracks & Passes", icon: Globe2 },
  { href: "/history", label: "Snapshots & History", icon: History },
  { href: "/compare", label: "Orbit Compare", icon: GitCompare },
  { href: "/ml-lab", label: "ML Clustering Lab", icon: Cpu },
  { href: "/reports", label: "Reports & PDF Export", icon: FileDown },
  { href: "/knowledge", label: "Knowledge Library", icon: BookOpen },
  { href: "/help", label: "How to Use (Help)", icon: HelpCircle },
];

const ALL_MOBILE_LINKS = [
  ...PRIMARY_LINKS,
  ...MORE_LINKS,
  { href: "/watchlist", label: "Watchlist", icon: Bookmark },
  { href: "/assistant", label: "AI Assistant", icon: Sparkles },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({
  children,
  fullBleed = false,
}: {
  children: React.ReactNode;
  fullBleed?: boolean;
}) {
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);

  const setCommandPaletteOpen = useOrbitStore((s) => s.setCommandPaletteOpen);
  const isOfflineCached = useOrbitStore((s) => s.isOfflineCached);
  // Quantize header UTC clock subscription to whole seconds to avoid 60 FPS layout re-renders during playback.
  const clockTimeMs = useOrbitStore((s) => Math.floor(s.clockTimeMs / 1000) * 1000);
  const timeFormat = useOrbitStore((s) => s.timeFormat);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "?" && !["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName || "")) {
        e.preventDefault();
        setHelpOpen((v) => !v);
      } else if (e.key === "Escape") {
        setHelpOpen(false);
        setMoreOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const formattedTime = !mounted
    ? "--:--:-- UTC"
    : timeFormat === "LOCAL"
      ? new Date(clockTimeMs).toLocaleTimeString([], { hour12: false }) + " LOC"
      : new Date(clockTimeMs).toISOString().slice(11, 19) + " UTC";

  return (
    <div className="min-h-screen flex flex-col bg-[var(--background)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--background)]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-13 max-w-[1600px] items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-4 min-w-0">
            <Link href="/" className="flex items-center shrink-0 group" aria-label="ORBIT Home">
              <OrbitLogo className="h-8 w-auto text-[var(--text-primary)] transition-opacity duration-200 group-hover:opacity-80" />
              <span className="sr-only">ORBIT</span>
            </Link>

            <nav className="hidden lg:flex items-center gap-0.5" aria-label="Primary navigation">
              {PRIMARY_LINKS.map((item) => {
                const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? "bg-[var(--surface-elevated)] text-[var(--text-primary)] border border-[var(--border)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface)]"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}

              <div className="relative" ref={moreRef}>
                <button
                  type="button"
                  onClick={() => setMoreOpen((v) => !v)}
                  aria-expanded={moreOpen}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    MORE_LINKS.some((m) => pathname === m.href)
                      ? "bg-[var(--surface-elevated)] text-[var(--text-primary)] border border-[var(--border)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface)]"
                  }`}
                >
                  <span>Tools</span>
                  <ChevronDown className={`h-3 w-3 transition-transform ${moreOpen ? "rotate-180" : ""}`} />
                </button>

                {moreOpen && (
                  <div className="absolute left-0 top-9 z-50 w-56 rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xl p-1.5 shadow-2xl">
                    {MORE_LINKS.map((item) => {
                      const Icon = item.icon;
                      const active = pathname === item.href;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMoreOpen(false)}
                          className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                            active
                              ? "bg-[var(--primary)]/15 text-[var(--text-primary)]"
                              : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 text-[var(--cyan)] shrink-0" />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isOfflineCached && (
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-400">
                <WifiOff className="h-3 w-3" />
                Offline
              </span>
            )}

            <span className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)]/80 px-2.5 py-1 text-[11px] font-mono text-[var(--cyan)]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              {formattedTime}
            </span>

            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)]/80 px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--primary)]/40 transition-colors"
              aria-label="Open command palette"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden md:inline rounded border border-[var(--border)] px-1 text-[10px] font-mono">
                ⌘K
              </kbd>
            </button>

            <Link
              href="/watchlist"
              className={`hidden sm:inline-flex rounded-lg border p-1.5 transition-colors ${
                pathname === "/watchlist"
                  ? "border-[var(--primary)]/40 bg-[var(--surface-elevated)] text-[var(--primary)]"
                  : "border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface)]"
              }`}
              aria-label="Watchlist"
              title="Saved Watchlist"
            >
              <Bookmark className="h-3.5 w-3.5" />
            </Link>

            <Link
              href="/assistant"
              className={`hidden sm:inline-flex rounded-lg border p-1.5 transition-colors ${
                pathname === "/assistant"
                  ? "border-[var(--cyan)]/40 bg-[var(--surface-elevated)] text-[var(--cyan)]"
                  : "border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface)]"
              }`}
              aria-label="AI Assistant"
              title="AI Space Assistant"
            >
              <Sparkles className="h-3.5 w-3.5" />
            </Link>

            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--cyan)] hover:bg-[var(--surface)] transition-colors"
              aria-label="Help and guide"
              title="How to use ORBIT (?)"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>

            <Link
              href="/settings"
              className={`hidden sm:inline-flex rounded-lg border p-1.5 transition-colors ${
                pathname === "/settings"
                  ? "border-[var(--primary)]/40 bg-[var(--surface-elevated)] text-[var(--primary)]"
                  : "border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface)]"
              }`}
              aria-label="Application Settings"
              title="Settings"
            >
              <Settings className="h-3.5 w-3.5" />
            </Link>

            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface)] transition-colors"
              aria-label="Toggle theme"
              title="Switch Theme"
            >
              {mounted && resolvedTheme === "light" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            </button>

            <Link
              href="/explore"
              className="hidden xl:inline-flex orbit-mint-pill rounded-full px-3.5 py-1.5 text-xs ml-1"
            >
              3D View
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-secondary)]"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav className="lg:hidden border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {ALL_MOBILE_LINKS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium ${
                    active
                      ? "bg-[var(--primary)]/15 text-[var(--primary)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        )}
      </header>

      <main className={fullBleed ? "flex-1 flex flex-col min-h-0" : "flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-7"}>
        {children}
      </main>
      {!fullBleed && <SiteFooter compact />}
      <HelpDrawer open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
