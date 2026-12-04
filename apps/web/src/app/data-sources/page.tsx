"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/workspace/AppShell";
import { apiFetch } from "@/lib/api";

export default function DataSourcesPage() {
  const statusQuery = useQuery({
    queryKey: ["data-sources-status"],
    queryFn: () =>
      apiFetch<{
        latest_snapshot: { id: number; label: string; retrieved_at: string; valid_count: number; rejected_count: number } | null;
        data_sources: Array<{ key: string; name: string; base_url: string; min_refresh_hours: number }>;
        refresh_states: Array<{
          source_key: string;
          last_success_at: string | null;
          last_http_status: number | null;
          automation_halted: boolean;
          halted_reason: string | null;
        }>;
      }>("/api/v1/data/status"),
  });

  return (
    <AppShell>
      <div className="space-y-6 max-w-5xl mx-auto">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Data Sources & Provenance</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Shared server-side caching, CelesTrak usage-policy compliance, snapshot checksums, and provider refresh accounting.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          {(statusQuery.data?.data_sources || []).map((src) => (
            <div key={src.key} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-2">
              <div className="font-mono text-xs text-[var(--cyan)]">{src.key}</div>
              <h2 className="font-display text-base font-bold">{src.name}</h2>
              <div className="font-mono text-[11px] text-[var(--text-secondary)] break-all">{src.base_url}</div>
              <div className="text-xs text-[var(--text-secondary)]">
                Minimum Refresh Interval: <span className="font-mono text-[var(--text-primary)]">{src.min_refresh_hours} hours</span>
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3 text-xs">
          <h2 className="font-display text-base font-semibold">Provider Refresh Policy Compliance</h2>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            Browsers never poll CelesTrak directly. The FastAPI ingestion layer fetches compressed OMM CSV payloads into shared local storage, respects minimum cadence limits, deduplicates records via canonical SHA-256 element hashes, and automatically halts requests after any non-200 response pending investigation.
          </p>

          {(statusQuery.data?.refresh_states || []).length > 0 && (
            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left">
                <thead className="border-b border-[var(--border)] font-mono text-[var(--text-secondary)]">
                  <tr>
                    <th className="py-2">Source Key</th>
                    <th className="py-2">Last Success (UTC)</th>
                    <th className="py-2">HTTP Status</th>
                    <th className="py-2">Automation State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {statusQuery.data?.refresh_states.map((rs) => (
                    <tr key={rs.source_key}>
                      <td className="py-2 font-mono">{rs.source_key}</td>
                      <td className="py-2 font-mono">{rs.last_success_at || "—"}</td>
                      <td className="py-2 font-mono">{rs.last_http_status ?? "—"}</td>
                      <td className={`py-2 font-mono ${rs.automation_halted ? "text-rose-400" : "text-emerald-400"}`}>
                        {rs.automation_halted ? `HALTED: ${rs.halted_reason}` : "COMPLIANT"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
