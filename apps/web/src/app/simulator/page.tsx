"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Play, Pause, GitCompare } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { Simulator3DScene, type SimOrbitSample } from "@/components/simulation/Simulator3DScene";
import { EChartBox } from "@/components/charts/EChartBox";
import { ProvenanceInspector, type ProvenanceData } from "@/components/workspace/ProvenanceInspector";
import { apiFetch } from "@/lib/api";

interface SimulationResult {
  label: string;
  is_hypothetical: boolean;
  parameters: {
    semi_major_axis_km: number;
    perigee_altitude_km: number;
    apogee_altitude_km: number;
    eccentricity: number;
    inclination_deg: number;
    raan_deg: number;
    arg_perigee_deg: number;
  };
  derived_metrics: {
    regime: string;
    orbital_period_min: number;
    mean_motion_rev_day: number;
    perigee_speed_km_s: number;
    apogee_speed_km_s: number;
    circular_reference_speed_km_s: number;
    specific_energy_km2_s2: number;
    specific_angular_momentum_km2_s: number;
  };
  perturbation_metrics?: {
    j2_enabled: boolean;
    drag_enabled: boolean;
    raan_drift_deg_per_day: number;
    arg_perigee_drift_deg_per_day: number;
    sun_synchronous_inclination_deg: number | null;
    perigee_atm_density_kg_m3: number;
    estimated_sma_decay_m_per_day: number;
    drag_note: string;
  };
  orbit_samples: SimOrbitSample[];
  provenance: ProvenanceData;
}

interface ManeuverPlanResult {
  maneuver_type: string;
  initial_altitude_km: number;
  target_altitude_km: number;
  plane_change_deg: number;
  delta_v1_km_s: number;
  delta_v2_km_s: number;
  total_delta_v_km_s: number;
  transfer_time_min: number;
  transfer_eccentricity: number;
  transfer_semi_major_axis_km: number;
}

export default function OrbitalSimulatorPage() {
  const [altitudeKm, setAltitudeKm] = useState(550);
  const [eccentricity, setEccentricity] = useState(0.05);
  const [inclinationDeg, setInclinationDeg] = useState(53.0);
  const [raanDeg, setRaanDeg] = useState(45.0);
  const [argPerigeeDeg, setArgPerigeeDeg] = useState(80.0);
  const [initialAnomalyDeg, setInitialAnomalyDeg] = useState(0.0);
  const [simSpeed, setSimSpeed] = useState(1.5);
  const [isPlaying, setIsPlaying] = useState(true);
  const [compareGeo, setCompareGeo] = useState(false);
  const [includeJ2, setIncludeJ2] = useState(true);
  const [includeDrag, setIncludeDrag] = useState(true);
  const [targetAltKm, setTargetAltKm] = useState(800);
  const [planeChangeDeg, setPlaneChangeDeg] = useState(0);
  const [selectedScenarioId, setSelectedScenarioId] = useState("sparse-vs-crowded-leo");

  const presetsQuery = useQuery({
    queryKey: ["sim-presets"],
    queryFn: () =>
      apiFetch<{
        presets: Array<{
          slug: string;
          title: string;
          description: string;
          parameters: {
            altitude_km: number;
            eccentricity: number;
            inclination_deg: number;
            raan_deg: number;
            arg_perigee_deg: number;
            initial_anomaly_deg: number;
          };
        }>;
      }>("/api/v1/simulation/presets"),
  });

  const scenariosQuery = useQuery({
    queryKey: ["synthetic-scenarios"],
    queryFn: () =>
      apiFetch<{
        disclaimer: string;
        scenarios: Array<{
          id: string;
          title: string;
          description: string;
          shells?: Array<{
            altitude_km: number;
            label: string;
            synthetic_count?: number;
            speed_range_km_s?: [number, number];
          }>;
          bands?: Array<{ altitude_km: number; relative_drag_sensitivity: string; note: string }>;
        }>;
      }>("/api/v1/scenarios"),
  });

  const activeScenario = useMemo(() => {
    const list = scenariosQuery.data?.scenarios || [];
    return list.find((s) => s.id === selectedScenarioId) || list[0] || null;
  }, [scenariosQuery.data, selectedScenarioId]);

  const scenarioChartOption = useMemo(() => {
    if (!activeScenario) return null;
    if (activeScenario.id === "sparse-vs-crowded-leo" && activeScenario.shells) {
      return {
        tooltip: { trigger: "axis" as const },
        grid: { left: 52, right: 20, top: 20, bottom: 44 },
        xAxis: { type: "category" as const, data: activeScenario.shells.map((s) => `${s.altitude_km} km`) },
        yAxis: { type: "value" as const, name: "Synthetic Objects" },
        series: [
          {
            name: "Synthetic Density",
            type: "bar" as const,
            data: activeScenario.shells.map((s) => s.synthetic_count || 0),
            itemStyle: { color: "#FF5B6E" },
          },
        ],
      };
    }
    if (activeScenario.id === "circular-vs-elliptical" && activeScenario.shells) {
      return {
        tooltip: { trigger: "axis" as const },
        legend: { bottom: 0 },
        grid: { left: 52, right: 20, top: 20, bottom: 44 },
        xAxis: { type: "category" as const, data: activeScenario.shells.map((s) => s.label) },
        yAxis: { type: "value" as const, name: "Speed (km/s)" },
        series: [
          {
            name: "Min Speed (Apogee)",
            type: "bar" as const,
            data: activeScenario.shells.map((s) => s.speed_range_km_s?.[0] ?? 0),
            itemStyle: { color: "#397BFF" },
          },
          {
            name: "Max Speed (Perigee)",
            type: "bar" as const,
            data: activeScenario.shells.map((s) => s.speed_range_km_s?.[1] ?? 0),
            itemStyle: { color: "#22D3EE" },
          },
        ],
      };
    }
    return null;
  }, [activeScenario]);

  const simQuery = useQuery({
    queryKey: ["sim-orbit", altitudeKm, eccentricity, inclinationDeg, raanDeg, argPerigeeDeg, initialAnomalyDeg, includeJ2, includeDrag],
    queryFn: () =>
      apiFetch<SimulationResult>("/api/v1/simulation/orbit", {
        method: "POST",
        body: JSON.stringify({
          label: "Primary Hypothetical Orbit",
          altitude_km: altitudeKm,
          eccentricity,
          inclination_deg: inclinationDeg,
          raan_deg: raanDeg,
          arg_perigee_deg: argPerigeeDeg,
          initial_anomaly_deg: initialAnomalyDeg,
          steps: 180,
          include_j2: includeJ2,
          include_drag: includeDrag,
        }),
      }),
  });

  const maneuverQuery = useQuery({
    queryKey: ["sim-maneuver", altitudeKm, targetAltKm, inclinationDeg, planeChangeDeg],
    queryFn: () =>
      apiFetch<ManeuverPlanResult>("/api/v1/simulation/maneuver", {
        method: "POST",
        body: JSON.stringify({
          initial_altitude_km: Math.max(160, Math.min(60000, altitudeKm)),
          target_altitude_km: targetAltKm,
          inclination_deg: inclinationDeg,
          plane_change_deg: planeChangeDeg,
        }),
      }),
  });

  const compareQuery = useQuery({
    queryKey: ["sim-compare-ref"],
    enabled: compareGeo,
    queryFn: () =>
      apiFetch<SimulationResult>("/api/v1/simulation/orbit", {
        method: "POST",
        body: JSON.stringify({
          label: "Reference Circular 420 km",
          altitude_km: 420,
          eccentricity: 0.0005,
          inclination_deg: 51.6,
          raan_deg: 0,
          arg_perigee_deg: 0,
          initial_anomaly_deg: 0,
          steps: 180,
        }),
      }),
  });

  const speedChartOption = useMemo(() => {
    const samples = simQuery.data?.orbit_samples || [];
    return {
      tooltip: { trigger: "axis" as const },
      grid: { left: 48, right: 20, top: 20, bottom: 32 },
      xAxis: {
        type: "category" as const,
        data: samples.map((s) => `${s.t_min.toFixed(0)}m`),
        name: "Time",
      },
      yAxis: [
        { type: "value" as const, name: "Speed (km/s)" },
        { type: "value" as const, name: "Altitude (km)" },
      ],
      series: [
        {
          name: "Speed (km/s)",
          type: "line" as const,
          smooth: true,
          showSymbol: false,
          data: samples.map((s) => s.speed_km_s),
          lineStyle: { color: "#22D3EE", width: 2 },
        },
        {
          name: "Altitude (km)",
          type: "line" as const,
          yAxisIndex: 1,
          smooth: true,
          showSymbol: false,
          data: samples.map((s) => s.altitude_km),
          lineStyle: { color: "#397BFF", width: 2 },
        },
      ],
    };
  }, [simQuery.data]);

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-mono text-amber-400">HYPOTHETICAL EDUCATIONAL LABORATORY</div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">Orbital Mechanics Physics Simulator</h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Experiment with Keplerian parameters and observe real-time changes in orbital period, vis-viva velocity, and orbital plane orientation.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCompareGeo((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium ${
                compareGeo
                  ? "border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <GitCompare className="h-3.5 w-3.5" />
              <span>Compare vs. 420 km Reference</span>
            </button>
            <button
              type="button"
              onClick={() => setIsPlaying((v) => !v)}
              className="orbit-mint-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isPlaying ? "Pause" : "Animate"}</span>
            </button>
          </div>
        </div>

        {/* Presets Bar */}
        <div className="flex flex-wrap gap-2">
          {(presetsQuery.data?.presets || []).map((preset) => (
            <button
              key={preset.slug}
              type="button"
              onClick={() => {
                setAltitudeKm(preset.parameters.altitude_km);
                setEccentricity(preset.parameters.eccentricity);
                setInclinationDeg(preset.parameters.inclination_deg);
                setRaanDeg(preset.parameters.raan_deg);
                setArgPerigeeDeg(preset.parameters.arg_perigee_deg);
                setInitialAnomalyDeg(preset.parameters.initial_anomaly_deg);
              }}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs hover:border-[var(--cyan)] transition-colors text-left"
              title={preset.description}
            >
              {preset.title}
            </button>
          ))}
        </div>

        <div className="grid lg:grid-cols-12 gap-6">
          {/* Parameter Sliders */}
          <div className="lg:col-span-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
            <h2 className="font-display text-base font-semibold">Orbital Elements</h2>

            {[
              {
                label: "Perigee Altitude",
                value: altitudeKm,
                min: 160,
                max: 36000,
                step: 10,
                unit: "km",
                onChange: setAltitudeKm,
              },
              {
                label: "Eccentricity (e)",
                value: eccentricity,
                min: 0,
                max: 0.8,
                step: 0.005,
                unit: "",
                onChange: setEccentricity,
              },
              {
                label: "Inclination (i)",
                value: inclinationDeg,
                min: 0,
                max: 180,
                step: 0.5,
                unit: "°",
                onChange: setInclinationDeg,
              },
              {
                label: "RAAN (Ω)",
                value: raanDeg,
                min: 0,
                max: 360,
                step: 1,
                unit: "°",
                onChange: setRaanDeg,
              },
              {
                label: "Arg. of Perigee (ω)",
                value: argPerigeeDeg,
                min: 0,
                max: 360,
                step: 1,
                unit: "°",
                onChange: setArgPerigeeDeg,
              },
              {
                label: "Animation Speed",
                value: simSpeed,
                min: 0.25,
                max: 5,
                step: 0.25,
                unit: "x",
                onChange: setSimSpeed,
              },
            ].map((ctrl) => (
              <div key={ctrl.label} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">{ctrl.label}</span>
                  <span className="font-mono font-semibold">
                    {ctrl.value}
                    {ctrl.unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={ctrl.min}
                  max={ctrl.max}
                  step={ctrl.step}
                  value={ctrl.value}
                  onChange={(e) => ctrl.onChange(Number(e.target.value))}
                  className="w-full accent-[var(--cyan)]"
                />
              </div>
            ))}

            {simQuery.isError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                {(simQuery.error as Error).message}
              </div>
            )}

            {simQuery.data && (
              <div className="space-y-3 pt-2 border-t border-[var(--border)] text-xs">
                <div className="flex flex-wrap gap-3">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeJ2}
                      onChange={(e) => setIncludeJ2(e.target.checked)}
                      className="accent-[var(--cyan)]"
                    />
                    <span>J2 Precession</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeDrag}
                      onChange={(e) => setIncludeDrag(e.target.checked)}
                      className="accent-[var(--primary)]"
                    />
                    <span>Drag Decay</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="text-[var(--text-secondary)]">Period (T)</div>
                    <div className="font-mono font-semibold text-[var(--cyan)]">
                      {simQuery.data.derived_metrics.orbital_period_min} min
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-secondary)]">Regime</div>
                    <div className="font-mono font-semibold">{simQuery.data.derived_metrics.regime}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-secondary)]">Perigee Speed</div>
                    <div className="font-mono">{simQuery.data.derived_metrics.perigee_speed_km_s} km/s</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-secondary)]">Apogee Speed</div>
                    <div className="font-mono">{simQuery.data.derived_metrics.apogee_speed_km_s} km/s</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-secondary)]">Apogee Alt</div>
                    <div className="font-mono">{simQuery.data.parameters.apogee_altitude_km.toLocaleString()} km</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-secondary)]">Semi-major (a)</div>
                    <div className="font-mono">{simQuery.data.parameters.semi_major_axis_km.toLocaleString()} km</div>
                  </div>

                  {simQuery.data.perturbation_metrics && includeJ2 && (
                    <>
                      <div>
                        <div className="text-[var(--text-secondary)]">RAAN Drift (J2)</div>
                        <div className="font-mono text-violet-700 dark:text-violet-300">
                          {simQuery.data.perturbation_metrics.raan_drift_deg_per_day} °/day
                        </div>
                      </div>
                      <div>
                        <div className="text-[var(--text-secondary)]">Sun-Sync i</div>
                        <div className="font-mono text-emerald-700 dark:text-emerald-300">
                          {simQuery.data.perturbation_metrics.sun_synchronous_inclination_deg !== null
                            ? `${simQuery.data.perturbation_metrics.sun_synchronous_inclination_deg}°`
                            : "N/A"}
                        </div>
                      </div>
                    </>
                  )}

                  {simQuery.data.perturbation_metrics && includeDrag && (
                    <div className="col-span-2 rounded-lg border border-[var(--border)] bg-[var(--background)]/70 p-2">
                      <div className="flex justify-between">
                        <span className="text-[var(--text-secondary)]">SMA Drag Decay</span>
                        <span className="font-mono text-amber-700 dark:text-amber-300">
                          {simQuery.data.perturbation_metrics.estimated_sma_decay_m_per_day} m/day
                        </span>
                      </div>
                      <div className="text-[10px] text-[var(--text-secondary)] mt-0.5">
                        {simQuery.data.perturbation_metrics.drag_note}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 3D Scene + Kepler Charts */}
          <div className="lg:col-span-8 space-y-4">
            <Simulator3DScene
              samples={simQuery.data?.orbit_samples || []}
              compareSamples={compareGeo ? compareQuery.data?.orbit_samples : undefined}
              speedMultiplier={simSpeed}
              inclinationDeg={inclinationDeg}
              raanDeg={raanDeg}
              isPlaying={isPlaying}
            />

            <EChartBox
              title="Kepler's Second Law: Orbital Speed vs. Altitude Over One Period"
              option={speedChartOption}
              height={260}
              exportName="orbit-kepler-simulation"
            />

            {simQuery.data && (
              <ProvenanceInspector
                provenance={simQuery.data.provenance}
                title="Two-Body Simulation Provenance & Idealized Assumptions"
              />
            )}
          </div>
        </div>

        {/* Hohmann Transfer & Plane-Change Δv Maneuver Planner */}
        <section className="orbit-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold">Impulsive Hohmann Transfer &amp; Δv Maneuver Planner</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Plan orbital altitude raises/lowers and inclination plane changes from your current {altitudeKm.toLocaleString()} km perigee.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setAltitudeKm(targetAltKm);
                setEccentricity(0.001);
                setInclinationDeg(Math.min(180, Math.max(0, inclinationDeg + planeChangeDeg)));
              }}
              className="rounded-xl border border-[var(--cyan)]/40 bg-[var(--cyan)]/10 px-3 py-1.5 text-xs font-medium text-[var(--cyan)] hover:bg-[var(--cyan)]/20"
            >
              Commit Target Orbit to 3D Scene
            </button>
          </div>

          <div className="grid md:grid-cols-2 gap-4 items-center">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-[var(--text-secondary)]">Target Altitude (km)</label>
                <input
                  type="number"
                  min={160}
                  max={60000}
                  value={targetAltKm}
                  onChange={(e) => setTargetAltKm(Math.max(160, Number(e.target.value)))}
                  className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="text-[var(--text-secondary)]">Plane Change Δi (°)</label>
                <input
                  type="number"
                  min={-45}
                  max={45}
                  step={0.5}
                  value={planeChangeDeg}
                  onChange={(e) => setPlaneChangeDeg(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono"
                />
              </div>
            </div>

            {maneuverQuery.data && (
              <div className="grid grid-cols-4 gap-2 text-xs">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-secondary)]">Burn Δv1</div>
                  <div className="font-mono font-bold text-[var(--cyan)]">{maneuverQuery.data.delta_v1_km_s} km/s</div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-secondary)]">Burn Δv2</div>
                  <div className="font-mono font-bold text-[var(--cyan)]">{maneuverQuery.data.delta_v2_km_s} km/s</div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-secondary)]">Total Δv</div>
                  <div className="font-mono font-bold text-amber-400">{maneuverQuery.data.total_delta_v_km_s} km/s</div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-secondary)]">Transfer Time</div>
                  <div className="font-mono font-bold">{maneuverQuery.data.transfer_time_min} m</div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Synthetic Educational Environment Scenarios */}
        {scenariosQuery.data && (
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="font-display text-lg font-semibold">Orbital Environment Educational Scenarios</h2>
              <span className="text-[11px] font-mono text-amber-700 dark:text-amber-300">Synthetic Educational Data</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{scenariosQuery.data.disclaimer}</p>
            <div className="grid md:grid-cols-3 gap-4">
              {scenariosQuery.data.scenarios.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setSelectedScenarioId(sc.id)}
                  className={`rounded-lg border p-4 text-left space-y-1.5 transition-colors ${
                    activeScenario?.id === sc.id
                      ? "border-[var(--cyan)] bg-[var(--surface-elevated)]"
                      : "border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]"
                  }`}
                >
                  <div className="font-semibold text-sm">{sc.title}</div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{sc.description}</p>
                </button>
              ))}
            </div>

            {activeScenario && scenarioChartOption && (
              <EChartBox
                title={`Synthetic Scenario: ${activeScenario.title}`}
                option={scenarioChartOption}
                height={240}
                exportName={`orbit-scenario-${activeScenario.id}`}
              />
            )}

            {activeScenario?.bands && (
              <div className="grid sm:grid-cols-3 gap-3 text-xs pt-2">
                {activeScenario.bands.map((b) => (
                  <div key={b.altitude_km} className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 space-y-1">
                    <div className="font-mono font-semibold text-[var(--cyan)]">{b.altitude_km.toLocaleString()} km</div>
                    <div className="font-medium">{b.relative_drag_sensitivity}</div>
                    <p className="text-[var(--text-secondary)]">{b.note}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
}
