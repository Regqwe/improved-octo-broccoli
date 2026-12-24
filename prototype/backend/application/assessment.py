from dataclasses import dataclass
from datetime import datetime
from math import isfinite
from typing import Any, Mapping, Protocol
from uuid import UUID

from libs.assessment import AnswerChecker, AnswerSheet, Answers, CheckRequest, InvalidAnswers

from ..domain.assessment import Draft, DraftConflict, ProgressFact, progress_changes


def _num_in_range(val: Any, lo: float, hi: float, field: str, *, strict_lo: bool = False) -> float:
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        raise InvalidAnswers({"diagram": f"Некорректное числовое значение ({field})."})
    num = float(val)
    if not isfinite(num) or (num <= lo if strict_lo else num < lo) or num > hi:
        raise InvalidAnswers({"diagram": f"Значение «{field}» выходит за допустимые пределы."})
    return num


def _str_field(val: Any, max_len: int, field: str, *, allow_empty: bool = False) -> str:
    if not isinstance(val, str):
        raise InvalidAnswers({"diagram": f"Некорректное строковое значение ({field})."})
    trimmed = val.strip()
    if (not allow_empty and not trimmed) or len(trimmed) > max_len:
        raise InvalidAnswers({"diagram": f"Некорректная длина поля «{field}»."})
    return trimmed


def validate_diagram(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise InvalidAnswers({"diagram": "Некорректный формат векторной диаграммы."})
    mode = _str_field(raw.get("mode"), 40, "mode")
    scale_u = _num_in_range(raw.get("scaleU"), 0, 10000, "scaleU", strict_lo=True)
    scale_i = _num_in_range(raw.get("scaleI"), 0, 10000, "scaleI", strict_lo=True)

    nodes_raw = raw.get("nodes")
    if not isinstance(nodes_raw, list) or len(nodes_raw) > 30:
        raise InvalidAnswers({"diagram": "Некорректный список узлов диаграммы."})
    nodes: list[dict[str, Any]] = []
    for item in nodes_raw:
        if not isinstance(item, dict):
            raise InvalidAnswers({"diagram": "Некорректный элемент узла."})
        node: dict[str, Any] = {
            "id": _str_field(item.get("id"), 40, "node.id"),
            "name": _str_field(item.get("name"), 20, "node.name"),
            "x": _num_in_range(item.get("x"), -20, 20, "node.x"),
            "y": _num_in_range(item.get("y"), -20, 20, "node.y"),
        }
        if "pinned" in item and item["pinned"] is not None:
            if not isinstance(item["pinned"], bool):
                raise InvalidAnswers({"diagram": "Некорректное значение pinned."})
            if item["pinned"]:
                node["pinned"] = True
        nodes.append(node)

    vectors_raw = raw.get("vectors")
    if not isinstance(vectors_raw, list) or len(vectors_raw) > 40:
        raise InvalidAnswers({"diagram": "Некорректный список векторов диаграммы."})
    vectors: list[dict[str, Any]] = []
    for item in vectors_raw:
        if not isinstance(item, dict):
            raise InvalidAnswers({"diagram": "Некорректный элемент вектора."})
        kind = item.get("kind")
        if kind not in {"U", "I"}:
            raise InvalidAnswers({"diagram": "Тип вектора должен быть U или I."})
        default_color = "#1d4ed8" if kind == "U" else "#dc2626"
        raw_color = item.get("color")
        color = _str_field(raw_color, 20, "vector.color") if isinstance(raw_color, str) and raw_color.strip() else default_color
        vectors.append({
            "id": _str_field(item.get("id"), 40, "vector.id"),
            "label": _str_field(item.get("label"), 30, "vector.label"),
            "kind": kind,
            "x0": _num_in_range(item.get("x0"), -20, 20, "vector.x0"),
            "y0": _num_in_range(item.get("y0"), -20, 20, "vector.y0"),
            "x1": _num_in_range(item.get("x1"), -20, 20, "vector.x1"),
            "y1": _num_in_range(item.get("y1"), -20, 20, "vector.y1"),
            "color": color,
        })

    return {
        "mode": mode,
        "scaleU": scale_u,
        "scaleI": scale_i,
        "nodes": nodes,
        "vectors": vectors,
    }


class WorkNotFound(LookupError):
    pass


@dataclass(frozen=True)
class AssignmentScope:
    id: UUID
    group_id: UUID
    test_version_id: UUID


@dataclass(frozen=True)
class StudentRun:
    id: UUID
    test_version_id: UUID
    draft: Draft


@dataclass(frozen=True)
class Submission:
    id: UUID
    submitted_at: datetime
    answers: Answers
    diagram: dict[str, Any] | None = None


class AssessmentStore(Protocol):
    def lock_assignment(self, assignment_id: UUID, student_id: UUID) -> AssignmentScope | None: ...
    def existing_run(self, assignment_id: UUID, student_id: UUID) -> UUID | None: ...
    def reserve_variant(self, assignment: AssignmentScope, student_id: UUID) -> UUID | None: ...
    def lock_run(self, run_id: UUID, student_id: UUID) -> StudentRun | None: ...
    def sheet(self, test_version_id: UUID) -> AnswerSheet: ...
    def submission(self, run_id: UUID) -> Submission | None: ...
    def completed_steps(self, run_id: UUID) -> set[str]: ...
    def replace_draft(self, run_id: UUID, draft: Draft) -> None: ...
    def save_submission(self, run_id: UUID, answers: Answers, diagram: dict[str, Any] | None = None) -> Submission: ...
    def has_event(self, run_id: UUID, key: str) -> bool: ...
    def record(self, run_id: UUID, revision: int, events: list[ProgressFact]) -> None: ...


class AssessmentService:
    def __init__(self, store: AssessmentStore, checker: AnswerChecker):
        self.store = store
        self.checker = checker

    def open_work(self, assignment_id: UUID, student_id: UUID) -> UUID:
        assignment = self.store.lock_assignment(assignment_id, student_id)
        if assignment is None:
            raise WorkNotFound("Работа недоступна.")
        existing = self.store.existing_run(assignment_id, student_id)
        if existing is not None:
            return existing
        run_id = self.store.reserve_variant(assignment, student_id)
        if run_id is None:
            raise DraftConflict("Свободные варианты закончились. Обратитесь к преподавателю.")
        self.store.record(run_id, 0, [ProgressFact("open", "test_opened")])
        return run_id

    def save_draft(
        self,
        run_id: UUID,
        student_id: UUID,
        expected: int,
        patch: Mapping[str, object],
        *,
        diagram: Any = None,
        diagram_provided: bool = False,
    ) -> tuple[Draft, list[ProgressFact]]:
        run = self._run(run_id, student_id)
        if self.store.submission(run.id) is not None:
            raise DraftConflict("Работа уже сдана.")
        sheet = self.store.sheet(run.test_version_id)
        normalized = self.checker.check(CheckRequest(sheet, patch, complete=False)).require_valid()
        clean_diagram = validate_diagram(diagram) if diagram_provided and diagram is not None else diagram
        draft = run.draft.edit(
            expected,
            {key: normalized.get(key) for key in patch},
            diagram=clean_diagram,
            diagram_provided=diagram_provided,
        )
        if draft is run.draft:
            return draft, []
        return draft, self._save_changes(run, sheet, draft)

    def submit(
        self,
        run_id: UUID,
        student_id: UUID,
        expected: int,
        submitted: Mapping[str, object],
        *,
        diagram: Any = None,
        diagram_provided: bool = False,
    ) -> tuple[Submission, list[ProgressFact]]:
        run = self._run(run_id, student_id)
        sheet = self.store.sheet(run.test_version_id)
        existing = self.store.submission(run.id)
        answers = self.checker.check(CheckRequest(sheet, submitted, complete=True)).require_valid()
        if diagram_provided:
            final_diagram = validate_diagram(diagram) if diagram is not None else None
        else:
            final_diagram = run.draft.diagram
        if existing is not None:
            if existing.answers == answers and (not diagram_provided or existing.diagram == final_diagram):
                return existing, []
            raise DraftConflict("Работа уже сдана с другим набором ответов.")
        run.draft.require_revision(expected)
        events = self._save_changes(run, sheet, Draft(run.draft.revision + 1, answers, final_diagram), final=True)
        return self.store.save_submission(run.id, answers, final_diagram), events

    def reject_input(self, run_id: UUID, student_id: UUID, field_key: str, event_id: UUID) -> list[ProgressFact]:
        run = self._run(run_id, student_id)
        key = f"reject:{event_id}"
        if self.store.has_event(run.id, key) or self.store.submission(run.id) is not None:
            return []
        step_key = self.store.sheet(run.test_version_id).step_for(field_key)
        if step_key is None:
            raise InvalidAnswers({field_key: "Поле отсутствует в назначенном тесте."})
        facts = [ProgressFact(key, "input_rejected", step_key, field_key)]
        self.store.record(run.id, run.draft.revision, facts)
        return facts

    def _run(self, run_id: UUID, student_id: UUID) -> StudentRun:
        run = self.store.lock_run(run_id, student_id)
        if run is None:
            raise WorkNotFound("Прохождение не найдено.")
        return run

    def _save_changes(self, run: StudentRun, sheet: AnswerSheet, draft: Draft, *, final: bool = False) -> list[ProgressFact]:
        events = progress_changes(sheet, run.draft.answers, draft.answers, draft.revision, self.store.completed_steps(run.id))
        if final:
            events.append(ProgressFact("submit", "test_submitted"))
        self.store.replace_draft(run.id, draft)
        self.store.record(run.id, draft.revision, events)
        return events
