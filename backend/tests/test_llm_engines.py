"""Focused tests for MockLLMEngine, RemoteQwenEngine, and Stage 1 configuration."""

from __future__ import annotations

import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.llm.engine import MockLLMEngine, RemoteQwenEngine, build_llm_engine
from tests.conftest import build_test_app, make_settings


def test_mock_engine_readiness_and_factory() -> None:
    settings = make_settings(ai_inference_mode="mock")
    engine = build_llm_engine(settings)
    assert isinstance(engine, MockLLMEngine)

    app = build_test_app(lambda _req: httpx.Response(200, json=[]), settings=settings)
    with TestClient(app) as client:
        response = client.get("/ready")

    assert response.status_code == 200
    assert response.json()["status"] == "ready"
    assert response.json()["model_ready"] is True
    assert response.json()["inference_mode"] == "mock"


def test_mock_engine_outputs_are_deterministic_and_structured() -> None:
    engine = MockLLMEngine()
    original_request = "Build a client portal with login. Maybe add export later."

    async def run() -> tuple[str, str, str, str, str]:
        req_1 = await engine.generate_structured(
            "Extract requirements with source_quote.",
            f"Original request: {original_request}",
        )
        req_2 = await engine.generate_structured(
            "Extract requirements with source_quote.",
            f"Original request: {original_request}",
        )
        clarify = await engine.generate_structured(
            "Generate clarification questions.",
            f"Original request: {original_request}",
        )
        brief = await engine.generate_structured(
            "Generate a project brief and checklist.",
            f"Original request: {original_request}",
        )
        generic = await engine.generate_structured("System prompt", "Generic input")
        return req_1, req_2, clarify, brief, generic

    req_1, req_2, clarify_raw, brief_raw, generic_raw = asyncio.run(run())

    assert req_1 == req_2
    req_data = json.loads(req_1)
    assert len(req_data["items"]) >= 2
    for item in req_data["items"]:
        if item["status"] == "missing":
            assert item["source_quote"] is None
        else:
            assert item["source_quote"] in original_request

    clarify_data = json.loads(clarify_raw)
    assert clarify_data["questions"]
    assert all("question" in q for q in clarify_data["questions"])

    brief_data = json.loads(brief_raw)
    assert brief_data["body"].startswith("# Project Brief")
    assert brief_data["checklist"]
    assert all(isinstance(c["checked"], bool) for c in brief_data["checklist"])

    generic_data = json.loads(generic_raw)
    assert generic_data["mode"] == "mock"
    assert generic_data["status"] == "ok"


def test_remote_engine_lifecycle_and_ready_endpoint() -> None:
    settings_ready = make_settings(
        ai_inference_mode="remote",
        ai_remote_url="https://gpu.internal",
    )
    engine = build_llm_engine(settings_ready)
    assert isinstance(engine, RemoteQwenEngine)
    assert engine.status().ready is False

    app_ready = build_test_app(
        lambda _req: httpx.Response(200, json=[]),
        settings=settings_ready,
        llm_engine=engine,
    )
    with TestClient(app_ready) as client:
        res = client.get("/ready")
        assert res.status_code == 200
        assert res.json() == {
            "status": "ready",
            "supabase_ready": True,
            "model_ready": True,
            "inference_mode": "remote",
            "reason": None,
        }
    assert engine.status().ready is False

    settings_missing_url = make_settings(ai_inference_mode="remote", ai_remote_url="")
    app_unconfigured = build_test_app(
        lambda _req: httpx.Response(200, json=[]),
        settings=settings_missing_url,
    )
    with TestClient(app_unconfigured) as client:
        res_503 = client.get("/ready")
    assert res_503.status_code == 503
    assert res_503.json()["model_ready"] is False
    assert res_503.json()["reason"] == "Remote inference URL is not configured"


def test_remote_engine_openai_and_custom_payload_handling() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        if str(request.url).endswith("/generate"):
            return httpx.Response(200, json={"generated_text": '{"ok": true}'})
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": '{"items": []}'}}]},
        )

    settings = make_settings(
        ai_inference_mode="remote",
        ai_remote_url="https://gpu.internal/v1",
        ai_remote_api_key="secret-remote-key",
        ai_remote_model="briefready-qwen3-lora",
        ai_temperature=0.1,
        ai_max_new_tokens=512,
    )
    engine = RemoteQwenEngine(settings, transport=httpx.MockTransport(handler))

    async def run() -> str:
        await engine.startup()
        try:
            return await engine.generate_structured("sys", "usr")
        finally:
            await engine.shutdown()

    result = asyncio.run(run())
    assert result == '{"items": []}'
    assert str(captured[0].url) == "https://gpu.internal/v1/chat/completions"
    assert captured[0].headers["authorization"] == "Bearer secret-remote-key"
    body = json.loads(captured[0].content)
    assert body == {
        "model": "briefready-qwen3-lora",
        "messages": [
            {"role": "system", "content": "sys"},
            {"role": "user", "content": "usr"},
        ],
        "max_tokens": 512,
        "temperature": 0.1,
    }

    custom_settings = make_settings(
        ai_inference_mode="remote",
        ai_remote_url="https://colab.example/generate",
    )
    custom_engine = RemoteQwenEngine(custom_settings, transport=httpx.MockTransport(handler))

    async def run_custom() -> str:
        await custom_engine.startup()
        try:
            return await custom_engine.generate_structured("sys", "usr")
        finally:
            await custom_engine.shutdown()

    assert asyncio.run(run_custom()) == '{"ok": true}'


def test_remote_engine_sanitizes_errors() -> None:
    def make_failing_engine(handler) -> RemoteQwenEngine:
        settings = make_settings(
            ai_inference_mode="remote",
            ai_remote_url="https://gpu.internal",
            ai_remote_api_key="super-secret-token",
        )
        return RemoteQwenEngine(settings, transport=httpx.MockTransport(handler))

    async def call_once(engine: RemoteQwenEngine) -> str:
        await engine.startup()
        try:
            return await engine.generate_structured("sys", "usr")
        finally:
            await engine.shutdown()

    timeout_engine = make_failing_engine(
        lambda req: (_ for _ in ()).throw(httpx.ReadTimeout("timeout", request=req))
    )
    with pytest.raises(RuntimeError, match="timed out"):
        asyncio.run(call_once(timeout_engine))

    net_engine = make_failing_engine(
        lambda req: (_ for _ in ()).throw(httpx.ConnectError("refused", request=req))
    )
    with pytest.raises(RuntimeError, match="Could not reach"):
        asyncio.run(call_once(net_engine))

    http_err_engine = make_failing_engine(
        lambda _req: httpx.Response(502, text="internal secret stacktrace super-secret-token")
    )
    with pytest.raises(RuntimeError, match="HTTP 502") as exc_info:
        asyncio.run(call_once(http_err_engine))
    assert "super-secret-token" not in str(exc_info.value)
    assert "stacktrace" not in str(exc_info.value)

    bad_json_engine = make_failing_engine(lambda _req: httpx.Response(200, content=b"not-json"))
    with pytest.raises(RuntimeError, match="invalid JSON"):
        asyncio.run(call_once(bad_json_engine))

    empty_text_engine = make_failing_engine(
        lambda _req: httpx.Response(200, json={"choices": [{"message": {"content": "   "}}]})
    )
    with pytest.raises(RuntimeError, match="did not contain generated text"):
        asyncio.run(call_once(empty_text_engine))


def test_settings_from_env_parses_mock_and_stage1_ai_options(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_INFERENCE_MODE", "mock")
    monkeypatch.setenv("AI_REMOTE_MODEL", "qwen3-4b-briefready")
    monkeypatch.setenv("AI_TEMPERATURE", "0.0")
    monkeypatch.setenv("AI_FALLBACK_TO_MOCK", "false")

    loaded = Settings.from_env()
    assert loaded.ai_inference_mode == "mock"
    assert loaded.ai_remote_model == "qwen3-4b-briefready"
    assert loaded.ai_temperature == 0.0
    assert loaded.ai_fallback_to_mock is False

    monkeypatch.setenv("AI_TEMPERATURE", "-0.1")
    with pytest.raises(RuntimeError, match="Float configuration"):
        Settings.from_env()


def test_remote_engine_defaults_to_qwen_lora_adapter_and_rejects_hf_repo_url() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": [{"type": "text", "text": '{"items": []}'}],
                        }
                    }
                ]
            },
        )

    settings = make_settings(
        ai_inference_mode="remote",
        ai_remote_url="https://inference.example.com/v1",
    )
    engine = RemoteQwenEngine(settings, transport=httpx.MockTransport(handler))

    async def run() -> str:
        await engine.startup()
        try:
            return await engine.generate_structured("sys", "usr")
        finally:
            await engine.shutdown()

    assert asyncio.run(run()) == '{"items": []}'
    sent_payload = json.loads(captured[0].content)
    assert sent_payload["model"] == "AaravKr002/briefready-qwen3-lora"

    hf_repo_settings = make_settings(
        ai_inference_mode="remote",
        ai_remote_url="https://huggingface.co/AaravKr002/briefready-qwen3-lora",
    )
    hf_repo_engine = RemoteQwenEngine(hf_repo_settings)
    assert hf_repo_engine.status().ready is False
    assert "Hugging Face repository URL" in (hf_repo_engine.status().reason or "")
