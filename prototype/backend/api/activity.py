"""Best-effort browser measurements. A visit cannot create or grade a submission."""
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from libs.assessment import AnswerSheet
from ..infrastructure.persistence.models import Attempt, StudyAttempt, TestRun, TestVersion, Visit
from ..infrastructure.persistence.study_queries import attempts_for
from .dependencies import Db, Student, require_membership
from .study import get_topic

router = APIRouter(prefix="/analytics/{group_id}", tags=["Наблюдение прохождения"])
Milliseconds = Annotated[int, Field(ge=0, le=604_800_000)]
Count = Annotated[int, Field(ge=0, le=1_000_000)]
COUNTERS = ("active_ms", "hidden_ms", "elapsed_ms", "switches", "edits", "hints", "materials",
            "rejections", "submit_clicks")
CONFLICT = "Наблюдение относится к другой попытке."


class Snapshot(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    run_id: UUID | None = Field(default=None, strict=False)
    slug: str | None = Field(default=None, max_length=80)
    revision: int = Field(ge=1, le=2_147_483_647)
    number: int = Field(ge=1, le=2_147_483_647)
    seq: int = Field(ge=1, le=2_147_483_647)
    state: Literal["open", "left", "submitted"]
    elapsed_ms: Milliseconds
    active_ms: Milliseconds
    hidden_ms: Milliseconds
    first_input_ms: Milliseconds | None
    submit_ms: Milliseconds | None
    switches: Count
    edits: Count
    hints: Count
    materials: Count
    rejections: Count
    submit_clicks: Count
    step_ms: dict[Annotated[str, Field(max_length=40)], Milliseconds] = Field(max_length=100)

    @model_validator(mode="after")
    def consistent(self):
        if (self.run_id is None) == (self.slug is None) or (self.run_id and (self.number != 1 or self.hints)):
            raise ValueError("Укажите один блок или одно прохождение расчёта.")
        if self.slug and (self.step_ms or self.hints > 1):
            raise ValueError("В блоке одна подсказка и нет шагов расчёта.")
        if self.active_ms + self.hidden_ms > self.elapsed_ms or sum(self.step_ms.values()) > self.active_ms:
            raise ValueError("Интервалы превышают время наблюдения.")
        if (self.first_input_ms is not None) != bool(self.edits) or (self.first_input_ms or 0) > self.elapsed_ms:
            raise ValueError("Некорректная отметка первого ввода.")
        if (self.state == "submitted") != (self.submit_ms is not None) or (self.submit_ms is not None and (
                self.submit_ms > self.elapsed_ms or self.submit_ms < (self.first_input_ms or 0) or not self.submit_clicks)):
            raise ValueError("Некорректная отметка отправки.")
        return self


def target(db: Db, group_id: UUID, student_id: UUID, body: Snapshot):
    if body.run_id:
        row = db.execute(select(TestVersion, Attempt.submitted_at, TestRun.started_at, TestRun.revision).select_from(TestRun)
                         .join(TestVersion, TestVersion.id == TestRun.test_version_id)
                         .outerjoin(Attempt, Attempt.run_id == TestRun.id)
                         .where(TestRun.id == body.run_id, TestRun.student_id == student_id,
                                TestRun.group_id == group_id)).first()
        if not row:
            raise HTTPException(404, "Прохождение не найдено.")
        version, completed, issued, draft_revision = row
        if version.revision != body.revision:
            raise HTTPException(409, CONFLICT)
        if body.step_ms.keys() - {s.key for s in AnswerSheet.from_schema(version.schema).steps}:
            raise HTTPException(422, "Неизвестный шаг.")
        return None, completed, (issued, draft_revision)
    topic = get_topic(db, body.slug)
    attempts = attempts_for(group_id, topic.id, student_id)
    last = db.scalar(attempts.with_only_columns(func.max(StudyAttempt.number))) or 0
    if topic.revision != body.revision or body.number > last + 1:
        raise HTTPException(409, CONFLICT)
    completed = db.scalar(attempts.where(StudyAttempt.number == body.number)
                          .with_only_columns(StudyAttempt.recorded_at)) if body.number <= last else None
    return topic.id, completed, None


@router.put("/visits/{visit_id}", status_code=204)
def observe(group_id: UUID, visit_id: UUID, body: Snapshot, db: Db, user: Student):
    require_membership(db, group_id, user.id, lock=True)
    topic_id, completed, run = target(db, group_id, user.id, body)
    scope = dict(group_id=group_id, student_id=user.id, run_id=body.run_id, topic_id=topic_id, number=body.number)
    data = body.model_dump(exclude={"slug", "revision", "run_id", "number"})
    # A retried or reordered snapshot replaces no observations. PostgreSQL serializes
    # per membership. SQLite relies on the primary key and a conditional UPDATE.
    for _ in range(3):
        now = datetime.now(UTC)
        old = db.get(Visit, visit_id, populate_existing=True)
        if old:
            if any(getattr(old, k) != v for k, v in scope.items()):
                raise HTTPException(409, CONFLICT)
            if old.seq >= body.seq or old.state != "open":
                return
            if (any(data[k] < getattr(old, k) for k in COUNTERS)
                    or (old.first_input_ms is not None and old.first_input_ms != body.first_input_ms)
                    or any(body.step_ms.get(k, 0) < ms for k, ms in old.step_ms.items())
                    or (body.active_ms - old.active_ms) + (body.hidden_ms - old.hidden_ms) > body.elapsed_ms - old.elapsed_ms
                    or sum(body.step_ms.values()) - sum(old.step_ms.values()) > body.active_ms - old.active_ms):
                raise HTTPException(422, "Накопительные показатели противоречат предыдущему срезу.")
        if completed and (now - completed > timedelta(minutes=2) or body.state == "open"):
            # An in-flight heartbeat can arrive just after submission.
            if old and body.state == "open":
                return
            raise HTTPException(409, CONFLICT)
        if not completed and body.state == "submitted":
            raise HTTPException(409, CONFLICT)
        age_ms = (now - old.opened_at).total_seconds() * 1000 if old else 0
        if body.elapsed_ms > age_ms + 60_000:
            raise HTTPException(422, "Время вне окна наблюдения.")
        if old:
            changed = db.execute(update(Visit).where(Visit.id == visit_id, Visit.seq == old.seq, Visit.state == "open")
                                 .values(**data, updated_at=now).execution_options(synchronize_session=False))
            if not changed.rowcount:
                db.rollback()
                continue
        else:
            observed = body.seq == 1 and body.elapsed_ms < 1500 and body.state == "open" and not completed
            if run and observed:
                issued, draft_revision = run
                if draft_revision or now - issued > timedelta(minutes=1):
                    # The first measurement after an unobserved start cannot cover an old draft.
                    observed = db.scalar(select(Visit.id).where(Visit.run_id == body.run_id).limit(1)) is not None
            db.add(Visit(id=visit_id, **scope, **data, opened_at=now, updated_at=now, start_observed=observed))
        try:
            db.commit()
            return
        except IntegrityError:
            db.rollback()
            if db.get(Visit, visit_id) is None:
                raise
    raise HTTPException(409, "Одновременное обновление сессии.")
