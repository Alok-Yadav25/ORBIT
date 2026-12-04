from __future__ import annotations

import uuid
from contextlib import asynccontextmanager

from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import router as v1_router
from app.core.config import REPO_ROOT, get_settings
from app.core.logging import configure_logging, get_logger, request_id_ctx
from app.core.security import (
    RequestBodyLimitMiddleware,
    SlidingWindowRateLimiter,
    extract_rate_limit_key,
)
from app.ingestion.service import seed_default_simulation_presets
from app.storage.database import Base, get_engine, get_session_factory

settings = get_settings()
configure_logging(settings.log_level)
logger = get_logger(__name__)
rate_limiter = SlidingWindowRateLimiter(max_requests=240, window_seconds=60)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    engine = get_engine()
    if settings.app_env == "production":
        cfg = Config(str(REPO_ROOT / "services/api/alembic.ini"))
        cfg.set_main_option("script_location", str(REPO_ROOT / "services/api/migrations"))
        expected = set(ScriptDirectory.from_config(cfg).get_heads())
        with engine.connect() as connection:
            current = set(MigrationContext.configure(connection).get_current_heads())
        if current != expected:
            raise RuntimeError("Production database migrations are missing or outdated; run alembic upgrade head.")
    else:
        Base.metadata.create_all(bind=engine)
    SessionLocal = get_session_factory()
    with SessionLocal() as db:
        seed_default_simulation_presets(db)
    logger.info("orbit_api_started", env=settings.app_env, db=engine.url.render_as_string(hide_password=True))
    yield
    logger.info("orbit_api_shutdown")


app = FastAPI(
    title="ORBIT — Space Debris Intelligence Platform API",
    description="Deterministic SGP4 orbital propagation, CelesTrak GP/SATCAT/SOCRATES ingestion, close-approach education, two-body simulation, and analytics.",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(RequestBodyLimitMiddleware, max_bytes=settings.max_upload_bytes + 64 * 1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-ORBIT-Admin-Token", "X-ORBIT-Workspace-Token", "X-Request-ID"],
    expose_headers=["Content-Disposition", "X-Request-ID"],
)


@app.middleware("http")
async def security_and_request_id_middleware(request: Request, call_next) -> Response:
    req_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]
    token = request_id_ctx.set(req_id)

    client_key = extract_rate_limit_key(request, settings)
    if settings.app_env != "test":
        allowed = await rate_limiter.check(client_key)
        if not allowed:
            request_id_ctx.reset(token)
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please slow down requests.", "request_id": req_id},
            )

    try:
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response
    finally:
        request_id_ctx.reset(token)


app.include_router(v1_router)
