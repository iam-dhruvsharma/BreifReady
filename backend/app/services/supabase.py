"""Supabase PostgREST HTTP client helpers."""

from __future__ import annotations

from typing import Any

import httpx
from fastapi import HTTPException, Request

from app.dependencies import Token


def _safe_json_dict(response: httpx.Response) -> dict[str, Any]:
    """Parse a JSON object error body defensively without masking upstream failures."""
    if not response.content:
        return {}
    try:
        parsed = response.json()
    except ValueError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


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
    """Execute an authenticated PostgREST request using the caller's Supabase JWT."""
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
        raise HTTPException(
            401,
            "Your session is invalid or has expired",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if result.status_code == 403:
        if resource == "rpc/replace_project_requirements":
            raise HTTPException(404, "Project not found")
        raise HTTPException(403, "You do not have access to this resource")
    if result.status_code == 400 and resource == "rpc/replace_project_requirements":
        if _safe_json_dict(result).get("code") == "22023":
            raise HTTPException(422, "A source quote does not match the original request")
    raise HTTPException(502, "The database could not complete the request")
