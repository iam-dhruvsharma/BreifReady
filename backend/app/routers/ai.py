"""Authenticated AI workflow endpoints for analysis, clarifications, and brief generation."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any, NoReturn
from uuid import UUID

from fastapi import APIRouter, Body, HTTPException, Request

from app.config import Settings
from app.dependencies import AIServiceDep, Token
from app.schemas.ai import (
    AIErrorCode,
    AIErrorDetail,
    AIErrorResponse,
    AnalyzeRequirementsRequest,
    AnalyzeRequirementsResponse,
    ApplyClarificationsRequest,
    ApplyClarificationsResponse,
    ClarificationQuestion,
    GenerateBriefRequest,
    GenerateBriefResponse,
    GenerateClarificationsRequest,
    GenerateClarificationsResponse,
    ProviderUsed,
)
from app.schemas.projects import BriefInput, Finding
from app.services.ai import AIWorkflowError, ground_finding
from app.services.supabase import supabase_request

router = APIRouter(
    tags=["ai"],
    responses={
        401: {"model": AIErrorResponse, "description": "Missing or invalid bearer token"},
        404: {"model": AIErrorResponse, "description": "Project not found or inaccessible"},
        502: {"model": AIErrorResponse, "description": "Upstream database or AI output error"},
        503: {"model": AIErrorResponse, "description": "AI inference backend unavailable"},
        504: {"model": AIErrorResponse, "description": "Upstream database or AI timeout"},
    },
)


def _require_project_row(rows: Any) -> dict[str, Any]:
    """Validate PostgREST project lookup response and raise 404 when missing/inaccessible."""
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise HTTPException(502, "The database returned an unexpected response")
    if not rows:
        raise HTTPException(404, "Project not found")
    row = rows[0]
    if not isinstance(row.get("title"), str) or not isinstance(row.get("original_request"), str):
        raise HTTPException(502, "The database returned an unexpected response")
    return row


def _extract_stored_findings(project_row: dict[str, Any], original_request: str) -> list[Finding]:
    """Convert stored requirement rows into grounded Finding objects."""
    raw_reqs = project_row.get("requirements")
    if raw_reqs is None:
        return []
    if not isinstance(raw_reqs, list):
        raise HTTPException(502, "The database returned an unexpected response")
    return [ground_finding(item, original_request) for item in raw_reqs[:200]]


async def _fetch_owned_project(request: Request, token: Token, project_id: UUID) -> dict[str, Any]:
    """Load an authenticated user's project and ordered requirements via Supabase RLS."""
    rows = await supabase_request(
        request,
        token,
        "GET",
        "projects",
        params={
            "id": f"eq.{project_id}",
            "select": "id,title,original_request,created_at,requirements(id,sort_order,description,status,source_quote)",
            "requirements.order": "sort_order.asc",
        },
    )
    return _require_project_row(rows)


async def _persist_requirements(
    request: Request, token: Token, project_id: UUID, items: Sequence[Finding]
) -> None:
    """Persist grounded findings atomically through the Supabase requirements RPC."""
    await supabase_request(
        request,
        token,
        "POST",
        "rpc/replace_project_requirements",
        payload={
            "p_project_id": str(project_id),
            "p_items": [item.model_dump() for item in items],
        },
        expect_json=False,
    )


async def _persist_brief(
    request: Request, token: Token, project_id: UUID, brief: BriefInput
) -> None:
    """Persist a generated brief and checklist to project_briefs."""
    brief_payload = brief.model_dump(exclude={"stage"})
    rows = await supabase_request(
        request,
        token,
        "POST",
        "project_briefs",
        params={"on_conflict": "project_id", "select": "body,checklist"},
        payload={"project_id": str(project_id), **brief_payload, "final_body": brief_payload["body"], "final_checklist": brief_payload["checklist"]},
        prefer="resolution=merge-duplicates,return=representation",
    )
    if not isinstance(rows, list) or not rows or not isinstance(rows[0], dict):
        raise HTTPException(502, "The database returned an unexpected response")


def _raise_ai_http_error(error: AIWorkflowError, request: Request) -> NoReturn:
    """Translate AIWorkflowError into a sanitized HTTPException with structured detail."""
    settings: Settings | None = getattr(request.app.state, "settings", None)
    provider_mode = settings.ai_inference_mode if settings is not None else None
    message = str(error).strip() or "AI inference failed"
    lowered = message.lower()

    status_code = 502
    code: AIErrorCode = "ai_unavailable"
    retryable = True

    if "timed out" in lowered:
        status_code = 504
        code = "ai_timeout"
    elif "disabled" in lowered:
        status_code = 503
        code = "ai_disabled"
        retryable = False
    elif "unavailable" in lowered:
        status_code = 503
        code = "ai_unavailable"
    elif "not valid json" in lowered:
        status_code = 502
        code = "ai_invalid_output"
    elif "schema validation" in lowered:
        status_code = 502
        code = "ai_validation_failed"

    detail = AIErrorDetail(
        code=code,
        message=message[:500],
        retryable=retryable,
        provider_mode=provider_mode,
    )
    raise HTTPException(status_code=status_code, detail=detail.model_dump()) from error


@router.post("/projects/{project_id}/analyze", response_model=AnalyzeRequirementsResponse)
async def analyze_project_requirements(
    request: Request,
    token: Token,
    project_id: UUID,
    ai_service: AIServiceDep,
    payload: AnalyzeRequirementsRequest = Body(default_factory=AnalyzeRequirementsRequest),
) -> AnalyzeRequirementsResponse:
    """Analyze a project's original request into grounded requirements and optional questions."""
    project = await _fetch_owned_project(request, token, project_id)
    title: str = project["title"]
    original_request: str = project["original_request"]

    try:
        analysis = await ai_service.analyze_requirements(
            title=title,
            original_request=original_request,
        )
    except AIWorkflowError as error:
        _raise_ai_http_error(error, request)

    questions: list[ClarificationQuestion] = []
    provider_used: ProviderUsed = analysis.provider_used
    fallback_reason: str | None = analysis.fallback_reason

    if payload.include_clarifications and any(
        item.status in {"unclear", "missing"} for item in analysis.items
    ):
        try:
            clarifications = await ai_service.generate_clarifications(
                title=title,
                original_request=original_request,
                findings=analysis.items,
            )
        except AIWorkflowError as error:
            _raise_ai_http_error(error, request)
        questions = clarifications.questions
        if provider_used != "mock_fallback" and clarifications.provider_used == "mock_fallback":
            provider_used = "mock_fallback"
            fallback_reason = clarifications.fallback_reason

    persisted = False
    if payload.persist:
        await _persist_requirements(request, token, project_id, analysis.items)
        persisted = True

    return AnalyzeRequirementsResponse(
        project_id=project_id,
        items=analysis.items,
        clarification_questions=questions,
        provider_used=provider_used,
        fallback_reason=fallback_reason,
        persisted=persisted,
    )


@router.post("/projects/{project_id}/clarifications/questions", response_model=GenerateClarificationsResponse)
async def generate_project_clarifications(
    request: Request,
    token: Token,
    project_id: UUID,
    ai_service: AIServiceDep,
    payload: GenerateClarificationsRequest = Body(default_factory=GenerateClarificationsRequest),
) -> GenerateClarificationsResponse:
    """Generate clarification questions for unclear or missing project requirements."""
    project = await _fetch_owned_project(request, token, project_id)
    title: str = project["title"]
    original_request: str = project["original_request"]
    findings = (
        payload.items
        if payload.items is not None
        else _extract_stored_findings(project, original_request)
    )

    try:
        result = await ai_service.generate_clarifications(
            title=title,
            original_request=original_request,
            findings=findings,
        )
    except AIWorkflowError as error:
        _raise_ai_http_error(error, request)

    return GenerateClarificationsResponse(
        project_id=project_id,
        questions=result.questions,
        provider_used=result.provider_used,
        fallback_reason=result.fallback_reason,
    )


@router.post("/projects/{project_id}/clarifications/resolve", response_model=ApplyClarificationsResponse)
async def resolve_project_clarifications(
    request: Request,
    token: Token,
    project_id: UUID,
    ai_service: AIServiceDep,
    payload: ApplyClarificationsRequest,
) -> ApplyClarificationsResponse:
    """Apply clarification answers to project findings while keeping DB quote invariants valid."""
    project = await _fetch_owned_project(request, token, project_id)
    title: str = project["title"]
    original_request: str = project["original_request"]
    findings = (
        payload.items
        if payload.items is not None
        else _extract_stored_findings(project, original_request)
    )

    try:
        result = await ai_service.apply_clarifications(
            title=title,
            original_request=original_request,
            findings=findings,
            answers=payload.answers,
        )
    except AIWorkflowError as error:
        _raise_ai_http_error(error, request)

    persisted = False
    if payload.persist:
        await _persist_requirements(request, token, project_id, result.items)
        persisted = True

    return ApplyClarificationsResponse(
        project_id=project_id,
        items=result.items,
        clarification_notes=result.clarification_notes,
        provider_used=result.provider_used,
        fallback_reason=result.fallback_reason,
        persisted=persisted,
    )


@router.post("/projects/{project_id}/brief/generate", response_model=GenerateBriefResponse)
async def generate_project_brief(
    request: Request,
    token: Token,
    project_id: UUID,
    ai_service: AIServiceDep,
    payload: GenerateBriefRequest = Body(default_factory=GenerateBriefRequest),
) -> GenerateBriefResponse:
    """Generate a structured project brief and checklist, optionally persisting to project_briefs."""
    project = await _fetch_owned_project(request, token, project_id)
    title: str = project["title"]
    original_request: str = project["original_request"]
    findings = (
        payload.items
        if payload.items is not None
        else _extract_stored_findings(project, original_request)
    )

    combined_notes = list(payload.clarification_notes)
    for answer in payload.clarifications:
        cleaned = answer.answer.strip()
        if not cleaned:
            continue
        if answer.question and answer.question.strip():
            combined_notes.append(f"{answer.question.strip()} -> {cleaned}")
        else:
            combined_notes.append(f"[{answer.question_id}] {cleaned}")

    try:
        result = await ai_service.generate_brief(
            title=title,
            original_request=original_request,
            findings=findings,
            clarification_notes=combined_notes,
            initial_brief=payload.initial_brief,
        )
    except AIWorkflowError as error:
        _raise_ai_http_error(error, request)

    persisted = False
    if payload.persist:
        await _persist_brief(request, token, project_id, result.brief)
        persisted = True

    return GenerateBriefResponse(
        project_id=project_id,
        brief=result.brief,
        provider_used=result.provider_used,
        fallback_reason=result.fallback_reason,
        persisted=persisted,
    )
