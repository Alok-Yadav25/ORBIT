from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolve repository root from services/api/app/core/config.py -> ORBIT/
REPO_ROOT = Path(__file__).resolve().parents[4]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(REPO_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: Literal["development", "test", "production"] = "development"
    app_host: str = "127.0.0.1"
    app_port: int = 8000
    log_level: str = "INFO"

    database_url: str = f"sqlite:///{(REPO_ROOT / '.data' / 'orbit.db').as_posix()}"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    celestrak_base_url: str = "https://celestrak.org"
    orbital_data_cache_dir: str = str(REPO_ROOT / ".cache" / "orbital-data")
    orbital_user_agent: str = "ORBIT-Educational-Research-Platform/1.0"

    gp_refresh_min_hours: float = 2.0
    satcat_refresh_min_hours: float = 24.0
    socrates_refresh_min_hours: float = 8.0
    data_retention_days: int = 30
    hosted_db_budget_mb: int = 350

    max_propagation_objects: int = Field(default=2000, ge=1, le=20000)
    max_concurrent_analysis_jobs: int = Field(default=1, ge=1, le=8)
    max_visible_objects: int = Field(default=10000, ge=100, le=50000)
    max_trajectory_samples: int = Field(default=720, ge=10, le=2000)
    max_upload_bytes: int = Field(default=5 * 1024 * 1024, ge=1024)

    orbit_admin_token: str = ""
    groq_enabled: bool = False
    groq_api_key: str = ""
    groq_model: str = "llama-3.3-70b-versatile"
    ml_lab_enabled: bool = True
    allow_public_deployment: bool = False

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def cache_path(self) -> Path:
        raw = Path(self.orbital_data_cache_dir)
        return raw if raw.is_absolute() else (REPO_ROOT / raw).resolve()

    @property
    def resolved_database_url(self) -> str:
        if self.database_url.startswith("sqlite:///./"):
            rel = self.database_url.removeprefix("sqlite:///./")
            return f"sqlite:///{(REPO_ROOT / rel).resolve().as_posix()}"
        for prefix in ("postgres://", "postgresql://"):
            if self.database_url.startswith(prefix):
                return "postgresql+psycopg://" + self.database_url.removeprefix(prefix)
        return self.database_url


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
