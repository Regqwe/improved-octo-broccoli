from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from libs.assessment import AnswerSheet, Answers
from libs.assessment.star_diagnostics import diagnose

from ...application.assessment import AssignmentScope, StudentRun, Submission
from ...domain.assessment import Draft, ProgressFact
from .models import Assignment, Attempt, GroupMembership, ProgressEvent, RunDiagnostic, TestRun, TestVersion, Variant


class SqlAssessmentStore:
    def __init__(self, db: Session):
        self.db = db

    def lock_assignment(self, assignment_id: UUID, student_id: UUID) -> AssignmentScope | None:
        query = select(Assignment).join(GroupMembership, GroupMembership.group_id == Assignment.group_id).where(
            Assignment.id == assignment_id, GroupMembership.user_id == student_id
        ).with_for_update(of=Assignment)
        row = self.db.scalar(query)
        return AssignmentScope(row.id, row.group_id, row.test_version_id) if row else None

    def existing_run(self, assignment_id: UUID, student_id: UUID) -> UUID | None:
        return self.db.scalar(select(TestRun.id).where(TestRun.assignment_id == assignment_id, TestRun.student_id == student_id))

    def reserve_variant(self, assignment: AssignmentScope, student_id: UUID) -> UUID | None:
        used = select(TestRun.variant_id).where(TestRun.assignment_id == assignment.id)
        variant = self.db.scalar(select(Variant.id).where(
            Variant.test_version_id == assignment.test_version_id, Variant.id.not_in(used)
        ).order_by(func.random()).limit(1))
        if variant is None:
            return None
        row = TestRun(assignment_id=assignment.id, group_id=assignment.group_id,
                      test_version_id=assignment.test_version_id, student_id=student_id, variant_id=variant,
                      started_at=datetime.now(UTC))
        self.db.add(row)
        self.db.flush()
        return row.id

    def lock_run(self, run_id: UUID, student_id: UUID) -> StudentRun | None:
        query = select(TestRun).where(TestRun.id == run_id, TestRun.student_id == student_id).with_for_update()
        row = self.db.scalar(query)
        return StudentRun(row.id, row.test_version_id, Draft(row.revision, row.draft, row.diagram)) if row else None

    def sheet(self, test_version_id: UUID) -> AnswerSheet:
        return AnswerSheet.from_schema(self.db.get(TestVersion, test_version_id).schema)

    def submission(self, run_id: UUID) -> Submission | None:
        row = attempt_for(self.db, run_id)
        return Submission(row.id, row.submitted_at, row.answers, row.diagram) if row else None

    def completed_steps(self, run_id: UUID) -> set[str]:
        query = select(ProgressEvent.step_key).where(ProgressEvent.run_id == run_id, ProgressEvent.kind == "step_completed")
        return {step for step in self.db.scalars(query) if step is not None}

    def replace_draft(self, run_id: UUID, draft: Draft) -> None:
        row = self.db.get(TestRun, run_id)
        row.revision = draft.revision
        row.draft = draft.answers
        row.diagram = draft.diagram

    def save_submission(self, run_id: UUID, answers: Answers, diagram: dict[str, Any] | None = None) -> Submission:
        row = Attempt(run_id=run_id, answers=answers, diagram=diagram, submitted_at=datetime.now(UTC))
        self.db.add(row)
        self.db.flush()
        run = self.db.get(TestRun, run_id)
        result = diagnose(self.db.get(TestVersion, run.test_version_id).schema,
                          self.db.get(Variant, run.variant_id).parameters, answers)
        if result is not None:
            self.db.add(RunDiagnostic(run_id=run_id, **result))
        return Submission(row.id, row.submitted_at, row.answers, row.diagram)

    def has_event(self, run_id: UUID, key: str) -> bool:
        query = select(ProgressEvent.id).where(ProgressEvent.run_id == run_id, ProgressEvent.event_key == key)
        return self.db.scalar(query) is not None

    def record(self, run_id: UUID, revision: int, events: list[ProgressFact]) -> None:
        self.db.add_all(ProgressEvent(run_id=run_id, event_key=event.key, kind=event.kind, step_key=event.step_key,
                                     field_key=event.field_key, revision=revision) for event in events)


def attempt_for(db: Session, run_id: UUID) -> Attempt | None:
    return db.scalar(select(Attempt).where(Attempt.run_id == run_id))


def run_view(db: Session, run: TestRun, *, include_methods: bool) -> dict:
    test = db.get(TestVersion, run.test_version_id)
    variant = db.get(Variant, run.variant_id)
    attempt = attempt_for(db, run.id)
    schema = test.schema
    if not include_methods:
        schema = {"topology": schema.get("topology"), "intro": schema["intro"], "steps": [
            {key: step[key] for key in ("number", "key", "title", "rows")}
            for step in schema["steps"] if step["rows"]
        ]}
    return {"id": run.id, "assignment_id": run.assignment_id, "title": test.title, "schema": schema,
            "version": test.revision, "variant": {"number": variant.number, "parameters": variant.parameters},
            "answers": attempt.answers if attempt else run.draft,
            "diagram": attempt.diagram if attempt else run.diagram,
            "revision": run.revision,
            "submitted_at": attempt.submitted_at if attempt else None}
