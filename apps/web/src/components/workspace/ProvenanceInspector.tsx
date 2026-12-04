"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, FlaskConical, AlertTriangle } from "lucide-react";

export interface ProvenanceData {
  source?: string;
  data_epoch_utc?: string | null;
  retrieved_at_utc?: string | null;
  calculation_time_utc?: string;
  propagation_model?: string;
  coordinate_frame?: string;
  units?: string;
  value_origin?: string;
  assumptions?: string[];
  limitations?: string[];
  stale_warning?: string | null;
}

const ORIGIN_LABELS: Record<string, { label: string; badgeClass: string }> = {
  SOURCE_PROVIDED: {
    label: "Source-Provided",
    badgeClass: "bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30",
  },
  CALCULATED_MODEL_ESTIMATE: {
    label: "Calculated Model Estimate",
    badgeClass: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30",
  },
  APPROXIMATE_DERIVED: {
    label: "Approximate Derived Value",
    badgeClass: "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30",
  },
  HYPOTHETICAL_SIMULATION: {
    label: "Hypothetical Simulation",
    badgeClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  UNKNOWN: {
    label: "Unknown / Unavailable",
    badgeClass: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
  },
};

export function ProvenanceInspector({
  provenance,
  title = "Scientific Evidence & Provenance",
  defaultExpanded = false,
}: {
  provenance?: ProvenanceData | null;
  title?: string;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (!provenance) return null;
  const origin = ORIGIN_LABELS[provenance.value_origin || "CALCULATED_MODEL_ESTIMATE"] || ORIGIN_LABELS.UNKNOWN;

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)]/80 text-xs">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[var(--surface-elevated)]/60 transition-colors rounded-lg"
        aria-expanded={expanded}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FlaskConical className="h-3.5 w-3.5 text-[var(--cyan)] shrink-0" />
          <span className="font-medium text-[var(--text-primary)] truncate">{title}</span>
          <span className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${origin.badgeClass}`}>
            {origin.label}
          </span>
        </div>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)] shrink-0" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-[var(--text-secondary)] shrink-0" />
        )}
      </button>

      {provenance.stale_warning && (
        <div className="mx-3 mb-2 flex items-start gap-2 rounded border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{provenance.stale_warning}</span>
        </div>
      )}

      {expanded && (
        <div className="border-t border-[var(--border)] px-3 py-2.5 space-y-2 text-[11px]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
            <div>
              <span className="text-[var(--text-secondary)]">Source:</span>{" "}
              <span className="text-[var(--text-primary)] font-mono">{provenance.source || "N/A"}</span>
            </div>
            <div>
              <span className="text-[var(--text-secondary)]">Model:</span>{" "}
              <span className="text-[var(--text-primary)] font-mono">{provenance.propagation_model || "N/A"}</span>
            </div>
            <div>
              <span className="text-[var(--text-secondary)]">Coordinate Frame:</span>{" "}
              <span className="text-[var(--text-primary)] font-mono">{provenance.coordinate_frame || "N/A"}</span>
            </div>
            <div>
              <span className="text-[var(--text-secondary)]">Units:</span>{" "}
              <span className="text-[var(--text-primary)] font-mono">{provenance.units || "km, km/s, deg"}</span>
            </div>
            {provenance.data_epoch_utc && (
              <div>
                <span className="text-[var(--text-secondary)]">Element Epoch (UTC):</span>{" "}
                <span className="text-[var(--text-primary)] font-mono">{provenance.data_epoch_utc}</span>
              </div>
            )}
            {provenance.retrieved_at_utc && (
              <div>
                <span className="text-[var(--text-secondary)]">Retrieved (UTC):</span>{" "}
                <span className="text-[var(--text-primary)] font-mono">{provenance.retrieved_at_utc}</span>
              </div>
            )}
            {provenance.calculation_time_utc && (
              <div className="sm:col-span-2">
                <span className="text-[var(--text-secondary)]">Calculated (UTC):</span>{" "}
                <span className="text-[var(--text-primary)] font-mono">{provenance.calculation_time_utc}</span>
              </div>
            )}
          </div>

          {provenance.limitations && provenance.limitations.length > 0 && (
            <div className="pt-1 border-t border-[var(--border)]/60">
              <div className="font-medium text-[var(--text-secondary)] mb-1">Scientific Limitations</div>
              <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-secondary)]">
                {provenance.limitations.map((lim, idx) => (
                  <li key={idx}>{lim}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
