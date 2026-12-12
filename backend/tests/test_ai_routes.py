"""API integration tests for Stage 4 AI workflow routes."""

from __future__ import annotations

import json
from typing import Any
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from app.llm.engine import DisabledLLMEngine, EngineStatus, MockLLMEngine, RemoteQwenEngine
from tests.conftest import build_test_app, make_settings

AUTH_HEADERS = {"Authorization": "Bearer test-jwt-token"}
PROJECT_ID = str(uuid4())
REQ_ID_1 = str(uuid4())
REQ_ID_2 = str(uuid4())


class ScriptedEngine:
    """Test LLMEngine returning queued responses or raising configured errors."""

    def __init__(self, responses: list[str | Exception], *, mode: str = "remote") -> None:
        self._responses = list(responses)
        self._mode = mode

    def status(self) -> EngineStatus:
        return EngineStatus(mode=self._mode, ready=True, reason=None)  # type: ignore[arg-type]

    async def startup(self) -> None:
        return None

    async def shutdown(self) -> None:
        return None

    async def generate_structured(self, system_prompt: str, user_prompt: str) -> str:
        item = self._responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def _project_row(
    *,
    title: str = "Clinic Portal",
    original_request: str = "Build a booking portal with email login. Maybe add SMS reminders.",
    requirements: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {
        "id": PROJECT_ID,
        "title": title,
        "original_request": original_request,
        "created_at": "2026-12-10T10:00:00Z",
        "requirements": requirements if requirements is not None else [],
    }


def test_ai_routes_require_bearer_token_and_handle_401() -> None:
    app_no_auth = build_test_app(lambda _req: httpx.Response(200, json=[]))
    with TestClient(app_no_auth) as client:
        for path, body in (
            (f"/projects/{PROJECT_ID}/analyze", {}),
            (f"/projects/{PROJECT_ID}/clarifications/questions", {}),
            (f"/projects/{PROJECT_ID}/clarifications/resolve", {"answers": [{"question_id": "q1", "answer": "Yes"}]}),
            (f"/projects/{PROJECT_ID}/brief/generate", {}),
        ):
            res = client.post(path, json=body)
            assert res.status_code in {401, 403}

    app_401 = build_test_app(lambda _req: httpx.Response(401, json={"message": "expired"}))
    with TestClient(app_401) as client:
        res_401 = client.post(f"/projects/{PROJECT_ID}/analyze", headers=AUTH_HEADERS, json={})
    assert res_401.status_code == 401
    assert res_401.headers["www-authenticate"] == "Bearer"


def test_ai_routes_return_404_for_missing_or_unowned_projects() -> None:
    app = build_test_app(lambda _req: httpx.Response(200, json=[]))
    missing_id = str(uuid4())
    with TestClient(app) as client:
        for path, body in (
            (f"/projects/{missing_id}/analyze", {}),
            (f"/projects/{missing_id}/clarifications/questions", {}),
            (f"/projects/{missing_id}/clarifications/resolve", {"answers": [{"question_id": "q1", "answer": "Yes"}]}),
            (f"/projects/{missing_id}/brief/generate", {}),
        ):
            res = client.post(path, headers=AUTH_HEADERS, json=body)
            assert res.status_code == 404
            assert res.json()["detail"] == "Project not found"


def test_analyze_defaults_to_no_persistence_and_persists_when_requested() -> None:
    captured: list[httpx.Request] = []
    project = _project_row()

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        if request.method == "GET" and request.url.path.endswith("/projects"):
            return httpx.Response(200, json=[project])
        if request.method == "POST" and request.url.path.endswith("/rpc/replace_project_requirements"):
            return httpx.Response(204)
        return httpx.Response(500, json={"message": "unexpected"})

    engine = ScriptedEngine(
        [
            json.dumps(
                {
                    "items": [
                        {
                            "description": "Booking portal with email login",
                            "status": "confirmed",
                            "source_quote": "booking portal with email login",
                        },
                        {
                            "description": "Hallucinated SSO quote",
                            "status": "confirmed",
                            "source_quote": "must use enterprise SSO",
                        },
                    ]
                }
            ),
            json.dumps(
                {
                    "questions": [
                        {
                            "id": "q1",
                            "question": "Is enterprise SSO required?",
                            "target": "Hallucinated SSO quote",
                            "status": "missing",
                        }
                    ]
                }
            ),
            json.dumps(
                {
                    "items": [
                        {
                            "description": "Booking portal with email login",
                            "status": "confirmed",
                            "source_quote": "booking portal with email login",
                        },
                        {
                            "description": "Ungrounded requirement",
                            "status": "unclear",
                            "source_quote": "not in original text",
                        },
                    ]
                }
            ),
        ]
    )

    app = build_test_app(
        handler,
        settings=make_settings(ai_inference_mode="remote", ai_remote_url="https://gpu.internal"),
        llm_engine=engine,
    )
    with TestClient(app) as client:
        # Default call: persist=false, no RPC write
        res_default = client.post(f"/projects/{PROJECT_ID}/analyze", headers=AUTH_HEADERS)
        assert res_default.status_code == 200
        body_default = res_default.json()
        assert body_default["project_id"] == PROJECT_ID
        assert body_default["persisted"] is False
        assert body_default["provider_used"] == "ai"
        assert body_default["fallback_reason"] is None
        assert body_default["items"][0]["status"] == "confirmed"
        assert body_default["items"][1]["status"] == "missing"
        assert body_default["items"][1]["source_quote"] is None
        assert len(body_default["clarification_questions"]) == 1
        assert len(captured) == 1

        # Explicit persist=true, include_clarifications=false: writes grounded items via RPC
        res_persist = client.post(
            f"/projects/{PROJECT_ID}/analyze",
            headers=AUTH_HEADERS,
            json={"persist": True, "include_clarifications": False},
        )
        assert res_persist.status_code == 200
        body_persist = res_persist.json()
        assert body_persist["persisted"] is True
        assert body_persist["clarification_questions"] == []
        assert len(captured) == 3
        rpc_req = captured[2]
        assert rpc_req.url.path.endswith("/rpc/replace_project_requirements")
        rpc_payload = json.loads(rpc_req.content)
        assert rpc_payload["p_project_id"] == PROJECT_ID
        assert rpc_payload["p_items"][1] == {
            "description": "Ungrounded requirement",
            "status": "missing",
            "source_quote": None,
        }


def test_clarification_questions_and_resolve_workflow() -> None:
    captured: list[httpx.Request] = []
    stored_reqs = [
        {
            "id": REQ_ID_1,
            "sort_order": 0,
            "description": "Booking portal",
            "status": "confirmed",
            "source_quote": "booking portal",
        },
        {
            "id": REQ_ID_2,
            "sort_order": 1,
            "description": "SMS reminders",
            "status": "unclear",
            "source_quote": "Maybe add SMS reminders.",
        },
    ]
    project = _project_row(requirements=stored_reqs)

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        if request.method == "GET" and request.url.path.endswith("/projects"):
            return httpx.Response(200, json=[project])
        if request.method == "POST" and request.url.path.endswith("/rpc/replace_project_requirements"):
            return httpx.Response(204)
        return httpx.Response(500, json={"message": "unexpected"})

    app = build_test_app(
        handler,
        settings=make_settings(ai_inference_mode="mock"),
        llm_engine=MockLLMEngine(),
    )
    with TestClient(app) as client:
        q_res = client.post(
            f"/projects/{PROJECT_ID}/clarifications/questions",
            headers=AUTH_HEADERS,
            json={},
        )
        assert q_res.status_code == 200
        assert q_res.json()["provider_used"] == "mock"
        assert len(q_res.json()["questions"]) >= 1

        # Default persist=false on resolve does not call RPC
        resolve_preview = client.post(
            f"/projects/{PROJECT_ID}/clarifications/resolve",
            headers=AUTH_HEADERS,
            json={
                "answers": [
                    {
                        "question_id": "q1",
                        "question": "Should SMS reminders be included?",
                        "answer": "Yes, appointment reminders only",
                    }
                ]
            },
        )
        assert resolve_preview.status_code == 200
        assert resolve_preview.json()["persisted"] is False
        assert resolve_preview.json()["clarification_notes"] == [
            "Should SMS reminders be included? -> Yes, appointment reminders only"
        ]
        assert all(not req.url.path.endswith("/rpc/replace_project_requirements") for req in captured)

        # Explicit persist=true on resolve calls RPC
        resolve_persist = client.post(
            f"/projects/{PROJECT_ID}/clarifications/resolve",
            headers=AUTH_HEADERS,
            json={
                "persist": True,
                "answers": [{"question_id": "q1", "answer": "Appointment reminders only"}],
            },
        )
        assert resolve_persist.status_code == 200
        assert resolve_persist.json()["persisted"] is True
        assert captured[-1].url.path.endswith("/rpc/replace_project_requirements")


def test_generate_brief_default_preview_and_persistence() -> None:
    captured: list[httpx.Request] = []
    stored_reqs = [
        {
            "id": REQ_ID_1,
            "sort_order": 0,
            "description": "Booking portal with email login",
            "status": "confirmed",
            "source_quote": "booking portal with email login",
        }
    ]
    project = _project_row(requirements=stored_reqs)

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        if request.method == "GET" and request.url.path.endswith("/projects"):
            return httpx.Response(200, json=[project])
        if request.method == "POST" and request.url.path.endswith("/project_briefs"):
            payload = json.loads(request.content)
            return httpx.Response(
                200,
                json=[{"body": payload["body"], "checklist": payload["checklist"]}],
            )
        return httpx.Response(500, json={"message": "unexpected"})

    app = build_test_app(
        handler,
        settings=make_settings(ai_inference_mode="disabled", ai_fallback_to_mock=True),
        llm_engine=DisabledLLMEngine(),
    )
    with TestClient(app) as client:
        res_preview = client.post(
            f"/projects/{PROJECT_ID}/brief/generate",
            headers=AUTH_HEADERS,
            json={
                "clarification_notes": ["Single clinic deployment"],
                "clarifications": [
                    {"question_id": "q1", "question": "Reminder channel?", "answer": "Email only"}
                ],
            },
        )
        assert res_preview.status_code == 200
        preview_data = res_preview.json()
        assert preview_data["persisted"] is False
        assert preview_data["provider_used"] == "mock_fallback"
        assert preview_data["fallback_reason"] == "AI inference is disabled"
        assert "Single clinic deployment" in preview_data["brief"]["body"]
        assert "Reminder channel? -> Email only" in preview_data["brief"]["body"]
        assert len(captured) == 1

        res_persist = client.post(
            f"/projects/{PROJECT_ID}/brief/generate",
            headers=AUTH_HEADERS,
            json={"persist": True},
        )
        assert res_persist.status_code == 200
        assert res_persist.json()["persisted"] is True
        assert captured[-1].url.path.endswith("/project_briefs")
        assert captured[-1].headers["prefer"] == "resolution=merge-duplicates,return=representation"


def test_ai_routes_validation_and_fallback_disabled_error_mapping() -> None:
    project = _project_row()

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET" and request.url.path.endswith("/projects"):
            return httpx.Response(200, json=[project])
        return httpx.Response(500)

    # Request schema validation (422)
    app_valid = build_test_app(handler, llm_engine=MockLLMEngine())
    with TestClient(app_valid) as client:
        assert (
            client.post(
                f"/projects/{PROJECT_ID}/analyze",
                headers=AUTH_HEADERS,
                json={"extra": True},
            ).status_code
            == 422
        )
        assert (
            client.post(
                f"/projects/{PROJECT_ID}/clarifications/resolve",
                headers=AUTH_HEADERS,
                json={"answers": []},
            ).status_code
            == 422
        )
        assert (
            client.post(
                f"/projects/{PROJECT_ID}/brief/generate",
                headers=AUTH_HEADERS,
                json={"items": [{"description": "X", "status": "missing", "source_quote": "bad"}]},
            ).status_code
            == 422
        )

    # Fallback disabled -> structured 503/504/502 error details
    app_disabled = build_test_app(
        handler,
        settings=make_settings(ai_inference_mode="disabled", ai_fallback_to_mock=False),
        llm_engine=DisabledLLMEngine(),
    )
    with TestClient(app_disabled) as client:
        res_503 = client.post(f"/projects/{PROJECT_ID}/analyze", headers=AUTH_HEADERS, json={})
    assert res_503.status_code == 503
    assert res_503.json()["detail"]["code"] == "ai_disabled"

    app_timeout = build_test_app(
        handler,
        settings=make_settings(
            ai_inference_mode="remote",
            ai_remote_url="https://gpu.internal",
            ai_fallback_to_mock=False,
        ),
        llm_engine=ScriptedEngine([httpx.ReadTimeout("timed out")]),
    )
    with TestClient(app_timeout) as client:
        res_504 = client.post(f"/projects/{PROJECT_ID}/brief/generate", headers=AUTH_HEADERS, json={})
    assert res_504.status_code == 504
    assert res_504.json()["detail"]["code"] == "ai_timeout"
    assert res_504.json()["detail"]["retryable"] is True

    app_bad_json = build_test_app(
        handler,
        settings=make_settings(
            ai_inference_mode="remote",
            ai_remote_url="https://gpu.internal",
            ai_fallback_to_mock=False,
        ),
        llm_engine=ScriptedEngine(["not valid json"]),
    )
    with TestClient(app_bad_json) as client:
        res_502 = client.post(f"/projects/{PROJECT_ID}/clarifications/questions", headers=AUTH_HEADERS, json={})
    assert res_502.status_code == 502
    assert res_502.json()["detail"]["code"] == "ai_invalid_output"


def test_remote_qwen_engine_end_to_end_routes_and_fallback() -> None:
    project = _project_row()

    def db_handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET" and request.url.path.endswith("/projects"):
            return httpx.Response(200, json=[project])
        if request.method == "POST" and request.url.path.endswith("/rpc/replace_project_requirements"):
            return httpx.Response(204)
        return httpx.Response(500)

    remote_mode: dict[str, str] = {"mode": "qwen_think"}

    def remote_handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer remote-secret-token"
        if remote_mode["mode"] == "qwen_think":
            content = (
                "<think>Reasoning about booking portal</think>\n"
                "```json\n"
                + json.dumps(
                    {
                        "items": [
                            {
                                "description": "Booking portal with email login",
                                "status": "confirmed",
                                "source_quote": "booking portal with email login",
                            },
                            {
                                "description": "SMS reminders",
                                "status": "unclear",
                                "source_quote": "Maybe add SMS reminders.",
                            },
                        ]
                    }
                )
                + "\n```"
            )
            return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})
        if remote_mode["mode"] == "malformed":
            return httpx.Response(200, json={"choices": [{"message": {"content": "Not valid JSON at all"}}]})
        if remote_mode["mode"] == "timeout":
            raise httpx.ReadTimeout("upstream timed out", request=request)
        return httpx.Response(500, text="upstream failure secret=remote-secret-token")

    settings_fallback = make_settings(
        ai_inference_mode="remote",
        ai_remote_url="https://colab-qwen.example/v1",
        ai_remote_api_key="remote-secret-token",
        ai_remote_model="qwen3-4b-briefready",
        ai_fallback_to_mock=True,
    )
    remote_engine = RemoteQwenEngine(settings_fallback, transport=httpx.MockTransport(remote_handler))
    app = build_test_app(db_handler, settings=settings_fallback, llm_engine=remote_engine)

    with TestClient(app) as client:
        ok_res = client.post(
            f"/projects/{PROJECT_ID}/analyze",
            headers=AUTH_HEADERS,
            json={"persist": True, "include_clarifications": False},
        )
        assert ok_res.status_code == 200
        assert ok_res.json()["provider_used"] == "ai"
        assert ok_res.json()["persisted"] is True

        remote_mode["mode"] = "malformed"
        malformed_res = client.post(
            f"/projects/{PROJECT_ID}/analyze",
            headers=AUTH_HEADERS,
            json={"include_clarifications": False},
        )
        assert malformed_res.status_code == 200
        assert malformed_res.json()["provider_used"] == "mock_fallback"
        assert malformed_res.json()["fallback_reason"] == "AI output was not valid JSON"

        remote_mode["mode"] = "timeout"
        timeout_res = client.post(
            f"/projects/{PROJECT_ID}/brief/generate",
            headers=AUTH_HEADERS,
            json={},
        )
        assert timeout_res.status_code == 200
        assert timeout_res.json()["provider_used"] == "mock_fallback"
        assert timeout_res.json()["fallback_reason"] == "AI inference timed out"

        remote_mode["mode"] = "http_500"
        http_err_res = client.post(
            f"/projects/{PROJECT_ID}/clarifications/questions",
            headers=AUTH_HEADERS,
            json={},
        )
        assert http_err_res.status_code == 200
        assert http_err_res.json()["provider_used"] == "mock_fallback"
        assert http_err_res.json()["fallback_reason"] == "Remote AI inference request failed"
        assert "remote-secret-token" not in http_err_res.text

    # When fallback is disabled, remote HTTP error returns sanitized 502 without secret leakage.
    settings_strict = make_settings(
        ai_inference_mode="remote",
        ai_remote_url="https://colab-qwen.example/v1",
        ai_remote_api_key="remote-secret-token",
        ai_fallback_to_mock=False,
    )
    strict_engine = RemoteQwenEngine(settings_strict, transport=httpx.MockTransport(remote_handler))
    app_strict = build_test_app(db_handler, settings=settings_strict, llm_engine=strict_engine)
    with TestClient(app_strict) as client:
        strict_res = client.post(
            f"/projects/{PROJECT_ID}/analyze",
            headers=AUTH_HEADERS,
            json={},
        )
    assert strict_res.status_code == 502
    assert "remote-secret-token" not in strict_res.text


def test_openapi_and_docs_include_all_ai_workflow_endpoints() -> None:
    app = build_test_app(lambda _req: httpx.Response(200, json=[]), llm_engine=MockLLMEngine())
    with TestClient(app) as client:
        docs_res = client.get("/docs")
        openapi_res = client.get("/openapi.json")

    assert docs_res.status_code == 200
    assert "Swagger UI" in docs_res.text
    assert openapi_res.status_code == 200

    schema = openapi_res.json()
    paths = schema["paths"]
    for expected_path in (
        "/health",
        "/ready",
        "/projects",
        "/projects/{project_id}",
        "/projects/{project_id}/requirements",
        "/projects/{project_id}/brief",
        "/projects/{project_id}/analyze",
        "/projects/{project_id}/clarifications/questions",
        "/projects/{project_id}/clarifications/resolve",
        "/projects/{project_id}/brief/generate",
    ):
        assert expected_path in paths


def test_remote_qwen_lora_prompt_context_and_unavailable_service_handling() -> None:
    project = _project_row(
        title="Bakery Website",
        original_request="Build a modern website quickly for Sweet Crumbs.",
    )
    captured_requests: list[dict[str, Any]] = []

    def db_handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET" and request.url.path.endswith("/projects"):
            return httpx.Response(200, json=[project])
        if request.method == "POST" and request.url.path.endswith("/rpc/replace_project_requirements"):
            return httpx.Response(204)
        return httpx.Response(500)

    def lora_handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content)
        captured_requests.append(payload)
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "summary": "Website for Sweet Crumbs.",
                                    "items": [
                                        {
                                            "id": 1,
                                            "category": "confirmed",
                                            "topic": "Business name",
                                            "quote": "Sweet Crumbs",
                                            "note": "Bakery is called Sweet Crumbs.",
                                            "question": None,
                                        },
                                        {
                                            "id": 2,
                                            "category": "vague",
                                            "topic": "Timeline",
                                            "quote": "quickly",
                                            "note": "Launch date not given.",
                                            "question": "What is the exact launch date?",
                                        },
                                    ],
                                }
                            )
                        }
                    }
                ]
            },
        )

    settings_ok = make_settings(
        ai_inference_mode="remote",
        ai_remote_url="https://gpu.example.com/v1",
        ai_remote_model="briefready-qwen3-lora",
        ai_fallback_to_mock=False,
    )
    engine_ok = RemoteQwenEngine(settings_ok, transport=httpx.MockTransport(lora_handler))
    app_ok = build_test_app(db_handler, settings=settings_ok, llm_engine=engine_ok)

    with TestClient(app_ok) as client:
        res = client.post(
            f"/projects/{PROJECT_ID}/analyze",
            headers=AUTH_HEADERS,
            json={"persist": True, "include_clarifications": False},
        )

    assert res.status_code == 200
    body = res.json()
    assert body["provider_used"] == "ai"
    assert body["persisted"] is True
    assert body["items"][0] == {
        "description": "Business name: Bakery is called Sweet Crumbs.",
        "status": "confirmed",
        "source_quote": "Sweet Crumbs",
    }
    assert body["items"][1]["status"] == "unclear"
    assert body["items"][1]["source_quote"] == "quickly"

    assert len(captured_requests) == 1
    sent_messages = captured_requests[0]["messages"]
    assert captured_requests[0]["model"] == "briefready-qwen3-lora"
    assert sent_messages[0]["role"] == "system"
    assert "source_quote" in sent_messages[0]["content"]
    assert sent_messages[1]["role"] == "user"
    assert "Bakery Website" in sent_messages[1]["content"]
    assert "Build a modern website quickly for Sweet Crumbs." in sent_messages[1]["content"]

    def down_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    engine_down = RemoteQwenEngine(settings_ok, transport=httpx.MockTransport(down_handler))
    app_down = build_test_app(db_handler, settings=settings_ok, llm_engine=engine_down)
    with TestClient(app_down) as client:
        res_down = client.post(
            f"/projects/{PROJECT_ID}/analyze",
            headers=AUTH_HEADERS,
            json={"include_clarifications": False},
        )
    assert res_down.status_code == 502
    assert res_down.json()["detail"]["code"] == "ai_unavailable"
    assert res_down.json()["detail"]["retryable"] is True
