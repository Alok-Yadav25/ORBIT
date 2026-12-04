from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.logging import get_logger
from app.core.security import validate_celestrak_url
from app.models.entities import SourceRefreshState

logger = get_logger(__name__)

# Documented CelesTrak GP groups & special subsets verified against celestrak.org/NORAD/elements/
ALLOWED_GP_GROUPS: dict[str, dict[str, str]] = {
    "stations": {"label": "Space Stations", "param": "GROUP", "value": "stations"},
    "active": {"label": "Active Payloads", "param": "GROUP", "value": "active"},
    "weather": {"label": "Weather Satellites", "param": "GROUP", "value": "weather"},
    "science": {"label": "Space & Earth Science", "param": "GROUP", "value": "science"},
    "gnss": {"label": "GNSS Navigation", "param": "GROUP", "value": "gnss"},
    "geo": {"label": "Geosynchronous", "param": "GROUP", "value": "geo"},
    "last-30-days": {"label": "Last 30 Days Launches", "param": "GROUP", "value": "last-30-days"},
    "cosmos-2251-debris": {"label": "Cosmos-2251 Debris", "param": "GROUP", "value": "cosmos-2251-debris"},
    "fengyun-1c-debris": {"label": "Fengyun-1C Debris", "param": "GROUP", "value": "fengyun-1c-debris"},
    "iridium-33-debris": {"label": "Iridium-33 Debris", "param": "GROUP", "value": "iridium-33-debris"},
    "analyst": {"label": "Analyst / Unattributed", "param": "GROUP", "value": "analyst"},
    "gpz-plus": {"label": "GEO Protected Zone Plus", "param": "SPECIAL", "value": "gpz-plus"},
}

MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024  # 32 MB safety limit
_fetch_locks: dict[tuple[int, str], asyncio.Lock] = {}


def _get_lock(key: str) -> asyncio.Lock:
    loop_id = id(asyncio.get_running_loop())
    lock_key = (loop_id, key)
    if lock_key not in _fetch_locks:
        _fetch_locks[lock_key] = asyncio.Lock()
    return _fetch_locks[lock_key]


class ProviderPolicyError(RuntimeError):
    """Raised when provider refresh violates usage policy or automation is halted."""


def check_refresh_policy(
    db: Session,
    source_key: str,
    min_hours: float,
    force_investigation_clear: bool = False,
) -> tuple[bool, str | None]:
    """Enforce CelesTrak refresh cadence and automatic halt on non-success responses."""
    state = db.get(SourceRefreshState, source_key)
    if state is None:
        return True, None

    now = datetime.now(UTC)
    if state.automation_halted:
        if not force_investigation_clear:
            return (
                False,
                f"Automated requests for '{source_key}' are halted pending investigation: {state.halted_reason}",
            )
        state.automation_halted = False
        state.halted_reason = None
        state.consecutive_failures = 0
        db.commit()

    if state.cooldown_until and now < state.cooldown_until.replace(tzinfo=UTC):
        remaining = int((state.cooldown_until.replace(tzinfo=UTC) - now).total_seconds() // 60)
        return False, f"Source '{source_key}' is in cooldown for {max(1, remaining)} more minutes."

    if state.last_success_at:
        last_ok = state.last_success_at.replace(tzinfo=UTC)
        next_allowed = last_ok + timedelta(hours=min_hours)
        if now < next_allowed:
            mins = int((next_allowed - now).total_seconds() // 60)
            return False, f"Refresh policy: '{source_key}' recently updated; wait {max(1, mins)} minutes."

    return True, None


def _record_fetch_outcome(
    db: Session,
    source_key: str,
    status_code: int | None,
    success: bool,
    reason: str | None = None,
) -> None:
    now = datetime.now(UTC)
    state = db.get(SourceRefreshState, source_key)
    if state is None:
        state = SourceRefreshState(source_key=source_key)
        db.add(state)

    state.last_attempt_at = now
    state.last_http_status = status_code
    if success:
        state.last_success_at = now
        state.consecutive_failures = 0
        state.cooldown_until = None
        state.automation_halted = False
        state.halted_reason = None
    else:
        state.consecutive_failures = (state.consecutive_failures or 0) + 1
        # Per CelesTrak usage policy: stop automated requests after non-success responses
        state.automation_halted = True
        state.cooldown_until = now + timedelta(hours=6)
        state.halted_reason = reason or f"Non-success HTTP status {status_code}"
    db.commit()


async def fetch_celestrak_csv(
    db: Session,
    settings: Settings,
    source_key: str,
    url: str,
    cache_filename: str,
    min_hours: float,
    clear_halt: bool = False,
) -> Path:
    """Fetch a policy-compliant compressed CSV from CelesTrak into project-local cache."""
    validate_celestrak_url(url, settings)
    lock = _get_lock(source_key)
    async with lock:
        allowed, reason = check_refresh_policy(db, source_key, min_hours, force_investigation_clear=clear_halt)
        if not allowed:
            raise ProviderPolicyError(reason or "Refresh not permitted by provider policy")

        headers = {
            "User-Agent": settings.orbital_user_agent,
            "Accept-Encoding": "gzip, deflate",
            "Accept": "text/csv, text/plain, */*",
        }
        cache_dir = settings.cache_path
        cache_dir.mkdir(parents=True, exist_ok=True)
        dest = cache_dir / cache_filename

        try:
            async with (
                httpx.AsyncClient(timeout=httpx.Timeout(30.0), follow_redirects=False) as client,
                client.stream("GET", url, headers=headers) as response,
            ):
                if response.status_code != 200:
                    reason = f"HTTP {response.status_code} from CelesTrak"
                    _record_fetch_outcome(db, source_key, response.status_code, False, reason)
                    raise ProviderPolicyError(f"{reason} for {source_key}; automated requests halted.")
                content = bytearray()
                async for chunk in response.aiter_bytes(chunk_size=64 * 1024):
                    if len(content) + len(chunk) > MAX_DOWNLOAD_BYTES:
                        _record_fetch_outcome(db, source_key, 200, False, "Payload exceeded size cap")
                        raise ProviderPolicyError("Response exceeded maximum allowed download size")
                    content.extend(chunk)
        except httpx.HTTPError as exc:
            _record_fetch_outcome(db, source_key, None, False, f"Network error: {exc}")
            raise ProviderPolicyError(f"Network error fetching {source_key}: {exc}") from exc

        tmp = dest.with_suffix(".tmp")
        tmp.write_bytes(content)
        tmp.replace(dest)
        _record_fetch_outcome(db, source_key, 200, True)
        logger.info("celestrak_csv_cached", source_key=source_key, bytes=len(content), path=str(dest))
        return dest


def build_gp_url(settings: Settings, group: str) -> str:
    if group not in ALLOWED_GP_GROUPS:
        raise ValueError(f"Unsupported CelesTrak GP group: {group}")
    meta = ALLOWED_GP_GROUPS[group]
    base = settings.celestrak_base_url.rstrip("/")
    return f"{base}/NORAD/elements/gp.php?{meta['param']}={meta['value']}&FORMAT=csv"
