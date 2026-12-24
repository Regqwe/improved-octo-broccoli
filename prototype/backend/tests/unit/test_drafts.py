import pytest

from backend.domain.assessment import Draft, DraftConflict, progress_changes
from libs.assessment import AnswerSheet, StepFields


@pytest.fixture
def sheet():
    return AnswerSheet((StepFields("neutral", ("re", "im")), StepFields("power", ("p",))))


def test_draft_accepts_retry_and_rejects_stale_change():
    current = Draft(1, {"re": "1.25"})
    assert current.edit(0, {"re": "1.25"}) is current
    with pytest.raises(DraftConflict):
        current.edit(0, {"re": "99"})
    assert current.edit(1, {"im": "0"}) == Draft(2, {"re": "1.25", "im": "0"})


def test_step_completion_is_recorded_once_and_clearing_is_a_change(sheet):
    before = {"re": "1"}
    after = {"re": "1", "im": "0"}
    assert [fact.kind for fact in progress_changes(sheet, before, after, 2, set())] == ["field_filled", "step_completed"]
    clearing = progress_changes(sheet, after, before, 3, {"neutral"})
    assert [(fact.kind, fact.field_key) for fact in clearing] == [("field_changed", "im")]
    assert [fact.kind for fact in progress_changes(sheet, before, after, 4, {"neutral"})] == ["field_filled"]
