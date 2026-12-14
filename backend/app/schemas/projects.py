"""Pydantic schemas for projects, requirements, and briefs."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator


class ProjectInput(BaseModel):
    """Request payload for creating a project."""

    model_config = ConfigDict(extra="forbid")

    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    original_request: Annotated[str, StringConstraints(min_length=1, max_length=50_000)]

    @model_validator(mode="after")
    def check_request(self) -> Self:
        if not self.original_request.strip():
            raise ValueError("Original request cannot be blank")
        return self


class Project(BaseModel):
    """Full project record returned on creation."""

    id: UUID
    title: str
    original_request: str
    created_at: datetime


class ProjectSummary(BaseModel):
    """Lightweight project summary returned when listing projects."""

    id: UUID
    title: str
    created_at: datetime


class Finding(BaseModel):
    """Single extracted requirement finding tied to the original request."""

    model_config = ConfigDict(extra="forbid")

    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    status: Literal["confirmed", "unclear", "missing"]
    source_quote: Annotated[str, StringConstraints(max_length=6000)] | None = None

    @model_validator(mode="after")
    def check_quote(self) -> Self:
        if self.status == "missing":
            if self.source_quote is not None:
                raise ValueError("Missing items cannot have a source quote")
        elif not self.source_quote or not self.source_quote.strip():
            raise ValueError("Confirmed and unclear items require a source quote")
        return self


class FindingsInput(BaseModel):
    """Request payload for replacing a project's requirement findings."""

    model_config = ConfigDict(extra="forbid")

    items: list[Finding] = Field(max_length=200)


class Requirement(Finding):
    """Persisted requirement row including identity and sort order."""

    id: UUID
    sort_order: int


class ChecklistItem(BaseModel):
    """Single actionable item inside a project brief checklist."""

    model_config = ConfigDict(extra="forbid")

    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    checked: bool = False


class BriefInput(BaseModel):
    """Saved or submitted project brief body and checklist."""

    model_config = ConfigDict(extra="forbid")

    body: str = Field(max_length=50_000)
    checklist: list[ChecklistItem] = Field(default_factory=list, max_length=200)
    stage: Literal["initial", "final"] = "final"


class BriefRecord(BaseModel):
    """Project brief row including both workflow stages when available."""

    model_config = ConfigDict(extra="ignore")

    body: str = ""
    checklist: list[ChecklistItem] = Field(default_factory=list)
    initial_body: str = ""
    initial_checklist: list[ChecklistItem] = Field(default_factory=list)
    final_body: str = ""
    final_checklist: list[ChecklistItem] = Field(default_factory=list)


class ProjectDetail(Project):
    """Detailed project view including ordered requirements and saved brief."""

    requirements: list[Requirement]
    project_briefs: BriefRecord | None
