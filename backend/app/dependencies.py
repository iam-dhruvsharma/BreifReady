"""Shared FastAPI dependencies for authentication, settings, and model runtime."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import Settings
from app.llm.engine import LLMEngine
from app.services.ai import AIWorkflowService, AIWorkflowServiceProtocol

bearer = HTTPBearer()
Token = Annotated[HTTPAuthorizationCredentials, Depends(bearer)]


def get_settings(request: Request) -> Settings:
    """Return application settings stored on app state."""
    return request.app.state.settings


SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_llm_engine(request: Request) -> LLMEngine:
    """Return the configured LLM inference engine from app state."""
    return request.app.state.llm_engine


def get_ai_service(request: Request) -> AIWorkflowServiceProtocol:
    """Return an AIWorkflowService from app state override or engine/settings."""
    override = getattr(request.app.state, "ai_service", None)
    if override is not None:
        return override
    return AIWorkflowService.from_settings(
        engine=get_llm_engine(request),
        settings=get_settings(request),
    )


AIServiceDep = Annotated[AIWorkflowServiceProtocol, Depends(get_ai_service)]
