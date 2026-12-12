"""Focused unit tests for AIWorkflowService (Stage 2)."""

from __future__ import annotations

import asyncio
import json
import re

import httpx
import pytest

from app.llm.engine import DisabledLLMEngine, EngineStatus, MockLLMEngine
from app.schemas.projects import Finding
from app.services.ai import (
    AIWorkflowError,
    AIWorkflowService,
    ClarificationAnswer,
    parse_strict_json_object,
    strip_model_artifacts,
)
from tests.conftest import make_settings


class StubEngine:
    """Configurable test LLMEngine for deterministic workflow unit tests."""

    def __init__(self, *, mode: str = "remote", output: str = "{}", error: Exception | None = None) -> None:
        self._mode = mode
        self._output = output
        self._error = error
        self.calls: list[tuple[str, str]] = []

    def status(self) -> EngineStatus:
        return EngineStatus(mode=self._mode, ready=True, reason=None)  # type: ignore[arg-type]

    async def startup(self) -> None:
        return None

    async def shutdown(self) -> None:
        return None

    async def generate_structured(self, system_prompt: str, user_prompt: str) -> str:
        self.calls.append((system_prompt, user_prompt))
        if self._error is not None:
            raise self._error
        return self._output


def test_strip_model_artifacts_and_strict_json_parsing() -> None:
    raw = (
        "<think>\nLet me analyze this request carefully.\n```json\n{\"ignored\": true}\n```\n</think>\n"
        "```json\n"
        '{"items": [{"description": "Login", "status": "confirmed", "source_quote": "login"}]}'
        "\n```"
    )
    cleaned = strip_model_artifacts(raw)
    parsed = parse_strict_json_object(raw)
    assert cleaned.startswith("{")
    assert parsed["items"][0]["description"] == "Login"

    with pytest.raises(ValueError, match="not valid JSON"):
        parse_strict_json_object("Here is the JSON: {not valid}")

    with pytest.raises(ValueError, match="JSON object"):
        parse_strict_json_object("[1, 2, 3]")


def test_analyze_requirements_valid_output_and_quote_grounding() -> None:
    original_request = "Need user login with email. Maybe add CSV export later."
    llm_payload = json.dumps(
        {
            "items": [
                {
                    "description": "Email-based user login",
                    "status": "confirmed",
                    "source_quote": "user login with email",
                },
                {
                    "description": "CSV export support",
                    "status": "unclear",
                    "source_quote": "Maybe add CSV export later.",
                },
                {
                    "description": "Hallucinated exact quote",
                    "status": "confirmed",
                    "source_quote": "Users must authenticate with SSO",
                },
                {
                    "description": "Case mismatch quote",
                    "status": "unclear",
                    "source_quote": "User Login With Email",
                },
                {
                    "description": "Hosting environment",
                    "status": "missing",
                    "source_quote": "should be stripped",
                },
            ]
        }
    )
    service = AIWorkflowService(StubEngine(output=f"<think>ok</think>\n```json\n{llm_payload}\n```"))
    result = asyncio.run(service.analyze_requirements(title="Client Portal", original_request=original_request))

    assert result.provider_used == "ai"
    assert result.fallback_reason is None
    assert len(result.items) == 5

    assert result.items[0].status == "confirmed"
    assert result.items[0].source_quote == "user login with email"
    assert result.items[1].status == "unclear"
    assert result.items[1].source_quote == "Maybe add CSV export later."

    # Ungrounded or case-mismatched quotes are downgraded to missing with source_quote=None.
    assert result.items[2].status == "missing"
    assert result.items[2].source_quote is None
    assert result.items[3].status == "missing"
    assert result.items[3].source_quote is None
    assert result.items[4].status == "missing"
    assert result.items[4].source_quote is None


def test_malformed_json_and_timeout_trigger_mock_fallback_without_inventing_numbers() -> None:
    original_request = "Build a booking portal for a dental clinic. Maybe support reminders."

    bad_json_service = AIWorkflowService(StubEngine(output="{broken json"), ai_fallback_to_mock=True)
    res_bad_json = asyncio.run(
        bad_json_service.analyze_requirements(title="Dental Portal", original_request=original_request)
    )
    assert res_bad_json.provider_used == "mock_fallback"
    assert res_bad_json.fallback_reason == "AI output was not valid JSON"
    assert len(res_bad_json.items) >= 2
    for item in res_bad_json.items:
        assert not re.search(r"\d", item.description)
        if item.status == "missing":
            assert item.source_quote is None
        else:
            assert item.source_quote is not None
            assert item.source_quote in original_request

    timeout_service = AIWorkflowService(
        StubEngine(error=httpx.ReadTimeout("timed out at https://internal.secret/key=123")),
        ai_fallback_to_mock=True,
    )
    res_timeout = asyncio.run(
        timeout_service.analyze_requirements(title="Dental Portal", original_request=original_request)
    )
    assert res_timeout.provider_used == "mock_fallback"
    assert res_timeout.fallback_reason == "AI inference timed out"
    assert "secret" not in (res_timeout.fallback_reason or "")


def test_fallback_disabled_raises_ai_workflow_error() -> None:
    original_request = "Create an internal inventory tracker."

    disabled_service = AIWorkflowService.from_settings(
        DisabledLLMEngine(),
        make_settings(ai_inference_mode="disabled", ai_fallback_to_mock=False),
    )
    with pytest.raises(AIWorkflowError, match="disabled"):
        asyncio.run(disabled_service.analyze_requirements(title="Inventory", original_request=original_request))

    malformed_service = AIWorkflowService(StubEngine(output="not json"), ai_fallback_to_mock=False)
    with pytest.raises(AIWorkflowError, match="not valid JSON"):
        asyncio.run(malformed_service.analyze_requirements(title="Inventory", original_request=original_request))


def test_mock_engine_mode_reports_mock_provider() -> None:
    service = AIWorkflowService.from_settings(
        MockLLMEngine(),
        make_settings(ai_inference_mode="mock", ai_fallback_to_mock=True),
    )
    analysis = asyncio.run(
        service.analyze_requirements(
            title="Portal",
            original_request="Build a client dashboard. Maybe add dark mode.",
        )
    )
    assert analysis.provider_used == "mock"
    assert analysis.fallback_reason is None
    assert analysis.items


def test_clarifications_generation_and_application_preserve_quote_invariants() -> None:
    original_request = "Need a booking page. Maybe support notifications."
    findings = [
        Finding(description="Booking page", status="confirmed", source_quote="Need a booking page."),
        Finding(description="Notification support", status="unclear", source_quote="Maybe support notifications."),
        Finding(description="Target launch scope", status="missing", source_quote=None),
    ]

    # Live AI valid clarification questions
    clarify_engine = StubEngine(
        output=json.dumps(
            {
                "questions": [
                    {
                        "id": "q1",
                        "question": "Which notification channels are required?",
                        "target": "Notification support",
                        "status": "unclear",
                    }
                ]
            }
        )
    )
    clarify_service = AIWorkflowService(clarify_engine)
    q_result = asyncio.run(
        clarify_service.generate_clarifications(
            title="Booking",
            original_request=original_request,
            findings=findings,
        )
    )
    assert q_result.provider_used == "ai"
    assert len(q_result.questions) == 1
    assert q_result.questions[0].id == "q1"

    # When all findings are already confirmed, no open questions are needed.
    all_confirmed = [Finding(description="Booking page", status="confirmed", source_quote="Need a booking page.")]
    no_q = asyncio.run(
        clarify_service.generate_clarifications(
            title="Booking",
            original_request=original_request,
            findings=all_confirmed,
        )
    )
    assert no_q.questions == []

    # Applying clarifications with fallback preserves valid original_request quotes and missing invariant.
    answers = [
        ClarificationAnswer(
            question_id="q1",
            question="Which notification channels are required?",
            answer="Email confirmations only",
        ),
        ClarificationAnswer(
            question_id="q2",
            question="What is the target launch scope?",
            answer="Single clinic location first",
        ),
    ]
    fallback_service = AIWorkflowService(DisabledLLMEngine(), ai_fallback_to_mock=True)
    resolved = asyncio.run(
        fallback_service.apply_clarifications(
            title="Booking",
            original_request=original_request,
            findings=findings,
            answers=answers,
        )
    )
    assert resolved.provider_used == "mock_fallback"
    assert resolved.items[1].status == "confirmed"
    assert resolved.items[1].source_quote == "Maybe support notifications."
    assert "Email confirmations only" in resolved.items[1].description
    # Missing item cannot fabricate a source_quote in original_request.
    assert resolved.items[2].status == "missing"
    assert resolved.items[2].source_quote is None
    assert len(resolved.clarification_notes) == 2

    # Live AI returning an ungrounded quote on apply_clarifications still gets downgraded safely.
    bad_apply_engine = StubEngine(
        output=json.dumps(
            {
                "items": [
                    {
                        "description": "Single clinic location",
                        "status": "confirmed",
                        "source_quote": "Single clinic location first",
                    }
                ],
                "clarification_notes": ["Scope: Single clinic location first"],
            }
        )
    )
    bad_apply_result = asyncio.run(
        AIWorkflowService(bad_apply_engine).apply_clarifications(
            title="Booking",
            original_request=original_request,
            findings=findings,
            answers=answers,
        )
    )
    assert bad_apply_result.provider_used == "ai"
    assert bad_apply_result.items[0].status == "missing"
    assert bad_apply_result.items[0].source_quote is None


def test_generate_brief_valid_and_fallback() -> None:
    original_request = "Need a booking portal with admin login."
    findings = [
        Finding(description="Booking portal", status="confirmed", source_quote="booking portal"),
        Finding(description="Admin login", status="confirmed", source_quote="admin login"),
        Finding(description="SLA expectations", status="missing", source_quote=None),
    ]

    valid_brief_json = json.dumps(
        {
            "body": "# Booking Portal\n\nBuild a booking portal with admin login.",
            "checklist": [
                {"text": "Implement booking portal", "checked": False},
                {"text": "Configure admin login", "checked": False},
            ],
        }
    )
    live_service = AIWorkflowService(StubEngine(output=f"```json\n{valid_brief_json}\n```"))
    live_result = asyncio.run(
        live_service.generate_brief(
            title="Booking Portal",
            original_request=original_request,
            findings=findings,
            clarification_notes=["Support email confirmations"],
        )
    )
    assert live_result.provider_used == "ai"
    assert live_result.fallback_reason is None
    assert live_result.brief.body.startswith("# Booking Portal")
    assert len(live_result.brief.checklist) == 2

    # Invalid brief body triggers safe deterministic fallback including clarification notes.
    invalid_brief_service = AIWorkflowService(
        StubEngine(output=json.dumps({"body": "   ", "checklist": []})),
        ai_fallback_to_mock=True,
    )
    fallback_result = asyncio.run(
        invalid_brief_service.generate_brief(
            title="Booking Portal",
            original_request=original_request,
            findings=findings,
            clarification_notes=["Support email confirmations"],
        )
    )
    assert fallback_result.provider_used == "mock_fallback"
    assert fallback_result.fallback_reason == "AI output failed schema validation"
    assert "Booking portal" in fallback_result.brief.body
    assert "Support email confirmations" in fallback_result.brief.body
    assert len(fallback_result.brief.checklist) >= 2
    assert not re.search(r"\d", fallback_result.brief.body)


def test_lora_schema_normalization_grounding_and_unavailable_fallback() -> None:
    original_request = "Build a modern website quickly for my bakery."
    lora_output = json.dumps(
        {
            "summary": "Client wants a modern website fast.",
            "items": [
                {
                    "id": 1,
                    "category": "confirmed",
                    "topic": "Deliverable",
                    "quote": "website",
                    "note": "Client wants a website.",
                    "question": None,
                },
                {
                    "id": 2,
                    "category": "vague",
                    "topic": "Timeline",
                    "quote": "quickly",
                    "note": "No exact launch date provided.",
                    "question": "What is the exact launch date?",
                },
                {
                    "id": 3,
                    "category": "confirmed",
                    "topic": "Hallucinated quote",
                    "quote": "Need mobile app too",
                    "note": "Invented requirement.",
                    "question": None,
                },
                {
                    "id": 4,
                    "category": "missing",
                    "topic": "Budget",
                    "quote": None,
                    "note": "No budget stated.",
                    "question": "What is your budget?",
                },
            ],
        }
    )

    service = AIWorkflowService(StubEngine(output=lora_output))
    result = asyncio.run(service.analyze_requirements(title="Bakery Site", original_request=original_request))
    assert result.provider_used == "ai"
    assert result.items[0].status == "confirmed"
    assert result.items[0].source_quote == "website"
    assert result.items[0].description == "Deliverable: Client wants a website."
    assert result.items[1].status == "unclear"
    assert result.items[1].source_quote == "quickly"
    assert result.items[2].status == "missing"
    assert result.items[2].source_quote is None
    assert result.items[3].status == "missing"
    assert result.items[3].source_quote is None

    unavailable_engine = StubEngine(error=RuntimeError("Could not reach remote inference service"))
    fallback_service = AIWorkflowService(unavailable_engine, ai_fallback_to_mock=True)
    fallback_res = asyncio.run(
        fallback_service.analyze_requirements(title="Bakery Site", original_request=original_request)
    )
    assert fallback_res.provider_used == "mock_fallback"
    assert fallback_res.fallback_reason == "Remote AI inference request failed"

    strict_service = AIWorkflowService(unavailable_engine, ai_fallback_to_mock=False)
    with pytest.raises(AIWorkflowError, match="Remote AI inference request failed"):
        asyncio.run(strict_service.analyze_requirements(title="Bakery Site", original_request=original_request))
