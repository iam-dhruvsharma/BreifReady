"""Opt-in live Supabase integration and two-account RLS isolation tests.

Disabled by default. To run against a real Supabase project:
1. Configure valid SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in backend/.env.
2. Export RUN_LIVE_SUPABASE_TESTS=1, TEST_USER_A_TOKEN, and TEST_USER_B_TOKEN
   for two distinct confirmed Supabase Auth accounts.
"""

from __future__ import annotations

import os
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator
from uuid import uuid4

import httpx
import pytest
from dotenv import load_dotenv
from fastapi.testclient import TestClient

from main import create_app

_LIVE_ENABLED = os.getenv("RUN_LIVE_SUPABASE_TESTS", "").strip() == "1"
_TOKEN_A_SET = bool(os.getenv("TEST_USER_A_TOKEN", "").strip())
_TOKEN_B_SET = bool(os.getenv("TEST_USER_B_TOKEN", "").strip())

pytestmark = [
    pytest.mark.live,
    pytest.mark.skipif(
        not (_LIVE_ENABLED and _TOKEN_A_SET and _TOKEN_B_SET),
        reason=(
            "Live Supabase integration tests are disabled by default; set "
            "RUN_LIVE_SUPABASE_TESTS=1, TEST_USER_A_TOKEN, and TEST_USER_B_TOKEN to run."
        ),
    ),
]


@contextmanager
def _live_client() -> Iterator[TestClient | httpx.Client]:
    """Yield an HTTP client against LIVE_API_BASE_URL or an in-process FastAPI app."""
    live_base_url = os.getenv("LIVE_API_BASE_URL", "").strip().rstrip("/")
    if live_base_url:
        with httpx.Client(base_url=live_base_url, timeout=30.0) as client:
            yield client
        return

    env_path = Path(__file__).resolve().parents[1] / ".env"
    if env_path.is_file():
        load_dotenv(env_path, override=False)

    app = create_app()
    with TestClient(app) as client:
        yield client


def _bearer_headers(env_var_name: str) -> dict[str, str]:
    token = os.getenv(env_var_name, "").strip()
    if not token:
        pytest.fail(f"Missing required environment variable: {env_var_name}")
    return {"Authorization": f"Bearer {token}"}


def test_live_supabase_two_account_rls_and_ai_persistence() -> None:
    """Verify live project CRUD, AI workflow persistence, and 2-account RLS isolation."""
    headers_a = _bearer_headers("TEST_USER_A_TOKEN")
    headers_b = _bearer_headers("TEST_USER_B_TOKEN")
    if headers_a["Authorization"] == headers_b["Authorization"]:
        pytest.fail("TEST_USER_A_TOKEN and TEST_USER_B_TOKEN must belong to two distinct accounts")

    test_tag = uuid4().hex[:8]
    project_title = f"[LIVE-TEST] BriefReady Integration {test_tag}"
    original_request = (
        "Build a client onboarding portal with email login. "
        "Maybe add automated reminder notifications later."
    )

    with _live_client() as client:
        health_res = client.get("/health")
        assert health_res.status_code == 200

        ready_res = client.get("/ready")
        assert ready_res.status_code == 200
        assert ready_res.json()["supabase_ready"] is True

        # 1. User A creates an isolated, identifiable project and retrieves it.
        create_res = client.post(
            "/projects",
            headers=headers_a,
            json={"title": project_title, "original_request": original_request},
        )
        assert create_res.status_code == 201
        created = create_res.json()
        project_id = created["id"]
        assert created["title"] == project_title
        assert created["original_request"] == original_request

        list_a_res = client.get("/projects", headers=headers_a)
        assert list_a_res.status_code == 200
        assert any(row["id"] == project_id for row in list_a_res.json())

        read_a_initial = client.get(f"/projects/{project_id}", headers=headers_a)
        assert read_a_initial.status_code == 200
        assert read_a_initial.json()["id"] == project_id

        # 2. User A runs AI workflow endpoints with persist=true.
        analyze_res = client.post(
            f"/projects/{project_id}/analyze",
            headers=headers_a,
            json={"persist": True, "include_clarifications": True},
        )
        assert analyze_res.status_code == 200
        analyze_body = analyze_res.json()
        assert analyze_body["project_id"] == project_id
        assert analyze_body["persisted"] is True
        assert len(analyze_body["items"]) >= 1

        questions_res = client.post(
            f"/projects/{project_id}/clarifications/questions",
            headers=headers_a,
            json={},
        )
        assert questions_res.status_code == 200
        questions = questions_res.json()["questions"]

        question_id = questions[0]["id"] if questions else "q1"
        question_text = questions[0]["question"] if questions else "Clarify notifications"
        resolve_res = client.post(
            f"/projects/{project_id}/clarifications/resolve",
            headers=headers_a,
            json={
                "persist": True,
                "answers": [
                    {
                        "question_id": question_id,
                        "question": question_text,
                        "answer": "Email reminders only for v1",
                    }
                ],
            },
        )
        assert resolve_res.status_code == 200
        resolve_body = resolve_res.json()
        assert resolve_body["persisted"] is True

        brief_res = client.post(
            f"/projects/{project_id}/brief/generate",
            headers=headers_a,
            json={
                "persist": True,
                "clarification_notes": resolve_body["clarification_notes"],
            },
        )
        assert brief_res.status_code == 200
        brief_body = brief_res.json()
        assert brief_body["persisted"] is True
        assert brief_body["brief"]["body"].strip()
        assert len(brief_body["brief"]["checklist"]) >= 1

        # 3. User B must not see User A's project and must receive 404 on every project/AI route.
        list_b_res = client.get("/projects", headers=headers_b)
        assert list_b_res.status_code == 200
        assert all(row["id"] != project_id for row in list_b_res.json())

        assert client.get(f"/projects/{project_id}", headers=headers_b).status_code == 404
        assert (
            client.put(
                f"/projects/{project_id}/requirements",
                headers=headers_b,
                json={"items": [{"description": "Probe", "status": "missing", "source_quote": None}]},
            ).status_code
            == 404
        )
        assert (
            client.put(
                f"/projects/{project_id}/brief",
                headers=headers_b,
                json={"body": "Overwrite attempt", "checklist": []},
            ).status_code
            == 404
        )
        assert client.post(f"/projects/{project_id}/analyze", headers=headers_b, json={}).status_code == 404
        assert (
            client.post(f"/projects/{project_id}/clarifications/questions", headers=headers_b, json={}).status_code
            == 404
        )
        assert (
            client.post(
                f"/projects/{project_id}/clarifications/resolve",
                headers=headers_b,
                json={"answers": [{"question_id": "q1", "answer": "Probe"}]},
            ).status_code
            == 404
        )
        assert client.post(f"/projects/{project_id}/brief/generate", headers=headers_b, json={}).status_code == 404

        # 4. User A can still retrieve their project with persisted requirements and brief intact.
        read_a_final = client.get(f"/projects/{project_id}", headers=headers_a)
        assert read_a_final.status_code == 200
        final_data = read_a_final.json()
        assert len(final_data["requirements"]) >= 1
        assert final_data["project_briefs"] is not None
        assert final_data["project_briefs"]["body"] == brief_body["brief"]["body"]
        assert final_data["project_briefs"]["checklist"] == brief_body["brief"]["checklist"]
