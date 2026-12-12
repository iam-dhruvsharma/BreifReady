"""Operational liveness and readiness endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.config import InferenceMode

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    """Liveness response payload."""

    status: str


class ReadinessResponse(BaseModel):
    """Readiness response payload covering Supabase client and inference engine state."""

    status: str
    supabase_ready: bool
    model_ready: bool
    inference_mode: InferenceMode
    reason: str | None = None


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """Confirm the FastAPI process is alive."""
    return HealthResponse(status="ok")


@router.get(
    "/ready",
    response_model=ReadinessResponse,
    responses={503: {"model": ReadinessResponse, "description": "Service or configured model is not ready"}},
)
async def readiness_check(request: Request) -> ReadinessResponse | JSONResponse:
    """Report Supabase HTTP client and configured LLM engine readiness."""
    supabase_ready = getattr(request.app.state, "supabase", None) is not None
    engine = getattr(request.app.state, "llm_engine", None)
    if engine is None:
        payload = ReadinessResponse(
            status="not_ready",
            supabase_ready=supabase_ready,
            model_ready=False,
            inference_mode="disabled",
            reason="Inference engine not initialized",
        )
        return JSONResponse(status_code=503, content=payload.model_dump())

    engine_status = engine.status()
    model_required = engine_status.mode != "disabled"
    is_ready = supabase_ready and (not model_required or engine_status.ready)

    payload = ReadinessResponse(
        status="ready" if is_ready else "not_ready",
        supabase_ready=supabase_ready,
        model_ready=engine_status.ready,
        inference_mode=engine_status.mode,
        reason=engine_status.reason,
    )
    if not is_ready:
        return JSONResponse(status_code=503, content=payload.model_dump())
    return payload
