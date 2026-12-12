"""Domain-level AI workflow service with strict validation, quote grounding, and mock fallback."""

from __future__ import annotations

import json
import re
from collections.abc import Sequence
from typing import Any, Literal, Protocol, runtime_checkable

from pydantic import BaseModel, ValidationError

from app.config import Settings
from app.llm.engine import LLMEngine
from app.schemas.ai import ClarificationAnswer, ClarificationQuestion, ProviderUsed
from app.schemas.projects import BriefInput, ChecklistItem, Finding

_THINK_BLOCK_RE = re.compile(r"<think>.*?</think>", re.IGNORECASE | re.DOTALL)
_CODE_FENCE_RE = re.compile(r"^\s*```(?:[a-zA-Z0-9_-]+)?\s*\n?(.*?)\n?\s*```\s*$", re.DOTALL)
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+|\n+")
_UNCLEAR_HINTS = (
    "maybe",
    "probably",
    "possibly",
    "tbd",
    "unclear",
    "might",
    "could",
    "something like",
    "nice to have",
    "or ",
)

_ANALYZE_SYSTEM_PROMPT = (
    "You extract project requirements from a client request for a service provider. "
    "Respond ONLY with valid JSON matching: "
    '{"items": [{"description": string, "status": "confirmed" | "unclear" | "missing", '
    '"source_quote": string | null}]}. '
    "Every confirmed or unclear item MUST include an exact verbatim substring source_quote "
    "from the original request. Missing items MUST have source_quote set to null."
)

_CLARIFY_SYSTEM_PROMPT = (
    "You generate concise clarification questions for unclear or missing project requirements. "
    "Respond ONLY with valid JSON matching: "
    '{"questions": [{"id": string, "question": string, "target": string | null, '
    '"status": "unclear" | "missing"}]}.'
)

_APPLY_CLARIFY_SYSTEM_PROMPT = (
    "You update project requirements using user clarification answers. "
    "Respond ONLY with valid JSON matching: "
    '{"items": [{"description": string, "status": "confirmed" | "unclear" | "missing", '
    '"source_quote": string | null}], "clarification_notes": [string]}. '
    "Every confirmed or unclear item MUST retain an exact verbatim substring source_quote "
    "from the original request; items without a verbatim quote in the original request MUST "
    "keep status 'missing' with source_quote set to null."
)

_BRIEF_SYSTEM_PROMPT = (
    "You write concise, actionable project briefs from requirements and clarifications. "
    "Respond ONLY with valid JSON matching: "
    '{"body": string, "checklist": [{"text": string, "checked": boolean}]}.'
)


class AIWorkflowError(RuntimeError):
    """Raised when AI workflow execution fails and mock fallback is disabled."""


class RequirementsAnalysisResult(BaseModel):
    """Result of analyzing an original project request into grounded findings."""

    items: list[Finding]
    provider_used: ProviderUsed
    fallback_reason: str | None = None


class ClarificationsResult(BaseModel):
    """Result of generating clarification questions for open findings."""

    questions: list[ClarificationQuestion]
    provider_used: ProviderUsed
    fallback_reason: str | None = None


class ClarificationResolutionResult(BaseModel):
    """Result of applying clarification answers to existing findings."""

    items: list[Finding]
    clarification_notes: list[str]
    provider_used: ProviderUsed
    fallback_reason: str | None = None


class BriefGenerationResult(BaseModel):
    """Result of generating a structured project brief and checklist."""

    brief: BriefInput
    provider_used: ProviderUsed
    fallback_reason: str | None = None


@runtime_checkable
class AIWorkflowServiceProtocol(Protocol):
    """Replaceable AI workflow service interface for requirements, clarifications, and briefs."""

    async def analyze_requirements(
        self, *, title: str, original_request: str
    ) -> RequirementsAnalysisResult: ...

    async def generate_clarifications(
        self, *, title: str, original_request: str, findings: Sequence[Finding]
    ) -> ClarificationsResult: ...

    async def apply_clarifications(
        self,
        *,
        title: str,
        original_request: str,
        findings: Sequence[Finding],
        answers: Sequence[ClarificationAnswer],
    ) -> ClarificationResolutionResult: ...

    async def generate_brief(
        self,
        *,
        title: str,
        original_request: str,
        findings: Sequence[Finding],
        clarification_notes: Sequence[str] = (),
    ) -> BriefGenerationResult: ...


def strip_model_artifacts(raw_text: str) -> str:
    """Remove Qwen <think>...</think> blocks and outer Markdown code fences."""
    cleaned = _THINK_BLOCK_RE.sub("", raw_text)
    if "</think>" in cleaned.lower():
        closing_match = re.search(r"</think>", cleaned, flags=re.IGNORECASE)
        if closing_match is not None:
            cleaned = cleaned[closing_match.end() :]
    cleaned = cleaned.strip()

    fence_match = _CODE_FENCE_RE.match(cleaned)
    if fence_match is not None:
        cleaned = fence_match.group(1).strip()
    return cleaned


def parse_strict_json_object(raw_text: str) -> dict[str, Any]:
    """Parse cleaned LLM output strictly as a JSON object."""
    cleaned = strip_model_artifacts(raw_text)
    if not cleaned:
        raise ValueError("AI output was empty")
    try:
        parsed = json.loads(cleaned)
    except ValueError as error:
        raise ValueError("AI output was not valid JSON") from error
    if not isinstance(parsed, dict):
        raise ValueError("AI output must be a JSON object")
    return parsed


def _extract_finding_description(raw_item: dict[str, Any]) -> str:
    """Resolve requirement description from canonical 'description' or LoRA 'topic'/'note' fields."""
    raw_description = raw_item.get("description")
    if isinstance(raw_description, str) and raw_description.strip():
        return raw_description.strip()[:2000]

    topic = raw_item.get("topic")
    note = raw_item.get("note")
    topic_text = topic.strip() if isinstance(topic, str) else ""
    note_text = note.strip() if isinstance(note, str) else ""
    if topic_text and note_text:
        return f"{topic_text}: {note_text}"[:2000]
    combined = note_text or topic_text
    if combined:
        return combined[:2000]
    raise ValueError("Finding description must be a non-empty string")


def _extract_finding_status(raw_item: dict[str, Any]) -> Literal["confirmed", "unclear", "missing"]:
    """Resolve requirement status from canonical 'status' or LoRA 'category' ('vague' -> 'unclear')."""
    raw_status = raw_item.get("status") if "status" in raw_item else raw_item.get("category")
    if raw_status == "vague":
        return "unclear"
    if raw_status not in {"confirmed", "unclear", "missing"}:
        raise ValueError("Finding status must be confirmed, unclear, or missing")
    return raw_status


def ground_finding(raw_item: Any, original_request: str) -> Finding:
    """Validate a raw finding dict and enforce exact source_quote grounding."""
    if not isinstance(raw_item, dict):
        raise ValueError("Each finding must be a JSON object")

    description = _extract_finding_description(raw_item)
    status = _extract_finding_status(raw_item)

    if status == "missing":
        return Finding(description=description, status="missing", source_quote=None)

    raw_quote = raw_item["source_quote"] if "source_quote" in raw_item else raw_item.get("quote")
    matched_quote: str | None = None
    if isinstance(raw_quote, str) and raw_quote.strip():
        if len(raw_quote) <= 6000 and raw_quote in original_request:
            matched_quote = raw_quote
        else:
            stripped_quote = raw_quote.strip()
            if len(stripped_quote) <= 6000 and stripped_quote in original_request:
                matched_quote = stripped_quote

    if matched_quote is None:
        # Preserve DB quote invariant: any ungrounded finding becomes missing with source_quote=None.
        return Finding(description=description, status="missing", source_quote=None)

    return Finding(description=description, status=status, source_quote=matched_quote)


def _ground_findings_list(raw_items: Any, original_request: str, *, allow_empty: bool = False) -> list[Finding]:
    if not isinstance(raw_items, list):
        raise ValueError("Finding items must be a JSON list")
    findings = [ground_finding(item, original_request) for item in raw_items[:200]]
    if not allow_empty and not findings:
        raise ValueError("AI returned no findings")
    return findings


def _sanitize_fallback_reason(error: Exception) -> str:
    message = str(error).strip()
    if not message:
        return "AI inference failed"
    lowered = message.lower()
    if "timed out" in lowered:
        return "AI inference timed out"
    if "not valid json" in lowered or "json object" in lowered or "output was empty" in lowered:
        return "AI output was not valid JSON"
    if "disabled" in lowered:
        return "AI inference is disabled"
    if "not yet connected" in lowered or "not configured" in lowered or "not ready" in lowered:
        return "AI inference backend is unavailable"
    if "could not reach" in lowered or "http " in lowered:
        return "Remote AI inference request failed"
    if isinstance(error, (ValueError, ValidationError)):
        return "AI output failed schema validation"
    return "AI inference failed"


class AIWorkflowService:
    """Orchestrates requirements analysis, clarifications, and brief generation via LLMEngine."""

    def __init__(self, engine: LLMEngine, *, ai_fallback_to_mock: bool = True) -> None:
        self._engine = engine
        self._ai_fallback_to_mock = ai_fallback_to_mock

    @classmethod
    def from_settings(cls, engine: LLMEngine, settings: Settings) -> AIWorkflowService:
        """Build an AIWorkflowService configured from runtime Settings."""
        return cls(engine=engine, ai_fallback_to_mock=settings.ai_fallback_to_mock)

    def _active_provider_label(self) -> ProviderUsed:
        return "mock" if self._engine.status().mode == "mock" else "ai"

    async def _invoke_and_parse(self, system_prompt: str, user_prompt: str) -> dict[str, Any]:
        raw_output = await self._engine.generate_structured(system_prompt, user_prompt)
        return parse_strict_json_object(raw_output)

    async def analyze_requirements(
        self, *, title: str, original_request: str
    ) -> RequirementsAnalysisResult:
        """Extract grounded requirements findings from a project's original request."""
        user_prompt = f"Project title: {title}\n\nOriginal request:\n{original_request}"
        try:
            payload = await self._invoke_and_parse(_ANALYZE_SYSTEM_PROMPT, user_prompt)
            items = _ground_findings_list(payload.get("items"), original_request, allow_empty=False)
            return RequirementsAnalysisResult(
                items=items,
                provider_used=self._active_provider_label(),
                fallback_reason=None,
            )
        except Exception as error:
            if not self._ai_fallback_to_mock:
                raise AIWorkflowError(_sanitize_fallback_reason(error)) from error
            return RequirementsAnalysisResult(
                items=self._fallback_analyze_requirements(original_request),
                provider_used="mock_fallback",
                fallback_reason=_sanitize_fallback_reason(error),
            )

    async def generate_clarifications(
        self, *, title: str, original_request: str, findings: Sequence[Finding]
    ) -> ClarificationsResult:
        """Generate clarification questions targeting unclear or missing findings."""
        open_findings = [item for item in findings if item.status in {"unclear", "missing"}]
        if findings and not open_findings:
            return ClarificationsResult(
                questions=[],
                provider_used=self._active_provider_label(),
                fallback_reason=None,
            )

        serialized_findings = json.dumps([item.model_dump() for item in findings], ensure_ascii=False)
        user_prompt = (
            f"Project title: {title}\n\n"
            f"Original request:\n{original_request}\n\n"
            f"Current findings:\n{serialized_findings}"
        )
        try:
            payload = await self._invoke_and_parse(_CLARIFY_SYSTEM_PROMPT, user_prompt)
            raw_questions = payload.get("questions")
            if not isinstance(raw_questions, list):
                raise ValueError("Clarification questions must be a JSON list")
            questions: list[ClarificationQuestion] = []
            for idx, entry in enumerate(raw_questions[:20], start=1):
                if not isinstance(entry, dict):
                    raise ValueError("Each clarification question must be an object")
                question_text = str(entry.get("question", "")).strip()
                if not question_text:
                    raise ValueError("Clarification question text cannot be empty")
                raw_status = entry.get("status") if "status" in entry else entry.get("category", "unclear")
                status_val: Literal["unclear", "missing"] = (
                    raw_status if raw_status in {"unclear", "missing"} else "unclear"
                )
                target_val = entry.get("target") if "target" in entry else entry.get("topic")
                questions.append(
                    ClarificationQuestion(
                        id=str(entry.get("id") or f"q{idx}").strip()[:64] or f"q{idx}",
                        question=question_text[:1000],
                        target=str(target_val).strip()[:2000] if isinstance(target_val, str) and target_val.strip() else None,
                        status=status_val,
                    )
                )
            if not questions:
                raise ValueError("AI returned no clarification questions")
            return ClarificationsResult(
                questions=questions,
                provider_used=self._active_provider_label(),
                fallback_reason=None,
            )
        except Exception as error:
            if not self._ai_fallback_to_mock:
                raise AIWorkflowError(_sanitize_fallback_reason(error)) from error
            return ClarificationsResult(
                questions=self._fallback_generate_clarifications(findings, original_request),
                provider_used="mock_fallback",
                fallback_reason=_sanitize_fallback_reason(error),
            )

    async def apply_clarifications(
        self,
        *,
        title: str,
        original_request: str,
        findings: Sequence[Finding],
        answers: Sequence[ClarificationAnswer],
    ) -> ClarificationResolutionResult:
        """Apply user clarification answers to findings while keeping DB quote invariants valid."""
        serialized_findings = json.dumps([item.model_dump() for item in findings], ensure_ascii=False)
        serialized_answers = json.dumps([ans.model_dump() for ans in answers], ensure_ascii=False)
        user_prompt = (
            f"Project title: {title}\n\n"
            f"Original request:\n{original_request}\n\n"
            f"Current findings:\n{serialized_findings}\n\n"
            f"Clarification_answers:\n{serialized_answers}"
        )
        try:
            payload = await self._invoke_and_parse(_APPLY_CLARIFY_SYSTEM_PROMPT, user_prompt)
            items = _ground_findings_list(
                payload.get("items"), original_request, allow_empty=len(findings) == 0
            )
            raw_notes = payload.get("clarification_notes", [])
            if not isinstance(raw_notes, list) or any(not isinstance(note, str) for note in raw_notes):
                raise ValueError("clarification_notes must be a list of strings")
            notes = [note.strip() for note in raw_notes if note.strip()]
            if not notes:
                notes = self._format_answer_notes(answers)
            return ClarificationResolutionResult(
                items=items,
                clarification_notes=notes,
                provider_used=self._active_provider_label(),
                fallback_reason=None,
            )
        except Exception as error:
            if not self._ai_fallback_to_mock:
                raise AIWorkflowError(_sanitize_fallback_reason(error)) from error
            items, notes = self._fallback_apply_clarifications(findings, answers, original_request)
            return ClarificationResolutionResult(
                items=items,
                clarification_notes=notes,
                provider_used="mock_fallback",
                fallback_reason=_sanitize_fallback_reason(error),
            )

    async def generate_brief(
        self,
        *,
        title: str,
        original_request: str,
        findings: Sequence[Finding],
        clarification_notes: Sequence[str] = (),
    ) -> BriefGenerationResult:
        """Generate a structured project brief and checklist grounded in project findings."""
        serialized_findings = json.dumps([item.model_dump() for item in findings], ensure_ascii=False)
        serialized_notes = json.dumps(list(clarification_notes), ensure_ascii=False)
        user_prompt = (
            f"Project title: {title}\n\n"
            f"Original request:\n{original_request}\n\n"
            f"Current findings:\n{serialized_findings}\n\n"
            f"Clarification notes:\n{serialized_notes}"
        )
        try:
            payload = await self._invoke_and_parse(_BRIEF_SYSTEM_PROMPT, user_prompt)
            raw_body = payload.get("body")
            if not isinstance(raw_body, str) or not raw_body.strip():
                raise ValueError("Brief body must be a non-empty string")
            raw_checklist = payload.get("checklist")
            if not isinstance(raw_checklist, list):
                raise ValueError("Brief checklist must be a JSON list")

            checklist: list[ChecklistItem] = []
            for entry in raw_checklist[:200]:
                if not isinstance(entry, dict):
                    raise ValueError("Each checklist item must be an object")
                checklist.append(
                    ChecklistItem.model_validate(
                        {
                            "text": str(entry.get("text", "")).strip()[:1000],
                            "checked": bool(entry.get("checked", False)),
                        }
                    )
                )
            brief = BriefInput(body=raw_body.strip()[:50_000], checklist=checklist)
            return BriefGenerationResult(
                brief=brief,
                provider_used=self._active_provider_label(),
                fallback_reason=None,
            )
        except Exception as error:
            if not self._ai_fallback_to_mock:
                raise AIWorkflowError(_sanitize_fallback_reason(error)) from error
            return BriefGenerationResult(
                brief=self._fallback_generate_brief(
                    title=title,
                    original_request=original_request,
                    findings=findings,
                    clarification_notes=clarification_notes,
                ),
                provider_used="mock_fallback",
                fallback_reason=_sanitize_fallback_reason(error),
            )

    @staticmethod
    def _extract_clauses(original_request: str, *, limit: int = 8) -> list[str]:
        clauses: list[str] = []
        for raw_part in _SENTENCE_SPLIT_RE.split(original_request.strip()):
            cleaned = raw_part.strip()
            if len(cleaned) >= 4 and cleaned in original_request and cleaned not in clauses:
                clauses.append(cleaned)
            if len(clauses) >= limit:
                break
        if not clauses and original_request.strip():
            clauses.append(original_request.strip()[:500])
        return clauses

    @classmethod
    def _fallback_analyze_requirements(cls, original_request: str) -> list[Finding]:
        clauses = cls._extract_clauses(original_request, limit=8)
        items: list[Finding] = []
        for clause in clauses:
            lowered = clause.lower()
            is_unclear = any(hint in lowered for hint in _UNCLEAR_HINTS) or "?" in clause
            items.append(
                Finding(
                    description=clause[:2000],
                    status="unclear" if is_unclear else "confirmed",
                    source_quote=clause[:6000],
                )
            )
        items.append(
            Finding(
                description="Scope boundaries, target timeline, and acceptance criteria",
                status="missing",
                source_quote=None,
            )
        )
        return items[:200]

    @classmethod
    def _fallback_generate_clarifications(
        cls, findings: Sequence[Finding], original_request: str
    ) -> list[ClarificationQuestion]:
        open_findings = [item for item in findings if item.status in {"unclear", "missing"}]
        if not open_findings:
            open_findings = [
                item
                for item in cls._fallback_analyze_requirements(original_request)
                if item.status in {"unclear", "missing"}
            ]

        questions: list[ClarificationQuestion] = []
        for idx, finding in enumerate(open_findings[:10], start=1):
            prefix = (
                "Please clarify the exact expectations and scope for"
                if finding.status == "unclear"
                else "Please provide the missing details for"
            )
            questions.append(
                ClarificationQuestion(
                    id=f"q{idx}",
                    question=f"{prefix}: {finding.description[:300]}",
                    target=finding.description[:2000],
                    status="missing" if finding.status == "missing" else "unclear",
                )
            )
        return questions

    @staticmethod
    def _format_answer_notes(answers: Sequence[ClarificationAnswer]) -> list[str]:
        notes: list[str] = []
        for ans in answers:
            cleaned_answer = ans.answer.strip()
            if not cleaned_answer:
                continue
            if ans.question and ans.question.strip():
                notes.append(f"{ans.question.strip()} -> {cleaned_answer}")
            else:
                notes.append(f"[{ans.question_id}] {cleaned_answer}")
        return notes

    @classmethod
    def _fallback_apply_clarifications(
        cls,
        findings: Sequence[Finding],
        answers: Sequence[ClarificationAnswer],
        original_request: str,
    ) -> tuple[list[Finding], list[str]]:
        open_indices = [idx for idx, item in enumerate(findings) if item.status in {"unclear", "missing"}]
        answer_by_open_pos: dict[int, str] = {}
        for pos, ans in enumerate(answers):
            cleaned = ans.answer.strip()
            if not cleaned:
                continue
            target_pos: int | None = None
            id_match = re.fullmatch(r"q(\d+)", ans.question_id.strip().lower())
            if id_match:
                candidate = int(id_match.group(1)) - 1
                if 0 <= candidate < len(open_indices):
                    target_pos = open_indices[candidate]
            if target_pos is None and pos < len(open_indices):
                target_pos = open_indices[pos]
            if target_pos is not None:
                answer_by_open_pos[target_pos] = cleaned

        updated: list[Finding] = []
        for idx, item in enumerate(findings):
            if idx not in answer_by_open_pos:
                updated.append(ground_finding(item.model_dump(), original_request))
                continue

            answer_text = answer_by_open_pos[idx]
            merged_desc = f"{item.description} (Clarified: {answer_text})"[:2000]
            if item.status == "unclear" and item.source_quote and item.source_quote in original_request:
                updated.append(
                    Finding(
                        description=merged_desc,
                        status="confirmed",
                        source_quote=item.source_quote,
                    )
                )
            else:
                # Missing items cannot invent a quote in original_request; keep status='missing'.
                updated.append(
                    Finding(
                        description=merged_desc,
                        status="missing",
                        source_quote=None,
                    )
                )

        return updated[:200], cls._format_answer_notes(answers)

    @classmethod
    def _fallback_generate_brief(
        cls,
        *,
        title: str,
        original_request: str,
        findings: Sequence[Finding],
        clarification_notes: Sequence[str],
    ) -> BriefInput:
        confirmed = [item for item in findings if item.status == "confirmed"]
        unclear = [item for item in findings if item.status == "unclear"]
        missing = [item for item in findings if item.status == "missing"]

        sections: list[str] = [
            f"# {title.strip() or 'Project Brief'}",
            "## Request Summary\n" + original_request.strip()[:4000],
        ]
        if confirmed:
            sections.append(
                "## Confirmed Requirements\n"
                + "\n".join(f"- {item.description}" for item in confirmed)
            )
        if unclear:
            sections.append(
                "## Unclear Items Requiring Confirmation\n"
                + "\n".join(f"- {item.description}" for item in unclear)
            )
        if missing:
            sections.append(
                "## Missing Information\n"
                + "\n".join(f"- {item.description}" for item in missing)
            )
        cleaned_notes = [note.strip() for note in clarification_notes if note.strip()]
        if cleaned_notes:
            sections.append(
                "## Clarifications Provided\n"
                + "\n".join(f"- {note}" for note in cleaned_notes)
            )

        checklist_sources = confirmed or [
            Finding(description=clause, status="confirmed", source_quote=clause)
            for clause in cls._extract_clauses(original_request, limit=5)
        ]
        checklist = [
            ChecklistItem(text=item.description[:1000], checked=False)
            for item in checklist_sources[:20]
        ]
        for item in unclear[:10]:
            checklist.append(
                ChecklistItem(text=f"Confirm: {item.description}"[:1000], checked=False)
            )

        body = "\n\n".join(sections)[:50_000]
        return BriefInput(body=body, checklist=checklist[:200])
