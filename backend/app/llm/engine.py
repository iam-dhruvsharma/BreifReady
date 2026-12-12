"""Modular LLM inference abstraction for local and remote Qwen3-4B hosting."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol, runtime_checkable

from app.config import InferenceMode, Settings


@dataclass(frozen=True, slots=True)
class EngineStatus:
    """Sanitized readiness snapshot for operational health checks."""

    mode: InferenceMode
    ready: bool
    reason: str | None = None


@runtime_checkable
class LLMEngine(Protocol):
    """Interface implemented by local and remote Qwen3-4B + LoRA inference engines."""

    def status(self) -> EngineStatus:
        """Return current engine readiness without leaking secrets or local paths."""
        ...

    async def startup(self) -> None:
        """Initialize or warm up model resources during app lifespan."""
        ...

    async def shutdown(self) -> None:
        """Release model or HTTP client resources during app shutdown."""
        ...

    async def generate_structured(self, system_prompt: str, user_prompt: str) -> str:
        """Generate a raw structured string response from the underlying model."""
        ...


class DisabledLLMEngine:
    """Safe default engine when AI inference is disabled or not yet attached."""

    def status(self) -> EngineStatus:
        return EngineStatus(
            mode="disabled",
            ready=False,
            reason="AI inference is disabled",
        )

    async def startup(self) -> None:
        return None

    async def shutdown(self) -> None:
        return None

    async def generate_structured(self, system_prompt: str, user_prompt: str) -> str:
        raise RuntimeError("AI inference is disabled in current configuration")


class UnconfiguredModeEngine:
    """Placeholder engine for local/remote modes before Phase 3 engine implementations are wired."""

    def __init__(self, mode: InferenceMode) -> None:
        self._mode: InferenceMode = mode

    def status(self) -> EngineStatus:
        return EngineStatus(
            mode=self._mode,
            ready=False,
            reason=f"{self._mode} inference backend is not yet connected",
        )

    async def startup(self) -> None:
        return None

    async def shutdown(self) -> None:
        return None

    async def generate_structured(self, system_prompt: str, user_prompt: str) -> str:
        raise RuntimeError(f"{self._mode} inference backend is not yet connected")


def build_llm_engine(settings: Settings) -> LLMEngine:
    """Factory selecting the configured inference backend (disabled, local, or remote)."""
    if settings.ai_inference_mode == "disabled":
        return DisabledLLMEngine()
    # Phase 3 will plug in LocalQwenLoraEngine and RemoteQwenEngine behind this factory.
    return UnconfiguredModeEngine(settings.ai_inference_mode)
