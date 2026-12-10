"""BriefReady's authenticated project API backed by Supabase PostgREST."""

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Annotated, Any, Literal, Self
from urllib.parse import urlsplit
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator


class ProjectInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    original_request: Annotated[str, StringConstraints(min_length=1, max_length=50_000)]

    @model_validator(mode="after")
    def check_request(self) -> Self:
        if not self.original_request.strip():
            raise ValueError("Original request cannot be blank")
        return self


class Project(BaseModel):
    id: UUID
    title: str
    original_request: str
    created_at: datetime


class ProjectSummary(BaseModel):
    id: UUID
    title: str
    created_at: datetime


class Finding(BaseModel):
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
    model_config = ConfigDict(extra="forbid")

    items: list[Finding] = Field(max_length=200)


class Requirement(Finding):
    id: UUID
    sort_order: int


class ChecklistItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    checked: bool = False


class BriefInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body: str = Field(max_length=50_000)
    checklist: list[ChecklistItem] = Field(default_factory=list, max_length=200)


class ProjectDetail(Project):
    requirements: list[Requirement]
    project_briefs: BriefInput | None


bearer = HTTPBearer()
Token = Annotated[HTTPAuthorizationCredentials, Depends(bearer)]


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    url = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")
    parsed = urlsplit(url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.path or parsed.query or parsed.fragment or parsed.username:
        raise RuntimeError("SUPABASE_URL must be the HTTPS project URL")
    if not key.startswith("sb_publishable_"):
        raise RuntimeError("Set SUPABASE_PUBLISHABLE_KEY to the project publishable key")

    async with httpx.AsyncClient(
        base_url=f"{url}/rest/v1/",
        headers={"apikey": key},
        timeout=10.0,
    ) as client:
        app.state.supabase = client
        yield


app = FastAPI(title="BriefReady Project API", lifespan=lifespan)
origins = [value.strip() for value in os.getenv("FRONTEND_ORIGINS", "").split(",") if value.strip()]
if origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_methods=["GET", "POST", "PUT"],
        allow_headers=["Authorization", "Content-Type"],
    )


async def supabase_request(
    request: Request,
    token: Token,
    method: str,
    resource: str,
    *,
    params: dict[str, str | int] | None = None,
    payload: dict[str, Any] | None = None,
    prefer: str | None = None,
) -> Any:
    headers = {"Authorization": f"Bearer {token.credentials}"}
    if prefer:
        headers["Prefer"] = prefer
    try:
        result = await request.app.state.supabase.request(
            method, resource, headers=headers, params=params, json=payload
        )
    except httpx.TimeoutException as error:
        raise HTTPException(504, "The database request timed out") from error
    except httpx.RequestError as error:
        raise HTTPException(502, "Could not reach the database") from error

    if result.is_success:
        return result.json() if result.content else None
    if result.status_code == 401:
        raise HTTPException(401, "Your session is invalid or has expired", headers={"WWW-Authenticate": "Bearer"})
    if result.status_code == 403:
        if resource == "rpc/replace_project_requirements":
            raise HTTPException(404, "Project not found")
        raise HTTPException(403, "You do not have access to this resource")
    if result.status_code == 400 and resource == "rpc/replace_project_requirements":
        if result.json().get("code") == "22023":
            raise HTTPException(422, "A source quote does not match the original request")
    raise HTTPException(502, "The database could not complete the request")


@app.get("/projects", response_model=list[ProjectSummary])
async def list_projects(request: Request, token: Token, offset: int = 0) -> Any:
    if offset < 0:
        raise HTTPException(422, "Offset cannot be negative")
    return await supabase_request(
        request,
        token,
        "GET",
        "projects",
        params={"select": "id,title,created_at", "order": "created_at.desc,id.desc", "limit": 50, "offset": offset},
    )


@app.post("/projects", response_model=Project, status_code=201)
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
    return rows[0]


@app.get("/projects/{project_id}", response_model=ProjectDetail)
async def read_project(request: Request, token: Token, project_id: UUID) -> Any:
    rows = await supabase_request(
        request,
        token,
        "GET",
        "projects",
        params={
            "id": f"eq.{project_id}",
            "select": "id,title,original_request,created_at,requirements(id,sort_order,description,status,source_quote),project_briefs(body,checklist)",
            "requirements.order": "sort_order.asc",
        },
    )
    if not rows:
        raise HTTPException(404, "Project not found")
    return rows[0]


@app.put("/projects/{project_id}/requirements", status_code=204, response_class=Response)
async def replace_requirements(
    request: Request, token: Token, project_id: UUID, findings: FindingsInput
) -> Response:
    await supabase_request(
        request,
        token,
        "POST",
        "rpc/replace_project_requirements",
        payload={"p_project_id": str(project_id), "p_items": findings.model_dump()["items"]},
    )
    return Response(status_code=204)


@app.put("/projects/{project_id}/brief", response_model=BriefInput)
async def save_brief(
    request: Request, token: Token, project_id: UUID, brief: BriefInput
) -> Any:
    rows = await supabase_request(
        request,
        token,
        "POST",
        "project_briefs",
        params={"on_conflict": "project_id", "select": "body,checklist"},
        payload={"project_id": str(project_id), **brief.model_dump()},
        prefer="resolution=merge-duplicates,return=representation",
    )
    return rows[0]
