"""Small formative questions. The published 49-field answer sheet has separate rules."""
from dataclasses import dataclass
from decimal import Decimal

from .checking import normalize_number


@dataclass(frozen=True)
class Question:
    prompt: str
    answer: str
    solution: str
    unit: str = ""
    choices: tuple[str, ...] = ()
    tolerance: str = "0"

    def grade(self, value: str) -> tuple[str, bool]:
        if self.choices:
            if value not in self.choices:
                raise ValueError("Выберите один из предложенных ответов.")
            return value, value == self.answer
        canonical = normalize_number(value)
        return canonical, abs(Decimal(canonical) - Decimal(self.answer)) <= Decimal(self.tolerance)

    def public(self) -> dict:
        return {"prompt": self.prompt, "unit": self.unit, "choices": self.choices,
                "tolerance": self.tolerance}


def number(prompt: str, unit: str, answer: float, solution: str, *, tolerance: str = "0") -> Question:
    return Question(prompt, normalize_number(answer), solution, unit=unit, tolerance=tolerance)


def choice(prompt: str, options: tuple[str, ...], correct: int, solution: str) -> Question:
    return Question(prompt, options[correct], solution, choices=options)
