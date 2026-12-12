"""Shared pytest fixtures for BriefReady backend tests."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import httpx

from app.config import Settings
from app.llm.engine import EngineStatus, LLMEngine
from app.services.ai import AIWorkflowServiceProtocol
from main import create_app


def make_settings(**overrides: Any) -> Settings:
    """Create valid default test settings with optional overrides."""
    defaults: dict[str, Any] = {
        "supabase_url": "https://example.supabase.co",
        "supabase_publishable_key": "sb_publishable_test_key",
        "frontend_origins": ("http://localhost:5173",),
        "ai_inference_mode": "disabled",
    }
    defaults.update(overrides)
    return Settings(**defaults)


class FakeReadyEngine:
    """Minimal mock LLMEngine for testing configurable readiness states."""

    def __init__(self, *, mode: str = "local", ready: bool = True, reason: str | None = None) -> None:
        self._mode = mode
        self._ready = ready
        self._reason = reason

    def status(self) -> EngineStatus:
        return EngineStatus(mode=self._mode, ready=self._ready, reason=self._reason)  # type: ignore[arg-type]

    async def startup(self) -> None:
        return None

    async def shutdown(self) -> None:
        return None

    async def generate_structured(self, system_prompt: str, user_prompt: str) -> str:
        return "{}"


def build_test_app(
    handler: Callable[[httpx.Request], httpx.Response],
    *,
    settings: Settings | None = None,
    llm_engine: LLMEngine | None = None,
    ai_service: AIWorkflowServiceProtocol | None = None,
):
    """Build a FastAPI test app backed by an httpx.MockTransport."""
    transport = httpx.MockTransport(handler)
    return create_app(
        settings=settings or make_settings(),
        supabase_transport=transport,
        llm_engine=llm_engine,
        ai_service=ai_service,
    )
