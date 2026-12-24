import pytest

from libs.assessment import AnswerSheet, CheckRequest, InvalidAnswers, NumericAnswerChecker, StepFields, normalize_number


@pytest.mark.parametrize(("raw", "expected"), [("−21,500", "-21.5"), ("+.25", "0.25"), ("1200", "1200"), ("-0.0", "0")])
def test_valid_numbers(raw, expected):
    assert normalize_number(raw) == expected


@pytest.mark.parametrize("raw", ["hello", "2 Ом", "1,2,3", "-", "1e5", "NaN", float("inf"), True, [], "1" * 33])
def test_invalid_numbers(raw):
    with pytest.raises(ValueError):
        normalize_number(raw)


def test_checker_reports_field_issues_without_framework():
    sheet = AnswerSheet((StepFields("neutral", ("re", "im")), StepFields("power", ("p",))))
    checker = NumericAnswerChecker()
    result = checker.check(CheckRequest(sheet, {"re": "2", "im": "текст", "unknown": "3"}, complete=True))
    assert set(result.issues) == {"im", "p", "unknown"}
    with pytest.raises(InvalidAnswers) as error:
        result.require_valid()
    assert error.value.fields == result.issues
    assert checker.check(CheckRequest(sheet, {"re": "2,0"}, complete=False)).require_valid() == {"re": "2"}
