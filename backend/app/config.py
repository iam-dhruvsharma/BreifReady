"""Application configuration loaded from environment variables."""

from __future__ import annotations

import math
import os
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlsplit

InferenceMode = Literal["disabled", "mock", "local", "remote"]


def _parse_bool(raw: str | None, default: bool = False) -> bool:
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _parse_int(raw: str | None, default: int, *, minimum: int = 1) -> int:
    if raw is None or not raw.strip():
        return default
    value = int(raw.strip())
    if value < minimum:
        raise RuntimeError(f"Integer configuration value must be >= {minimum}")
    return value


def _parse_float(raw: str | None, default: float, *, minimum: float = 0.1) -> float:
    if raw is None or not raw.strip():
        return default
    value = float(raw.strip())
    if not math.isfinite(value) or value < minimum:
        raise RuntimeError(f"Float configuration value must be finite and >= {minimum}")
    return value


def validate_supabase_config(url: str, publishable_key: str) -> tuple[str, str]:
    """Validate Supabase URL and publishable key using the existing startup rules."""
    cleaned_url = url.rstrip("/")
    parsed = urlsplit(cleaned_url)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.path
        or parsed.query
        or parsed.fragment
        or parsed.username
    ):
        raise RuntimeError("SUPABASE_URL must be the HTTPS project URL")
    if not publishable_key.startswith("sb_publishable_"):
        raise RuntimeError("Set SUPABASE_PUBLISHABLE_KEY to the project publishable key")
    return cleaned_url, publishable_key


@dataclass(frozen=True, slots=True)
class Settings:
    """Typed runtime settings for Supabase, CORS, and configurable AI inference."""

    supabase_url: str
    supabase_publishable_key: str
    frontend_origins: tuple[str, ...]

    # Inference architecture settings (supports disabled, mock, local Windows/Linux, or remote server)
    ai_inference_mode: InferenceMode = "disabled"
    qwen_base_model: str = "Qwen/Qwen3-4B-Instruct-2507"
    qwen_lora_adapter_path: str = ""
    ai_remote_url: str = ""
    ai_remote_api_key: str = ""
    ai_remote_model: str = ""
    ai_device: str = "auto"
    ai_dtype: str = "auto"
    ai_load_in_4bit: bool = False
    ai_local_files_only: bool = False
    ai_max_new_tokens: int = 1536
    ai_temperature: float = 0.2
    ai_timeout_seconds: float = 60.0
    ai_concurrency_limit: int = 1
    ai_fallback_to_mock: bool = True
    # Optional Gemini-powered workspace helper. This key must stay server-side.
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    gemini_timeout_seconds: float = 30.0
    gemini_max_output_tokens: int = 512

    @classmethod
    def from_env(cls) -> Settings:
        """Load settings from process environment variables."""
        supabase_url = os.getenv("SUPABASE_URL", "")
        supabase_key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")
        origins = tuple(
            value.strip()
            for value in os.getenv("FRONTEND_ORIGINS", "").split(",")
            if value.strip()
        )

        raw_mode = os.getenv("AI_INFERENCE_MODE", "disabled").strip().lower()
        if raw_mode not in {"disabled", "mock", "local", "remote"}:
            raise RuntimeError("AI_INFERENCE_MODE must be one of: disabled, mock, local, remote")

        remote_url = os.getenv("AI_REMOTE_URL", "").strip().rstrip("/")
        if raw_mode == "remote":
            parsed_remote = urlsplit(remote_url)
            if parsed_remote.scheme not in {"http", "https"} or not parsed_remote.netloc:
                raise RuntimeError("AI_REMOTE_URL must be a valid HTTP or HTTPS URL when AI_INFERENCE_MODE=remote")

        return cls(
            supabase_url=supabase_url,
            supabase_publishable_key=supabase_key,
            frontend_origins=origins,
            ai_inference_mode=raw_mode,  # type: ignore[arg-type]
            qwen_base_model=os.getenv("QWEN_BASE_MODEL", "Qwen/Qwen3-4B-Instruct-2507").strip()
            or "Qwen/Qwen3-4B-Instruct-2507",
            qwen_lora_adapter_path=os.getenv("QWEN_LORA_ADAPTER_PATH", "").strip(),
            ai_remote_url=remote_url,
            ai_remote_api_key=os.getenv("AI_REMOTE_API_KEY", "").strip(),
            ai_remote_model=os.getenv("AI_REMOTE_MODEL", "").strip(),
            ai_device=os.getenv("AI_DEVICE", "auto").strip() or "auto",
            ai_dtype=os.getenv("AI_DTYPE", "auto").strip() or "auto",
            ai_load_in_4bit=_parse_bool(os.getenv("AI_LOAD_IN_4BIT"), False),
            ai_local_files_only=_parse_bool(os.getenv("AI_LOCAL_FILES_ONLY"), False),
            ai_max_new_tokens=_parse_int(os.getenv("AI_MAX_NEW_TOKENS"), 1536, minimum=64),
            ai_temperature=_parse_float(os.getenv("AI_TEMPERATURE"), 0.2, minimum=0.0),
            ai_timeout_seconds=_parse_float(os.getenv("AI_TIMEOUT_SECONDS"), 60.0, minimum=1.0),
            ai_concurrency_limit=_parse_int(os.getenv("AI_CONCURRENCY_LIMIT"), 1, minimum=1),
            ai_fallback_to_mock=_parse_bool(os.getenv("AI_FALLBACK_TO_MOCK"), True),
            gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
            gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash",
            gemini_timeout_seconds=_parse_float(os.getenv("GEMINI_TIMEOUT_SECONDS"), 30.0, minimum=1.0),
            gemini_max_output_tokens=_parse_int(os.getenv("GEMINI_MAX_OUTPUT_TOKENS"), 512, minimum=64),
        )
