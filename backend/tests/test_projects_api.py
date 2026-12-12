"""Regression tests for all five existing project/requirement/brief endpoints."""

from __future__ import annotations

import json
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from tests.conftest import build_test_app, make_settings

AUTH_HEADERS = {"Authorization": "Bearer test-jwt-token"}
PROJECT_ID = str(uuid4())
REQ_ID = str(uuid4())


def test_list_projects_requires_bearer_token() -> None:
    app = build_test_app(lambda req: httpx.Response(200, json=[]))
    with TestClient(app) as client:
        response = client.get("/projects")
    assert response.status_code in {401, 403}


def test_list_projects_success_and_negative_offset() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            200,
            json=[
                {
                    "id": PROJECT_ID,
                    "title": "Test Website",
                    "created_at": "2026-12-10T10:00:00Z",
                }
            ],
        )

    app = build_test_app(handler)
    with TestClient(app) as client:
        ok = client.get("/projects?offset=10", headers=AUTH_HEADERS)
        bad = client.get("/projects?offset=-1", headers=AUTH_HEADERS)

    assert ok.status_code == 200
    assert ok.json() == [
        {
            "id": PROJECT_ID,
            "title": "Test Website",
            "created_at": "2026-12-10T10:00:00Z",
        }
    ]
    assert captured[0].headers["authorization"] == "Bearer test-jwt-token"
    assert captured[0].headers["apikey"] == "sb_publishable_test_key"
    assert dict(captured[0].url.params) == {
        "select": "id,title,created_at",
        "order": "created_at.desc,id.desc",
        "limit": "50",
        "offset": "10",
    }
    assert bad.status_code == 422
    assert bad.json()["detail"] == "Offset cannot be negative"


def test_create_project_success_and_validation() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            201,
            json=[
                {
                    "id": PROJECT_ID,
                    "title": "Test Website",
                    "original_request": "Need a booking page.",
                    "created_at": "2026-12-10T10:00:00Z",
                }
            ],
        )

    app = build_test_app(handler)
    with TestClient(app) as client:
        created = client.post(
            "/projects",
            headers=AUTH_HEADERS,
            json={"title": "  Test Website  ", "original_request": "Need a booking page."},
        )
        blank_req = client.post(
            "/projects",
            headers=AUTH_HEADERS,
            json={"title": "Valid", "original_request": "   "},
        )
        extra_field = client.post(
            "/projects",
            headers=AUTH_HEADERS,
            json={"title": "Valid", "original_request": "Req", "unexpected": 1},
        )

    assert created.status_code == 201
    assert created.json()["title"] == "Test Website"
    assert captured[0].headers["prefer"] == "return=representation"
    assert json.loads(captured[0].content) == {
        "title": "Test Website",
        "original_request": "Need a booking page.",
    }
    assert blank_req.status_code == 422
    assert extra_field.status_code == 422


def test_read_project_success_and_not_found() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if f"eq.{PROJECT_ID}" in str(request.url):
            return httpx.Response(
                200,
                json=[
                    {
                        "id": PROJECT_ID,
                        "title": "Test Website",
                        "original_request": "Need a booking page.",
                        "created_at": "2026-12-10T10:00:00Z",
                        "requirements": [
                            {
                                "id": REQ_ID,
                                "sort_order": 0,
                                "description": "Booking page",
                                "status": "confirmed",
                                "source_quote": "booking page",
                            }
                        ],
                        "project_briefs": {
                            "body": "# Brief",
                            "checklist": [{"text": "Build booking page", "checked": False}],
                        },
                    }
                ],
            )
        return httpx.Response(200, json=[])

    app = build_test_app(handler)
    missing_id = str(uuid4())
    with TestClient(app) as client:
        found = client.get(f"/projects/{PROJECT_ID}", headers=AUTH_HEADERS)
        missing = client.get(f"/projects/{missing_id}", headers=AUTH_HEADERS)

    assert found.status_code == 200
    assert found.json()["requirements"][0]["status"] == "confirmed"
    assert found.json()["project_briefs"]["body"] == "# Brief"
    assert missing.status_code == 404
    assert missing.json()["detail"] == "Project not found"


def test_replace_requirements_validation_and_rpc_error_mapping() -> None:
    mode = {"status": 204, "body": None}

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/rpc/replace_project_requirements")
        if mode["status"] == 204:
            return httpx.Response(204)
        if mode["body"] == "not-json":
            return httpx.Response(mode["status"], content=b"plain text error")
        return httpx.Response(mode["status"], json=mode["body"])

    app = build_test_app(handler)
    valid_payload = {
        "items": [
            {
                "description": "Booking flow",
                "status": "confirmed",
                "source_quote": "booking page",
            },
            {
                "description": "Payment gateway",
                "status": "missing",
                "source_quote": None,
            },
        ]
    }

    with TestClient(app) as client:
        ok = client.put(f"/projects/{PROJECT_ID}/requirements", headers=AUTH_HEADERS, json=valid_payload)
        assert ok.status_code == 204

        bad_missing_quote = client.put(
            f"/projects/{PROJECT_ID}/requirements",
            headers=AUTH_HEADERS,
            json={"items": [{"description": "X", "status": "missing", "source_quote": "should fail"}]},
        )
        assert bad_missing_quote.status_code == 422

        bad_confirmed_no_quote = client.put(
            f"/projects/{PROJECT_ID}/requirements",
            headers=AUTH_HEADERS,
            json={"items": [{"description": "X", "status": "confirmed", "source_quote": "   "}]},
        )
        assert bad_confirmed_no_quote.status_code == 422

        mode.update({"status": 403, "body": {"message": "forbidden"}})
        rpc_forbidden = client.put(f"/projects/{PROJECT_ID}/requirements", headers=AUTH_HEADERS, json=valid_payload)
        assert rpc_forbidden.status_code == 404
        assert rpc_forbidden.json()["detail"] == "Project not found"

        mode.update({"status": 400, "body": {"code": "22023"}})
        quote_mismatch = client.put(f"/projects/{PROJECT_ID}/requirements", headers=AUTH_HEADERS, json=valid_payload)
        assert quote_mismatch.status_code == 422
        assert quote_mismatch.json()["detail"] == "A source quote does not match the original request"

        mode.update({"status": 400, "body": "not-json"})
        malformed_400 = client.put(f"/projects/{PROJECT_ID}/requirements", headers=AUTH_HEADERS, json=valid_payload)
        assert malformed_400.status_code == 502


def test_save_brief_success() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            200,
            json=[
                {
                    "body": "Final brief text",
                    "checklist": [{"text": "Confirm launch date", "checked": True}],
                }
            ],
        )

    app = build_test_app(handler)
    with TestClient(app) as client:
        response = client.put(
            f"/projects/{PROJECT_ID}/brief",
            headers=AUTH_HEADERS,
            json={
                "body": "Final brief text",
                "checklist": [{"text": "Confirm launch date", "checked": True}],
            },
        )

    assert response.status_code == 200
    assert response.json() == {
        "body": "Final brief text",
        "checklist": [{"text": "Confirm launch date", "checked": True}],
    }
    assert captured[0].headers["prefer"] == "resolution=merge-duplicates,return=representation"
    assert dict(captured[0].url.params) == {"on_conflict": "project_id", "select": "body,checklist"}


def test_upstream_auth_timeout_and_cors_handling() -> None:
    def auth_fail(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"message": "JWT expired"})

    app_401 = build_test_app(auth_fail, settings=make_settings(frontend_origins=("http://localhost:5173",)))
    with TestClient(app_401) as client:
        res_401 = client.get("/projects", headers=AUTH_HEADERS, follow_redirects=False)
        cors = client.options(
            "/projects",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "Authorization",
            },
        )

    assert res_401.status_code == 401
    assert res_401.headers["www-authenticate"] == "Bearer"
    assert cors.status_code == 200
    assert cors.headers["access-control-allow-origin"] == "http://localhost:5173"

    def timeout_fail(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)

    app_504 = build_test_app(timeout_fail)
    with TestClient(app_504) as client:
        res_504 = client.get("/projects", headers=AUTH_HEADERS)
    assert res_504.status_code == 504

    def net_fail(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    app_502 = build_test_app(net_fail)
    with TestClient(app_502) as client:
        res_502 = client.get("/projects", headers=AUTH_HEADERS)
    assert res_502.status_code == 502
