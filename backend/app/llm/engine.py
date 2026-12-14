"""Modular LLM inference abstraction for mock, local, and remote Qwen3-4B hosting."""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
from dataclasses import dataclass
from typing import Any, Protocol, runtime_checkable
from urllib.parse import urlsplit

import httpx

from app.config import InferenceMode, Settings

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+|\n+")
_UNCLEAR_HINTS = ("maybe", "probably", "possibly", "tbd", "unclear", "or", "something like", "nice to have")


@dataclass(frozen=True, slots=True)
class EngineStatus:
    """Sanitized readiness snapshot for operational health checks."""

    mode: InferenceMode
    ready: bool
    reason: str | None = None


@runtime_checkable
class LLMEngine(Protocol):
    """Interface implemented by mock, local, and remote Qwen3-4B + LoRA inference engines."""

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


class MockLLMEngine:
    """Deterministic in-process engine returning valid structured JSON without external dependencies."""

    def status(self) -> EngineStatus:
        return EngineStatus(
            mode="mock",
            ready=True,
            reason="Deterministic mock AI engine active",
        )

    async def startup(self) -> None:
        return None

    async def shutdown(self) -> None:
        return None

    async def generate_structured(self, system_prompt: str, user_prompt: str) -> str:
        combined = f"{system_prompt}\n{user_prompt}".lower()
        if "brief" in combined and "checklist" in combined:
            return self._mock_brief_response(user_prompt)
        if "clarification_answers" in combined:
            return self._mock_apply_clarifications_response(user_prompt)
        if "clarification" in combined or "questions" in combined:
            return self._mock_clarifications_response(user_prompt)
        if any(token in combined for token in ("requirement", "source_quote", "confirmed", "missing")):
            return self._mock_requirements_response(user_prompt)

        digest = hashlib.sha256(f"{system_prompt}\n{user_prompt}".encode("utf-8")).hexdigest()[:12]
        return json.dumps({"mode": "mock", "status": "ok", "prompt_digest": digest})

    @staticmethod
    def _extract_request_segment(user_prompt: str) -> str:
        for marker in ("Original request:", "original_request:", "Request:"):
            idx = user_prompt.find(marker)
            if idx != -1:
                segment = user_prompt[idx + len(marker) :].strip()
                for stop_marker in ("\n\nCurrent findings:", "\n\nClarification", "\n\nAdditional"):
                    stop_idx = segment.find(stop_marker)
                    if stop_idx != -1:
                        segment = segment[:stop_idx].strip()
                if segment:
                    return segment
        return user_prompt.strip()

    @classmethod
    def _extract_clauses(cls, text: str, *, limit: int = 4) -> list[str]:
        clauses: list[str] = []
        for raw_part in _SENTENCE_SPLIT_RE.split(text):
            cleaned = raw_part.strip()
            if len(cleaned) >= 4 and cleaned not in clauses:
                clauses.append(cleaned)
            if len(clauses) >= limit:
                break
        return clauses

    @classmethod
    def _mock_requirements_response(cls, user_prompt: str) -> str:
        request_text = cls._extract_request_segment(user_prompt)
        clauses = cls._extract_clauses(request_text, limit=3)
        items: list[dict[str, str | None]] = []

        for idx, clause in enumerate(clauses):
            is_unclear = any(hint in clause.lower() for hint in _UNCLEAR_HINTS) or (idx > 0 and idx == len(clauses) - 1)
            items.append(
                {
                    "description": clause[:180],
                    "status": "unclear" if is_unclear else "confirmed",
                    "source_quote": clause,
                }
            )

        items.append(
            {
                "description": "Target delivery timeline, success metrics, and non-functional constraints",
                "status": "missing",
                "source_quote": None,
            }
        )
        return json.dumps({"items": items})

    @classmethod
    def _mock_clarifications_response(cls, user_prompt: str) -> str:
        clauses = cls._extract_clauses(cls._extract_request_segment(user_prompt), limit=2)
        questions: list[dict[str, str]] = []
        for idx, clause in enumerate(clauses, start=1):
            questions.append(
                {
                    "id": f"q{idx}",
                    "target": clause[:120],
                    "question": f"Please clarify the expected scope and acceptance criteria for: {clause[:120]}",
                }
            )
        if not questions:
            questions.append(
                {
                    "id": "q1",
                    "target": "General project scope",
                    "question": "What are the primary deliverables, target users, and deadline?",
                }
            )
        return json.dumps({"questions": questions})

    @classmethod
    def _mock_apply_clarifications_response(cls, user_prompt: str) -> str:
        request_text = cls._extract_request_segment(user_prompt)
        clauses = cls._extract_clauses(request_text, limit=3)
        items = [
            {
                "description": clause[:180],
                "status": "confirmed",
                "source_quote": clause,
            }
            for clause in clauses
        ]
        return json.dumps({"items": items, "clarification_notes": []})

    @classmethod
    def _mock_brief_response(cls, user_prompt: str) -> str:
        request_text = cls._extract_request_segment(user_prompt)
        clauses = cls._extract_clauses(request_text, limit=4)
        summary_lines = "\n".join(f"- {clause}" for clause in clauses) if clauses else "- Define core project deliverables"
        checklist = [{"text": f"Implement and verify: {clause[:140]}", "checked": False} for clause in clauses]
        if not checklist:
            checklist = [{"text": "Confirm project scope and acceptance criteria", "checked": False}]
        body = (
            "# Project Brief\n\n"
            "## Overview\n"
            f"{request_text[:400] or 'Draft project brief generated in mock mode.'}\n\n"
            "## Key Requirements\n"
            f"{summary_lines}\n"
        )
        return json.dumps({"body": body, "checklist": checklist})


class RemoteQwenEngine:
    """HTTP client engine targeting an OpenAI-compatible or custom Qwen3-4B + LoRA server."""

    def __init__(self, settings: Settings, *, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._settings = settings
        self._transport = transport
        self._client: httpx.AsyncClient | None = None
        self._semaphore = asyncio.Semaphore(settings.ai_concurrency_limit)

    def _has_valid_remote_url(self) -> bool:
        parsed = urlsplit(self._settings.ai_remote_url)
        return parsed.scheme in {"http", "https"} and bool(parsed.netloc)

    @staticmethod
    def _resolve_endpoint_url(base_url: str) -> str:
        cleaned = base_url.strip().rstrip("/")
        if cleaned.endswith("/chat/completions") or cleaned.endswith("/generate"):
            return cleaned
        if cleaned.endswith("/v1"):
            return f"{cleaned}/chat/completions"
        return f"{cleaned}/v1/chat/completions"

    @staticmethod
    def _resolve_generate_url(base_url: str) -> str:
        cleaned = base_url.strip().rstrip("/")
        if cleaned.endswith("/generate"):
            return cleaned
        if cleaned.endswith("/v1/chat/completions"):
            return f"{cleaned[:-len('/v1/chat/completions')]}/generate"
        if cleaned.endswith("/v1"):
            return f"{cleaned[:-len('/v1')]}/generate"
        return f"{cleaned}/generate"

    def status(self) -> EngineStatus:
        if not self._has_valid_remote_url():
            return EngineStatus(
                mode="remote",
                ready=False,
                reason="Remote inference URL is not configured",
            )
        if self._client is None:
            return EngineStatus(
                mode="remote",
                ready=False,
                reason="Remote inference client is not initialized",
            )
        return EngineStatus(mode="remote", ready=True, reason=None)

    async def startup(self) -> None:
        if not self._has_valid_remote_url() or self._client is not None:
            return None

        headers = {"Content-Type": "application/json"}
        if self._settings.ai_remote_api_key:
            headers["Authorization"] = f"Bearer {self._settings.ai_remote_api_key}"

        client_kwargs: dict[str, Any] = {
            "headers": headers,
            "timeout": self._settings.ai_timeout_seconds,
        }
        if self._transport is not None:
            client_kwargs["transport"] = self._transport

        self._client = httpx.AsyncClient(**client_kwargs)

    async def shutdown(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    @staticmethod
    def _extract_remote_text(payload: Any) -> str:
        if isinstance(payload, list) and payload:
            first = payload[0]
            if isinstance(first, dict):
                generated_text = first.get("generated_text")
                if isinstance(generated_text, str) and generated_text.strip():
                    return generated_text.strip()

        if not isinstance(payload, dict):
            raise RuntimeError("Remote inference service returned an unexpected response format")

        choices = payload.get("choices")
        if isinstance(choices, list) and choices:
            first = choices[0]
            if isinstance(first, dict):
                message = first.get("message")
                if isinstance(message, dict) and isinstance(message.get("content"), str):
                    content = message["content"].strip()
                    if content:
                        return content
                if isinstance(first.get("text"), str) and first["text"].strip():
                    return first["text"].strip()

        for key in ("generated_text", "response", "output", "text"):
            value = payload.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()

        raise RuntimeError("Remote inference response did not contain generated text")

    async def generate_structured(self, system_prompt: str, user_prompt: str) -> str:
        if self._client is None or not self._has_valid_remote_url():
            raise RuntimeError("Remote inference engine is not ready")

        endpoint_url = self._resolve_endpoint_url(self._settings.ai_remote_url)
        model_name = self._settings.ai_remote_model or self._settings.qwen_base_model
        generate_payload = {
            "inputs": f"{system_prompt}\n\n{user_prompt}",
            "parameters": {
                "max_new_tokens": self._settings.ai_max_new_tokens,
                "temperature": self._settings.ai_temperature,
                "return_full_text": False,
            },
        }
        if endpoint_url.endswith("/generate"):
            # Text-generation-inference and most Qwen/Colab workers expose a
            # Hugging Face-style /generate route rather than OpenAI chat
            # completions. Sending chat messages to that route returns 4xx and
            # silently triggers the mock fallback in production.
            request_payload = generate_payload
        else:
            request_payload = {
                "model": model_name,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "max_tokens": self._settings.ai_max_new_tokens,
                "temperature": self._settings.ai_temperature,
            }

        async with self._semaphore:
            try:
                response = await self._client.post(endpoint_url, json=request_payload)
                if response.status_code in {404, 405} and not endpoint_url.endswith("/generate"):
                    # A few hosted Qwen workers advertise only their
                    # Hugging Face-compatible route even when the configured
                    # value is the worker base URL. Retry that route only for
                    # a missing-method response, never after a real inference
                    # response or a server error.
                    generate_url = self._resolve_generate_url(self._settings.ai_remote_url)
                    if generate_url != endpoint_url:
                        response = await self._client.post(generate_url, json=generate_payload)
            except httpx.TimeoutException as error:
                raise RuntimeError("Remote inference request timed out") from error
            except httpx.RequestError as error:
                raise RuntimeError("Could not reach remote inference service") from error

        if not response.is_success:
            raise RuntimeError(f"Remote inference service returned HTTP {response.status_code}")

        try:
            data = response.json()
        except ValueError as error:
            raise RuntimeError("Remote inference service returned invalid JSON") from error

        return self._extract_remote_text(data)


class UnconfiguredModeEngine:
    """Placeholder engine for local mode before local Qwen weights/runtime are wired."""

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
    """Factory selecting the configured inference backend (disabled, mock, local, or remote)."""
    if settings.ai_inference_mode == "disabled":
        return DisabledLLMEngine()
    if settings.ai_inference_mode == "mock":
        return MockLLMEngine()
    if settings.ai_inference_mode == "remote":
        return RemoteQwenEngine(settings)
    return UnconfiguredModeEngine(settings.ai_inference_mode)
