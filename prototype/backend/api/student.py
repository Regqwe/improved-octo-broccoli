from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from fastapi.responses import FileResponse
from ..settings import materials_root

from libs.assessment import NumericAnswerChecker

from ..application.assessment import AssessmentService
from ..domain.assessment import ProgressFact
from ..infrastructure.persistence.assessment_store import SqlAssessmentStore, run_view
from ..infrastructure.persistence.catalog_queries import student_home
from ..infrastructure.persistence.models import TestRun, TestVersion, Variant
from .dependencies import Db, Student

router = APIRouter(prefix="/student", tags=["Ученик"])


class AnswerUpdate(BaseModel):
    revision: int = Field(ge=0)
    answers: dict[str, Any] = Field(default_factory=dict, max_length=100)
    diagram: dict[str, Any] | None = None


class InputRejection(BaseModel):
    event_id: UUID
    field_key: str = Field(max_length=40)


def assessment_service(db: Db) -> AssessmentService:
    return AssessmentService(SqlAssessmentStore(db), NumericAnswerChecker())


Assessment = Annotated[AssessmentService, Depends(assessment_service)]


def progress_events(events: list[ProgressFact]) -> list[dict[str, str | None]]:
    return [{"kind": event.kind, "step_key": event.step_key, "field_key": event.field_key} for event in events]


@router.get("/home")
def student_dashboard(db: Db, user: Student):
    return student_home(db, user)


@router.post("/assignments/{assignment_id}/start")
def student_start(assignment_id: UUID, db: Db, user: Student, assessment: Assessment):
    run_id = assessment.open_work(assignment_id, user.id)
    view = run_view(db, db.get(TestRun, run_id), include_methods=False)
    db.commit()
    return view


@router.get("/runs/{run_id}")
def student_run(run_id: UUID, db: Db, user: Student):
    run = db.get(TestRun, run_id)
    if run is None or run.student_id != user.id:
        raise HTTPException(404, "Прохождение не найдено.")
    return run_view(db, run, include_methods=False)


@router.get("/runs/{run_id}/report.pdf")
def student_report(run_id: UUID, db: Db, user: Student):
    run = db.get(TestRun, run_id)
    if run is None or run.student_id != user.id:
        raise HTTPException(404, "Прохождение не найдено.")
    version = db.get(TestVersion, run.test_version_id)
    variant = db.get(Variant, run.variant_id)
    report = materials_root() / "reports" / f"{version.id}-{variant.number}.pdf"
    if not version.schema.get("individual") or not report.is_file():
        raise HTTPException(404, "Отчёт не найден.")
    return FileResponse(report, media_type="application/pdf", headers={"Cache-Control": "private, no-store"})


@router.patch("/runs/{run_id}/draft")
def student_draft(run_id: UUID, body: AnswerUpdate, db: Db, user: Student, assessment: Assessment):
    draft, events = assessment.save_draft(
        run_id,
        user.id,
        body.revision,
        body.answers,
        diagram=body.diagram,
        diagram_provided="diagram" in body.model_fields_set,
    )
    db.commit()
    return {"revision": draft.revision, "answers": draft.answers, "diagram": draft.diagram, "events": progress_events(events)}


@router.post("/runs/{run_id}/submit")
def student_submit(run_id: UUID, body: AnswerUpdate, db: Db, user: Student, assessment: Assessment):
    submission, events = assessment.submit(
        run_id,
        user.id,
        body.revision,
        body.answers,
        diagram=body.diagram,
        diagram_provided="diagram" in body.model_fields_set,
    )
    db.commit()
    return {"attempt_id": submission.id, "submitted_at": submission.submitted_at,
            "answers": submission.answers, "diagram": submission.diagram, "events": progress_events(events)}


@router.post("/runs/{run_id}/rejections")
def student_rejection(run_id: UUID, body: InputRejection, db: Db, user: Student, assessment: Assessment):
    events = assessment.reject_input(run_id, user.id, body.field_key, body.event_id)
    db.commit()
    return {"events": progress_events(events)}
