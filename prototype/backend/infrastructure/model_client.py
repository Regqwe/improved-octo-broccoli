from libs.reverse_benchmark import ModelRequest, ModelResponse


class DisabledModelRunner:
    def run(self, request: ModelRequest) -> ModelResponse:
        return ModelResponse(status="disabled")
