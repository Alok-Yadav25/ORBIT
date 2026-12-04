"use client";

import React from "react";
import { Play, Pause, RotateCcw, Rewind, FastForward, Clock, Calendar } from "lucide-react";
import { useOrbitStore } from "@/stores/orbitStore";

const SPEED_OPTIONS = [0.25, 1, 10, 60, 100, 1000];

const MODE_BADGES: Record<string, { label: string; style: string }> = {
  CURRENT_TIME_PROPAGATION: {
    label: "Current-Time SGP4 Propagation",
    style: "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  HISTORICAL_SNAPSHOT: {
    label: "Historical Time Offset",
    style: "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  FUTURE_MODEL_ESTIMATE: {
    label: "Future Model Estimate",
    style: "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300",
  },
  HYPOTHETICAL_SIMULATION: {
    label: "Hypothetical Simulation",
    style: "border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-300",
  },
};

export function SimulationClockBar() {
  const [mounted, setMounted] = React.useState(false);
  const [showDatePicker, setShowDatePicker] = React.useState(false);
  const [manualUtcInput, setManualUtcInput] = React.useState("");
  React.useEffect(() => {
    setMounted(true);
  }, []);

  // Quantize displayed clock subscription to whole seconds to avoid 60 FPS UI re-renders during playback.
  const clockTimeMs = useOrbitStore((s) => Math.floor(s.clockTimeMs / 1000) * 1000);
  const isPlaying = useOrbitStore((s) => s.isPlaying);
  const playbackSpeed = useOrbitStore((s) => s.playbackSpeed);
  const playbackDirection = useOrbitStore((s) => s.playbackDirection);
  const clockMode = useOrbitStore((s) => s.clockMode);
  const timeFormat = useOrbitStore((s) => s.timeFormat);

  const togglePlay = useOrbitStore((s) => s.togglePlay);
  const setPlaybackSpeed = useOrbitStore((s) => s.setPlaybackSpeed);
  const setPlaybackDirection = useOrbitStore((s) => s.setPlaybackDirection);
  const setClockTimeMs = useOrbitStore((s) => s.setClockTimeMs);
  const resetClockToNow = useOrbitStore((s) => s.resetClockToNow);
  const setTimeFormat = useOrbitStore((s) => s.setTimeFormat);

  const modeMeta = MODE_BADGES[clockMode] || MODE_BADGES.CURRENT_TIME_PROPAGATION;
  const offsetHours = mounted ? Math.round(((clockTimeMs - Date.now()) / 3600000) * 10) / 10 : 0;
  const formattedTimestamp = !mounted
    ? "---- -- -- --:--:-- UTC"
    : timeFormat === "LOCAL"
      ? new Date(clockTimeMs).toLocaleString()
      : new Date(clockTimeMs).toISOString().replace("T", " ").slice(0, 19) + " UTC";

  return (
    <div className="border-t border-[var(--border)] bg-[var(--surface)]/95 px-3 py-2 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setPlaybackDirection(playbackDirection === 1 ? -1 : 1)}
          className={`rounded-md border px-2 py-1.5 text-xs font-mono transition-colors ${
            playbackDirection === -1
              ? "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300"
              : "border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
          }`}
          title="Toggle reverse / forward playback"
          aria-label="Toggle playback direction"
        >
          {playbackDirection === -1 ? "REV" : "FWD"}
        </button>

        <button
          type="button"
          onClick={() => setClockTimeMs(useOrbitStore.getState().clockTimeMs - 5 * 60_000)}
          className="rounded-md border border-[var(--border)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
          title="Step backward 5 minutes"
          aria-label="Step backward 5 minutes"
        >
          <Rewind className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={togglePlay}
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 transition-opacity"
          aria-label={isPlaying ? "Pause simulation" : "Play simulation"}
        >
          {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{isPlaying ? "Pause" : "Play"}</span>
        </button>

        <button
          type="button"
          onClick={() => setClockTimeMs(useOrbitStore.getState().clockTimeMs + 5 * 60_000)}
          className="rounded-md border border-[var(--border)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
          title="Step forward 5 minutes"
          aria-label="Step forward 5 minutes"
        >
          <FastForward className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={resetClockToNow}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          title="Reset simulation clock to current UTC"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Live UTC</span>
        </button>
      </div>

      {/* Scrub ±24 hours around current UTC */}
      <div className="flex items-center gap-2.5 flex-1 min-w-[200px] max-w-md">
        <span className="text-[10px] font-mono text-[var(--text-secondary)] whitespace-nowrap">-24h</span>
        <input
          type="range"
          min={-24}
          max={24}
          step={0.1}
          value={Math.max(-24, Math.min(24, offsetHours))}
          onChange={(e) => setClockTimeMs(Date.now() + Number(e.target.value) * 3600_000)}
          className="w-full accent-[var(--cyan)]"
          aria-label="Simulation time offset hours"
        />
        <span className="text-[10px] font-mono text-[var(--text-secondary)] whitespace-nowrap">+24h</span>
      </div>

      {/* Speed & Clock Mode */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-md border border-[var(--border)] bg-[var(--background)] p-0.5">
          {SPEED_OPTIONS.map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => setPlaybackSpeed(spd)}
              className={`px-1.5 py-0.5 text-[11px] font-mono rounded transition-colors ${
                playbackSpeed === spd
                  ? "bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {spd}x
            </button>
          ))}
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setManualUtcInput(new Date(clockTimeMs).toISOString().slice(0, 16));
              setShowDatePicker((v) => !v);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            title="Jump to manual UTC timestamp"
            aria-label="Manual UTC timestamp selector"
          >
            <Calendar className="h-3.5 w-3.5" />
          </button>

          {showDatePicker && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (manualUtcInput) {
                  const parsed = Date.parse(manualUtcInput + ":00Z");
                  if (!Number.isNaN(parsed)) {
                    setClockTimeMs(parsed);
                    setShowDatePicker(false);
                  }
                }
              }}
              className="absolute bottom-9 right-0 z-40 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 shadow-xl space-y-2 w-64"
            >
              <div className="text-[11px] font-medium text-[var(--text-secondary)]">Jump to UTC Timestamp</div>
              <input
                type="datetime-local"
                value={manualUtcInput}
                onChange={(e) => setManualUtcInput(e.target.value)}
                className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs font-mono"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowDatePicker(false)}
                  className="rounded border border-[var(--border)] px-2 py-1 text-[11px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-full bg-[var(--primary)] px-3 py-1 text-[11px] font-semibold text-[var(--primary-foreground)]"
                >
                  Apply UTC
                </button>
              </div>
            </form>
          )}
        </div>

        <button
          type="button"
          onClick={() => setTimeFormat(timeFormat === "UTC" ? "LOCAL" : "UTC")}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-xs font-mono text-[var(--cyan)]"
          title="Toggle UTC / Local Time formatting"
        >
          <Clock className="h-3.5 w-3.5" />
          <span>{formattedTimestamp}</span>
        </button>

        <span className={`hidden lg:inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${modeMeta.style}`}>
          {modeMeta.label}
        </span>
      </div>
    </div>
  );
}
