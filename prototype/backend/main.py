from contextlib import asynccontextmanager
import os
from urllib.parse import urlsplit

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse

from libs.assessment import InvalidAnswers
from libs.reverse_benchmark import ModelRunner

from .api import activity, analytics, lessons, manage, run_files, sessions, student, study, system, teacher
from .application.assessment import WorkNotFound
from .domain.assessment import DraftConflict
from .infrastructure.model_client import DisabledModelRunner
from .infrastructure.persistence.database import create_database
from .settings import enabled


@asynccontextmanager
async def lifespan(app: FastAPI):
    counter = os.getenv("TOE_METRIKA_COUNTER_ID", "").strip()
    if counter and (not counter.isascii() or not counter.isdecimal() or not 1 <= len(counter) <= 15 or int(counter) < 1):
        raise ValueError("TOE_METRIKA_COUNTER_ID должен содержать положительный числовой номер счётчика.")
    engine, session_factory = create_database()
    app.state.sessions = session_factory
    model_runner: ModelRunner = DisabledModelRunner()
    app.state.model_runner = model_runner
    app.state.demo = enabled("TOE_DEMO")
    app.state.secure_cookie = enabled("TOE_COOKIE_SECURE")
    app.state.metrika_counter = int(counter) if counter else None
    try:
        yield
    finally:
        engine.dispose()


async def origin_and_cache(request: Request, call_next):
    origin = request.headers.get("origin")
    if request.method in {"POST", "PUT", "PATCH", "DELETE"} and origin:
        try:
            origin_host = urlsplit(origin).netloc.lower()
        except ValueError:
            origin_host = ""
        if not origin_host or origin_host != request.headers.get("host", "").lower():
            return JSONResponse({"detail": "Запрос должен исходить со страницы практикума."}, status_code=403)
    response = await call_next(request)
    response.headers["Cache-Control"] = "private, no-store"
    return response


async def invalid_answers(_request: Request, error: InvalidAnswers):
    return JSONResponse({"detail": {"message": str(error), "fields": error.fields}}, status_code=422)


async def draft_conflict(_request: Request, error: DraftConflict):
    return JSONResponse({"detail": str(error)}, status_code=409)


async def not_found(_request: Request, error: WorkNotFound):
    return JSONResponse({"detail": str(error)}, status_code=404)


def create_app() -> FastAPI:
    app = FastAPI(title="Учебный кабинет", lifespan=lifespan, docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")
    app.middleware("http")(origin_and_cache)
    app.add_exception_handler(InvalidAnswers, invalid_answers)
    app.add_exception_handler(DraftConflict, draft_conflict)
    app.add_exception_handler(WorkNotFound, not_found)
    api = APIRouter(prefix="/api")
    for module in (system, sessions, student, teacher, study, lessons, activity, analytics, manage, run_files):
        api.include_router(module.router)
    app.include_router(api)
    return app


app = create_app()
