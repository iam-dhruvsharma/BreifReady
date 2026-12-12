"""Shared FastAPI dependencies for authentication, settings, and model runtime."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import Settings
from app.llm.engine import LLMEngine

bearer = HTTPBearer()
Token = Annotated[HTTPAuthorizationCredentials, Depends(bearer)]


def get_settings(request: Request) -> Settings:
    """Return application settings stored on app state."""
    return request.app.state.settings


def get_llm_engine(request: Request) -> LLMEngine:
    """Return the configured LLM inference engine from app state."""
    return request.app.state.llm_engine
