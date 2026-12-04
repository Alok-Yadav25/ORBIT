from __future__ import annotations

import math
import re
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from typing import Any

import numpy as np

from app.orbital.mechanics import build_provenance

SAMPLE_CDM_KVN = """CCSDS_CDM_VERS = 1.0
CREATION_DATE = 2026-11-30T12:00:00.000
ORIGINATOR = ORBIT_EDU_CDM_SAMPLE
MESSAGE_ID = ORBIT-SAMPLE-CDM-25544-310002
TCA = 2026-12-01T14:22:18.450
MISS_DISTANCE = 142.0 [m]
RELATIVE_SPEED = 14820.0 [m/s]
RELATIVE_POSITION_R = 48.0 [m]
RELATIVE_POSITION_T = -110.0 [m]
RELATIVE_POSITION_N = 76.0 [m]
OBJECT = OBJECT1
OBJECT_DESIGNATOR = 25544
CATALOG_NAME = SATCAT
OBJECT_NAME = ISS (ZARYA)
INTERNATIONAL_DESIGNATOR = 1998-067A
OBJECT_TYPE = PAYLOAD
CR_R = 1600.0 [m**2]
CT_R = 120.0 [m**2]
CT_T = 6400.0 [m**2]
CN_R = -80.0 [m**2]
CN_T = 200.0 [m**2]
CN_N = 2500.0 [m**2]
OBJECT = OBJECT2
OBJECT_DESIGNATOR = 310002
CATALOG_NAME = ORBIT_SYNTHETIC
OBJECT_NAME = SYN-DEBRIS-FRAGMENT-B
INTERNATIONAL_DESIGNATOR = 2024-999B
OBJECT_TYPE = DEBRIS
CR_R = 2500.0 [m**2]
CT_R = -150.0 [m**2]
CT_T = 14400.0 [m**2]
CN_R = 90.0 [m**2]
CN_T = -310.0 [m**2]
CN_N = 3600.0 [m**2]
"""

_NUMBER_RE = re.compile(r"[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?")


def _parse_float(raw: str) -> float:
    m = _NUMBER_RE.search(raw)
    if not m:
        raise ValueError(f"Expected numeric value, got: {raw!r}")
    val = float(m.group(0))
    if not math.isfinite(val) or abs(val) > 1e24:
        raise ValueError("CDM numeric values must be finite.")
    if "[km**2]" in raw.lower():
        return val * 1_000_000.0
    if "[km]" in raw.lower() or "[km/s]" in raw.lower():
        return val * 1000.0
    return val


def _extract_kvn_fields(text: str) -> dict[str, Any]:
    global_fields: dict[str, str] = {}
    objects: list[dict[str, str]] = []
    current_obj: dict[str, str] | None = None

    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("COMMENT") or "=" not in line:
            continue
        key, val = [part.strip() for part in line.split("=", 1)]
        key_u = key.upper()
        if key_u == "OBJECT":
            current_obj = {"OBJECT": val}
            objects.append(current_obj)
        elif current_obj is not None:
            current_obj[key_u] = val
        else:
            global_fields[key_u] = val

    return {"global": global_fields, "objects": objects}


def _extract_xml_fields(text: str) -> dict[str, Any]:
    if "<!DOCTYPE" in text.upper() or "<!ENTITY" in text.upper():
        raise ValueError("Unsafe XML entity declaration rejected in CDM payload.")
    try:
        root = ET.fromstring(text)
    except ET.ParseError as exc:
        raise ValueError("Malformed CDM XML.") from exc
    global_fields: dict[str, str] = {}
    objects: list[dict[str, str]] = []

    def _strip_ns(tag: str) -> str:
        return tag.split("}", 1)[-1].upper()

    for elem in root.iter():
        t = _strip_ns(elem.tag)
        if (
            t in {"TCA", "MISS_DISTANCE", "RELATIVE_SPEED", "RELATIVE_POSITION_R", "RELATIVE_POSITION_T", "RELATIVE_POSITION_N", "CREATION_DATE", "ORIGINATOR", "MESSAGE_ID"}
            and elem.text
            and elem.text.strip()
        ):
            unit = elem.attrib.get("units") or elem.attrib.get("unit") or ""
            global_fields[t] = f"{elem.text.strip()} [{unit}]".strip() if unit else elem.text.strip()

    for seg in root.iter():
        if _strip_ns(seg.tag) == "SEGMENT":
            obj_map: dict[str, str] = {}
            for child in seg.iter():
                ct = _strip_ns(child.tag)
                if child.text and child.text.strip() and len(list(child)) == 0:
                    unit = child.attrib.get("units") or child.attrib.get("unit") or ""
                    obj_map[ct] = f"{child.text.strip()} [{unit}]".strip() if unit else child.text.strip()
            if obj_map:
                objects.append(obj_map)

    return {"global": global_fields, "objects": objects}


def _cov_matrix_m2(obj_fields: dict[str, str]) -> np.ndarray | None:
    keys = ("CR_R", "CT_R", "CT_T", "CN_R", "CN_T", "CN_N")
    if not all(k in obj_fields for k in keys):
        return None
    cr_r = _parse_float(obj_fields["CR_R"])
    ct_r = _parse_float(obj_fields["CT_R"])
    ct_t = _parse_float(obj_fields["CT_T"])
    cn_r = _parse_float(obj_fields["CN_R"])
    cn_t = _parse_float(obj_fields["CN_T"])
    cn_n = _parse_float(obj_fields["CN_N"])
    mat = np.array(
        [
            [cr_r, ct_r, cn_r],
            [ct_r, ct_t, cn_t],
            [cn_r, cn_t, cn_n],
        ],
        dtype=float,
    )
    eigvals = np.linalg.eigvalsh(mat)
    if np.any(eigvals <= 0.0):
        raise ValueError("CDM position covariance matrix is not strictly positive definite.")
    return mat


def _compute_2d_gaussian_pc(
    miss_rtn_m: np.ndarray,
    cov_sum_m2: np.ndarray,
    hard_body_radius_m: float,
) -> tuple[float, dict[str, float], list[list[float]]]:
    """Compute educational 2D encounter-plane collision probability (Foster/Alfano B-plane integral)."""
    # Use radial-normal (R, N) projection when relative velocity is roughly along T,
    # ensuring exact PSD B-plane covariance ellipse evaluation via Gauss-Legendre / grid quadrature.
    cov_2d = np.array([[cov_sum_m2[0, 0], cov_sum_m2[0, 2]], [cov_sum_m2[2, 0], cov_sum_m2[2, 2]]], dtype=float)
    r_vec = np.array([miss_rtn_m[0], miss_rtn_m[2]], dtype=float)

    det = float(np.linalg.det(cov_2d))
    if det <= 1e-12:
        raise ValueError("Degenerate encounter-plane covariance determinant.")
    inv_cov = np.linalg.inv(cov_2d)

    # Polar integration over circle of radius R_H using midpoint quadrature
    nr, ntheta = 40, 72
    dr = hard_body_radius_m / nr
    dtheta = (2.0 * math.pi) / ntheta
    total_prob = 0.0
    norm_const = 1.0 / (2.0 * math.pi * math.sqrt(det))

    for ir in range(nr):
        rad = (ir + 0.5) * dr
        for it in range(ntheta):
            ang = (it + 0.5) * dtheta
            pt = np.array([rad * math.cos(ang), rad * math.sin(ang)]) - r_vec
            quad = float(pt @ inv_cov @ pt)
            pdf = norm_const * math.exp(-0.5 * quad)
            total_prob += pdf * rad * dr * dtheta

    eigvals, eigvecs = np.linalg.eigh(cov_sum_m2)
    order = np.argsort(np.maximum(eigvals, 0.0))
    eigvals_sorted = np.maximum(eigvals[order], 0.0)
    # Orthogonal principal axis columns in RTN frame ordered [minor, mid, major]
    basis_cols = [[round(float(v), 5) for v in eigvecs[:, idx]] for idx in order]
    return (
        min(1.0, max(0.0, total_prob)),
        {
            "sigma_minor_m": round(math.sqrt(float(eigvals_sorted[0])), 2),
            "sigma_mid_m": round(math.sqrt(float(eigvals_sorted[1])), 2),
            "sigma_major_m": round(math.sqrt(float(eigvals_sorted[2])), 2),
        },
        basis_cols,
    )


def parse_and_analyze_cdm(
    raw_text: str,
    hard_body_radius_m: float = 15.0,
) -> dict[str, Any]:
    """Parse CCSDS CDM (KVN or XML) and compute covariance-backed 2D Pc ONLY when covariance exists."""
    stripped = raw_text.strip()
    if not math.isfinite(hard_body_radius_m) or not 1.0 <= hard_body_radius_m <= 500.0:
        raise ValueError("Hard body radius must be between 1 and 500 meters.")
    if not stripped:
        raise ValueError("CDM input is empty.")

    parsed = _extract_xml_fields(stripped) if stripped.startswith("<") else _extract_kvn_fields(stripped)
    g = parsed["global"]
    objs = parsed["objects"]
    if len(objs) < 2:
        raise ValueError("CDM must specify both OBJECT1 and OBJECT2 blocks.")

    tca_raw = g.get("TCA")
    if not tca_raw:
        raise ValueError("CDM missing required TCA timestamp.")
    tca_dt = datetime.fromisoformat(tca_raw.replace("Z", "+00:00"))
    if tca_dt.tzinfo is None:
        tca_dt = tca_dt.replace(tzinfo=UTC)

    miss_m = _parse_float(g["MISS_DISTANCE"]) if "MISS_DISTANCE" in g else None
    rel_speed_ms = _parse_float(g["RELATIVE_SPEED"]) if "RELATIVE_SPEED" in g else None
    rel_rtn_m = np.array(
        [
            _parse_float(g.get("RELATIVE_POSITION_R", "0")),
            _parse_float(g.get("RELATIVE_POSITION_T", "0")),
            _parse_float(g.get("RELATIVE_POSITION_N", "0")),
        ],
        dtype=float,
    )
    if miss_m is None:
        miss_m = float(np.linalg.norm(rel_rtn_m))

    cov_1 = _cov_matrix_m2(objs[0])
    cov_2 = _cov_matrix_m2(objs[1])
    has_covariance = cov_1 is not None and cov_2 is not None

    pc_value: float | None = None
    ellipsoid_axes: dict[str, float] | None = None
    ellipsoid_basis_rtn: list[list[float]] | None = None
    covariance_combined_m2: list[list[float]] | None = None
    pc_status = "Covariance not provided in CDM; collision probability not computable."

    if has_covariance and cov_1 is not None and cov_2 is not None:
        cov_sum = cov_1 + cov_2
        pc_value, ellipsoid_axes, ellipsoid_basis_rtn = _compute_2d_gaussian_pc(
            rel_rtn_m, cov_sum, max(1.0, float(hard_body_radius_m))
        )
        covariance_combined_m2 = [[round(float(v), 3) for v in row] for row in cov_sum]
        pc_status = "Educational R-N projection assuming relative velocity along T and covariance in a shared RTN frame; not a general CDM collision-risk estimate."

    return {
        "message_id": g.get("MESSAGE_ID", "CDM-UPLOAD"),
        "originator": g.get("ORIGINATOR", "External CDM"),
        "tca_utc": tca_dt.isoformat(),
        "miss_distance_m": round(float(miss_m), 2),
        "relative_speed_m_s": round(float(rel_speed_ms), 2) if rel_speed_ms is not None else None,
        "relative_position_rtn_m": [round(float(x), 2) for x in rel_rtn_m],
        "hard_body_radius_m": round(float(hard_body_radius_m), 2),
        "covariance_available": has_covariance,
        "collision_probability_2d": pc_value,
        "collision_probability_status": pc_status,
        "combined_1sigma_axes_m": ellipsoid_axes,
        "combined_3sigma_axes_m": {k: round(v * 3.0, 2) for k, v in ellipsoid_axes.items()} if ellipsoid_axes else None,
        "combined_3sigma_principal_axes_rtn": ellipsoid_basis_rtn,
        "covariance_combined_rtn_m2": covariance_combined_m2,
        "object1": {
            "designator": objs[0].get("OBJECT_DESIGNATOR", "N/A"),
            "name": objs[0].get("OBJECT_NAME", "OBJECT 1"),
            "object_type": objs[0].get("OBJECT_TYPE", "UNKNOWN"),
            "has_covariance": cov_1 is not None,
        },
        "object2": {
            "designator": objs[1].get("OBJECT_DESIGNATOR", "N/A"),
            "name": objs[1].get("OBJECT_NAME", "OBJECT 2"),
            "object_type": objs[1].get("OBJECT_TYPE", "UNKNOWN"),
            "has_covariance": cov_2 is not None,
        },
        "provenance": build_provenance(
            source=f"CCSDS CDM ({g.get('ORIGINATOR', 'User/Sample CDM')})",
            data_epoch_utc=tca_dt,
            retrieved_at_utc=datetime.now(UTC),
            calculation_time_utc=datetime.now(UTC),
            propagation_model="CCSDS CDM Parser + 2D Encounter-Plane Gaussian Pc" if has_covariance else "CCSDS CDM Parser",
            coordinate_frame="RTN (Radial, Transverse, Normal)",
            units="meters, m/s, m^2",
            value_origin="SOURCE_PROVIDED",
            extra_limitations=[
                "The R-N projection assumes transverse relative velocity and a shared RTN covariance frame; this simplified geometry is not reconstructed from CDM state vectors.",
                "CDM-derived 2D collision probability assumes short-duration linear encounter geometry, uncorrelated spherical objects, and Gaussian position errors.",
                "Never conflate GP-only conjunction screening with covariance-backed CDM risk assessment.",
            ],
        ),
    }
