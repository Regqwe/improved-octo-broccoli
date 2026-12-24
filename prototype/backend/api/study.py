from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from libs.assessment.self_check import Question

from ..infrastructure.persistence.course_queries import load_active_topic
from ..infrastructure.persistence.models import StudyAttempt, Topic, Visit
from ..infrastructure.persistence.study_queries import attempts_for, study_overview
from .dependencies import CurrentUser, Db, Student, require_membership

router = APIRouter(prefix="/study/{group_id}", tags=["Самопроверка"])
CONFLICT = "Эта попытка уже изменилась. Обновите задание."


class Answer(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    revision: int = Field(ge=1)
    number: int = Field(ge=1, le=2_147_483_647)
    answer: str = Field(min_length=1, max_length=200)
    hinted: bool


def get_topic(db: Db, slug: str) -> Topic:
    topic = load_active_topic(db, slug)
    if topic is None:
        raise HTTPException(404, "Блок не найден.")
    return topic


def used_hint(db: Db, group_id: UUID, student_id: UUID, topic_id: UUID, number: int):
    return db.scalar(select(Visit.id).where(
        Visit.group_id == group_id, Visit.student_id == student_id, Visit.topic_id == topic_id,
        Visit.number == number, Visit.hints > 0).limit(1)) is not None


@router.get("")
def overview(group_id: UUID, db: Db, user: CurrentUser):
    require_membership(db, group_id, user.id)
    return study_overview(db, group_id, user.id if user.role == "student" else None)


@router.get("/{slug}")
def exercise(group_id: UUID, slug: str, db: Db, user: CurrentUser):
    require_membership(db, group_id, user.id)
    topic = get_topic(db, slug)
    data = topic.study
    if user.role == "teacher":
        return {"revision": topic.revision, "hint": data["hint"], "preview": data["questions"]}
    recent = db.scalars(attempts_for(group_id, topic.id, user.id).order_by(StudyAttempt.number.desc()).limit(5)).all()
    number = recent[0].number + 1 if recent else 1
    index = (number - 1) % len(data["questions"])
    question = Question(**data["questions"][index])
    return {"revision": topic.revision, "number": number, "variant": index + 1,
            "hinted": used_hint(db, group_id, user.id, topic.id, number),
            "hint": data["hint"], "question": question.public(),
            "history": [{"number": a.number, "correct": a.correct, "hinted": a.hinted,
                         "answer": a.answer, "recorded_at": a.recorded_at} for a in recent]}


@router.post("/{slug}")
def check(group_id: UUID, slug: str, body: Answer, db: Db, user: Student):
    require_membership(db, group_id, user.id, lock=True)
    topic = get_topic(db, slug)
    if body.revision != topic.revision:
        raise HTTPException(409, "Материал обновлён. Откройте новую редакцию.")
    questions = topic.study["questions"]
    question = Question(**questions[(body.number - 1) % len(questions)])
    try:
        value, correct = question.grade(body.answer)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error

    attempts = attempts_for(group_id, topic.id, user.id)
    previous = db.scalar(attempts.order_by(StudyAttempt.number.desc()).limit(1))
    last = previous.number if previous else 0
    if body.number > last + 1:
        raise HTTPException(409, CONFLICT)
    hinted = body.hinted or used_hint(db, group_id, user.id, topic.id, body.number)
    if body.number == last + 1:
        db.add(StudyAttempt(group_id=group_id, student_id=user.id, topic_id=topic.id, number=body.number,
                            answer=value, correct=correct, hinted=hinted, recorded_at=datetime.now(UTC)))
        try:
            db.commit()
        except IntegrityError:
            # SQLite has no row locks. Its unique constraint still arbitrates concurrent writes.
            db.rollback()
            if db.scalar(attempts.where(StudyAttempt.number == body.number)) is None:
                raise
    stored = db.scalar(attempts.where(StudyAttempt.number == body.number))
    # Delayed telemetry from a second tab cannot invalidate an already accepted replay.
    if stored.answer != value or stored.hinted not in (body.hinted, hinted):
        raise HTTPException(409, CONFLICT)
    return {"number": stored.number, "correct": stored.correct, "answer": question.answer,
            "solution": question.solution, "hinted": stored.hinted}
