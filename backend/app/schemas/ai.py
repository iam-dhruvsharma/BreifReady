"""Strict Pydantic schemas for AI analysis, clarification, brief generation, and errors."""

from __future__ import annotations

from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.config import InferenceMode
from app.schemas.projects import BriefInput, Finding

ProviderUsed = Literal["ai", "mock", "mock_fallback"]
ClarificationStatus = Literal["unclear", "missing"]
AIErrorCode = Literal[
    "ai_disabled",
    "ai_unavailable",
    "ai_timeout",
    "ai_invalid_output",
    "ai_validation_failed",
    "upstream_database_error",
]

_ShortId = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
_FallbackReason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
_ClarificationNote = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=6000)]


class _AIResponseMetadata(BaseModel):
    """Shared provider provenance metadata for AI workflow responses."""

    provider_used: ProviderUsed = Field(
        ...,
        description="Provider that produced the result ('ai', 'mock', or 'mock_fallback').",
    )
    fallback_reason: _FallbackReason | None = Field(
        default=None,
        description="Sanitized reason when deterministic mock fallback was used; null otherwise.",
    )

    @model_validator(mode="after")
    def validate_provider_metadata(self) -> Self:
        if self.provider_used == "mock_fallback" and not self.fallback_reason:
            raise ValueError("fallback_reason is required when provider_used is 'mock_fallback'")
        if self.provider_used != "mock_fallback" and self.fallback_reason is not None:
            raise ValueError("fallback_reason must be null unless provider_used is 'mock_fallback'")
        return self


class ClarificationQuestion(BaseModel):
    """Targeted clarification question derived from an unclear or missing requirement."""

    model_config = ConfigDict(extra="forbid")

    id: _ShortId = Field(..., description="Stable question identifier within a clarification round.")
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)] = Field(
        ...,
        description="Focused question asking the user to clarify missing or ambiguous scope.",
    )
    target: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)] | None = Field(
        default=None,
        description="Optional requirement description this question refers to.",
    )
    status: ClarificationStatus = Field(
        default="unclear",
        description="Requirement gap category ('unclear' or 'missing') targeted by this question.",
    )


class ClarificationAnswer(BaseModel):
    """User-supplied answer to a clarification question."""

    model_config = ConfigDict(extra="forbid")

    question_id: _ShortId = Field(..., description="Identifier of the clarification question being answered.")
    question: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = Field(
        default=None,
        description="Optional question text included as context for resolution.",
    )
    answer: Annotated[str, StringConstraints(strip_whitespace=True, max_length=5000)] = Field(
        ...,
        description="User-supplied clarification; may be empty when information remains unavailable.",
    )


class AnalyzeRequirementsRequest(BaseModel):
    """Request payload for running AI requirements extraction on a saved project."""

    model_config = ConfigDict(extra="forbid")

    persist: bool = Field(
        default=False,
        description="Whether to persist extracted grounded findings to Supabase via replace_project_requirements.",
    )
    include_clarifications: bool = Field(
        default=True,
        description="Whether to also generate initial clarification questions for unclear or missing items.",
    )


class AnalyzeRequirementsResponse(_AIResponseMetadata):
    """Response payload containing grounded requirement findings and optional questions."""

    model_config = ConfigDict(extra="forbid")

    project_id: UUID = Field(..., description="Identifier of the analyzed project.")
    items: list[Finding] = Field(
        default_factory=list,
        max_length=200,
        description="Requirement findings grounded against the project's original_request.",
    )
    clarification_questions: list[ClarificationQuestion] = Field(
        default_factory=list,
        max_length=20,
        description="Clarification questions for unclear or missing findings.",
    )
    persisted: bool = Field(
        default=False,
        description="Whether the extracted findings were saved to Supabase.",
    )


class GenerateClarificationsRequest(BaseModel):
    """Request payload for generating clarification questions from project findings."""

    model_config = ConfigDict(extra="forbid")

    items: list[Finding] | None = Field(
        default=None,
        max_length=200,
        description="Optional findings override; when omitted, saved project requirements are used.",
    )


class GenerateClarificationsResponse(_AIResponseMetadata):
    """Response payload listing targeted clarification questions."""

    model_config = ConfigDict(extra="forbid")

    project_id: UUID = Field(..., description="Identifier of the target project.")
    questions: list[ClarificationQuestion] = Field(
        default_factory=list,
        max_length=20,
        description="Clarification questions for unclear or missing requirements.",
    )


class ApplyClarificationsRequest(BaseModel):
    """Request payload for applying user clarification answers to project findings."""

    model_config = ConfigDict(extra="forbid")

    answers: list[ClarificationAnswer] = Field(
        ...,
        min_length=1,
        max_length=50,
        description="Clarification answers submitted by the user.",
    )
    items: list[Finding] | None = Field(
        default=None,
        max_length=200,
        description="Optional findings override; when omitted, saved project requirements are used.",
    )
    persist: bool = Field(
        default=False,
        description="Whether to persist updated grounded findings to Supabase via replace_project_requirements.",
    )


class ApplyClarificationsResponse(_AIResponseMetadata):
    """Response payload containing updated findings and clarification notes."""

    model_config = ConfigDict(extra="forbid")

    project_id: UUID = Field(..., description="Identifier of the target project.")
    items: list[Finding] = Field(
        default_factory=list,
        max_length=200,
        description="Updated findings keeping confirmed/unclear source quotes grounded in original_request.",
    )
    clarification_notes: list[_ClarificationNote] = Field(
        default_factory=list,
        max_length=100,
        description="Formatted clarification notes carried forward for brief generation.",
    )
    persisted: bool = Field(
        default=False,
        description="Whether the updated findings were saved to Supabase.",
    )


class GenerateBriefRequest(BaseModel):
    """Request payload for generating a structured project brief and checklist."""

    model_config = ConfigDict(extra="forbid")

    items: list[Finding] | None = Field(
        default=None,
        max_length=200,
        description="Optional findings override; when omitted, saved project requirements are used.",
    )
    clarification_notes: list[_ClarificationNote] = Field(
        default_factory=list,
        max_length=100,
        description="Optional clarification notes from prior clarification rounds.",
    )
    clarifications: list[ClarificationAnswer] = Field(
        default_factory=list,
        max_length=50,
        description="Optional raw clarification Q&A pairs to incorporate into brief generation.",
    )
    initial_brief: Annotated[str, StringConstraints(max_length=50_000)] = Field(
        default="",
        description="Editable initial-draft context to carry into the final brief generation round.",
    )
    persist: bool = Field(
        default=False,
        description="Whether to persist the generated brief and checklist to project_briefs.",
    )


class GenerateBriefResponse(_AIResponseMetadata):
    """Response payload containing a generated project brief and persistence metadata."""

    model_config = ConfigDict(extra="forbid")

    project_id: UUID = Field(..., description="Identifier of the target project.")
    brief: BriefInput = Field(
        ...,
        description="Generated project brief markdown body and actionable checklist.",
    )
    persisted: bool = Field(
        default=False,
        description="Whether the generated brief was saved to Supabase.",
    )


class AIErrorDetail(BaseModel):
    """Structured, sanitized error detail for AI workflow failures."""

    model_config = ConfigDict(extra="forbid")

    code: AIErrorCode = Field(..., description="Machine-readable error classification.")
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)] = Field(
        ...,
        description="Sanitized human-readable explanation safe to surface to clients.",
    )
    retryable: bool = Field(
        default=False,
        description="Whether retrying the request may succeed.",
    )
    provider_mode: InferenceMode | None = Field(
        default=None,
        description="Configured inference mode at the time of failure, if applicable.",
    )


class AIErrorResponse(BaseModel):
    """Standardized error envelope compatible with FastAPI detail payloads."""

    model_config = ConfigDict(extra="forbid")

    detail: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)] | AIErrorDetail = Field(
        ...,
        description="Sanitized error message or structured AI error detail object.",
    )
