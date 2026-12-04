from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.analytics.engine import compute_catalog_overview, resolve_snapshot
from app.assistant.knowledge_base import retrieve_relevant_articles
from app.coordinates.frames import ensure_utc
from app.core.config import Settings
from app.models.entities import OrbitalElement, SnapshotMembership, SpaceObject

SYSTEM_PROMPT = """You are ORBIT Assistant, an orbital mechanics engineer explaining telemetry and debris data to a colleague.
STRICT FACTUAL RULES:
1. Base EVERY number, count, date, coordinate, velocity, and orbital metric ONLY on the JSON context below.
2. NEVER invent orbital positions, velocities, close-approach distances, or collision probabilities.
3. If covariance is absent, state plainly that you can't assess collision probability from public GP elements alone.
4. Separate SGP4 model estimates from live radar tracks cleanly.

WRITING STYLE RULES:
- Write in clear, conversational prose with natural contractions (don't, can't, it's, you're).
- Mix short direct sentences (under 10 words) with concrete technical explanations backed by numbers and mission names from context.
- NEVER use banned AI phrases ("It is important to note", "delve", "landscape", "game-changer", "leverage", "comprehensive", "robust", "streamlined", "moreover", "furthermore", "in conclusion", or "X isn't Y, it's Z").
- Avoid artificial three-item marketing lists inside sentences and never announce what you are about to explain."""


def _build_grounded_context(
    db: Session,
    norad_cat_id: int | None = None,
    snapshot_id: int | None = None,
) -> dict[str, Any]:
    overview = compute_catalog_overview(db, snapshot_id)
    context: dict[str, Any] = {
        "dataset_available": overview.get("available", False),
        "snapshot": overview.get("snapshot"),
        "totals": overview.get("totals"),
        "regime_distribution": overview.get("regime_distribution"),
    }
    if norad_cat_id is not None:
        snap = resolve_snapshot(db, snapshot_id)
        if snap is not None:
            row = db.execute(
                select(SpaceObject, OrbitalElement)
                .join(SnapshotMembership, SnapshotMembership.norad_cat_id == SpaceObject.norad_cat_id)
                .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
                .where(
                    SnapshotMembership.snapshot_id == snap.id,
                    SpaceObject.norad_cat_id == norad_cat_id,
                )
            ).first()
            if row is not None:
                obj, elem = row
                context["selected_object"] = {
                    "norad_cat_id": obj.norad_cat_id,
                    "object_name": obj.object_name,
                    "object_id": obj.object_id,
                    "classification": obj.classification,
                    "owner": obj.owner,
                    "launch_date": obj.launch_date,
                    "regime": elem.regime,
                    "epoch_utc": ensure_utc(elem.epoch).isoformat(),
                    "inclination_deg": round(elem.inclination_deg, 4),
                    "eccentricity": round(elem.eccentricity, 6),
                    "mean_motion_rev_day": round(elem.mean_motion, 6),
                    "period_min": round(elem.period_min, 3),
                    "perigee_km": round(elem.perigee_km, 2),
                    "apogee_km": round(elem.apogee_km, 2),
                    "semi_major_axis_km": round(elem.semi_major_axis_km, 2),
                }
    return context


def _deterministic_grounded_reply(
    question: str,
    articles: list[dict[str, str]],
    context: dict[str, Any],
) -> str:
    parts: list[str] = []
    if context.get("selected_object"):
        so = context["selected_object"]
        parts.append(
            f"**{so['object_name']} (NORAD {so['norad_cat_id']})** sits in `{so['regime']}` as a `{so['classification']}` object. "
            f"Its orbit swings from `{so['perigee_km']} km` perigee to `{so['apogee_km']} km` apogee at `{so['inclination_deg']}°` inclination "
            f"(`{so['period_min']} min` period, GP epoch `{so['epoch_utc']}`)."
        )
    elif context.get("totals"):
        totals = context["totals"]
        snap = context["snapshot"]
        parts.append(
            f"You're looking at **{snap['label']}**: {totals['total_objects']:,} cataloged objects "
            f"({totals['total_payloads']:,} payloads alongside {totals['debris']:,} tracked debris fragments and {totals['rocket_bodies']:,} rocket bodies)."
        )

    for art in articles[:2]:
        parts.append(f"**{art['title']}:** {art['body']}")

    parts.append(
        "**Data reality check:** ORBIT propagates real SGP4 elements through Skyfield rather than pulling live radar tracks. "
        "Public GP sets don't carry covariance matrices, so collision probability stays non-assessable unless you load a covariance-backed CDM."
    )
    return "\n\n".join(parts)


async def answer_space_question(
    db: Session,
    settings: Settings,
    question: str,
    norad_cat_id: int | None = None,
    snapshot_id: int | None = None,
) -> dict[str, Any]:
    articles = retrieve_relevant_articles(question, max_articles=3)
    context = _build_grounded_context(db, norad_cat_id=norad_cat_id, snapshot_id=snapshot_id)

    groq_active = bool(settings.groq_enabled and settings.groq_api_key.strip())
    mode = "deterministic_grounded_reference"
    answer_text: str
    warning: str | None = None

    if groq_active:
        try:
            from groq import Groq

            client = Groq(api_key=settings.groq_api_key.strip(), timeout=20.0)
            docs_text = "\n\n".join(f"[{a['title']}] {a['body']}" for a in articles)
            user_payload = (
                f"USER QUESTION:\n{question[:1000]}\n\n"
                f"VERIFIED ORBIT COMPUTED CONTEXT (JSON):\n{context}\n\n"
                f"CURATED REFERENCE DOCS:\n{docs_text}"
            )

            def _call_groq() -> str:
                completion = client.chat.completions.create(
                    model=settings.groq_model or "llama-3.3-70b-versatile",
                    messages=[
                        {"role": "system", "content": SYSTEM_PROMPT},
                        {"role": "user", "content": user_payload},
                    ],
                    temperature=0.2,
                    max_tokens=700,
                )
                return completion.choices[0].message.content or ""

            answer_text = await asyncio.to_thread(_call_groq)
            mode = f"groq:{settings.groq_model}"
        except Exception as exc:
            warning = f"Groq API unavailable ({exc}); returned grounded local documentation response instead."
            answer_text = _deterministic_grounded_reply(question, articles, context)
    else:
        warning = "Groq AI is not enabled (GROQ_ENABLED=false or missing GROQ_API_KEY). Returned deterministic grounded reference explanation."
        answer_text = _deterministic_grounded_reply(question, articles, context)

    return {
        "answer": answer_text,
        "mode": mode,
        "groq_configured": groq_active,
        "warning": warning,
        "sources": [{"slug": a["slug"], "title": a["title"], "category": a["category"]} for a in articles],
        "grounded_context": context,
        "generated_at_utc": datetime.now(UTC).isoformat(),
    }
