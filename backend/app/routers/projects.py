"""Authenticated project, requirements, and brief persistence endpoints."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, Response

from app.dependencies import Token
from app.schemas.projects import (
    BriefInput,
    FindingsInput,
    Project,
    ProjectDetail,
    ProjectInput,
    ProjectSummary,
)
from app.services.supabase import supabase_request

router = APIRouter(tags=["projects"])


def _require_rows(rows: Any) -> list[dict[str, Any]]:
    """Validate that PostgREST returned a JSON list of row objects."""
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise HTTPException(502, "The database returned an unexpected response")
    return rows


def _require_first_row(rows: Any) -> dict[str, Any]:
    """Validate that PostgREST returned at least one row object."""
    validated = _require_rows(rows)
    if not validated:
        raise HTTPException(502, "The database returned an unexpected response")
    return validated[0]


@router.get("/projects", response_model=list[ProjectSummary])
async def list_projects(request: Request, token: Token, offset: int = 0) -> Any:
    if offset < 0:
        raise HTTPException(422, "Offset cannot be negative")
    rows = await supabase_request(
        request,
        token,
        "GET",
        "projects",
        params={"select": "id,title,created_at", "order": "created_at.desc,id.desc", "limit": 50, "offset": offset},
    )
    return _require_rows(rows)


@router.post("/projects", response_model=Project, status_code=201)
async def create_project(request: Request, token: Token, project: ProjectInput) -> Any:
    rows = await supabase_request(
        request,
        token,
        "POST",
        "projects",
        params={"select": "id,title,original_request,created_at"},
        payload=project.model_dump(),
        prefer="return=representation",
    )
    return _require_first_row(rows)


@router.get("/projects/{project_id}", response_model=ProjectDetail)
async def read_project(request: Request, token: Token, project_id: UUID) -> Any:
    rows = _require_rows(
        await supabase_request(
            request,
            token,
            "GET",
            "projects",
            params={
                "id": f"eq.{project_id}",
                "select": "id,title,original_request,created_at,requirements(id,sort_order,description,status,source_quote),project_briefs(body,checklist,initial_body,initial_checklist,final_body,final_checklist)",
                "requirements.order": "sort_order.asc",
            },
        )
    )
    if not rows:
        raise HTTPException(404, "Project not found")
    return rows[0]


@router.put("/projects/{project_id}/requirements", status_code=204, response_class=Response)
async def replace_requirements(
    request: Request, token: Token, project_id: UUID, findings: FindingsInput
) -> Response:
    await supabase_request(
        request,
        token,
        "POST",
        "rpc/replace_project_requirements",
        payload={"p_project_id": str(project_id), "p_items": findings.model_dump()["items"]},
        expect_json=False,
    )
    return Response(status_code=204)


@router.put("/projects/{project_id}/brief", response_model=BriefInput)
async def save_brief(
    request: Request, token: Token, project_id: UUID, brief: BriefInput
) -> Any:
    payload = brief.model_dump()
    stage = payload.pop("stage", "final")
    if stage == "initial":
        payload = {
            "project_id": str(project_id),
            "initial_body": payload["body"],
            "initial_checklist": payload["checklist"],
        }
        select = "body,checklist,initial_body,initial_checklist,final_body,final_checklist"
    else:
        payload = {
            "project_id": str(project_id),
            "body": payload["body"],
            "checklist": payload["checklist"],
            "final_body": payload["body"],
            "final_checklist": payload["checklist"],
        }
        select = "body,checklist,initial_body,initial_checklist,final_body,final_checklist"
    rows = await supabase_request(
        request,
        token,
        "POST",
        "project_briefs",
        params={"on_conflict": "project_id", "select": select},
        payload=payload,
        prefer="resolution=merge-duplicates,return=representation",
    )
    row = _require_first_row(rows)
    return {"body": row.get("body", ""), "checklist": row.get("checklist", []), "stage": stage}
