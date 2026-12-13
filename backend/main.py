"""BriefReady's authenticated project API backed by Supabase PostgREST."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, validate_supabase_config
from app.llm.engine import LLMEngine, build_llm_engine
from app.routers.ai import router as ai_router
from app.routers.assistant import router as assistant_router
from app.routers.health import router as health_router
from app.routers.projects import router as projects_router
from app.services.ai import AIWorkflowServiceProtocol


def create_app(
    *,
    settings: Settings | None = None,
    supabase_transport: httpx.AsyncBaseTransport | None = None,
    llm_engine: LLMEngine | None = None,
    ai_service: AIWorkflowServiceProtocol | None = None,
) -> FastAPI:
    """Build and configure the FastAPI application instance."""
    resolved_settings = settings or Settings.from_env()
    resolved_engine = llm_engine or build_llm_engine(resolved_settings)

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI) -> AsyncIterator[None]:
        url, key = validate_supabase_config(
            resolved_settings.supabase_url,
            resolved_settings.supabase_publishable_key,
        )
        app_instance.state.settings = resolved_settings
        app_instance.state.llm_engine = resolved_engine

        client_kwargs: dict[str, object] = {
            "base_url": f"{url}/rest/v1/",
            "headers": {"apikey": key},
            "timeout": 10.0,
        }
        if supabase_transport is not None:
            client_kwargs["transport"] = supabase_transport

        await resolved_engine.startup()
        try:
            async with httpx.AsyncClient(**client_kwargs) as client:  # type: ignore[arg-type]
                app_instance.state.supabase = client
                yield
        finally:
            await resolved_engine.shutdown()

    application = FastAPI(title="BriefReady Project API", lifespan=lifespan)
    application.state.settings = resolved_settings
    application.state.llm_engine = resolved_engine
    if ai_service is not None:
        application.state.ai_service = ai_service

    if resolved_settings.frontend_origins:
        application.add_middleware(
            CORSMiddleware,
            allow_origins=list(resolved_settings.frontend_origins),
            allow_methods=["GET", "POST", "PUT"],
            allow_headers=["Authorization", "Content-Type"],
        )

    application.include_router(health_router)
    application.include_router(projects_router)
    application.include_router(ai_router)
    application.include_router(assistant_router)
    return application


app = create_app()
