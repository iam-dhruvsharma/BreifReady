"""Tests for health/readiness endpoints and startup configuration validation."""

from __future__ import annotations

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings, validate_supabase_config
from tests.conftest import FakeReadyEngine, build_test_app, make_settings


def test_health_returns_ok() -> None:
    app = build_test_app(lambda req: httpx.Response(200, json=[]))
    with TestClient(app) as client:
        response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_ready_when_inference_disabled_returns_200() -> None:
    app = build_test_app(lambda req: httpx.Response(200, json=[]))
    with TestClient(app) as client:
        response = client.get("/ready")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ready",
        "supabase_ready": True,
        "model_ready": False,
        "inference_mode": "disabled",
        "reason": "AI inference is disabled",
    }


def test_ready_when_local_or_remote_engine_not_ready_returns_503() -> None:
    app = build_test_app(
        lambda req: httpx.Response(200, json=[]),
        settings=make_settings(ai_inference_mode="local"),
    )
    with TestClient(app) as client:
        response = client.get("/ready")
    assert response.status_code == 503
    assert response.json()["status"] == "not_ready"
    assert response.json()["model_ready"] is False
    assert response.json()["inference_mode"] == "local"


def test_ready_when_mock_engine_ready_returns_200() -> None:
    app = build_test_app(
        lambda req: httpx.Response(200, json=[]),
        settings=make_settings(ai_inference_mode="remote", ai_remote_url="https://gpu.internal"),
        llm_engine=FakeReadyEngine(mode="remote", ready=True, reason=None),
    )
    with TestClient(app) as client:
        response = client.get("/ready")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ready",
        "supabase_ready": True,
        "model_ready": True,
        "inference_mode": "remote",
        "reason": None,
    }


def test_validate_supabase_config_rejects_invalid_values() -> None:
    with pytest.raises(RuntimeError, match="HTTPS"):
        validate_supabase_config("http://example.supabase.co", "sb_publishable_123")
    with pytest.raises(RuntimeError, match="HTTPS"):
        validate_supabase_config("https://example.supabase.co/extra", "sb_publishable_123")
    with pytest.raises(RuntimeError, match="publishable key"):
        validate_supabase_config("https://example.supabase.co", "wrong_key")


def test_settings_from_env_validates_inference_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_INFERENCE_MODE", "invalid")
    with pytest.raises(RuntimeError, match="AI_INFERENCE_MODE"):
        Settings.from_env()

    monkeypatch.setenv("AI_INFERENCE_MODE", "remote")
    monkeypatch.setenv("AI_REMOTE_URL", "not-a-url")
    with pytest.raises(RuntimeError, match="AI_REMOTE_URL"):
        Settings.from_env()

    monkeypatch.setenv("AI_REMOTE_URL", "https://huggingface.co/AaravKr002/briefready-qwen3-lora")
    with pytest.raises(RuntimeError, match="Hugging Face model repository"):
        Settings.from_env()

    monkeypatch.setenv("AI_INFERENCE_MODE", "local")
    monkeypatch.setenv("QWEN_BASE_MODEL", "Qwen/Qwen3-4B-Instruct-2507")
    monkeypatch.setenv("QWEN_LORA_ADAPTER_PATH", r"C:\models\final_adapter")
    loaded = Settings.from_env()
    assert loaded.ai_inference_mode == "local"
    assert loaded.qwen_base_model == "Qwen/Qwen3-4B-Instruct-2507"
    assert loaded.qwen_lora_adapter == "AaravKr002/briefready-qwen3-lora"
    assert loaded.qwen_lora_adapter_path == r"C:\models\final_adapter"
