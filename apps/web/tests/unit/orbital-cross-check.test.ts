import { describe, expect, it } from "vitest";
import * as satellite from "satellite.js";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import { useOrbitStore } from "@/stores/orbitStore";
import { ProvenanceInspector } from "@/components/workspace/ProvenanceInspector";
import { ScrollableSatelliteFleet } from "@/components/satellites/ScrollableSatelliteFleet";
import { parseApiErrorResponse } from "@/lib/api";
import type { CompactOMMElement } from "@orbit/contracts";

describe("ORBIT Browser vs Backend SGP4 Cross-Check", () => {
  const issOmm: satellite.OMMJsonObject = {
    OBJECT_NAME: "ISS (ZARYA)",
    OBJECT_ID: "1998-067A",
    EPOCH: "2026-11-30T02:29:40.434144",
    MEAN_MOTION: 15.49657432,
    ECCENTRICITY: 0.00074348,
    INCLINATION: 51.6306,
    RA_OF_ASC_NODE: 198.9932,
    ARG_OF_PERICENTER: 79.6878,
    MEAN_ANOMALY: 280.4949,
    EPHEMERIS_TYPE: 0,
    CLASSIFICATION_TYPE: "U",
    NORAD_CAT_ID: 25544,
    ELEMENT_SET_NO: 999,
    REV_AT_EPOCH: 59747,
    BSTAR: 0.000088985723,
    MEAN_MOTION_DOT: 0.00004567,
    MEAN_MOTION_DDOT: 0,
  };

  it("matches Python SGP4 TEME & WGS-84 geodetic coordinates within documented tolerance", () => {
    const satrec = satellite.json2satrec(issOmm);
    const dt = new Date("2026-11-30T12:00:00.000Z");
    const pv = satellite.propagate(satrec, dt);
    expect(pv).not.toBeNull();
    expect(typeof pv!.position).toBe("object");

    const posTeme = pv!.position as satellite.EciVec3<number>;
    // Python sgp4 reference output at 2026-11-30T12:00:00Z:
    // TEME: (-3117.04838, -4383.68440, 4138.03060) km
    expect(Math.abs(posTeme.x - -3117.04838)).toBeLessThan(0.01);
    expect(Math.abs(posTeme.y - -4383.6844)).toBeLessThan(0.01);
    expect(Math.abs(posTeme.z - 4138.0306)).toBeLessThan(0.01);

    // Simplified GMST vs Skyfield ITRS tolerance (< 0.01 deg lat/lon, < 0.1 km altitude)
    const gmst = satellite.gstime(dt);
    const geo = satellite.eciToGeodetic(posTeme, gmst);
    expect(Math.abs(satellite.degreesLat(geo.latitude) - 37.746029)).toBeLessThan(0.01);
    expect(Math.abs(satellite.degreesLong(geo.longitude) - -14.7896)).toBeLessThan(0.01);
    expect(Math.abs(geo.height - 416.292)).toBeLessThan(0.1);
  });

  it("supports 6-digit NORAD catalog identifiers via OMM json2satrec without truncation", () => {
    const soyuzOmm: satellite.OMMJsonObject = { ...issOmm, OBJECT_NAME: "SOYUZ-MS 29", NORAD_CAT_ID: 100057 };
    const satrec = satellite.json2satrec(soyuzOmm);
    expect(Number(satrec.satnum)).toBe(100057);
  });
});

describe("Simulation Clock Store & Scientific Provenance UI", () => {
  it("supports speed, direction, pause, and live UTC reset", () => {
    const store = useOrbitStore.getState();
    store.setPlaybackSpeed(60);
    expect(useOrbitStore.getState().playbackSpeed).toBe(60);
    store.setPlaybackDirection(-1);
    expect(useOrbitStore.getState().playbackDirection).toBe(-1);
    store.setClockTimeMs(Date.now() + 3600 * 1000 * 3);
    expect(useOrbitStore.getState().clockMode).toBe("FUTURE_MODEL_ESTIMATE");
    store.resetClockToNow();
    expect(useOrbitStore.getState().clockMode).toBe("CURRENT_TIME_PROPAGATION");
    expect(useOrbitStore.getState().playbackSpeed).toBe(1);
  });

  it("renders scientific provenance inspector and stale epoch warnings", () => {
    render(
      React.createElement(ProvenanceInspector, {
        provenance: {
          source: "CelesTrak GP/OMM",
          propagation_model: "SGP4",
          coordinate_frame: "ITRF/ECEF",
          units: "km, km/s",
          value_origin: "CALCULATED_MODEL_ESTIMATE",
          stale_warning: "Target time is 40.0 days from GP element epoch.",
          limitations: ["Calculated model estimate, not radar."],
        },
      }),
    );

    expect(screen.getByText(/Scientific Evidence & Provenance/i)).toBeTruthy();
    expect(screen.getByText(/40.0 days from GP element epoch/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText(/CelesTrak GP\/OMM/i)).toBeTruthy();
    expect(screen.getByText(/Calculated model estimate, not radar/i)).toBeTruthy();
  });

  it("supports inline fleet filtering and explicit pagination in ScrollableSatelliteFleet", () => {
    const sampleItems: CompactOMMElement[] = Array.from({ length: 165 }, (_, idx) => ({
      noradCatId: 25000 + idx,
      objectName: idx === 5 ? "ISS (ZARYA)" : `TEST-SAT-${idx}`,
      objectId: `2026-${String(idx).padStart(3, "0")}A`,
      classification: idx === 5 ? "SPACE_STATION" : "ACTIVE_PAYLOAD",
      regime: "LEO",
      opsStatusCode: "+",
      owner: "ISS",
      launchDate: "2026-01-01",
      launchSite: "TTMTR",
      catalogGroup: "stations",
      epoch: "2026-11-30T02:29:40.434144",
      meanMotion: 15.5,
      eccentricity: 0.0007,
      inclinationDeg: 51.6,
      raOfAscNodeDeg: 100,
      argOfPericenterDeg: 50,
      meanAnomalyDeg: 20,
      bstar: 0.0001,
      meanMotionDot: 0.00001,
      meanMotionDdot: 0,
      classificationType: "U",
      ephemerisType: 0,
      elementSetNo: 999,
      revAtEpoch: 1000,
      periodMin: 92.8,
      apogeeKm: 420,
      perigeeKm: 416,
      semiMajorAxisKm: 6796,
      dataSource: "orbit_fixture",
      retrievedAtUtc: "2026-11-30T03:00:00Z",
    }));

    render(
      React.createElement(ScrollableSatelliteFleet, {
        items: sampleItems,
        selectedNoradId: null,
        onSelect: () => undefined,
      }),
    );

    expect(screen.getByText("150 / 165")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Show More/i })).toBeTruthy();
    const input = screen.getByPlaceholderText(/Filter fleet by name or NORAD ID/i);
    fireEvent.change(input, { target: { value: "ZARYA" } });
    expect(screen.getByText("1 objects")).toBeTruthy();
    expect(screen.getByText("ISS (ZARYA)")).toBeTruthy();
  });

  it("extracts API error detail cleanly for both JSON and non-JSON proxy error responses", async () => {
    const jsonRes = new Response(JSON.stringify({ detail: "Budget exceeded" }), {
      status: 413,
      headers: { "Content-Type": "application/json" },
    });
    expect(await parseApiErrorResponse(jsonRes, "Upload failed")).toBe("Budget exceeded");

    const htmlRes = new Response("<html><body>502 Bad Gateway</body></html>", {
      status: 502,
      headers: { "Content-Type": "text/html" },
    });
    expect(await parseApiErrorResponse(htmlRes, "Upload failed")).toContain("502 Bad Gateway");
  });
});
