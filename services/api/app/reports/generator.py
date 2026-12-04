from __future__ import annotations

import csv
import io
import json
from datetime import UTC, datetime
from typing import Any
from xml.sax.saxutils import escape

from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.shapes import Drawing, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.analytics.engine import (
    compute_catalog_overview,
    compute_debris_intelligence,
    resolve_snapshot,
)
from app.coordinates.frames import ensure_utc
from app.models.entities import GeneratedReport, OrbitalElement, SnapshotMembership, SpaceObject


def build_report_payload(
    db: Session,
    report_type: str = "catalog_overview",
    norad_cat_id: int | None = None,
    snapshot_id: int | None = None,
    simulation_summary: dict[str, Any] | None = None,
    conjunction_summary: dict[str, Any] | None = None,
) -> dict[str, Any]:
    overview = compute_catalog_overview(db, snapshot_id)
    debris = compute_debris_intelligence(db, snapshot_id)
    snap = resolve_snapshot(db, snapshot_id)

    if report_type == "object_profile" and norad_cat_id is None:
        raise ValueError("Selected Object Profile report requires a valid norad_cat_id.")

    selected_obj: dict[str, Any] | None = None
    if norad_cat_id is not None and snap is not None:
        row = db.execute(
            select(SpaceObject, OrbitalElement)
            .join(SnapshotMembership, SnapshotMembership.norad_cat_id == SpaceObject.norad_cat_id)
            .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
            .where(SnapshotMembership.snapshot_id == snap.id, SpaceObject.norad_cat_id == norad_cat_id)
        ).first()
        if row is not None:
            obj, elem = row
            selected_obj = {
                "norad_cat_id": obj.norad_cat_id,
                "object_name": obj.object_name,
                "object_id": obj.object_id,
                "classification": obj.classification,
                "owner": obj.owner,
                "launch_date": obj.launch_date,
                "regime": elem.regime,
                "epoch_utc": ensure_utc(elem.epoch).isoformat(),
                "mean_motion_rev_day": elem.mean_motion,
                "eccentricity": elem.eccentricity,
                "inclination_deg": elem.inclination_deg,
                "period_min": round(elem.period_min, 3),
                "perigee_km": round(elem.perigee_km, 2),
                "apogee_km": round(elem.apogee_km, 2),
                "semi_major_axis_km": round(elem.semi_major_axis_km, 2),
            }
    if report_type == "object_profile" and selected_obj is None:
        raise ValueError(f"Object NORAD {norad_cat_id} was not found in the active snapshot for report generation.")

    return {
        "title": f"ORBIT Research Report — {report_type.replace('_', ' ').title()}",
        "report_type": report_type,
        "generated_at_utc": datetime.now(UTC).isoformat(),
        "snapshot": overview.get("snapshot"),
        "catalog_totals": overview.get("totals"),
        "regime_distribution": overview.get("regime_distribution"),
        "debris_summary": debris.get("summary") if debris.get("available") else None,
        "selected_object": selected_obj,
        "simulation_summary": simulation_summary,
        "conjunction_summary": conjunction_summary,
        "sources": [
            "CelesTrak General Perturbations (GP/OMM)",
            "CelesTrak Satellite Catalog (SATCAT)",
            "SGP4 Propagation via Skyfield & python-sgp4",
        ],
        "scientific_limitations": [
            "ORBIT is an educational research platform, not an operational collision-avoidance or spacecraft navigation system.",
            "Positions and orbits represent SGP4 model estimates derived from public GP epochs, not live radar tracking.",
            "Public GP catalogs omit covariance and sub-catalog small debris populations.",
        ],
    }


def render_report_bytes(
    db: Session,
    payload: dict[str, Any],
    export_format: str,
    snapshot_id: int | None = None,
) -> tuple[bytes, str, str]:
    fmt = export_format.lower()
    if fmt == "json":
        data = json.dumps(payload, indent=2).encode("utf-8")
        media = "application/json"
        ext = "json"
    elif fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)

        def write_row(values: list[Any]) -> None:
            # Spreadsheet programs execute formula-like text even in quoted CSV cells.
            writer.writerow([
                "'" + value if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@", "\t", "\r")) else value
                for value in values
            ])

        write_row(["Section", "Metric", "Value"])
        write_row(["Metadata", "Title", payload["title"]])
        write_row(["Metadata", "Generated UTC", payload["generated_at_utc"]])
        if payload.get("snapshot"):
            write_row(["Snapshot", "Label", payload["snapshot"]["label"]])
            write_row(["Snapshot", "Retrieved UTC", payload["snapshot"]["retrieved_at"]])
        if payload.get("catalog_totals"):
            for k, v in payload["catalog_totals"].items():
                write_row(["Catalog Totals", k, v])
        if payload.get("selected_object"):
            for k, v in payload["selected_object"].items():
                write_row(["Selected Object", k, v])
        for lim in payload["scientific_limitations"]:
            write_row(["Limitation", "Note", lim])
        data = buf.getvalue().encode("utf-8")
        media = "text/csv"
        ext = "csv"
    elif fmt == "pdf":
        pdf_buf = io.BytesIO()
        doc = SimpleDocTemplate(pdf_buf, pagesize=letter, title=payload["title"])
        styles = getSampleStyleSheet()
        story = [
            Paragraph(escape(payload["title"]), styles["Title"]),
            Paragraph(f"Generated (UTC): {payload['generated_at_utc']}", styles["Normal"]),
            Spacer(1, 12),
        ]
        if payload.get("snapshot"):
            snap = payload["snapshot"]
            story.append(Paragraph("Dataset Provenance", styles["Heading2"]))
            story.append(
                Paragraph(
                    escape(f"Snapshot: {snap['label']} (ID #{snap['id']}) | Retrieved: {snap['retrieved_at']} | Valid Objects: {snap['valid_count']}"),
                    styles["Normal"],
                )
            )
            story.append(Spacer(1, 10))
        if payload.get("catalog_totals"):
            story.append(Paragraph("Catalog Population Summary", styles["Heading2"]))
            rows = [["Metric", "Count"]] + [
                [k.replace("_", " ").title(), f"{v:,}"] for k, v in payload["catalog_totals"].items()
            ]
            tbl = Table(rows, hAlign="LEFT")
            tbl.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0D1424")),
                        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
                        ("PADDING", (0, 0), (-1, -1), 6),
                    ]
                )
            )
            story.append(tbl)
            story.append(Spacer(1, 12))
        if payload.get("selected_object"):
            story.append(Paragraph("Selected Space Object", styles["Heading2"]))
            so = payload["selected_object"]
            rows = [["Parameter", "Value"]] + [
                [Paragraph(escape(k), styles["Normal"]), Paragraph(escape(str(v)), styles["Normal"])] for k, v in so.items()
            ]
            tbl = Table(rows, colWidths=[170, 298], hAlign="LEFT", repeatRows=1)
            tbl.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, colors.grey), ("PADDING", (0, 0), (-1, -1), 5)]))
            story.append(tbl)
            story.append(Spacer(1, 12))

        story.append(Spacer(1, 8))
        regime_dist = payload.get("regime_distribution") or []
        if regime_dist:
            drawing = Drawing(460, 175)
            drawing.add(String(10, 160, "Catalog Regime Distribution (Objects)", fontSize=10, fillColor=colors.HexColor("#0D1424")))
            chart = VerticalBarChart()
            chart.x = 45
            chart.y = 28
            chart.height = 115
            chart.width = 395
            chart.data = [[int(item.get("count", 0)) for item in regime_dist]]
            chart.categoryAxis.categoryNames = [str(item.get("regime", "")).replace("GEOSTATIONARY_LIKE", "GEO-LIKE") for item in regime_dist]
            chart.categoryAxis.labels.fontSize = 7
            chart.valueAxis.valueMin = 0
            chart.valueAxis.labels.fontSize = 7
            chart.bars[0].fillColor = colors.HexColor("#3B82F6")
            drawing.add(chart)
            story.append(drawing)
            story.append(Spacer(1, 10))
        story.append(Paragraph("Scientific Limitations & Sources", styles["Heading2"]))
        for lim in payload["scientific_limitations"]:
            story.append(Paragraph(f"• {lim}", styles["Normal"]))
        doc.build(story)
        data = pdf_buf.getvalue()
        media = "application/pdf"
        ext = "pdf"
    else:
        raise ValueError(f"Unsupported report format: {export_format}")

    db.add(
        GeneratedReport(
            report_type=payload["report_type"],
            export_format=ext,
            title=payload["title"],
            snapshot_id=snapshot_id,
            metadata_json={"generated_at_utc": payload["generated_at_utc"]},
        )
    )
    db.commit()
    return data, media, ext
