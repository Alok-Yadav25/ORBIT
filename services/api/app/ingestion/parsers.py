from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import re
from datetime import UTC, datetime
from typing import Any

from sgp4.api import Satrec

from app.orbital.mechanics import compute_two_body_characteristics

ACTIVE_CATALOG_GROUPS = {
    "active",
    "stations",
    "weather",
    "science",
    "gnss",
    "geo",
    "starlink",
    "oneweb",
    "gps-ops",
    "galileo",
    "glo-ops",
    "beidou",
}

DEBRIS_CATALOG_GROUPS = {
    "cosmos-2251-debris",
    "fengyun-1c-debris",
    "iridium-33-debris",
}

INTDES_RE = re.compile(r"^[0-9]{4}-[0-9]{3}[A-Z0-9]{0,5}$", re.IGNORECASE)


def parse_finite_float(raw: Any, field: str, default: float | None = None) -> float:
    text = str(raw).strip() if raw is not None else ""
    if text == "":
        if default is not None:
            return default
        raise ValueError(f"Missing required numeric field '{field}'")
    value = float(text)
    if not math.isfinite(value):
        raise ValueError(f"Non-finite numeric value for '{field}'")
    return value


def parse_epoch_utc(raw: Any) -> datetime:
    text = str(raw or "").strip()
    if not text:
        raise ValueError("Missing EPOCH")
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    dt = datetime.fromisoformat(text)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def classify_object_from_metadata(
    satcat_row: dict[str, str] | None,
    catalog_group: str | None,
) -> str:
    """Classify object using official SATCAT metadata and documented catalog groups (never name guessing)."""
    group = (catalog_group or "").lower()
    if group == "stations":
        return "SPACE_STATION"

    if satcat_row:
        obj_type = (satcat_row.get("OBJECT_TYPE") or "").strip().upper()
        ops = (satcat_row.get("OPS_STATUS_CODE") or "").strip().upper()
        if obj_type == "R/B":
            return "ROCKET_BODY"
        if obj_type == "DEB":
            return "DEBRIS"
        if obj_type == "PAY":
            if ops in {"-", "D"}:
                return "INACTIVE_PAYLOAD"
            if ops in {"+", "P", "B", "S", "X"}:
                return "ACTIVE_PAYLOAD"
            if group in ACTIVE_CATALOG_GROUPS:
                return "ACTIVE_PAYLOAD"
            return "INACTIVE_PAYLOAD"
        if obj_type == "UNK":
            return "UNKNOWN"

    if group in DEBRIS_CATALOG_GROUPS:
        return "DEBRIS"
    if group in ACTIVE_CATALOG_GROUPS:
        return "ACTIVE_PAYLOAD"
    return "UNKNOWN"


def canonical_record_hash(
    norad_cat_id: int,
    epoch_utc: datetime,
    mean_motion: float,
    eccentricity: float,
    inclination_deg: float,
    raan_deg: float,
    argp_deg: float,
    ma_deg: float,
    bstar: float,
    source_format: str,
    mean_motion_dot: float = 0.0,
    mean_motion_ddot: float = 0.0,
    ephemeris_type: int = 0,
    element_set_no: int = 999,
    rev_at_epoch: int = 0,
) -> str:
    # JSON preserves round-trip float precision; derivative and element metadata must not
    # be silently replaced by an older deduplicated record.
    payload = json.dumps([
        norad_cat_id, epoch_utc.isoformat(), mean_motion, eccentricity, inclination_deg,
        raan_deg, argp_deg, ma_deg, bstar, source_format, mean_motion_dot,
        mean_motion_ddot, ephemeris_type, element_set_no, rev_at_epoch,
    ], separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def validate_and_normalize_omm_row(
    row: dict[str, Any],
    catalog_group: str = "general",
    satcat_lookup: dict[int, dict[str, str]] | None = None,
    source_format: str = "OMM_CSV",
) -> dict[str, Any]:
    """Validate and normalize a single CCSDS OMM dict/CSV row; raises ValueError on invalid records."""
    cat_raw = str(row.get("NORAD_CAT_ID", "")).strip()
    if not cat_raw.isdigit():
        raise ValueError(f"Invalid NORAD_CAT_ID: {cat_raw!r}")
    norad_cat_id = int(cat_raw)
    if norad_cat_id < 1 or norad_cat_id > 999_999_999:
        raise ValueError(f"Out-of-range NORAD_CAT_ID: {norad_cat_id}")

    object_name = str(row.get("OBJECT_NAME", "")).strip()
    if not object_name or len(object_name) > 160:
        raise ValueError("OBJECT_NAME must contain 1 to 160 characters")

    object_id = str(row.get("OBJECT_ID", "")).strip() or None
    if object_id and len(object_id) > 32:
        raise ValueError(f"Invalid OBJECT_ID length: {object_id}")

    epoch_dt = parse_epoch_utc(row.get("EPOCH"))
    mean_motion = parse_finite_float(row.get("MEAN_MOTION"), "MEAN_MOTION")
    eccentricity = parse_finite_float(row.get("ECCENTRICITY"), "ECCENTRICITY")
    inclination = parse_finite_float(row.get("INCLINATION"), "INCLINATION")
    raan = parse_finite_float(row.get("RA_OF_ASC_NODE"), "RA_OF_ASC_NODE") % 360.0
    argp = parse_finite_float(row.get("ARG_OF_PERICENTER"), "ARG_OF_PERICENTER") % 360.0
    mean_anomaly = parse_finite_float(row.get("MEAN_ANOMALY"), "MEAN_ANOMALY") % 360.0
    bstar = parse_finite_float(row.get("BSTAR"), "BSTAR", default=0.0)
    mm_dot = parse_finite_float(row.get("MEAN_MOTION_DOT"), "MEAN_MOTION_DOT", default=0.0)
    mm_ddot = parse_finite_float(row.get("MEAN_MOTION_DDOT"), "MEAN_MOTION_DDOT", default=0.0)

    if not (0.001 <= mean_motion <= 25.0):
        raise ValueError(f"MEAN_MOTION out of physical bounds: {mean_motion}")
    if not (0.0 <= eccentricity < 1.0):
        raise ValueError(f"ECCENTRICITY out of closed-orbit bounds [0,1): {eccentricity}")
    if not (0.0 <= inclination <= 180.0):
        raise ValueError(f"INCLINATION out of bounds [0,180]: {inclination}")
    if abs(bstar) > 10.0:
        raise ValueError(f"BSTAR magnitude implausible: {bstar}")

    ephemeris_type = int(float(row.get("EPHEMERIS_TYPE") or 0))
    classification_type = (str(row.get("CLASSIFICATION_TYPE") or "U").strip() or "U")[:8]
    element_set_no = int(float(row.get("ELEMENT_SET_NO") or 999))
    rev_at_epoch = int(float(row.get("REV_AT_EPOCH") or 0))

    summary = compute_two_body_characteristics(mean_motion, eccentricity, inclination)
    satcat_row = satcat_lookup.get(norad_cat_id) if satcat_lookup else None
    classification = classify_object_from_metadata(satcat_row, catalog_group)

    normalized_raw = {
        "OBJECT_NAME": object_name,
        "OBJECT_ID": object_id or "",
        "EPOCH": epoch_dt.strftime("%Y-%m-%dT%H:%M:%S.%f"),
        "MEAN_MOTION": mean_motion,
        "ECCENTRICITY": eccentricity,
        "INCLINATION": inclination,
        "RA_OF_ASC_NODE": raan,
        "ARG_OF_PERICENTER": argp,
        "MEAN_ANOMALY": mean_anomaly,
        "EPHEMERIS_TYPE": ephemeris_type,
        "CLASSIFICATION_TYPE": classification_type,
        "NORAD_CAT_ID": norad_cat_id,
        "ELEMENT_SET_NO": element_set_no,
        "REV_AT_EPOCH": rev_at_epoch,
        "BSTAR": bstar,
        "MEAN_MOTION_DOT": mm_dot,
        "MEAN_MOTION_DDOT": mm_ddot,
    }

    return {
        "norad_cat_id": norad_cat_id,
        "object_name": object_name,
        "object_id": object_id,
        "classification": classification,
        "satcat_row": satcat_row,
        "catalog_group": catalog_group,
        "epoch": epoch_dt,
        "mean_motion": mean_motion,
        "eccentricity": eccentricity,
        "inclination_deg": inclination,
        "ra_of_asc_node_deg": raan,
        "arg_of_pericenter_deg": argp,
        "mean_anomaly_deg": mean_anomaly,
        "bstar": bstar,
        "mean_motion_dot": mm_dot,
        "mean_motion_ddot": mm_ddot,
        "ephemeris_type": ephemeris_type,
        "classification_type": classification_type,
        "element_set_no": element_set_no,
        "rev_at_epoch": rev_at_epoch,
        "period_min": summary["period_min"],
        "semi_major_axis_km": summary["semi_major_axis_km"],
        "apogee_km": summary["apogee_km"],
        "perigee_km": summary["perigee_km"],
        "regime": summary["regime"],
        "source_format": source_format,
        "record_hash": canonical_record_hash(
            norad_cat_id,
            epoch_dt,
            mean_motion,
            eccentricity,
            inclination,
            raan,
            argp,
            mean_anomaly,
            bstar,
            source_format,
            mm_dot,
            mm_ddot,
            ephemeris_type,
            element_set_no,
            rev_at_epoch,
        ),
        "raw_record_json": normalized_raw,
    }


def parse_omm_csv_text(
    csv_text: str,
    catalog_group: str = "general",
    satcat_lookup: dict[int, dict[str, str]] | None = None,
    source_format: str = "OMM_CSV",
) -> tuple[list[dict[str, Any]], list[str]]:
    """Parse OMM CSV content, isolating malformed records without discarding valid records."""
    reader = csv.DictReader(io.StringIO(csv_text))
    valid_records: list[dict[str, Any]] = []
    warnings: list[str] = []

    for idx, row in enumerate(reader, start=2):
        try:
            valid_records.append(
                validate_and_normalize_omm_row(
                    row,
                    catalog_group=catalog_group,
                    satcat_lookup=satcat_lookup,
                    source_format=source_format,
                )
            )
        except Exception as exc:
            if len(warnings) < 50:
                warnings.append(f"Row {idx} rejected: {exc}")

    return valid_records, warnings


def parse_tle_text(
    tle_text: str,
    catalog_group: str = "user-upload",
    satcat_lookup: dict[int, dict[str, str]] | None = None,
) -> tuple[list[dict[str, Any]], list[str]]:
    """Parse 2LE or 3LE text records via sgp4.api.Satrec.twoline2rv into normalized OMM records."""
    lines = [line.rstrip("\r\n") for line in tle_text.splitlines() if line.strip()]
    valid_records: list[dict[str, Any]] = []
    warnings: list[str] = []
    i = 0

    while i < len(lines):
        line = lines[i]
        if line.startswith("1 ") and i + 1 < len(lines) and lines[i + 1].startswith("2 "):
            name = "UNKNOWN OBJECT"
            l1, l2 = lines[i], lines[i + 1]
            i += 2
        elif not line.startswith(("1 ", "2 ")) and i + 2 < len(lines) and lines[i + 1].startswith("1 ") and lines[i + 2].startswith("2 "):
            name = line.strip()
            if name.startswith("0 "):
                name = name[2:].strip()
            l1, l2 = lines[i + 1], lines[i + 2]
            i += 3
        else:
            if len(warnings) < 50:
                warnings.append(f"Skipping unrecognized TLE line {i + 1}: {line[:40]}")
            i += 1
            continue

        try:
            sat = Satrec.twoline2rv(l1, l2)
            # Convert epochyr + epochdays -> UTC datetime
            year = 2000 + sat.epochyr if sat.epochyr < 57 else 1900 + sat.epochyr
            from datetime import timedelta

            epoch_dt = datetime(year, 1, 1, tzinfo=UTC) + timedelta(days=float(sat.epochdays) - 1.0)
            rad_to_deg = 180.0 / math.pi
            mean_motion_rev_day = float(sat.no_kozai) * 1440.0 / (2.0 * math.pi)
            intdes_raw = sat.intldesg.strip()
            object_id = ""
            if len(intdes_raw) >= 5 and intdes_raw[:2].isdigit():
                yr2 = int(intdes_raw[:2])
                full_yr = 2000 + yr2 if yr2 < 57 else 1900 + yr2
                object_id = f"{full_yr}-{intdes_raw[2:]}"

            omm_row = {
                "OBJECT_NAME": name,
                "OBJECT_ID": object_id,
                "EPOCH": epoch_dt.strftime("%Y-%m-%dT%H:%M:%S.%f"),
                "MEAN_MOTION": mean_motion_rev_day,
                "ECCENTRICITY": float(sat.ecco),
                "INCLINATION": float(sat.inclo) * rad_to_deg,
                "RA_OF_ASC_NODE": float(sat.nodeo) * rad_to_deg,
                "ARG_OF_PERICENTER": float(sat.argpo) * rad_to_deg,
                "MEAN_ANOMALY": float(sat.mo) * rad_to_deg,
                "EPHEMERIS_TYPE": int(sat.ephtype),
                "CLASSIFICATION_TYPE": str(sat.classification or "U"),
                "NORAD_CAT_ID": int(sat.satnum),
                "ELEMENT_SET_NO": int(sat.elnum),
                "REV_AT_EPOCH": int(sat.revnum),
                "BSTAR": float(sat.bstar),
                "MEAN_MOTION_DOT": float(sat.ndot) * (1440.0 * 1440.0) / (2.0 * math.pi),
                "MEAN_MOTION_DDOT": float(sat.nddot) * (1440.0**3) / (2.0 * math.pi),
            }
            valid_records.append(
                validate_and_normalize_omm_row(
                    omm_row,
                    catalog_group=catalog_group,
                    satcat_lookup=satcat_lookup,
                    source_format="TLE",
                )
            )
        except Exception as exc:
            if len(warnings) < 50:
                warnings.append(f"Rejected TLE for {name}: {exc}")

    return valid_records, warnings


def parse_uploaded_orbital_file(
    raw_bytes: bytes,
    filename: str,
    satcat_lookup: dict[int, dict[str, str]] | None = None,
) -> tuple[list[dict[str, Any]], list[str]]:
    """Safely parse user-uploaded historical OMM CSV, OMM JSON, or legacy TLE/3LE."""
    text = raw_bytes.decode("utf-8", errors="replace")
    lower = filename.lower()
    if lower.endswith(".json"):
        try:
            data = json.loads(text)
        except RecursionError as exc:
            raise ValueError("OMM JSON nesting is too deep.") from exc
        if isinstance(data, list):
            rows = data
        elif isinstance(data, dict):
            rows = data.get("records")
        else:
            raise ValueError("OMM JSON must be an array or an object containing a records array.")
        if not isinstance(rows, list):
            raise ValueError("OMM JSON records must be an array.")
        valid: list[dict[str, Any]] = []
        warnings: list[str] = []
        for idx, row in enumerate(rows):
            try:
                valid.append(
                    validate_and_normalize_omm_row(
                        row,
                        catalog_group="user-upload",
                        satcat_lookup=satcat_lookup,
                        source_format="OMM_JSON",
                    )
                )
            except Exception as exc:
                if len(warnings) < 50:
                    warnings.append(f"JSON item {idx} rejected: {exc}")
        return valid, warnings

    first_nonempty = next((ln.strip() for ln in text.splitlines() if ln.strip()), "")
    if "NORAD_CAT_ID" in first_nonempty and "MEAN_MOTION" in first_nonempty:
        return parse_omm_csv_text(text, catalog_group="user-upload", satcat_lookup=satcat_lookup, source_format="OMM_CSV")

    return parse_tle_text(text, catalog_group="user-upload", satcat_lookup=satcat_lookup)
