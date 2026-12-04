"use client";

import React, { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { useOrbitStore, type RenderQuality } from "@/stores/orbitStore";
import { useShallow } from "zustand/react/shallow";
import type { ColorPaletteMode } from "@orbit/design-tokens";
import { API_BASE_URL, apiFetch, parseApiErrorResponse } from "@/lib/api";

export default function SettingsPage() {
  const qc = useQueryClient();
  const { theme, setTheme } = useTheme();
  const [adminToken, setAdminToken] = useState("");
  const [refreshGroup, setRefreshGroup] = useState("stations");
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const hydratedRef = useRef(false);

  const {
    colorPalette,
    setColorPalette,
    timeFormat,
    setTimeFormat,
    renderQuality,
    setRenderQuality,
    maxVisibleObjects,
    setMaxVisibleObjects,
    showGraticule,
    setShowGraticule,
  } = useOrbitStore(
    useShallow((s) => ({
      colorPalette: s.colorPalette,
      setColorPalette: s.setColorPalette,
      timeFormat: s.timeFormat,
      setTimeFormat: s.setTimeFormat,
      renderQuality: s.renderQuality,
      setRenderQuality: s.setRenderQuality,
      maxVisibleObjects: s.maxVisibleObjects,
      setMaxVisibleObjects: s.setMaxVisibleObjects,
      showGraticule: s.showGraticule,
      setShowGraticule: s.setShowGraticule,
    })),
  );

  const settingsQuery = useQuery({
    queryKey: ["app-settings"],
    queryFn: () =>
      apiFetch<{
        preferences?: Record<string, unknown>;
        runtime_defaults?: { max_visible_objects?: number };
      }>("/api/v1/settings"),
  });

  useEffect(() => {
    if (hydratedRef.current || !settingsQuery.data?.preferences) return;
    hydratedRef.current = true;
    const prefs = settingsQuery.data.preferences;
    if (typeof prefs.theme === "string" && ["dark", "light", "system"].includes(prefs.theme)) {
      setTheme(prefs.theme);
    }
    if (
      typeof prefs.color_palette === "string" &&
      ["golden-swarm", "standard", "deuteranopia", "high-contrast"].includes(prefs.color_palette)
    ) {
      setColorPalette(prefs.color_palette as ColorPaletteMode);
    }
    if (prefs.time_format === "UTC" || prefs.time_format === "LOCAL") {
      setTimeFormat(prefs.time_format);
    }
    if (
      typeof prefs.default_quality === "string" &&
      ["balanced", "high", "lite"].includes(prefs.default_quality)
    ) {
      setRenderQuality(prefs.default_quality as RenderQuality);
    }
    if (typeof prefs.max_visible_objects === "number" && prefs.max_visible_objects >= 100) {
      setMaxVisibleObjects(prefs.max_visible_objects);
    }
    if (typeof prefs.show_graticule === "boolean") {
      setShowGraticule(prefs.show_graticule);
    }
  }, [settingsQuery.data, setTheme, setColorPalette, setTimeFormat, setRenderQuality, setMaxVisibleObjects, setShowGraticule]);

  const persistSetting = async (patch: Record<string, unknown>) => {
    try {
      await apiFetch("/api/v1/settings", {
        method: "PUT",
        headers: {
          ...(adminToken.trim() ? { "X-ORBIT-Admin-Token": adminToken.trim() } : {}),
        },
        body: JSON.stringify(patch),
      });
      setSaveMsg("Saved to backend settings.");
    } catch {
      setSaveMsg("Saved to browser workspace preferences.");
    }
  };

  const statusQuery = useQuery({
    queryKey: ["data-status"],
    queryFn: () =>
      apiFetch<{
        latest_snapshot: { id: number; label: string; retrieved_at: string; valid_count: number; rejected_count: number } | null;
        refresh_policy: { gp_refresh_min_hours: number; satcat_refresh_min_hours: number; data_retention_days: number };
      }>("/api/v1/data/status"),
  });

  const capQuery = useQuery({
    queryKey: ["capabilities"],
    queryFn: () =>
      apiFetch<{
        groq_enabled: boolean;
        ml_lab_enabled: boolean;
        token_free_globe_imagery: string;
      }>("/api/v1/capabilities"),
  });

  const refreshMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/data/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(adminToken.trim() ? { "X-ORBIT-Admin-Token": adminToken.trim() } : {}),
        },
        body: JSON.stringify({ groups: [refreshGroup] }),
      });
      if (!res.ok) throw new Error(await parseApiErrorResponse(res, `Refresh status ${res.status}`));
      const data = await res.json();
      return data as { snapshot_id: number; valid_count: number };
    },
    onSuccess: (data) => {
      setRefreshMsg(`Refreshed snapshot #${data.snapshot_id} (${data.valid_count} valid records).`);
      void qc.invalidateQueries({ queryKey: ["data-status"] });
    },
    onError: (err) => {
      setRefreshMsg((err as Error).message);
    },
  });

  return (
    <AppShell>
      <div className="space-y-6 max-w-3xl mx-auto">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Application Settings</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Customize theme, color-vision accessibility palette, time formatting, globe performance caps, and policy-compliant data refresh.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-5 text-sm">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-[var(--text-secondary)]">Interface Theme</label>
              <select
                value={theme || "dark"}
                onChange={(e) => {
                  setTheme(e.target.value);
                  void persistSetting({ theme: e.target.value });
                }}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
              >
                <option value="dark">Deep Space Dark (Default)</option>
                <option value="light">Observatory Light</option>
                <option value="system">System Preference</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-[var(--text-secondary)]">Classification Color Palette</label>
              <select
                value={colorPalette}
                onChange={(e) => {
                  const val = e.target.value as ColorPaletteMode;
                  setColorPalette(val);
                  void persistSetting({ color_palette: val });
                }}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
              >
                <option value="golden-swarm">Golden Orbital Swarm</option>
                <option value="standard">Standard Scientific</option>
                <option value="deuteranopia">Colorblind-Safe (Okabe)</option>
                <option value="high-contrast">High Contrast</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-[var(--text-secondary)]">Timestamp Display</label>
              <select
                value={timeFormat}
                onChange={(e) => {
                  const val = e.target.value as "UTC" | "LOCAL";
                  setTimeFormat(val);
                  void persistSetting({ time_format: val });
                }}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
              >
                <option value="UTC">UTC (Default Scientific)</option>
                <option value="LOCAL">Browser Local Time</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-[var(--text-secondary)]">3D Rendering Quality</label>
              <select
                value={renderQuality}
                onChange={(e) => {
                  const val = e.target.value as RenderQuality;
                  setRenderQuality(val);
                  void persistSetting({ default_quality: val });
                }}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
              >
                <option value="lite">Lite (120ms Worker Interval)</option>
                <option value="balanced">Balanced (M1 Recommended)</option>
                <option value="high">High (30Hz + MSAA)</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-[var(--text-secondary)]">Initial Visible Object Cap</label>
              <select
                value={maxVisibleObjects}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setMaxVisibleObjects(val);
                  void persistSetting({ max_visible_objects: val });
                }}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm font-mono"
              >
                <option value={500}>500</option>
                <option value={2000}>2,000 (Default)</option>
                <option value={5000}>5,000</option>
                <option value={10000}>10,000</option>
              </select>
            </div>

            <div className="flex items-center justify-between pt-4">
              <span className="text-xs">Show Globe Graticule by Default</span>
              <input
                type="checkbox"
                checked={showGraticule}
                onChange={(e) => {
                  setShowGraticule(e.target.checked);
                  void persistSetting({ show_graticule: e.target.checked });
                }}
                className="accent-[var(--primary)]"
              />
            </div>
          </div>
          {saveMsg && <div className="font-mono text-[11px] text-[var(--cyan)]">{saveMsg}</div>}
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4 text-xs">
          <h2 className="font-display text-base font-semibold">Runtime Capabilities & Policy-Compliant Refresh</h2>
          <div className="grid sm:grid-cols-2 gap-2 font-mono text-[var(--text-secondary)]">
            <div>Globe Imagery: {capQuery.data?.token_free_globe_imagery || "Natural Earth II"}</div>
            <div>Groq AI Assistant: {capQuery.data?.groq_enabled ? "Configured" : "Optional (Disabled)"}</div>
            <div>ML Lab: {capQuery.data?.ml_lab_enabled ? "Enabled" : "Disabled"}</div>
            <div>
              GP Min Refresh Policy: {statusQuery.data?.refresh_policy.gp_refresh_min_hours ?? 2} hours
            </div>
          </div>

          <div className="border-t border-[var(--border)] pt-4 grid sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="text-[var(--text-secondary)]">CelesTrak Group</label>
              <select
                value={refreshGroup}
                onChange={(e) => setRefreshGroup(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-xs font-mono"
              >
                <option value="stations">stations</option>
                <option value="weather">weather</option>
                <option value="science">science</option>
                <option value="gnss">gnss</option>
                <option value="cosmos-2251-debris">cosmos-2251-debris</option>
                <option value="fengyun-1c-debris">fengyun-1c-debris</option>
              </select>
            </div>
            <div>
              <label className="text-[var(--text-secondary)]">Admin Token (Production)</label>
              <input
                type="password"
                value={adminToken}
                onChange={(e) => setAdminToken(e.target.value)}
                placeholder="Optional in local dev"
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <button
              type="button"
              onClick={() => refreshMutation.mutate()}
              disabled={refreshMutation.isPending}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium hover:border-[var(--primary)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshMutation.isPending ? "animate-spin" : ""}`} />
              <span>{refreshMutation.isPending ? "Checking Policy..." : "Request Refresh"}</span>
            </button>
          </div>
          {refreshMsg && <div className="font-mono text-[11px] text-[var(--cyan)]">{refreshMsg}</div>}
        </div>
      </div>
    </AppShell>
  );
}
