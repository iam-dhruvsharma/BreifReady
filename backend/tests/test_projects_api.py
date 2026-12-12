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


def test_empty_or_unexpected_success_bodies_return_controlled_502() -> None:
    app_empty_create = build_test_app(lambda _req: httpx.Response(201, json=[]))
    with TestClient(app_empty_create) as client:
        res_create = client.post(
            "/projects",
            headers=AUTH_HEADERS,
            json={"title": "Test", "original_request": "Need a booking page."},
        )
    assert res_create.status_code == 502
    assert res_create.json()["detail"] == "The database returned an unexpected response"

    app_empty_brief = build_test_app(lambda _req: httpx.Response(200, json=[]))
    with TestClient(app_empty_brief) as client:
        res_brief = client.put(
            f"/projects/{PROJECT_ID}/brief",
            headers=AUTH_HEADERS,
            json={"body": "Brief", "checklist": []},
        )
    assert res_brief.status_code == 502
    assert res_brief.json()["detail"] == "The database returned an unexpected response"

    app_blank_200 = build_test_app(lambda _req: httpx.Response(200, content=b""))
    with TestClient(app_blank_200) as client:
        res_list_blank = client.get("/projects", headers=AUTH_HEADERS)
        res_read_blank = client.get(f"/projects/{PROJECT_ID}", headers=AUTH_HEADERS)
    assert res_list_blank.status_code == 502
    assert res_read_blank.status_code == 502

    app_non_list = build_test_app(lambda _req: httpx.Response(200, json={"unexpected": "object"}))
    with TestClient(app_non_list) as client:
        res_non_list = client.get("/projects", headers=AUTH_HEADERS)
    assert res_non_list.status_code == 502


def test_invalid_json_on_2xx_response_returns_controlled_502() -> None:
    app_html = build_test_app(lambda _req: httpx.Response(200, content=b"<html>not json</html>"))
    with TestClient(app_html) as client:
        res_list = client.get("/projects", headers=AUTH_HEADERS)
        res_brief = client.put(
            f"/projects/{PROJECT_ID}/brief",
            headers=AUTH_HEADERS,
            json={"body": "Brief", "checklist": []},
        )
    assert res_list.status_code == 502
    assert res_list.json()["detail"] == "The database returned an invalid response"
    assert res_brief.status_code == 502
    assert res_brief.json()["detail"] == "The database returned an invalid response"

    app_bad_create = build_test_app(lambda _req: httpx.Response(201, content=b"{truncated"))
    with TestClient(app_bad_create) as client:
        res_create = client.post(
            "/projects",
            headers=AUTH_HEADERS,
            json={"title": "Test", "original_request": "Need a booking page."},
        )
    assert res_create.status_code == 502


def test_save_brief_missing_or_unowned_project_maps_to_404() -> None:
    brief_payload = {"body": "Draft brief", "checklist": []}

    app_rls_403 = build_test_app(
        lambda _req: httpx.Response(
            403,
            json={"code": "42501", "message": "new row violates row-level security policy"},
        )
    )
    with TestClient(app_rls_403) as client:
        res_403 = client.put(f"/projects/{PROJECT_ID}/brief", headers=AUTH_HEADERS, json=brief_payload)
    assert res_403.status_code == 404
    assert res_403.json()["detail"] == "Project not found"

    app_fk_409 = build_test_app(
        lambda _req: httpx.Response(
            409,
            json={"code": "23503", "message": "insert or update on table project_briefs violates foreign key"},
        )
    )
    with TestClient(app_fk_409) as client:
        res_409 = client.put(f"/projects/{PROJECT_ID}/brief", headers=AUTH_HEADERS, json=brief_payload)
    assert res_409.status_code == 404
    assert res_409.json()["detail"] == "Project not found"


def test_supabase_error_mapping_and_sanitization() -> None:
    cases: list[tuple[int, dict[str, object], int, str]] = [
        (400, {"code": "23514", "message": "check constraint internal_secret"}, 422, "database validation"),
        (400, {"code": "23505", "message": "duplicate key internal_table"}, 409, "conflicts"),
        (400, {"code": "PGRST100", "message": "raw parse error internal_col"}, 400, "rejected the request"),
        (403, {"message": "permission denied internal_schema"}, 403, "do not have access"),
        (404, {"message": "missing table public.projects"}, 404, "not found"),
        (409, {"code": "23505", "message": "unique_idx_secret"}, 409, "conflicts"),
        (422, {"message": "unprocessable internal detail"}, 422, "rejected the request payload"),
        (429, {"message": "rate limit bucket_key"}, 429, "Too many database requests"),
        (503, {"message": "postgres primary down"}, 502, "could not complete"),
    ]

    for upstream_status, upstream_body, expected_status, expected_phrase in cases:
        app = build_test_app(
            lambda _req, st=upstream_status, body=upstream_body: httpx.Response(st, json=body)
        )
        with TestClient(app) as client:
            response = client.get("/projects", headers=AUTH_HEADERS)
        assert response.status_code == expected_status
        detail = response.json()["detail"]
        assert expected_phrase in detail
        assert str(upstream_body["message"]) not in detail
