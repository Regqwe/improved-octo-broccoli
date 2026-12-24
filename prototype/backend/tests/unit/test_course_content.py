from backend.content.three_phase import STAR_TEST
from backend.infrastructure.model_client import DisabledModelRunner
from libs.assessment import AnswerSheet
from libs.reverse_benchmark import ModelRequest, ModelResponse


def test_star_answer_sheet_matches_form():
    assert [step["number"] for step in STAR_TEST["steps"] if step["rows"]] == [3, 4, 5, 6, 7]
    keys = [key for step in AnswerSheet.from_schema(STAR_TEST).steps for key in step.fields]
    assert len(keys) == len(set(keys)) == 49


def test_model_adapter_implements_disabled_flow():
    model_request = ModelRequest(model_id="demo", prompt="Проверь условия задачи")
    assert DisabledModelRunner().run(model_request) == ModelResponse(status="disabled")
