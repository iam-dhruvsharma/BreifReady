"""Focused validation tests for Stage 3 AI workflow and error schemas."""

from __future__ import annotations

from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.schemas.ai import (
    AIErrorDetail,
    AIErrorResponse,
    AnalyzeRequirementsRequest,
    AnalyzeRequirementsResponse,
    ApplyClarificationsRequest,
    ApplyClarificationsResponse,
    ClarificationAnswer,
    ClarificationQuestion,
    GenerateBriefRequest,
    GenerateBriefResponse,
    GenerateClarificationsRequest,
    GenerateClarificationsResponse,
)
from app.schemas.projects import BriefInput, ChecklistItem, Finding

PROJECT_ID = uuid4()


def test_request_schemas_defaults_and_extra_forbid() -> None:
    analyze_req = AnalyzeRequirementsRequest()
    assert analyze_req.persist is False
    assert analyze_req.include_clarifications is True

    clarify_req = GenerateClarificationsRequest()
    assert clarify_req.items is None

    apply_req = ApplyClarificationsRequest(
        answers=[ClarificationAnswer(question_id=" q1 ", question=" Scope? ", answer="  ")]
    )
    assert apply_req.persist is False
    assert apply_req.answers[0].question_id == "q1"
    assert apply_req.answers[0].question == "Scope?"
    # Empty answer is permitted so unanswered/unsupported items do not force invented facts.
    assert apply_req.answers[0].answer == ""

    brief_req = GenerateBriefRequest()
    assert brief_req.persist is False
    assert brief_req.clarification_notes == []
    assert brief_req.clarifications == []

    for model_cls, valid_kwargs in (
        (AnalyzeRequirementsRequest, {}),
        (GenerateClarificationsRequest, {}),
        (ApplyClarificationsRequest, {"answers": [{"question_id": "q1", "answer": "Yes"}]}),
        (GenerateBriefRequest, {}),
    ):
        with pytest.raises(ValidationError):
            model_cls(**valid_kwargs, unexpected_field="boom")


def test_apply_clarifications_and_finding_supabase_constraints() -> None:
    with pytest.raises(ValidationError):
        ApplyClarificationsRequest(answers=[])

    with pytest.raises(ValidationError):
        GenerateClarificationsRequest(
            items=[{"description": "Missing item", "status": "missing", "source_quote": "not allowed"}]
        )

    with pytest.raises(ValidationError):
        GenerateBriefRequest(
            items=[{"description": "Confirmed item", "status": "confirmed", "source_quote": "   "}]
        )

    valid_findings = [
        Finding(description="Login flow", status="confirmed", source_quote="login"),
        Finding(description="Timeline", status="missing", source_quote=None),
    ]
    req = GenerateBriefRequest(items=valid_findings, clarification_notes=["  Timeline TBD  "])
    assert len(req.items or []) == 2
    assert req.clarification_notes == ["Timeline TBD"]


def test_clarification_question_and_answer_constraints() -> None:
    question = ClarificationQuestion(id=" q1 ", question=" What auth method? ", status="missing")
    assert question.id == "q1"
    assert question.question == "What auth method?"
    assert question.status == "missing"

    with pytest.raises(ValidationError):
        ClarificationQuestion(id="q1", question="   ", status="unclear")

    with pytest.raises(ValidationError):
        ClarificationQuestion(id="q1", question="Valid?", status="confirmed")  # type: ignore[arg-type]

    with pytest.raises(ValidationError):
        ClarificationAnswer(question_id="   ", answer="Ok")

    with pytest.raises(ValidationError):
        ClarificationAnswer(question_id="q1", answer="x" * 5001)


def test_response_schemas_reuse_models_and_validate_provider_metadata() -> None:
    finding = Finding(description="Booking page", status="confirmed", source_quote="booking page")
    question = ClarificationQuestion(id="q1", question="Need payments?", status="missing")
    brief = BriefInput(
        body="# Project Brief\n\nSummary.",
        checklist=[ChecklistItem(text="Build booking page", checked=False)],
    )

    analyze_res = AnalyzeRequirementsResponse(
        project_id=PROJECT_ID,
        items=[finding],
        clarification_questions=[question],
        provider_used="mock_fallback",
        fallback_reason="AI inference timed out",
        persisted=True,
    )
    assert analyze_res.persisted is True

    clarify_res = GenerateClarificationsResponse(
        project_id=PROJECT_ID,
        questions=[question],
        provider_used="mock",
    )
    assert clarify_res.fallback_reason is None

    apply_res = ApplyClarificationsResponse(
        project_id=PROJECT_ID,
        items=[finding],
        clarification_notes=["Payments out of scope for v1"],
        provider_used="ai",
        persisted=False,
    )
    assert apply_res.items[0].source_quote == "booking page"

    brief_res = GenerateBriefResponse(
        project_id=PROJECT_ID,
        brief=brief,
        provider_used="ai",
        persisted=True,
    )
    assert brief_res.brief.checklist[0].text == "Build booking page"

    # Invalid provider_used / fallback_reason combinations must fail validation.
    with pytest.raises(ValidationError, match="fallback_reason is required"):
        AnalyzeRequirementsResponse(
            project_id=PROJECT_ID,
            items=[finding],
            provider_used="mock_fallback",
            fallback_reason=None,
        )

    with pytest.raises(ValidationError, match="fallback_reason must be null"):
        GenerateBriefResponse(
            project_id=PROJECT_ID,
            brief=brief,
            provider_used="ai",
            fallback_reason="Should not be set",
        )

    with pytest.raises(ValidationError):
        GenerateClarificationsResponse(
            project_id=PROJECT_ID,
            questions=[],
            provider_used="unknown",  # type: ignore[arg-type]
        )


def test_structured_error_schemas() -> None:
    detail = AIErrorDetail(
        code="ai_timeout",
        message="AI inference timed out",
        retryable=True,
        provider_mode="remote",
    )
    envelope = AIErrorResponse(detail=detail)
    assert isinstance(envelope.detail, AIErrorDetail)
    assert envelope.detail.code == "ai_timeout"
    assert envelope.detail.retryable is True

    plain_envelope = AIErrorResponse(detail="  Project not found  ")
    assert plain_envelope.detail == "Project not found"

    with pytest.raises(ValidationError):
        AIErrorDetail(code="invalid_code", message="Failed")  # type: ignore[arg-type]

    with pytest.raises(ValidationError):
        AIErrorDetail(code="ai_disabled", message="   ")

    with pytest.raises(ValidationError):
        AIErrorResponse(detail="Error", extra_key=1)  # type: ignore[call-arg]
