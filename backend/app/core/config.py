"""Environment-driven settings (stdlib only; no pydantic-settings needed).

CORS_ORIGINS: comma-separated allowed origins for the API, e.g.
  CORS_ORIGINS=https://keeru.github.io,http://localhost:5173
Defaults to "*" for local/demo use; set it explicitly in production.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field


def _cors_origins() -> list[str]:
    raw = os.environ.get("CORS_ORIGINS", "*").strip()
    return [origin.strip() for origin in raw.split(",") if origin.strip()] or ["*"]


@dataclass(frozen=True)
class Settings:
    data_dir: str = field(default_factory=lambda: os.environ.get("DATA_DIR", "../data"))
    model_dir: str = field(default_factory=lambda: os.environ.get("MODEL_DIR", "../artifacts"))
    cors_origins: list[str] = field(default_factory=_cors_origins)


settings = Settings()
