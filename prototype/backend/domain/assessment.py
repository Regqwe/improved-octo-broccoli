from dataclasses import dataclass
from typing import Any, Literal, Mapping

from libs.assessment import AnswerSheet, Answers

EventKind = Literal["test_opened", "field_filled", "field_changed", "step_completed", "input_rejected", "test_submitted"]


class DraftConflict(ValueError):
    pass


@dataclass(frozen=True)
class ProgressFact:
    key: str
    kind: EventKind
    step_key: str | None = None
    field_key: str | None = None


def progress_changes(sheet: AnswerSheet, before: Answers, after: Answers, revision: int,
                     completed_steps: set[str]) -> list[ProgressFact]:
    events = []
    for step in sheet.steps:
        for key in step.fields:
            if before.get(key) != after.get(key):
                kind = "field_filled" if key not in before else "field_changed"
                events.append(ProgressFact(f"edit:{revision}:{key}", kind, step.key, key))
        if step.key not in completed_steps and all(key in after for key in step.fields):
            events.append(ProgressFact(f"step:{step.key}", "step_completed", step.key))
    return events


@dataclass(frozen=True)
class Draft:
    revision: int
    answers: Answers
    diagram: dict[str, Any] | None = None

    def require_revision(self, expected: int) -> None:
        if self.revision != expected:
            raise DraftConflict("Черновик изменился. Откройте сохранённую версию и проверьте правки.")

    def edit(
        self,
        expected: int,
        patch: Mapping[str, str | None],
        *,
        diagram: dict[str, Any] | None = None,
        diagram_provided: bool = False,
    ) -> "Draft":
        after = {key: value for key, value in self.answers.items() if key not in patch}
        after.update({key: value for key, value in patch.items() if value is not None})
        next_diagram = diagram if diagram_provided else self.diagram
        if after == self.answers and next_diagram == self.diagram and expected <= self.revision:
            return self
        self.require_revision(expected)
        return Draft(self.revision + 1, after, next_diagram)
