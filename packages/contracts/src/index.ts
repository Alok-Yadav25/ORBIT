/**
 * Shared scientific and API contracts for ORBIT.
 * Keeps frontend workers, UI components, and backend schemas aligned on units,
 * coordinate frames, classifications, and provenance metadata.
 */

export type ObjectClassification =
  | "SPACE_STATION"
  | "ACTIVE_PAYLOAD"
  | "INACTIVE_PAYLOAD"
  | "ROCKET_BODY"
  | "DEBRIS"
  | "UNKNOWN";

export type OrbitalRegime =
  | "LEO"
  | "MEO"
  | "GEO"
  | "GEOSTATIONARY_LIKE"
  | "HEO"
  | "OTHER";

export type ValueOrigin =
  | "SOURCE_PROVIDED"
  | "CALCULATED_MODEL_ESTIMATE"
  | "APPROXIMATE_DERIVED"
  | "HYPOTHETICAL_SIMULATION"
  | "UNKNOWN";

export type ClockMode =
  | "CURRENT_TIME_PROPAGATION"
  | "HISTORICAL_SNAPSHOT"
  | "FUTURE_MODEL_ESTIMATE"
  | "HYPOTHETICAL_SIMULATION";

export interface ScientificProvenance {
  source: string;
  dataEpochUtc: string | null;
  retrievedAtUtc: string | null;
  calculationTimeUtc: string;
  propagationModel: string;
  coordinateFrame: string;
  units: string;
  valueOrigin: ValueOrigin;
  assumptions: string[];
  limitations: string[];
  staleWarning: string | null;
}

export interface CompactOMMElement {
  noradCatId: number;
  objectName: string;
  objectId: string | null;
  classification: ObjectClassification;
  regime: OrbitalRegime;
  opsStatusCode: string | null;
  owner: string | null;
  launchDate: string | null;
  launchSite: string | null;
  catalogGroup: string | null;
  epoch: string;
  meanMotion: number; // rev/day
  eccentricity: number;
  inclinationDeg: number;
  raOfAscNodeDeg: number;
  argOfPericenterDeg: number;
  meanAnomalyDeg: number;
  bstar: number;
  meanMotionDot: number;
  meanMotionDdot: number;
  classificationType?: string;
  ephemerisType: number;
  elementSetNo: number;
  revAtEpoch: number;
  periodMin: number;
  apogeeKm: number;
  perigeeKm: number;
  semiMajorAxisKm: number;
  dataSource: string;
  retrievedAtUtc: string | null;
}

export interface PropagatedState {
  noradCatId: number;
  timestampUtc: string;
  temePositionKm: [number, number, number];
  temeVelocityKmS: [number, number, number];
  ecefPositionKm: [number, number, number];
  latitudeDeg: number;
  longitudeDeg: number;
  altitudeKm: number;
  speedKmS: number;
  valid: boolean;
  error: string | null;
}
