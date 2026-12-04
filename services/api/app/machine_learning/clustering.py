from __future__ import annotations

import time
from datetime import UTC, datetime
from typing import Any, Literal

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.analytics.engine import resolve_snapshot
from app.models.entities import OrbitalElement, SnapshotMembership, SpaceObject
from app.orbital.mechanics import build_provenance


def run_experimental_clustering(
    db: Session,
    algorithm: Literal["kmeans", "dbscan", "isolation_forest"] = "kmeans",
    n_clusters: int = 5,
    sample_limit: int = 1500,
    snapshot_id: int | None = None,
    eps: float = 0.55,
    min_samples: int = 12,
    contamination: float = 0.03,
) -> dict[str, Any]:
    """Run exploratory ML clustering/outlier detection on interpretable orbital features.

    Features: inclination_deg, log10(period_min), eccentricity, log10(mean_altitude_km + 100).
    Explicitly marked experimental exploratory analytics — never used to replace SGP4 or label collision risk.
    """
    t0 = time.perf_counter()
    # Keep the optional ML stack out of startup/ordinary catalog requests.
    from sklearn.cluster import DBSCAN, KMeans
    from sklearn.decomposition import PCA
    from sklearn.ensemble import IsolationForest
    from sklearn.metrics import silhouette_score
    from sklearn.preprocessing import StandardScaler

    snap = resolve_snapshot(db, snapshot_id)
    if snap is None:
        raise ValueError("No dataset snapshot available for ML clustering.")

    bounded_limit = max(50, min(3000, int(sample_limit)))
    stmt = (
        select(SpaceObject, OrbitalElement)
        .join(SnapshotMembership, SnapshotMembership.norad_cat_id == SpaceObject.norad_cat_id)
        .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
        .where(SnapshotMembership.snapshot_id == snap.id)
        .order_by(SpaceObject.norad_cat_id.asc())
    )
    all_rows = list(db.execute(stmt).all())
    if len(all_rows) < 15:
        raise ValueError("At least 15 orbital objects are required for exploratory clustering.")

    if len(all_rows) <= bounded_limit:
        rows = all_rows
    else:
        # Regime-stratified deterministic sampling across entire snapshot rather than lowest NORAD IDs
        by_regime: dict[str, list[Any]] = {}
        for row in all_rows:
            by_regime.setdefault(row[1].regime, []).append(row)
        rows = []
        total_all = len(all_rows)
        for reg_rows in by_regime.values():
            target_n = max(1, round(bounded_limit * len(reg_rows) / total_all))
            step = max(1, len(reg_rows) // target_n)
            rows.extend(reg_rows[::step][:target_n])
        rows = rows[:bounded_limit]

    features = []
    meta = []
    for obj, elem in rows:
        mean_alt = max(100.0, 0.5 * (elem.perigee_km + elem.apogee_km))
        features.append(
            [
                float(elem.inclination_deg),
                float(np.log10(max(1.0, elem.period_min))),
                float(elem.eccentricity),
                float(np.log10(mean_alt + 100.0)),
            ]
        )
        meta.append(
            {
                "norad_cat_id": obj.norad_cat_id,
                "object_name": obj.object_name,
                "classification": obj.classification,
                "regime": elem.regime,
                "inclination_deg": round(elem.inclination_deg, 2),
                "period_min": round(elem.period_min, 2),
                "eccentricity": round(elem.eccentricity, 5),
                "mean_altitude_km": round(mean_alt, 2),
            }
        )

    x_raw = np.array(features, dtype=float)
    scaler = StandardScaler()
    x_scaled = scaler.fit_transform(x_raw)

    pca = PCA(n_components=2, random_state=42)
    x_pca = pca.fit_transform(x_scaled)

    labels: np.ndarray
    silhouette: float | None = None
    extra_metrics: dict[str, Any] = {}

    if algorithm == "kmeans":
        k = max(2, min(10, int(n_clusters), len(rows) - 1))
        model = KMeans(n_clusters=k, n_init=10, random_state=42)
        labels = model.fit_predict(x_scaled)
        if len(set(labels)) > 1:
            silhouette = round(float(silhouette_score(x_scaled, labels)), 4)
        extra_metrics["inertia"] = round(float(model.inertia_), 2)
        extra_metrics["n_clusters"] = k
    elif algorithm == "dbscan":
        model = DBSCAN(eps=float(eps), min_samples=max(3, int(min_samples)))
        labels = model.fit_predict(x_scaled)
        non_noise = labels != -1
        unique_non_noise = set(labels[non_noise])
        if len(unique_non_noise) >= 2 and int(np.sum(non_noise)) > len(unique_non_noise):
            silhouette = round(float(silhouette_score(x_scaled[non_noise], labels[non_noise])), 4)
        extra_metrics["eps"] = float(eps)
        extra_metrics["min_samples"] = int(min_samples)
        extra_metrics["noise_points"] = int(np.sum(labels == -1))
    else:
        iso = IsolationForest(contamination=min(0.2, max(0.01, float(contamination))), random_state=42)
        raw_pred = iso.fit_predict(x_scaled)  # -1 outlier, 1 inlier
        scores = iso.decision_function(x_scaled)
        labels = np.where(raw_pred == -1, -1, 0)
        extra_metrics["outlier_count"] = int(np.sum(raw_pred == -1))
        extra_metrics["inlier_count"] = int(np.sum(raw_pred == 1))
        extra_metrics["mean_decision_score"] = round(float(np.mean(scores)), 4)

    # Summarize clusters
    cluster_summaries = []
    for cid in sorted(set(int(v) for v in labels)):
        mask = labels == cid
        idxs = np.where(mask)[0]
        sub_meta = [meta[i] for i in idxs]
        label_name = (
            "Statistical Outliers"
            if cid == -1 and algorithm == "isolation_forest"
            else ("Unclustered Noise" if cid == -1 else f"Cluster {cid}")
        )
        cluster_summaries.append(
            {
                "cluster_id": cid,
                "label": label_name,
                "count": int(len(idxs)),
                "mean_inclination_deg": round(float(np.mean([m["inclination_deg"] for m in sub_meta])), 2),
                "mean_period_min": round(float(np.mean([m["period_min"] for m in sub_meta])), 2),
                "mean_eccentricity": round(float(np.mean([m["eccentricity"] for m in sub_meta])), 5),
                "mean_altitude_km": round(float(np.mean([m["mean_altitude_km"] for m in sub_meta])), 2),
                "sample_objects": [m["object_name"] for m in sub_meta[:5]],
            }
        )

    points = []
    for idx, m in enumerate(meta):
        points.append(
            {
                **m,
                "cluster_id": int(labels[idx]),
                "pca_x": round(float(x_pca[idx, 0]), 4),
                "pca_y": round(float(x_pca[idx, 1]), 4),
            }
        )

    duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "experimental": True,
        "snapshot_id": snap.id,
        "snapshot_label": snap.snapshot_label,
        "algorithm": algorithm,
        "sample_size": len(rows),
        "sampling_strategy": "Stratified uniform stride across orbital regimes",
        "features_used": ["inclination_deg", "log10(period_min)", "eccentricity", "log10(mean_altitude_km + 100)"],
        "pca_explained_variance_ratio": [round(float(v), 4) for v in pca.explained_variance_ratio_],
        "silhouette_score": silhouette,
        "metrics": extra_metrics,
        "clusters": cluster_summaries,
        "points": points[:800],  # Cap scatter points returned to UI for crisp rendering
        "duration_ms": duration_ms,
        "scientific_limitations": [
            "Experimental ML Lab for exploratory orbital population structure only.",
            "Statistical outliers represent uncommon combinations of orbital elements (such as GTO, Molniya, or transfer trajectories), NOT operational damage, malfunction, or collision danger.",
            "ML clustering never replaces deterministic SGP4 propagation or physical conjunction physics.",
        ],
        "provenance": build_provenance(
            source=f"ORBIT Experimental ML Lab ({algorithm})",
            data_epoch_utc=snap.source_updated_at,
            retrieved_at_utc=snap.retrieved_at,
            calculation_time_utc=datetime.now(UTC),
            propagation_model="StandardScaler + PCA + scikit-learn",
            coordinate_frame="Orbital Element Parameter Space",
            units="degrees, minutes, dimensionless eccentricity, km",
            value_origin="APPROXIMATE_DERIVED",
        ),
    }
