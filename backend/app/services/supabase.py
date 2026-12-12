"""Supabase PostgREST HTTP client helpers."""

from __future__ import annotations

from typing import Any, NoReturn

import httpx
from fastapi import HTTPException, Request

from app.dependencies import Token

_PROJECT_SCOPED_WRITE_RESOURCES = frozenset({"rpc/replace_project_requirements", "project_briefs", "project_clarifications"})
_VALIDATION_PG_CODES = frozenset({"22023", "22P02", "23502", "23514"})
_SIMPLE_STATUS_ERRORS: dict[int, tuple[int, str]] = {
    404: (404, "The requested resource was not found"),
    422: (422, "The database rejected the request payload"),
    429: (429, "Too many database requests; please try again shortly"),
}


def _parse_json_object(response: httpx.Response) -> dict[str, Any] | None:
    """Parse a JSON object error body defensively without masking upstream failures."""
    if not response.content:
        return None
    try:
        parsed = response.json()
    except ValueError:
        return None
    return parsed if isinstance(parsed, dict) else None


def _raise_supabase_error(result: httpx.Response, resource: str) -> NoReturn:
    """Translate upstream PostgREST error responses into sanitized HTTPExceptions."""
    status = result.status_code

    if status == 401:
        raise HTTPException(
            401,
            "Your session is invalid or has expired",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if status == 403:
        if resource in _PROJECT_SCOPED_WRITE_RESOURCES:
            raise HTTPException(404, "Project not found")
        raise HTTPException(403, "You do not have access to this resource")

    if status == 409:
        error_body = _parse_json_object(result)
        if resource == "project_briefs" and error_body and error_body.get("code") == "23503":
            raise HTTPException(404, "Project not found")
        raise HTTPException(409, "The request conflicts with existing data")

    if status == 400:
        error_body = _parse_json_object(result)
        if error_body is None:
            raise HTTPException(502, "The database could not complete the request")

        code = error_body.get("code")
        if resource == "rpc/replace_project_requirements" and code == "22023":
            raise HTTPException(422, "A source quote does not match the original request")
        if resource == "project_briefs" and code == "23503":
            raise HTTPException(404, "Project not found")
        if code in _VALIDATION_PG_CODES:
            raise HTTPException(422, "The request data violates database validation rules")
        if code == "23505":
            raise HTTPException(409, "The request conflicts with existing data")
        raise HTTPException(400, "The database rejected the request")

    if status in _SIMPLE_STATUS_ERRORS:
        mapped_status, detail = _SIMPLE_STATUS_ERRORS[status]
        raise HTTPException(mapped_status, detail)

    raise HTTPException(502, "The database could not complete the request")


async def supabase_request(
    request: Request,
    token: Token,
    method: str,
    resource: str,
    *,
    params: dict[str, str | int] | None = None,
    payload: dict[str, Any] | None = None,
    prefer: str | None = None,
    expect_json: bool = True,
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

    if not result.is_success:
        _raise_supabase_error(result, resource)

    if not expect_json:
        return None
    if not result.content:
        raise HTTPException(502, "The database returned an unexpected response")

    try:
        return result.json()
    except ValueError as error:
        raise HTTPException(502, "The database returned an invalid response") from error
