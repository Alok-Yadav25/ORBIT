from __future__ import annotations

import asyncio
import hashlib
import ipaddress
import re
import secrets
import time
from collections import OrderedDict, deque
from pathlib import Path
from urllib.parse import urlparse

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import Settings, get_settings

ALLOWED_CELESTRAK_PATHS = (
    "/NORAD/elements/gp.php",
    "/pub/satcat.csv",
    "/SOCRATES/sort-minRange.csv",
)


class RequestBodyLimitMiddleware:
    """Cap incoming bodies before multipart parsing or JSON decoding allocates them."""

    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = dict(scope.get("headers", []))
        content_type = headers.get(b"content-type", b"").lower()
        limit = min(self.max_bytes, 1024 * 1024) if b"application/json" in content_type else self.max_bytes
        raw_length = headers.get(b"content-length")
        if raw_length:
            try:
                length = int(raw_length)
                if length < 0:
                    raise ValueError
            except ValueError:
                await JSONResponse({"detail": "Invalid Content-Length."}, status_code=400)(scope, receive, send)
                return
            if length > limit:
                await JSONResponse({"detail": "Request body exceeds the allowed size."}, status_code=413)(scope, receive, send)
                return
        received = 0

        async def bounded_receive():
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    raise HTTPException(status_code=413, detail="Request body exceeds the allowed size.")
            return message

        await self.app(scope, bounded_receive, send)


def validate_celestrak_url(url: str, settings: Settings) -> str:
    """Strictly allow only documented CelesTrak endpoints to prevent SSRF."""
    parsed = urlparse(url)
    expected = urlparse(settings.celestrak_base_url)
    if parsed.scheme != "https" or parsed.netloc.lower() != expected.netloc.lower():
        raise ValueError(f"Disallowed provider host or scheme: {url}")
    if parsed.path not in ALLOWED_CELESTRAK_PATHS:
        raise ValueError(f"Disallowed CelesTrak endpoint path: {parsed.path}")
    return url


def _has_proxy_forwarding_headers(request: Request) -> bool:
    return bool(request.headers.get("x-forwarded-for") or request.headers.get("forwarded"))


def _is_trusted_proxy_hop(host: str) -> bool:
    if host in ("127.0.0.1", "::1", "localhost"):
        return True
    try:
        ip = ipaddress.ip_address(host)
        return ip.is_loopback or ip.is_private
    except ValueError:
        return False


def extract_rate_limit_key(request: Request, settings: Settings) -> str:
    """Resolve per-client rate-limit key, honoring X-Forwarded-For only behind local/private proxies in public mode."""
    client_host = request.client.host if request.client else "unknown"
    if settings.allow_public_deployment and _is_trusted_proxy_hop(client_host):
        xff = request.headers.get("x-forwarded-for")
        if xff:
            # Proxies append the caller on the right. Ignore attacker-supplied
            # leftmost addresses until the trusted proxy chain has been removed.
            for hop in reversed(xff.split(",")):
                try:
                    address = str(ipaddress.ip_address(hop.strip()))
                except ValueError:
                    return client_host
                if not _is_trusted_proxy_hop(address):
                    return address
    return client_host


def enforce_sqlite_db_budget(settings: Settings, extra_bytes: int = 0) -> None:
    """Reject large writes when an on-disk SQLite database would exceed hosted_db_budget_mb."""
    url = settings.resolved_database_url
    if not url.startswith("sqlite:///"):
        return
    raw_path = url.removeprefix("sqlite:///")
    if not raw_path or raw_path == ":memory:":
        return
    db_file = Path(raw_path)
    if not db_file.exists():
        return
    budget_bytes = max(1, settings.hosted_db_budget_mb) * 1024 * 1024
    wal = Path(str(db_file) + "-wal")
    used = db_file.stat().st_size + (wal.stat().st_size if wal.exists() else 0)
    if (used + max(0, int(extra_bytes))) > budget_bytes:
        raise ValueError(
            f"Database size budget ({settings.hosted_db_budget_mb} MB) reached; prune old snapshots before uploading more data."
        )


def enforce_database_budget(db: Session, settings: Settings, extra_bytes: int = 0) -> None:
    if db.get_bind().dialect.name == "postgresql":
        used = db.scalar(select(func.pg_database_size(func.current_database()))) or 0
        if used + max(0, extra_bytes) > settings.hosted_db_budget_mb * 1024 * 1024:
            raise ValueError("Database size budget reached; prune old snapshots before importing more data.")
    else:
        enforce_sqlite_db_budget(settings, extra_bytes)


def require_admin_access(
    request: Request,
    x_orbit_admin_token: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> None:
    """Protect admin/refresh endpoints when ORBIT_ADMIN_TOKEN is configured or in production."""
    configured = settings.orbit_admin_token.strip()
    if not configured:
        if settings.app_env == "production":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Administrative operations require ORBIT_ADMIN_TOKEN in production.",
            )
        # Deny localhost bypass when traffic arrives via reverse proxy headers.
        if _has_proxy_forwarding_headers(request):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Administrative operations behind a reverse proxy require ORBIT_ADMIN_TOKEN.",
            )
        client_host = request.client.host if request.client else ""
        if client_host not in ("127.0.0.1", "::1", "localhost", "testclient", ""):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Administrative operations without token are restricted to localhost.",
            )
        return

    provided = x_orbit_admin_token if isinstance(x_orbit_admin_token, str) else request.headers.get("x-orbit-admin-token")
    auth_header = authorization if isinstance(authorization, str) else request.headers.get("authorization")
    if not provided and auth_header and auth_header.lower().startswith("bearer "):
        provided = auth_header[7:].strip()

    if not provided or not secrets.compare_digest(provided, configured):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing ORBIT administrative token.",
        )


def require_public_write_or_admin(
    request: Request,
    x_orbit_admin_token: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> None:
    """Guard persistent write endpoints in production unless ALLOW_PUBLIC_DEPLOYMENT=true."""
    if settings.app_env == "production" and not settings.allow_public_deployment:
        require_admin_access(
            request=request,
            x_orbit_admin_token=x_orbit_admin_token,
            authorization=authorization,
            settings=settings,
        )


def require_catalog_upload_access(
    request: Request,
    settings: Settings = Depends(get_settings),
) -> None:
    # Imports mutate the shared catalog, including existing object metadata.
    if settings.app_env == "production":
        require_admin_access(request=request, settings=settings)
    else:
        require_public_write_or_admin(request=request, settings=settings)


def workspace_scope(
    request: Request,
    settings: Settings = Depends(get_settings),
) -> str:
    """Namespace anonymous browser preferences using an unguessable bearer capability."""
    token = request.headers.get("X-ORBIT-Workspace-Token")
    if token is None:
        if settings.app_env == "production":
            raise HTTPException(status_code=401, detail="A browser workspace token is required.")
        return ""
    if not re.fullmatch(r"[a-fA-F0-9]{32,64}", token):
        raise HTTPException(status_code=422, detail="Invalid browser workspace token.")
    return hashlib.sha256(token.encode()).hexdigest()[:32] + ":"


class SlidingWindowRateLimiter:
    """Lightweight in-memory per-IP rate limiter with bounded LRU key table."""

    def __init__(self, max_requests: int = 120, window_seconds: int = 60, max_clients: int = 4096) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.max_clients = max_clients
        self._hits: OrderedDict[str, deque[float]] = OrderedDict()
        self._lock = asyncio.Lock()

    async def check(self, key: str) -> bool:
        now = time.monotonic()
        async with self._lock:
            dq = self._hits.get(key)
            if dq is None:
                dq = deque()
                self._hits[key] = dq
            else:
                self._hits.move_to_end(key)
            cutoff = now - self.window_seconds
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= self.max_requests:
                return False
            dq.append(now)
            while len(self._hits) > self.max_clients:
                self._hits.popitem(last=False)
            return True


_analysis_semaphore: asyncio.Semaphore | None = None


def get_analysis_semaphore(settings: Settings | None = None) -> asyncio.Semaphore:
    global _analysis_semaphore
    if _analysis_semaphore is None:
        limit = (settings or get_settings()).max_concurrent_analysis_jobs
        _analysis_semaphore = asyncio.Semaphore(limit)
    return _analysis_semaphore
