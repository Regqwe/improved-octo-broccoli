from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Path
from pydantic import Field
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from ..content.lessons import LessonContent
from ..infrastructure.persistence.course_queries import load_active_topics, load_documents
from ..infrastructure.persistence.models import Lesson
from .dependencies import CurrentUser, Db, Teacher, require_membership

router = APIRouter(prefix="/lessons/{group_id}", tags=["Учебный план"])
CONFLICT = "Учебный план изменился. Обновите страницу перед редактированием."


class LessonEdit(LessonContent):
    revision: int = Field(ge=0, lt=2_147_483_647, strict=True)


@router.get("")
def plan(group_id: UUID, db: Db, user: CurrentUser):
    require_membership(db, group_id, user.id)
    lessons = db.scalars(select(Lesson).filter_by(group_id=group_id).order_by(Lesson.number))
    blocks = [{"slug": topic.slug, "title": topic.title, "level": topic.study["level"]}
              for _active, topic in load_active_topics(db)]
    return {"lessons": [{"number": row.number, "revision": row.revision, **row.content} for row in lessons],
            "blocks": blocks}


@router.put("/{number}")
def save(group_id: UUID, number: Annotated[int, Path(ge=1, le=2_147_483_647)],
         body: LessonEdit, db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    docs = {doc.key: doc.kind for doc in load_documents(db)}
    active_slugs = {topic.slug for _active, topic in load_active_topics(db)}
    if body.lecture and docs.get(body.lecture) != "lecture":
        raise HTTPException(422, "Выберите лекцию из библиотеки.")
    if body.practice and docs.get(body.practice) not in {"lab", "practice"}:
        raise HTTPException(422, "Выберите практику или лабораторную работу.")
    if not set(body.blocks) <= active_slugs:
        raise HTTPException(422, "Блоки должны быть опубликованы и не должны повторяться.")
    content = body.model_dump(mode="json", exclude={"revision"})
    revision = body.revision + 1
    if body.revision:
        changed = db.execute(update(Lesson).filter_by(group_id=group_id, number=number, revision=body.revision)
                             .values(content=content, revision=revision))
        if not changed.rowcount:
            raise HTTPException(409, CONFLICT)
    else:
        last = db.scalar(select(func.max(Lesson.number)).where(Lesson.group_id == group_id)) or 0
        if number != last + 1:
            raise HTTPException(409, CONFLICT)
        db.add(Lesson(group_id=group_id, number=number, revision=revision, content=content))
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        if db.get(Lesson, (group_id, number)) is None:
            raise
        raise HTTPException(409, CONFLICT) from error
    return {"number": number, "revision": revision, **content}


@router.delete("/{number}", status_code=204)
def remove(group_id: UUID, number: Annotated[int, Path(ge=1, le=2_147_483_647)],
           db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    lesson = db.get(Lesson, (group_id, number))
    if lesson is None:
        raise HTTPException(404, "Занятие не найдено.")
    db.delete(lesson)
    db.commit()
