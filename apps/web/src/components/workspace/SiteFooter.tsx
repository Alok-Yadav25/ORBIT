import React from "react";
import Link from "next/link";
import { OrbitLogo } from "./OrbitLogo";

const FOOTER_COLUMNS = [
  {
    heading: "PLATFORM",
    links: [
      { href: "/explore", label: "3D Explorer" },
      { href: "/catalog", label: "Object Catalog" },
      { href: "/ground-tracks", label: "Ground Tracks" },
      { href: "/watchlist", label: "Watchlist" },
    ],
  },
  {
    heading: "SCIENCE",
    links: [
      { href: "/conjunctions", label: "Conjunctions" },
      { href: "/debris", label: "Debris Cloud" },
      { href: "/simulator", label: "Simulator" },
      { href: "/analytics", label: "Analytics" },
    ],
  },
  {
    heading: "RESOURCES",
    links: [
      { href: "/help", label: "How to Use" },
      { href: "/methodology", label: "Methodology" },
      { href: "/data-sources", label: "Data Sources" },
      { href: "/privacy", label: "Privacy & Credits" },
    ],
  },
];

export function SiteFooter({ compact = false }: { compact?: boolean }) {
  return (
    <footer
      className={`relative z-10 border-t border-[var(--border)] bg-[var(--background)]/70 backdrop-blur-md px-4 sm:px-6 text-xs text-[var(--text-secondary)] ${
        compact ? "py-8" : "py-14"
      }`}
    >
      <div className="mx-auto max-w-6xl space-y-10">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-5 space-y-3">
            <OrbitLogo className="h-8 w-auto text-[var(--text-primary)]" />
            <p className="max-w-xs leading-relaxed">
              The orbital intelligence command center for real catalog science, propagation, and physics exploration.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <span className="font-medium text-[var(--text-primary)]">Made by Alok Yadav</span>
              <span className="text-[var(--border)]" aria-hidden="true">
                •
              </span>
              <a
                href="https://github.com/Alok-Yadav25"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Alok Yadav on GitHub"
                title="GitHub: Alok-Yadav25"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--primary)]/45 bg-[var(--surface)]/80 text-[var(--text-primary)] hover:border-[var(--primary)] hover:text-[var(--primary)] transition-colors"
              >
                <svg className="h-4 w-4 fill-current shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12Z" />
                </svg>
              </a>
            </div>
          </div>

          <div className="md:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-8">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading} className="space-y-2.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--text-primary)]/80">
                  {col.heading}
                </div>
                <ul className="space-y-2">
                  {col.links.map((item) => (
                    <li key={item.href}>
                      <Link href={item.href} className="hover:text-[var(--text-primary)] transition-colors">
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-6 border-t border-[var(--border)] flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center text-[11px] text-[var(--text-secondary)]/80">
          <span>ORBIT Space Debris Intelligence Platform</span>
          <span aria-hidden="true">·</span>
          <span>Educational &amp; research use only — not for operational spacecraft navigation.</span>
        </div>
      </div>
    </footer>
  );
}
