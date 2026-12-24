from dataclasses import dataclass
from typing import Literal, Protocol


@dataclass(frozen=True)
class ModelRequest:
    model_id: str
    prompt: str


@dataclass(frozen=True)
class ModelResponse:
    status: Literal["completed", "refused", "failed", "disabled"]
    text: str | None = None


class ModelRunner(Protocol):
    def run(self, request: ModelRequest) -> ModelResponse: ...
