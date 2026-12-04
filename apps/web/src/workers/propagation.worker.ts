/// <reference lib="webworker" />

import * as satellite from "satellite.js";
import type { CompactOMMElement } from "@orbit/contracts";

interface WorkerRecord {
  noradCatId: number;
  satrec: satellite.SatRec | null;
}

let records: WorkerRecord[] = [];
let generation = 0;

function toOmmRecord(item: CompactOMMElement): satellite.OMMJsonObject {
  return {
    OBJECT_NAME: item.objectName,
    OBJECT_ID: item.objectId ?? "",
    EPOCH: item.epoch.replace(/\+00:00$|Z$/, ""),
    MEAN_MOTION: item.meanMotion,
    ECCENTRICITY: item.eccentricity,
    INCLINATION: item.inclinationDeg,
    RA_OF_ASC_NODE: item.raOfAscNodeDeg,
    ARG_OF_PERICENTER: item.argOfPericenterDeg,
    MEAN_ANOMALY: item.meanAnomalyDeg,
    EPHEMERIS_TYPE: 0,
    CLASSIFICATION_TYPE: item.classificationType === "C" ? "C" : "U",
    NORAD_CAT_ID: item.noradCatId,
    ELEMENT_SET_NO: item.elementSetNo ?? 999,
    REV_AT_EPOCH: item.revAtEpoch ?? 0,
    BSTAR: item.bstar ?? 0,
    MEAN_MOTION_DOT: item.meanMotionDot ?? 0,
    MEAN_MOTION_DDOT: item.meanMotionDdot ?? 0,
  };
}

function computeGreenwichApparentSiderealTimeRad(date: Date): number {
  const gmstRad = satellite.gstime(date);
  const julianDaysSinceJ2000 = date.getTime() / 86400000.0 + 2440587.5 - 2451545.0;
  const omegaRad = ((125.04 - 0.052954 * julianDaysSinceJ2000) * Math.PI) / 180.0;
  const meanSunLonRad = ((280.47 + 0.98565 * julianDaysSinceJ2000) * Math.PI) / 180.0;
  const epsRad = ((23.4393 - 0.0000004 * julianDaysSinceJ2000) * Math.PI) / 180.0;
  // First-order IAU 1980 equation of equinoxes (~0.004 deg closer to ITRF vs pure GMST)
  const deltaPsiHours = -0.000319 * Math.sin(omegaRad) - 0.000024 * Math.sin(2.0 * meanSunLonRad);
  const eqEquinoxRad = (deltaPsiHours * Math.cos(epsRad) * Math.PI) / 12.0;
  return gmstRad + eqEquinoxRad;
}

function propagateBatch(timestampMs: number): Float64Array {
  // Stride = 8: [ecefX_m, ecefY_m, ecefZ_m, latDeg, lonDeg, altKm, speedKmS, validFlag]
  // Uses Float64Array to avoid meter-scale quantization at GEO/super-GEO radii.
  const stride = 8;
  const out = new Float64Array(records.length * stride);
  const date = new Date(timestampMs);
  const gast = computeGreenwichApparentSiderealTimeRad(date);

  for (let i = 0; i < records.length; i++) {
    const base = i * stride;
    const satrec = records[i].satrec;
    if (!satrec) continue;
    const pv = satellite.propagate(satrec, date);
    if (!pv || !pv.position || !pv.velocity || typeof pv.position === "boolean") {
      out[base + 7] = 0;
      continue;
    }

    const posEci = pv.position;
    const velEci = pv.velocity;
    if (
      !Number.isFinite(posEci.x) ||
      !Number.isFinite(posEci.y) ||
      !Number.isFinite(posEci.z)
    ) {
      out[base + 7] = 0;
      continue;
    }

    const posEcf = satellite.eciToEcf(posEci, gast);
    const geo = satellite.eciToGeodetic(posEci, gast);
    const speedKmS = Math.hypot(velEci.x, velEci.y, velEci.z);

    out[base + 0] = posEcf.x * 1000.0;
    out[base + 1] = posEcf.y * 1000.0;
    out[base + 2] = posEcf.z * 1000.0;
    out[base + 3] = satellite.degreesLat(geo.latitude);
    out[base + 4] = satellite.degreesLong(geo.longitude);
    out[base + 5] = geo.height;
    out[base + 6] = speedKmS;
    out[base + 7] = 1;
  }
  return out;
}

self.onmessage = (event: MessageEvent) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "INIT") {
    generation = msg.generation;
    const items = (msg.items || []) as CompactOMMElement[];
    records = [];
    let failed = 0;
    for (const item of items) {
      try {
        const satrec = satellite.json2satrec(toOmmRecord(item));
        records.push({ noradCatId: item.noradCatId, satrec });
      } catch {
        // Keep the input index so later satellites retain the correct labels.
        records.push({ noradCatId: item.noradCatId, satrec: null });
        failed += 1;
      }
    }
    self.postMessage({
      type: "READY",
      count: records.length,
      failed,
      generation,
    });
    return;
  }

  if (msg.type === "PROPAGATE") {
    const timestampMs = Number.isFinite(msg.timestampMs) ? msg.timestampMs : Date.now();
    const t0 = performance.now();
    const buffer = propagateBatch(timestampMs);
    const elapsedMs = performance.now() - t0;
    self.postMessage(
      {
        type: "POSITIONS",
        generation,
        timestampMs,
        count: records.length,
        elapsedMs,
        buffer: buffer.buffer,
      },
      [buffer.buffer],
    );
  }
};
