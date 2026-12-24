from dataclasses import dataclass
from typing import Any, Mapping


@dataclass(frozen=True)
class StepFields:
    key: str
    fields: tuple[str, ...]


@dataclass(frozen=True)
class AnswerSheet:
    steps: tuple[StepFields, ...]

    @classmethod
    def from_schema(cls, schema: Mapping[str, Any]) -> "AnswerSheet":
        steps = []
        for step in schema["steps"]:
            fields = tuple(field["key"] for row in step["rows"] for field in row["fields"])
            if fields:
                steps.append(StepFields(step["key"], fields))
        return cls(tuple(steps))

    def step_for(self, field_key: str) -> str | None:
        return next((step.key for step in self.steps if field_key in step.fields), None)
