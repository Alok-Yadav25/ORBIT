"use client";

import React, { useState } from "react";
import { FileDown } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { API_BASE_URL, parseApiErrorResponse } from "@/lib/api";

export default function ReportsPage() {
  const [reportType, setReportType] = useState("catalog_overview");
  const [format, setFormat] = useState<"pdf" | "csv" | "json">("pdf");
  const [noradId, setNoradId] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsError(false);
    const trimmedNorad = noradId.trim();
    if (reportType === "object_profile" && !trimmedNorad) {
      setIsError(true);
      setStatus("Please enter a NORAD Catalog ID for a Selected Object Profile report.");
      return;
    }

    setStatus("Generating report from calculated catalog data...");
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/reports/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          report_type: reportType,
          export_format: format,
          norad_cat_id: trimmedNorad ? Number(trimmedNorad) : null,
        }),
      });
      if (!res.ok) {
        throw new Error(await parseApiErrorResponse(res, "Failed to generate report"));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `orbit-${reportType}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      setStatus(`Downloaded orbit-${reportType}.${format}`);
    } catch (err) {
      setIsError(true);
      setStatus((err as Error).message);
    }
  };

  return (
    <AppShell>
      <div className="space-y-6 max-w-3xl mx-auto">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Research Report Generator</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Export actual catalog analytics, object orbital elements, timestamps, sources, and scientific limitations in PDF, CSV, or JSON.
          </p>
        </div>

        <form onSubmit={handleGenerate} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="text-xs text-[var(--text-secondary)]">Report Scope</label>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
              >
                <option value="catalog_overview">Catalog & Debris Overview</option>
                <option value="debris_intelligence">Debris Intelligence Brief</option>
                <option value="object_profile">Selected Object Profile</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-[var(--text-secondary)]">Export Format</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as "pdf" | "csv" | "json")}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm font-mono"
              >
                <option value="pdf">PDF (Document)</option>
                <option value="csv">CSV (Spreadsheet)</option>
                <option value="json">JSON (Structured Data)</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-[var(--text-secondary)]">
                {reportType === "object_profile" ? "Required NORAD ID" : "Optional NORAD ID"}
              </label>
              <input
                type="number"
                value={noradId}
                required={reportType === "object_profile"}
                onChange={(e) => setNoradId(e.target.value)}
                placeholder="e.g. 25544"
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <button
            type="submit"
            className="orbit-mint-pill inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-sm"
          >
            <FileDown className="h-4 w-4" />
            <span>Generate & Download Report</span>
          </button>

          {status && (
            <div className={`text-xs font-mono ${isError ? "text-rose-400" : "text-[var(--cyan)]"}`}>
              {status}
            </div>
          )}
        </form>
      </div>
    </AppShell>
  );
}
