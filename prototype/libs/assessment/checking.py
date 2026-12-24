from dataclasses import dataclass
from decimal import Decimal
import re
from typing import Mapping, Protocol

from .schema import AnswerSheet

Answers = dict[str, str]
NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)")
NUMBER_ERROR = "Введите число. Можно использовать точку или запятую."


class InvalidAnswers(ValueError):
    def __init__(self, fields: dict[str, str]):
        super().__init__("Проверьте выделенные поля.")
        self.fields = fields


def normalize_number(value: object) -> str:
    if type(value) not in {int, float, str}:
        raise ValueError(NUMBER_ERROR)
    number = str(value).strip().replace(",", ".").replace("−", "-")
    if len(number) > 32 or not NUMBER.fullmatch(number):
        raise ValueError(NUMBER_ERROR)
    decimal = Decimal(number)
    if not decimal:
        return "0"
    canonical = format(decimal, "f")
    return canonical.rstrip("0").rstrip(".") if "." in canonical else canonical


@dataclass(frozen=True)
class CheckRequest:
    sheet: AnswerSheet
    submitted: Mapping[str, object]
    complete: bool


@dataclass(frozen=True)
class CheckResult:
    answers: Answers
    issues: dict[str, str]

    def require_valid(self) -> Answers:
        if self.issues:
            raise InvalidAnswers(self.issues)
        return self.answers


class AnswerChecker(Protocol):
    def check(self, request: CheckRequest) -> CheckResult: ...


class NumericAnswerChecker:
    def check(self, request: CheckRequest) -> CheckResult:
        keys = [field for step in request.sheet.steps for field in step.fields]
        errors = {key: "Такого поля нет в этой версии теста." for key in request.submitted.keys() - set(keys)}
        answers = {}
        for key in keys:
            value = request.submitted.get(key)
            if value is None or (isinstance(value, str) and not value.strip()):
                if request.complete:
                    errors[key] = "Заполните поле."
                continue
            try:
                answers[key] = normalize_number(value)
            except ValueError as error:
                errors[key] = str(error)
        return CheckResult(answers, errors)
