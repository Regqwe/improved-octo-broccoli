"""Teacher authoring API for course structure, blocks, materials, groups, students, and grades."""
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from graphlib import CycleError, TopologicalSorter
from hashlib import sha256
import json
import re
import secrets
import string
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from libs.assessment.checking import normalize_number
from libs.assessment.practice_diagnostics import FIELD_FORMULAS, compute_reference, validate_parameters
from libs.assessment.self_check import Question

from ..infrastructure.identity import password_hash
from ..infrastructure.persistence.course_queries import (
    load_active_topic, load_active_topics, load_documents, load_levels, toe_subject,
)
from ..infrastructure.persistence.models import (
    ActiveTopic, Assignment, Attempt, CourseDocument, CourseLevel, GroupMembership, Lecture, LectureBlock,
    Lesson, LoginSession, Material, Practice, PracticeMaterial, ProgressEvent, RunDiagnostic, StudentReview,
    StudyAttempt, TeachingGroup, TestRun, TestVersion, Topic, User, Variant, Visit,
)
from ..settings import DEMO_PASSWORD, enabled, materials_root
from .dependencies import Db, Teacher, require_membership

router = APIRouter(prefix="/manage", tags=["Управление курсом"])
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,79}$")
KEY_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,39}$")
LEVEL_RE = re.compile(r"^[^\s/]{1,20}$")
MAX_PDF_BYTES = 25 * 1024 * 1024


class LevelPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(min_length=1, max_length=20)
    title: str = Field(min_length=1, max_length=200)
    short: str = Field(min_length=1, max_length=80)
    requires: list[str] = Field(default_factory=list, max_length=50)
    note: str = Field(default="", max_length=2000)
    position: int | None = Field(default=None, ge=1, le=10_000)

    @field_validator("id")
    @classmethod
    def check_id(cls, value: str) -> str:
        if not LEVEL_RE.match(value):
            raise ValueError("Код раздела не должен содержать пробелы или '/'.")
        return value


class LevelUpdatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=200)
    short: str = Field(min_length=1, max_length=80)
    requires: list[str] = Field(default_factory=list, max_length=50)
    note: str = Field(default="", max_length=2000)
    position: int | None = Field(default=None, ge=1, le=10_000)


class QuestionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    prompt: str = Field(min_length=1, max_length=2000)
    answer: str = Field(min_length=1, max_length=200)
    solution: str = Field(min_length=1, max_length=2000)
    unit: str = Field(default="", max_length=40)
    choices: list[str] = Field(default_factory=list, max_length=10)
    tolerance: str = Field(default="0", max_length=40)


class ChunkCreatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    slug: str = Field(min_length=1, max_length=80)
    level: str = Field(min_length=1, max_length=20)
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(min_length=1, max_length=4000)
    formula: str = Field(default="", max_length=2000)
    pages: dict[Annotated[str, Field(max_length=40)], Annotated[int, Field(ge=1, le=10_000)]] = Field(default_factory=dict, max_length=30)
    hint: str = Field(min_length=1, max_length=2000)
    questions: list[QuestionPayload] = Field(min_length=1, max_length=20)
    position: int | None = Field(default=None, ge=1, le=10_000)

    @field_validator("slug")
    @classmethod
    def check_slug(cls, value: str) -> str:
        if not SLUG_RE.match(value):
            raise ValueError("Код блока должен состоять из латинских строчных букв, цифр, '-' или '_'.")
        return value


class ChunkUpdatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    level: str = Field(min_length=1, max_length=20)
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(min_length=1, max_length=4000)
    formula: str = Field(default="", max_length=2000)
    pages: dict[Annotated[str, Field(max_length=40)], Annotated[int, Field(ge=1, le=10_000)]] = Field(default_factory=dict, max_length=30)
    hint: str = Field(min_length=1, max_length=2000)
    questions: list[QuestionPayload] = Field(min_length=1, max_length=20)
    position: int | None = Field(default=None, ge=1, le=10_000)
    force_new_revision: bool = False


class SectionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(default="", max_length=4000)
    source: str = Field(default="", max_length=200)


class MaterialCreatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    key: str = Field(min_length=1, max_length=40)
    code: str = Field(min_length=1, max_length=40)
    kind: Literal["lecture", "practice", "lab"]
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(default="", max_length=4000)
    pages: int = Field(default=1, ge=1, le=10_000)
    teacher_only: bool = False
    origin_url: str = Field(default="", max_length=1000)
    position: int | None = Field(default=None, ge=1, le=10_000)
    sections: list[SectionPayload] = Field(default_factory=list, max_length=100)

    @field_validator("key")
    @classmethod
    def check_key(cls, value: str) -> str:
        if not KEY_RE.match(value):
            raise ValueError("Ключ материала должен содержать только a-z, 0-9, '-' или '_'.")
        return value


class MaterialUpdatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    code: str = Field(min_length=1, max_length=40)
    kind: Literal["lecture", "practice", "lab"]
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(default="", max_length=4000)
    pages: int = Field(ge=1, le=10_000)
    teacher_only: bool = False
    origin_url: str = Field(default="", max_length=1000)
    position: int | None = Field(default=None, ge=1, le=10_000)
    sections: list[SectionPayload] = Field(default_factory=list, max_length=100)


class GroupPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    code: str = Field(min_length=1, max_length=40)
    assign_default: bool = True


class GroupRenamePayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    code: str = Field(min_length=1, max_length=40)


class StudentCreatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    login: str = Field(min_length=1, max_length=80)
    display_name: str = Field(min_length=1, max_length=200)
    roster_number: int | None = Field(default=None, ge=1, le=10_000)
    password: str | None = Field(default=None, max_length=200)


class StudentUpdatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    login: str = Field(min_length=1, max_length=80)
    display_name: str = Field(min_length=1, max_length=200)
    roster_number: int | None = Field(default=None, ge=1, le=10_000)
    password: str | None = Field(default=None, max_length=200)


class BulkStudentsPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    lines: list[str] = Field(default_factory=list, max_length=200)
    count: int | None = Field(default=None, ge=1, le=100)
    prefix: str = Field(default="Студент", max_length=60)
    password: str | None = Field(default=None, max_length=200)


class StudentVariantAssignPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    variant_id: UUID | None = None
    parameters: dict[str, Any] | None = None


class TestStepEditPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    key: str = Field(min_length=1, max_length=40)
    title: str = Field(min_length=1, max_length=200)
    method: list[str] = Field(default_factory=list, max_length=20)


class TestVersionUpdatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=200)
    intro: str = Field(min_length=1, max_length=4000)
    steps: list[TestStepEditPayload] = Field(min_length=1, max_length=50)


class ReviewPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    kind: Literal["overall", "study", "practice"]
    target_key: str = Field(min_length=1, max_length=100)
    grade: str | None = Field(default=None, max_length=40)
    comment: str = Field(default="", max_length=4000)


class StudyAttemptPatchPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    correct: bool
    hinted: bool
    answer: str | None = Field(default=None, max_length=200)


class PreviewGradePayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    question: QuestionPayload
    answer: str = Field(min_length=1, max_length=200)


class VariantCreatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    number: int | None = Field(default=None, ge=1, le=10_000)
    parameters: dict[str, Any]


class VariantUpdatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    parameters: dict[str, Any]


class AssignmentCreatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    test_version_id: UUID


class StudentTransferPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    target_group_id: UUID
    move: bool = False


def _validate_dag(levels: dict[str, list[str]]) -> None:
    for level_id, deps in levels.items():
        if level_id in deps:
            raise HTTPException(422, f"Раздел «{level_id}» не может зависеть от самого себя.")
        missing = [dep for dep in deps if dep not in levels]
        if missing:
            raise HTTPException(422, f"Неизвестный раздел-пререквизит: {', '.join(missing)}.")
    try:
        list(TopologicalSorter(levels).static_order())
    except CycleError as error:
        raise HTTPException(422, "Зависимости разделов не должны образовывать цикл.") from error


def _validate_questions(raw_questions: list[QuestionPayload]) -> list[dict]:
    normalized = []
    for index, item in enumerate(raw_questions, 1):
        if item.choices:
            cleaned = [c.strip() for c in item.choices if c.strip()]
            if len(cleaned) < 2 or len(cleaned) != len(set(cleaned)):
                raise HTTPException(422, f"Вопрос {index}: укажите минимум два уникальных варианта ответа.")
            if item.answer not in cleaned:
                raise HTTPException(422, f"Вопрос {index}: правильный ответ должен совпадать с одним из вариантов.")
            q = Question(prompt=item.prompt, answer=item.answer, solution=item.solution,
                         unit="", choices=tuple(cleaned), tolerance="0")
            normalized.append({
                "prompt": q.prompt, "unit": "", "choices": list(q.choices),
                "tolerance": "0", "answer": q.answer, "solution": q.solution,
            })
        else:
            try:
                ans = normalize_number(item.answer)
                tol = normalize_number(item.tolerance or "0")
                if Decimal(tol) < 0:
                    raise ValueError("Отрицательный допуск.")
            except (ValueError, InvalidOperation) as error:
                raise HTTPException(422, f"Вопрос {index}: проверьте числовой ответ и допуск ({error}).") from error
            q = Question(prompt=item.prompt, answer=ans, solution=item.solution,
                         unit=item.unit, choices=(), tolerance=tol)
            if not q.grade(q.answer)[1]:
                raise HTTPException(422, f"Вопрос {index}: эталон не проходит самопроверку.")
            normalized.append({
                "prompt": q.prompt, "unit": q.unit, "choices": [],
                "tolerance": q.tolerance, "answer": q.answer, "solution": q.solution,
            })
    return normalized


def _validate_chunk_refs(db: Db, level_id: str, pages: dict[str, int]) -> None:
    subject = toe_subject(db)
    if db.get(CourseLevel, (subject.id, level_id)) is None:
        raise HTTPException(422, f"Раздел «{level_id}» не найден.")
    docs = {doc.key: doc for doc in load_documents(db)}
    for key, page in pages.items():
        doc = docs.get(key)
        if doc is None:
            raise HTTPException(422, f"Материал «{key}» не найден в библиотеке.")
        if page > doc.pages:
            raise HTTPException(422, f"В материале «{doc.code}» всего {doc.pages} стр. (указана с. {page}).")


def _chunk_has_activity(db: Db, topic_id: UUID) -> bool:
    return (
        db.scalar(select(StudyAttempt.id).where(StudyAttempt.topic_id == topic_id).limit(1)) is not None
        or db.scalar(select(Visit.id).where(Visit.topic_id == topic_id).limit(1)) is not None
    )


def _chunk_detail(db: Db, topic: Topic, position: int) -> dict:
    study = topic.study or {}
    return {
        "slug": topic.slug,
        "revision": topic.revision,
        "position": position,
        "level": study.get("level", ""),
        "title": topic.title,
        "summary": topic.summary,
        "formula": study.get("formula", ""),
        "pages": study.get("pages", {}),
        "hint": study.get("hint", ""),
        "questions": study.get("questions", []),
        "has_attempts": _chunk_has_activity(db, topic.id),
    }


def _find_doc_records(db: Db, subject_id: UUID, doc: CourseDocument):
    material = db.scalar(
        select(Material)
        .where(Material.subject_id == subject_id, Material.slug == doc.slug)
        .order_by(Material.revision.desc())
    )
    lecture = None
    practice = None
    if doc.kind == "lecture" and material is not None:
        lecture = db.scalar(
            select(Lecture).where(Lecture.material_id == material.id).order_by(Lecture.revision.desc())
        )
    else:
        practice = db.scalar(
            select(Practice).where(Practice.subject_id == subject_id, Practice.slug == doc.slug).order_by(Practice.revision.desc())
        )
    return material, lecture, practice


def _material_detail(db: Db, subject_id: UUID, doc: CourseDocument) -> dict:
    material, lecture, practice = _find_doc_records(db, subject_id, doc)
    if doc.kind == "lecture" and lecture is not None:
        blocks = db.scalars(select(LectureBlock).where(LectureBlock.lecture_id == lecture.id).order_by(LectureBlock.position)).all()
        sections = [{"title": b.title, "body": b.body, "source": b.source_locator} for b in blocks]
        title = lecture.title
        summary = lecture.summary
    elif practice is not None:
        sections = list((practice.content or {}).get("sections", []))
        title = practice.title
        summary = practice.summary
    else:
        sections = []
        title = material.title if material else doc.code
        summary = ""
    return {
        "key": doc.key,
        "code": doc.code,
        "kind": doc.kind,
        "slug": doc.slug,
        "title": title,
        "summary": summary,
        "pages": doc.pages,
        "position": doc.position,
        "teacher_only": material.teacher_only if material else False,
        "origin_url": material.origin_url if material else "",
        "has_pdf": bool(material and material.storage_key),
        "href": f"/api/materials/{material.id}" if material and material.storage_key else None,
        "sections": sections,
    }


def _default_topic_id(db: Db, subject_id: UUID) -> UUID:
    active = db.execute(
        select(Topic.id)
        .join(ActiveTopic, (Topic.subject_id == ActiveTopic.subject_id) &
                           (Topic.slug == ActiveTopic.slug) &
                           (Topic.revision == ActiveTopic.revision))
        .where(ActiveTopic.subject_id == subject_id)
        .order_by(ActiveTopic.position)
        .limit(1)
    ).scalar_one_or_none()
    if active is not None:
        return active
    fallback = db.scalar(select(Topic.id).where(Topic.subject_id == subject_id).limit(1))
    if fallback is None:
        raise HTTPException(422, "Сначала создайте хотя бы один учебный блок.")
    return fallback


# --- Levels ---

@router.get("/levels")
def list_levels(db: Db, user: Teacher):
    return load_levels(db)


@router.post("/levels", status_code=201)
def create_level(body: LevelPayload, db: Db, user: Teacher):
    subject = toe_subject(db)
    if db.get(CourseLevel, (subject.id, body.id)) is not None:
        raise HTTPException(409, f"Раздел «{body.id}» уже существует.")
    existing = {row["id"]: list(row["requires"]) for row in load_levels(db)}
    requires = list(dict.fromkeys(body.requires))
    existing[body.id] = requires
    _validate_dag(existing)
    pos = body.position or ((db.scalar(select(func.max(CourseLevel.position)).where(CourseLevel.subject_id == subject.id)) or 0) + 1)
    row = CourseLevel(subject_id=subject.id, id=body.id, position=pos, title=body.title,
                      short=body.short, requires=requires, note=body.note)
    db.add(row)
    db.commit()
    return {"id": row.id, "title": row.title, "short": row.short, "requires": row.requires, "note": row.note, "position": row.position}


@router.put("/levels/{level_id}")
def update_level(level_id: str, body: LevelUpdatePayload, db: Db, user: Teacher):
    subject = toe_subject(db)
    row = db.get(CourseLevel, (subject.id, level_id))
    if row is None:
        raise HTTPException(404, "Раздел не найден.")
    requires = list(dict.fromkeys(body.requires))
    graph = {lvl["id"]: list(lvl["requires"]) for lvl in load_levels(db)}
    graph[level_id] = requires
    _validate_dag(graph)
    row.title = body.title
    row.short = body.short
    row.requires = requires
    row.note = body.note
    if body.position is not None:
        row.position = body.position
    db.commit()
    return {"id": row.id, "title": row.title, "short": row.short, "requires": row.requires, "note": row.note, "position": row.position}


@router.delete("/levels/{level_id}", status_code=204)
def delete_level(level_id: str, db: Db, user: Teacher):
    subject = toe_subject(db)
    row = db.get(CourseLevel, (subject.id, level_id))
    if row is None:
        raise HTTPException(404, "Раздел не найден.")
    for _active, topic in load_active_topics(db):
        if (topic.study or {}).get("level") == level_id:
            raise HTTPException(409, "Нельзя удалить раздел, в котором есть активные учебные блоки.")
    for other in db.scalars(select(CourseLevel).where(CourseLevel.subject_id == subject.id, CourseLevel.id != level_id)):
        if level_id in other.requires:
            other.requires = [dep for dep in other.requires if dep != level_id]
    db.delete(row)
    db.commit()


# --- Study Chunks ---

@router.get("/chunks")
def list_chunks(db: Db, user: Teacher):
    rows = load_active_topics(db)
    return [
        {
            "slug": topic.slug,
            "revision": topic.revision,
            "position": active.position,
            "level": (topic.study or {}).get("level", ""),
            "title": topic.title,
            "pages": (topic.study or {}).get("pages", {}),
            "question_count": len((topic.study or {}).get("questions", [])),
            "has_attempts": _chunk_has_activity(db, topic.id),
        }
        for active, topic in rows
    ]


@router.get("/chunks/{slug}")
def get_chunk(slug: str, db: Db, user: Teacher):
    subject = toe_subject(db)
    active = db.get(ActiveTopic, (subject.id, slug))
    topic = load_active_topic(db, slug)
    if active is None or topic is None:
        raise HTTPException(404, "Учебный блок не найден.")
    return _chunk_detail(db, topic, active.position)


@router.post("/chunks", status_code=201)
def create_chunk(body: ChunkCreatePayload, db: Db, user: Teacher):
    subject = toe_subject(db)
    if db.get(ActiveTopic, (subject.id, body.slug)) is not None:
        raise HTTPException(409, f"Блок «{body.slug}» уже существует.")
    _validate_chunk_refs(db, body.level, body.pages)
    questions = _validate_questions(body.questions)
    max_rev = db.scalar(select(func.max(Topic.revision)).where(Topic.subject_id == subject.id, Topic.slug == body.slug)) or 0
    rev = max_rev + 1
    pos = body.position or ((db.scalar(select(func.max(ActiveTopic.position)).where(ActiveTopic.subject_id == subject.id)) or 0) + 1)
    study = {
        "level": body.level,
        "formula": body.formula,
        "pages": body.pages,
        "hint": body.hint,
        "questions": questions,
    }
    topic = Topic(subject_id=subject.id, slug=body.slug, revision=rev, title=body.title, summary=body.summary, study=study)
    db.add(topic)
    db.flush()
    db.add(ActiveTopic(subject_id=subject.id, slug=body.slug, revision=rev, position=pos))
    db.commit()
    return {**_chunk_detail(db, topic, pos), "new_revision": False}


@router.put("/chunks/{slug}")
def update_chunk(slug: str, body: ChunkUpdatePayload, db: Db, user: Teacher):
    subject = toe_subject(db)
    active = db.get(ActiveTopic, (subject.id, slug))
    topic = load_active_topic(db, slug)
    if active is None or topic is None:
        raise HTTPException(404, "Учебный блок не найден.")
    _validate_chunk_refs(db, body.level, body.pages)
    questions = _validate_questions(body.questions)
    study = {
        "level": body.level,
        "formula": body.formula,
        "pages": body.pages,
        "hint": body.hint,
        "questions": questions,
    }
    pos = body.position if body.position is not None else active.position
    has_activity = _chunk_has_activity(db, topic.id)
    new_revision = has_activity or body.force_new_revision
    if new_revision:
        max_rev = db.scalar(select(func.max(Topic.revision)).where(Topic.subject_id == subject.id, Topic.slug == slug)) or topic.revision
        next_rev = max_rev + 1
        created = Topic(subject_id=subject.id, slug=slug, revision=next_rev, title=body.title, summary=body.summary, study=study)
        db.add(created)
        db.flush()
        active.revision = next_rev
        active.position = pos
        topic = created
    else:
        topic.title = body.title
        topic.summary = body.summary
        topic.study = study
        active.position = pos
    db.commit()
    return {**_chunk_detail(db, topic, pos), "new_revision": new_revision}


@router.delete("/chunks/{slug}", status_code=204)
def delete_chunk(slug: str, db: Db, user: Teacher):
    subject = toe_subject(db)
    active = db.get(ActiveTopic, (subject.id, slug))
    if active is None:
        raise HTTPException(404, "Учебный блок не найден.")
    db.delete(active)
    for lesson in db.scalars(select(Lesson)):
        blocks = list((lesson.content or {}).get("blocks", []))
        if slug in blocks:
            lesson.content = {**lesson.content, "blocks": [item for item in blocks if item != slug]}
    db.commit()


# --- Library Materials / Lectures / Practices / Labs ---

@router.get("/materials")
def list_materials(db: Db, user: Teacher):
    subject = toe_subject(db)
    return [_material_detail(db, subject.id, doc) for doc in load_documents(db)]


@router.post("/materials", status_code=201)
def create_material(body: MaterialCreatePayload, db: Db, user: Teacher):
    subject = toe_subject(db)
    existing = db.get(CourseDocument, (subject.id, body.key))
    if existing is not None and not existing.archived:
        raise HTTPException(409, f"Материал с ключом «{body.key}» уже существует.")
    base_slug = f"toe-{body.key}"
    if existing is not None:
        slug = existing.slug
    else:
        slug = base_slug
        suffix = 1
        while db.scalar(select(CourseDocument.key).where(CourseDocument.subject_id == subject.id, CourseDocument.slug == slug)) is not None:
            suffix += 1
            slug = f"{base_slug}-{suffix}"

    pos = body.position or ((db.scalar(select(func.max(CourseDocument.position)).where(CourseDocument.subject_id == subject.id)) or 0) + 1)
    locator = f"{body.code} · {body.pages} стр."
    origin = body.origin_url or f"urn:custom:{body.key}"

    if existing is not None:
        existing.archived = False
        existing.code = body.code
        existing.kind = body.kind
        existing.pages = body.pages
        existing.position = pos
        doc = existing
    else:
        doc = CourseDocument(subject_id=subject.id, key=body.key, position=pos, code=body.code,
                             kind=body.kind, slug=slug, pages=body.pages, archived=False)
        db.add(doc)

    material = db.scalar(select(Material).where(Material.subject_id == subject.id, Material.slug == slug).order_by(Material.revision.desc()))
    if material is None:
        material = Material(subject_id=subject.id, slug=slug, revision=1, title=body.title, origin_url=origin,
                            source_locator=locator, storage_key=None, sha256=None, media_type=None, teacher_only=body.teacher_only)
        db.add(material)
        db.flush()
    else:
        material.title = body.title
        material.origin_url = origin
        material.source_locator = locator
        material.teacher_only = body.teacher_only

    if body.kind == "lecture":
        old_practice = db.scalar(select(Practice).where(Practice.subject_id == subject.id, Practice.slug == slug))
        if old_practice is not None:
            db.execute(delete(PracticeMaterial).where(PracticeMaterial.practice_id == old_practice.id))
            db.delete(old_practice)
        lecture = db.scalar(select(Lecture).where(Lecture.material_id == material.id).order_by(Lecture.revision.desc()))
        if lecture is None:
            lecture = Lecture(subject_id=subject.id, material_id=material.id, slug=slug, revision=1, title=body.title, summary=body.summary)
            db.add(lecture)
            db.flush()
        else:
            lecture.title = body.title
            lecture.summary = body.summary
            db.execute(delete(LectureBlock).where(LectureBlock.lecture_id == lecture.id))
        for idx, sec in enumerate(body.sections, 1):
            db.add(LectureBlock(lecture_id=lecture.id, topic_id=None, position=idx, title=sec.title,
                                body=sec.body, source_locator=sec.source or body.code))
    else:
        old_lecture = db.scalar(select(Lecture).where(Lecture.material_id == material.id))
        if old_lecture is not None:
            db.execute(delete(LectureBlock).where(LectureBlock.lecture_id == old_lecture.id))
            db.delete(old_lecture)
        sections = [{"title": s.title, "body": s.body, "source": s.source or body.code} for s in body.sections]
        practice = db.scalar(select(Practice).where(Practice.subject_id == subject.id, Practice.slug == slug).order_by(Practice.revision.desc()))
        if practice is None:
            practice = Practice(subject_id=subject.id, topic_id=_default_topic_id(db, subject.id),
                                slug=slug, revision=1, title=body.title, summary=body.summary, content={"sections": sections})
            db.add(practice)
            db.flush()
            db.add(PracticeMaterial(practice_id=practice.id, material_id=material.id, position=1))
        else:
            practice.title = body.title
            practice.summary = body.summary
            practice.content = {"sections": sections}
    db.commit()
    return _material_detail(db, subject.id, doc)


@router.put("/materials/{key}")
def update_material(key: str, body: MaterialUpdatePayload, db: Db, user: Teacher):
    subject = toe_subject(db)
    doc = db.get(CourseDocument, (subject.id, key))
    if doc is None or doc.archived:
        raise HTTPException(404, "Материал не найден.")
    material, lecture, practice = _find_doc_records(db, subject.id, doc)
    if material is None:
        raise HTTPException(404, "Запись материала не найдена.")

    if doc.kind != "lecture" and body.kind == "lecture" and practice is not None:
        if db.scalar(select(TestVersion.id).where(TestVersion.practice_id == practice.id).limit(1)) is not None:
            raise HTTPException(409, "Нельзя преобразовать практику с расчётным тестом в лекцию.")

    doc.code = body.code
    doc.pages = body.pages
    if body.position is not None:
        doc.position = body.position

    material.title = body.title
    material.teacher_only = body.teacher_only
    material.source_locator = f"{body.code} · {body.pages} стр."
    if body.origin_url:
        material.origin_url = body.origin_url

    if body.kind == "lecture":
        if doc.kind != "lecture" and practice is not None:
            db.execute(delete(PracticeMaterial).where(PracticeMaterial.practice_id == practice.id))
            db.delete(practice)
            lecture = None
        if lecture is None:
            lecture = Lecture(subject_id=subject.id, material_id=material.id, slug=doc.slug, revision=1,
                              title=body.title, summary=body.summary)
            db.add(lecture)
            db.flush()
        else:
            lecture.title = body.title
            lecture.summary = body.summary
            db.execute(delete(LectureBlock).where(LectureBlock.lecture_id == lecture.id))
        for idx, sec in enumerate(body.sections, 1):
            db.add(LectureBlock(lecture_id=lecture.id, topic_id=None, position=idx, title=sec.title,
                                body=sec.body, source_locator=sec.source or body.code))
    else:
        if doc.kind == "lecture" and lecture is not None:
            db.execute(delete(LectureBlock).where(LectureBlock.lecture_id == lecture.id))
            db.delete(lecture)
            practice = None
        sections = [{"title": s.title, "body": s.body, "source": s.source or body.code} for s in body.sections]
        if practice is None:
            practice = Practice(subject_id=subject.id, topic_id=_default_topic_id(db, subject.id),
                                slug=doc.slug, revision=1, title=body.title, summary=body.summary,
                                content={"sections": sections})
            db.add(practice)
            db.flush()
            db.add(PracticeMaterial(practice_id=practice.id, material_id=material.id, position=1))
        else:
            practice.title = body.title
            practice.summary = body.summary
            practice.content = {"sections": sections}

    doc.kind = body.kind
    db.commit()
    return _material_detail(db, subject.id, doc)


@router.post("/materials/{key}/pdf")
async def upload_material_pdf(key: str, request: Request, db: Db, user: Teacher):
    subject = toe_subject(db)
    doc = db.get(CourseDocument, (subject.id, key))
    if doc is None or doc.archived:
        raise HTTPException(404, "Материал не найден.")
    material, _lecture, _practice = _find_doc_records(db, subject.id, doc)
    if material is None:
        raise HTTPException(404, "Запись материала не найдена.")
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if content_type != "application/pdf":
        raise HTTPException(415, "Загрузите файл формата application/pdf.")
    data = await request.body()
    if not data:
        raise HTTPException(422, "Файл пустой.")
    if len(data) > MAX_PDF_BYTES:
        raise HTTPException(413, "Размер PDF не должен превышать 25 МБ.")
    if not data.startswith(b"%PDF-"):
        raise HTTPException(422, "Файл не является корректным PDF.")

    digest = sha256(data).hexdigest()
    safe_key = re.sub(r"[^a-z0-9_-]", "-", key.lower())
    rel_key = f"uploads/{safe_key}-{digest[:12]}.pdf"
    target = (materials_root() / rel_key).resolve()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)

    material.storage_key = rel_key
    material.sha256 = digest
    material.media_type = "application/pdf"
    if not material.origin_url or material.origin_url.startswith("urn:"):
        material.origin_url = f"urn:sha256:{digest}"
    db.commit()
    return _material_detail(db, subject.id, doc)


@router.delete("/materials/{key}", status_code=204)
def delete_material(key: str, db: Db, user: Teacher):
    subject = toe_subject(db)
    doc = db.get(CourseDocument, (subject.id, key))
    if doc is None or doc.archived:
        raise HTTPException(404, "Материал не найден.")
    _material, _lecture, practice = _find_doc_records(db, subject.id, doc)
    if practice is not None and db.scalar(select(TestVersion.id).where(TestVersion.practice_id == practice.id).limit(1)) is not None:
        raise HTTPException(409, "Нельзя архивировать работу с расчётным заданием.")
    doc.archived = True
    for lesson in db.scalars(select(Lesson)):
        content = dict(lesson.content or {})
        changed = False
        if content.get("lecture") == key:
            content["lecture"] = ""
            changed = True
        if content.get("practice") == key:
            content["practice"] = ""
            changed = True
        if changed:
            lesson.content = content
    db.commit()


# --- Groups & Students ---

@router.get("/groups")
def list_groups(db: Db, user: Teacher):
    groups = db.scalars(
        select(TeachingGroup)
        .join(GroupMembership)
        .where(GroupMembership.user_id == user.id)
        .order_by(TeachingGroup.code)
    ).all()
    counts = dict(
        db.execute(
            select(GroupMembership.group_id, func.count())
            .join(User, User.id == GroupMembership.user_id)
            .where(User.role == "student")
            .group_by(GroupMembership.group_id)
        ).all()
    )
    lesson_counts = dict(
        db.execute(select(Lesson.group_id, func.count()).group_by(Lesson.group_id)).all()
    )
    study_counts = dict(
        db.execute(select(StudyAttempt.group_id, func.count()).group_by(StudyAttempt.group_id)).all()
    )
    run_counts = dict(
        db.execute(select(TestRun.group_id, func.count()).group_by(TestRun.group_id)).all()
    )
    runs_by_assignment = dict(
        db.execute(select(TestRun.assignment_id, func.count()).group_by(TestRun.assignment_id)).all()
    )
    assignments_by_group: dict[UUID, list[dict]] = {}
    for assignment, tv in db.execute(
        select(Assignment, TestVersion)
        .join(TestVersion, TestVersion.id == Assignment.test_version_id)
        .order_by(Assignment.created_at.desc())
    ).all():
        assignments_by_group.setdefault(assignment.group_id, []).append({
            "id": assignment.id,
            "test_version_id": tv.id,
            "title": tv.title,
            "revision": tv.revision,
            "run_count": runs_by_assignment.get(assignment.id, 0),
        })
    return [
        {
            "id": g.id,
            "code": g.code,
            "student_count": counts.get(g.id, 0),
            "assignment_count": len(assignments_by_group.get(g.id, [])),
            "lesson_count": lesson_counts.get(g.id, 0),
            "attempt_count": study_counts.get(g.id, 0) + run_counts.get(g.id, 0),
            "assignments": assignments_by_group.get(g.id, []),
        }
        for g in groups
    ]


@router.post("/groups", status_code=201)
def create_group(body: GroupPayload, db: Db, user: Teacher):
    if db.scalar(select(TeachingGroup.id).where(TeachingGroup.code == body.code)) is not None:
        raise HTTPException(409, f"Группа «{body.code}» уже существует.")
    group = TeachingGroup(code=body.code)
    db.add(group)
    db.flush()
    db.add(GroupMembership(group_id=group.id, user_id=user.id))
    assignments = []
    if body.assign_default:
        all_tvs = list(db.scalars(select(TestVersion).order_by(TestVersion.practice_id, TestVersion.revision.desc())).all())
        seen_practices: set[UUID] = set()
        for tv in all_tvs:
            if tv.schema.get("individual") or tv.practice_id in seen_practices:
                continue
            seen_practices.add(tv.practice_id)
            assignment = Assignment(group_id=group.id, test_version_id=tv.id)
            db.add(assignment)
            db.flush()
            assignments.append({
                "id": assignment.id,
                "test_version_id": tv.id,
                "title": tv.title,
                "revision": tv.revision,
                "run_count": 0,
            })
    db.commit()
    return {
        "id": group.id,
        "code": group.code,
        "student_count": 0,
        "assignment_count": len(assignments),
        "lesson_count": 0,
        "attempt_count": 0,
        "assignments": assignments,
    }


@router.put("/groups/{group_id}")
def rename_group(group_id: UUID, body: GroupRenamePayload, db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    group = db.get(TeachingGroup, group_id)
    if group is None:
        raise HTTPException(404, "Группа не найдена.")
    dup = db.scalar(select(TeachingGroup.id).where(TeachingGroup.code == body.code, TeachingGroup.id != group_id))
    if dup is not None:
        raise HTTPException(409, f"Группа «{body.code}» уже существует.")
    group.code = body.code
    db.commit()
    return {"id": group.id, "code": group.code}


@router.delete("/groups/{group_id}", status_code=204)
def delete_group(group_id: UUID, db: Db, user: Teacher, force: bool = False):
    require_membership(db, group_id, user.id, lock=True)
    group = db.get(TeachingGroup, group_id)
    if group is None:
        raise HTTPException(404, "Группа не найдена.")
    teacher_group_count = db.scalar(select(func.count()).select_from(GroupMembership).where(GroupMembership.user_id == user.id)) or 0
    if teacher_group_count <= 1:
        raise HTTPException(409, "Нельзя удалить единственную учебную группу.")
    has_activity = (
        db.scalar(select(StudyAttempt.id).where(StudyAttempt.group_id == group_id).limit(1)) is not None
        or db.scalar(select(TestRun.id).where(TestRun.group_id == group_id).limit(1)) is not None
        or db.scalar(select(Visit.id).where(Visit.group_id == group_id).limit(1)) is not None
    )
    if has_activity and not force:
        raise HTTPException(409, "В группе есть попытки студентов. Подтвердите принудительное удаление (force=true).")

    run_ids = list(db.scalars(select(TestRun.id).where(TestRun.group_id == group_id)).all())
    if run_ids:
        db.execute(delete(ProgressEvent).where(ProgressEvent.run_id.in_(run_ids)))
        db.execute(delete(Visit).where(Visit.run_id.in_(run_ids)))
        db.execute(delete(RunDiagnostic).where(RunDiagnostic.run_id.in_(run_ids)))
        db.execute(delete(Attempt).where(Attempt.run_id.in_(run_ids)))
        db.execute(delete(TestRun).where(TestRun.id.in_(run_ids)))
    db.execute(delete(Assignment).where(Assignment.group_id == group_id))
    db.execute(delete(Lesson).where(Lesson.group_id == group_id))
    db.execute(delete(Visit).where(Visit.group_id == group_id))
    db.execute(delete(StudyAttempt).where(StudyAttempt.group_id == group_id))
    db.execute(delete(StudentReview).where(StudentReview.group_id == group_id))

    student_ids = list(db.scalars(
        select(User.id).join(GroupMembership).where(GroupMembership.group_id == group_id, User.role == "student")
    ).all())
    db.execute(delete(GroupMembership).where(GroupMembership.group_id == group_id))
    db.flush()
    for sid in student_ids:
        if db.scalar(select(GroupMembership.group_id).where(GroupMembership.user_id == sid).limit(1)) is None:
            db.execute(delete(LoginSession).where(LoginSession.user_id == sid))
            db.execute(delete(User).where(User.id == sid))
    db.delete(group)
    db.commit()


@router.post("/groups/{group_id}/assignments", status_code=201)
def assign_test(group_id: UUID, body: AssignmentCreatePayload, db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    tv = db.get(TestVersion, body.test_version_id)
    if tv is None:
        raise HTTPException(404, "Версия расчётной работы не найдена.")
    existing = db.scalar(select(Assignment).where(
        Assignment.group_id == group_id, Assignment.test_version_id == body.test_version_id
    ))
    if existing is not None:
        raise HTTPException(409, "Эта расчётная работа уже назначена группе.")
    assignment = Assignment(group_id=group_id, test_version_id=body.test_version_id)
    db.add(assignment)
    db.commit()
    return {"id": assignment.id, "test_version_id": tv.id, "title": tv.title, "revision": tv.revision, "run_count": 0}


@router.delete("/groups/{group_id}/assignments/{assignment_id}", status_code=204)
def unassign_test(group_id: UUID, assignment_id: UUID, db: Db, user: Teacher, force: bool = False):
    require_membership(db, group_id, user.id, lock=True)
    assignment = db.scalar(select(Assignment).where(Assignment.id == assignment_id, Assignment.group_id == group_id))
    if assignment is None:
        raise HTTPException(404, "Назначение не найдено.")
    run_ids = list(db.scalars(select(TestRun.id).where(TestRun.assignment_id == assignment_id)).all())
    if run_ids and not force:
        raise HTTPException(409, "По этому назначению уже есть прохождения студентов. Подтвердите снятие (force=true).")
    if run_ids:
        db.execute(delete(ProgressEvent).where(ProgressEvent.run_id.in_(run_ids)))
        db.execute(delete(Visit).where(Visit.run_id.in_(run_ids)))
        db.execute(delete(RunDiagnostic).where(RunDiagnostic.run_id.in_(run_ids)))
        db.execute(delete(Attempt).where(Attempt.run_id.in_(run_ids)))
        db.execute(delete(TestRun).where(TestRun.id.in_(run_ids)))
    db.delete(assignment)
    db.commit()


def _student_has_activity(db: Db, group_id: UUID, student_id: UUID) -> bool:
    return (
        db.scalar(select(StudyAttempt.id).where(StudyAttempt.group_id == group_id, StudyAttempt.student_id == student_id).limit(1)) is not None
        or db.scalar(select(TestRun.id).where(TestRun.group_id == group_id, TestRun.student_id == student_id).limit(1)) is not None
        or db.scalar(select(Visit.id).where(Visit.group_id == group_id, Visit.student_id == student_id).limit(1)) is not None
    )


@router.get("/groups/{group_id}/students")
def list_students(group_id: UUID, db: Db, user: Teacher):
    require_membership(db, group_id, user.id)
    rows = db.execute(
        select(User, GroupMembership.roster_number)
        .join(GroupMembership)
        .where(GroupMembership.group_id == group_id, User.role == "student")
        .order_by(GroupMembership.roster_number, User.display_name)
    ).all()
    return [
        {
            "id": student.id,
            "login": student.login,
            "display_name": student.display_name,
            "roster_number": roster_number,
            "has_activity": _student_has_activity(db, group_id, student.id),
        }
        for student, roster_number in rows
    ]


@router.post("/groups/{group_id}/students", status_code=201)
def create_student(group_id: UUID, body: StudentCreatePayload, db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    login_name = body.login.lower()
    if db.scalar(select(User.id).where(User.login == login_name)) is not None:
        raise HTTPException(409, f"Логин «{login_name}» уже занят.")
    pwd = body.password
    if not pwd:
        if enabled("TOE_DEMO"):
            pwd = DEMO_PASSWORD
        else:
            raise HTTPException(422, "Задайте пароль (от 6 символов).")
    elif len(pwd) < 6:
        raise HTTPException(422, "Пароль должен содержать минимум 6 символов.")

    roster_number = body.roster_number
    if roster_number is None:
        roster_number = (db.scalar(select(func.max(GroupMembership.roster_number)).where(GroupMembership.group_id == group_id)) or 0) + 1
    elif db.scalar(select(GroupMembership.user_id).where(GroupMembership.group_id == group_id, GroupMembership.roster_number == roster_number)) is not None:
        raise HTTPException(409, f"Номер {roster_number} в журнале группы уже занят.")

    student = User(login=login_name, display_name=body.display_name, role="student", password_hash=password_hash(pwd))
    db.add(student)
    db.flush()
    db.add(GroupMembership(group_id=group_id, user_id=student.id, roster_number=roster_number))
    db.commit()
    return {"id": student.id, "login": student.login, "display_name": student.display_name,
            "roster_number": roster_number, "has_activity": False}


_TRANSLIT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e", "ж": "zh", "з": "z",
    "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r",
    "с": "s", "т": "t", "у": "u", "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
}


def _slugify_login(raw: str) -> str:
    out = "".join(_TRANSLIT.get(ch, ch) for ch in raw.lower())
    out = re.sub(r"[^a-z0-9]+", "_", out).strip("_")
    return out[:48] or "student"


def _make_password() -> str:
    if enabled("TOE_DEMO"):
        return DEMO_PASSWORD
    alphabet = string.ascii_lowercase + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(8))


@router.post("/groups/{group_id}/students/bulk", status_code=201)
def create_students_bulk(group_id: UUID, body: BulkStudentsPayload, db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    group = db.get(TeachingGroup, group_id)
    if body.password and len(body.password) < 6:
        raise HTTPException(422, "Общий пароль должен содержать минимум 6 символов.")

    parsed: list[tuple[int | None, str, str | None, str | None]] = []
    if body.lines:
        for raw_line in body.lines:
            line = raw_line.strip()
            if not line:
                continue
            parts = [p.strip() for p in re.split(r"[;\t]+", line)]
            if len(parts) >= 2 and parts[0].isdigit():
                num = int(parts[0])
                name = parts[1]
                login = parts[2] if len(parts) >= 3 and parts[2] else None
                pwd = parts[3] if len(parts) >= 4 and parts[3] else None
            else:
                num = None
                name = parts[0]
                login = parts[1] if len(parts) >= 2 and parts[1] else None
                pwd = parts[2] if len(parts) >= 3 and parts[2] else None
            if name:
                parsed.append((num, name[:200], login, pwd))
    elif body.count:
        prefix = (body.prefix or "Студент").strip()
        for i in range(1, body.count + 1):
            parsed.append((None, f"{prefix} {i:02d}", None, None))
    else:
        raise HTTPException(422, "Передайте список ФИО или количество студентов.")

    if not parsed:
        raise HTTPException(422, "Не найдено ни одного имени студента.")

    existing_logins = {l.lower() for l in db.scalars(select(User.login))}
    existing_numbers = {
        n for n in db.scalars(select(GroupMembership.roster_number).where(GroupMembership.group_id == group_id))
        if n is not None
    }
    next_number = (max(existing_numbers) if existing_numbers else 0) + 1
    group_slug = _slugify_login(group.code)

    created: list[dict[str, Any]] = []
    skipped: list[dict[str, str]] = []
    for req_num, name, req_login, req_pwd in parsed:
        if req_pwd and len(req_pwd) < 6:
            skipped.append({"name": name, "reason": "Пароль короче 6 символов."})
            continue
        if req_num is not None and req_num not in existing_numbers:
            roster_number = req_num
        else:
            while next_number in existing_numbers:
                next_number += 1
            roster_number = next_number
        existing_numbers.add(roster_number)

        base_login = _slugify_login(req_login) if req_login else f"{_slugify_login(name)}_{group_slug[:10]}"
        login_name = base_login
        suffix = 2
        while login_name in existing_logins:
            login_name = f"{base_login[:40]}_{suffix}"
            suffix += 1
        existing_logins.add(login_name)

        pwd = req_pwd or body.password or _make_password()
        student = User(login=login_name, display_name=name, role="student", password_hash=password_hash(pwd))
        db.add(student)
        db.flush()
        db.add(GroupMembership(group_id=group_id, user_id=student.id, roster_number=roster_number))
        created.append({
            "id": student.id,
            "login": student.login,
            "display_name": student.display_name,
            "roster_number": roster_number,
            "password": pwd,
        })
    db.commit()
    return {"created": created, "skipped": skipped}


@router.get("/groups/{group_id}/assignments/{assignment_id}/runs")
def list_assignment_student_variants(group_id: UUID, assignment_id: UUID, db: Db, user: Teacher):
    require_membership(db, group_id, user.id)
    assignment = db.get(Assignment, assignment_id)
    if assignment is None or assignment.group_id != group_id:
        raise HTTPException(404, "Назначение не найдено.")
    tv = db.get(TestVersion, assignment.test_version_id)
    students = db.execute(
        select(User, GroupMembership.roster_number)
        .join(GroupMembership)
        .where(GroupMembership.group_id == group_id, User.role == "student")
        .order_by(GroupMembership.roster_number, User.display_name)
    ).all()
    runs = db.execute(
        select(TestRun, Variant, Attempt.submitted_at)
        .join(Variant, Variant.id == TestRun.variant_id)
        .outerjoin(Attempt, Attempt.run_id == TestRun.id)
        .where(TestRun.assignment_id == assignment_id)
    ).all()
    by_student = {run.student_id: (run, variant, submitted_at) for run, variant, submitted_at in runs}
    used_variant_ids = {variant.id: run.student_id for run, variant, _ in runs}
    all_variants = db.scalars(
        select(Variant).where(Variant.test_version_id == tv.id).order_by(Variant.number)
    ).all()
    return {
        "assignment_id": assignment.id,
        "test_version": {"id": tv.id, "title": tv.title, "revision": tv.revision, "schema": tv.schema},
        "students": [
            {
                "student_id": s.id,
                "display_name": s.display_name,
                "roster_number": r_num,
                "run_id": by_student[s.id][0].id if s.id in by_student else None,
                "variant_id": by_student[s.id][1].id if s.id in by_student else None,
                "variant_number": by_student[s.id][1].number if s.id in by_student else None,
                "parameters": by_student[s.id][1].parameters if s.id in by_student else None,
                "submitted": bool(by_student[s.id][2]) if s.id in by_student else False,
            }
            for s, r_num in students
        ],
        "variants": [
            {
                "id": v.id,
                "number": v.number,
                "parameters": v.parameters,
                "assigned_to": used_variant_ids.get(v.id),
            }
            for v in all_variants
        ],
    }


@router.put("/groups/{group_id}/assignments/{assignment_id}/students/{student_id}/variant")
def assign_student_variant(
    group_id: UUID,
    assignment_id: UUID,
    student_id: UUID,
    body: StudentVariantAssignPayload,
    db: Db,
    user: Teacher,
):
    require_membership(db, group_id, user.id, lock=True)
    assignment = db.get(Assignment, assignment_id)
    if assignment is None or assignment.group_id != group_id:
        raise HTTPException(404, "Назначение не найдено.")
    membership = db.get(GroupMembership, (group_id, student_id))
    student = db.get(User, student_id)
    if membership is None or student is None or student.role != "student":
        raise HTTPException(404, "Студент не найден в группе.")
    tv = db.get(TestVersion, assignment.test_version_id)
    run = db.scalar(
        select(TestRun).where(TestRun.assignment_id == assignment_id, TestRun.student_id == student_id)
    )

    if body.variant_id is not None:
        variant = db.get(Variant, body.variant_id)
        if variant is None or variant.test_version_id != tv.id:
            raise HTTPException(404, "Вариант не найден для этой работы.")
        taken = db.scalar(select(TestRun.id).where(
            TestRun.assignment_id == assignment_id,
            TestRun.variant_id == variant.id,
            TestRun.student_id != student_id,
        ))
        if taken is not None:
            raise HTTPException(409, f"Вариант № {variant.number} уже выдан другому студенту этой группы.")
        if run is None:
            run = TestRun(
                assignment_id=assignment_id,
                group_id=group_id,
                test_version_id=tv.id,
                student_id=student_id,
                variant_id=variant.id,
                started_at=datetime.now(UTC),
            )
            db.add(run)
            db.flush()
            db.add(ProgressEvent(run_id=run.id, event_key="open", kind="test_opened", revision=0))
        else:
            run.variant_id = variant.id
        db.commit()
        return {
            "student_id": student_id,
            "run_id": run.id,
            "variant_id": variant.id,
            "variant_number": variant.number,
            "parameters": variant.parameters,
        }

    if body.parameters is None:
        raise HTTPException(422, "Укажите variant_id или parameters.")
    params, digest = _normalize_variant_params(tv.schema, body.parameters)
    if run is not None:
        variant = db.get(Variant, run.variant_id)
        dup = db.scalar(select(Variant.id).where(
            Variant.test_version_id == tv.id,
            Variant.fingerprint == digest,
            Variant.id != variant.id,
        ))
        if dup is not None:
            taken = db.scalar(select(TestRun.id).where(
                TestRun.assignment_id == assignment_id,
                TestRun.variant_id == dup,
                TestRun.student_id != student_id,
            ))
            if taken is not None:
                raise HTTPException(409, "Такие же параметры уже назначены другому студенту этой группы.")
            run.variant_id = dup
            variant = db.get(Variant, dup)
        else:
            variant.parameters = params
            variant.fingerprint = digest
            variant.generator_version = 0
        db.commit()
        return {
            "student_id": student_id,
            "run_id": run.id,
            "variant_id": variant.id,
            "variant_number": variant.number,
            "parameters": variant.parameters,
        }

    existing_variant = db.scalar(select(Variant).where(
        Variant.test_version_id == tv.id,
        Variant.fingerprint == digest,
    ))
    if existing_variant is not None:
        taken = db.scalar(select(TestRun.id).where(
            TestRun.assignment_id == assignment_id,
            TestRun.variant_id == existing_variant.id,
        ))
        if taken is not None:
            raise HTTPException(409, "Вариант с такими же параметрами уже выдан другому студенту.")
        variant = existing_variant
    else:
        next_num = (db.scalar(select(func.max(Variant.number)).where(Variant.test_version_id == tv.id)) or 0) + 1
        variant = Variant(
            test_version_id=tv.id,
            number=next_num,
            generator_version=0,
            fingerprint=digest,
            parameters=params,
        )
        db.add(variant)
        db.flush()

    run = TestRun(
        assignment_id=assignment_id,
        group_id=group_id,
        test_version_id=tv.id,
        student_id=student_id,
        variant_id=variant.id,
        started_at=datetime.now(UTC),
    )
    db.add(run)
    db.flush()
    db.add(ProgressEvent(run_id=run.id, event_key="open", kind="test_opened", revision=0))
    db.commit()
    return {
        "student_id": student_id,
        "run_id": run.id,
        "variant_id": variant.id,
        "variant_number": variant.number,
        "parameters": variant.parameters,
    }


@router.put("/groups/{group_id}/students/{student_id}")
def update_student(group_id: UUID, student_id: UUID, body: StudentUpdatePayload, db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    membership = db.get(GroupMembership, (group_id, student_id))
    student = db.get(User, student_id)
    if membership is None or student is None or student.role != "student":
        raise HTTPException(404, "Студент не найден в группе.")
    login_name = body.login.lower()
    if db.scalar(select(User.id).where(User.login == login_name, User.id != student_id)) is not None:
        raise HTTPException(409, f"Логин «{login_name}» уже занят.")
    if body.roster_number is not None:
        taken = db.scalar(select(GroupMembership.user_id).where(
            GroupMembership.group_id == group_id,
            GroupMembership.roster_number == body.roster_number,
            GroupMembership.user_id != student_id,
        ))
        if taken is not None:
            raise HTTPException(409, f"Номер {body.roster_number} в журнале группы уже занят.")
    if body.password:
        if len(body.password) < 6:
            raise HTTPException(422, "Пароль должен содержать минимум 6 символов.")
        student.password_hash = password_hash(body.password)

    student.login = login_name
    student.display_name = body.display_name
    membership.roster_number = body.roster_number
    db.commit()
    return {
        "id": student.id,
        "login": student.login,
        "display_name": student.display_name,
        "roster_number": membership.roster_number,
        "has_activity": _student_has_activity(db, group_id, student_id),
    }


@router.delete("/groups/{group_id}/students/{student_id}", status_code=204)
def delete_student(group_id: UUID, student_id: UUID, db: Db, user: Teacher, force: bool = False):
    require_membership(db, group_id, user.id, lock=True)
    membership = db.get(GroupMembership, (group_id, student_id))
    student = db.get(User, student_id)
    if membership is None or student is None or student.role != "student":
        raise HTTPException(404, "Студент не найден в группе.")
    has_activity = _student_has_activity(db, group_id, student_id)
    if has_activity and not force:
        raise HTTPException(409, "У студента уже есть попытки. Подтвердите принудительное удаление (force=true).")

    run_ids = list(db.scalars(select(TestRun.id).where(TestRun.group_id == group_id, TestRun.student_id == student_id)).all())
    if run_ids:
        db.execute(delete(ProgressEvent).where(ProgressEvent.run_id.in_(run_ids)))
        db.execute(delete(Visit).where(Visit.run_id.in_(run_ids)))
        db.execute(delete(RunDiagnostic).where(RunDiagnostic.run_id.in_(run_ids)))
        db.execute(delete(Attempt).where(Attempt.run_id.in_(run_ids)))
        db.execute(delete(TestRun).where(TestRun.id.in_(run_ids)))
    db.execute(delete(Visit).where(Visit.group_id == group_id, Visit.student_id == student_id))
    db.execute(delete(StudyAttempt).where(StudyAttempt.group_id == group_id, StudyAttempt.student_id == student_id))
    db.execute(delete(StudentReview).where(StudentReview.group_id == group_id, StudentReview.student_id == student_id))
    db.delete(membership)
    db.flush()
    remaining = db.scalar(select(GroupMembership.group_id).where(GroupMembership.user_id == student_id).limit(1))
    if remaining is None:
        db.execute(delete(LoginSession).where(LoginSession.user_id == student_id))
        db.delete(student)
    db.commit()


@router.post("/groups/{group_id}/students/{student_id}/transfer")
def transfer_student(group_id: UUID, student_id: UUID, body: StudentTransferPayload, db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    require_membership(db, body.target_group_id, user.id, lock=True)
    if group_id == body.target_group_id:
        raise HTTPException(422, "Выберите другую группу.")
    source_membership = db.get(GroupMembership, (group_id, student_id))
    student = db.get(User, student_id)
    if source_membership is None or student is None or student.role != "student":
        raise HTTPException(404, "Студент не найден в исходной группе.")
    if db.get(GroupMembership, (body.target_group_id, student_id)) is not None:
        raise HTTPException(409, "Студент уже состоит в выбранной группе.")
    if body.move and _student_has_activity(db, group_id, student_id):
        raise HTTPException(409, "Нельзя перенести студента с попытками — используйте копирование в новую группу.")
    next_num = (db.scalar(select(func.max(GroupMembership.roster_number)).where(GroupMembership.group_id == body.target_group_id)) or 0) + 1
    db.add(GroupMembership(group_id=body.target_group_id, user_id=student_id, roster_number=next_num))
    if body.move:
        db.delete(source_membership)
    db.commit()
    return {"student_id": student_id, "target_group_id": body.target_group_id, "roster_number": next_num, "moved": body.move}


# --- Self-check Preview & Calculation Variants / TestVersions ---

@router.post("/preview-grade")
def preview_grade(body: PreviewGradePayload, user: Teacher):
    q_dict = _validate_questions([body.question])[0]
    q = Question(
        prompt=q_dict["prompt"],
        answer=q_dict["answer"],
        solution=q_dict["solution"],
        unit=q_dict["unit"],
        choices=tuple(q_dict["choices"]),
        tolerance=q_dict["tolerance"],
    )
    try:
        normalized, ok = q.grade(body.answer)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    return {"normalized": normalized, "correct": ok, "expected": q.answer, "solution": q.solution}


def _variant_view(db: Db, variant: Variant, schema: dict) -> dict:
    topology = (schema or {}).get("topology", "star_neutral")
    ref_raw = compute_reference(topology, variant.parameters)
    reference = {k: round(v, 6) for k, v in ref_raw.items()} if ref_raw is not None else None
    in_use = db.scalar(select(TestRun.id).where(TestRun.variant_id == variant.id).limit(1)) is not None
    return {
        "id": variant.id,
        "number": variant.number,
        "generator_version": variant.generator_version,
        "fingerprint": variant.fingerprint,
        "parameters": variant.parameters,
        "reference": reference,
        "in_use": in_use,
    }


def _normalize_variant_params(schema: dict, raw: dict[str, Any]) -> tuple[dict, str]:
    topology = (schema or {}).get("topology", "star_neutral")
    try:
        params = validate_parameters(topology, raw)
    except (KeyError, TypeError, ValueError, ArithmeticError) as error:
        raise HTTPException(422, f"Некорректные параметры варианта: {error}") from error
    digest = sha256(json.dumps(params, sort_keys=True).encode()).hexdigest()
    return params, digest


@router.get("/test-versions/{test_version_id}/variants")
def list_variants(test_version_id: UUID, db: Db, user: Teacher):
    tv = db.get(TestVersion, test_version_id)
    if tv is None:
        raise HTTPException(404, "Версия расчётной работы не найдена.")
    rows = db.scalars(select(Variant).where(Variant.test_version_id == tv.id).order_by(Variant.number)).all()
    topology = (tv.schema or {}).get("topology", "star_neutral")
    return {
        "test_version": {"id": tv.id, "title": tv.title, "revision": tv.revision, "schema": tv.schema},
        "variants": [_variant_view(db, v, tv.schema) for v in rows],
        "formulas": FIELD_FORMULAS.get(topology, {}),
    }


@router.post("/test-versions/{test_version_id}/variants", status_code=201)
def create_variant(test_version_id: UUID, body: VariantCreatePayload, db: Db, user: Teacher):
    tv = db.get(TestVersion, test_version_id)
    if tv is None:
        raise HTTPException(404, "Версия расчётной работы не найдена.")
    params, digest = _normalize_variant_params(tv.schema, body.parameters)
    if db.scalar(select(Variant.id).where(Variant.test_version_id == tv.id, Variant.fingerprint == digest)) is not None:
        raise HTTPException(409, "Вариант с такими же параметрами уже существует.")
    number = body.number
    if number is None:
        number = (db.scalar(select(func.max(Variant.number)).where(Variant.test_version_id == tv.id)) or 0) + 1
    elif db.scalar(select(Variant.id).where(Variant.test_version_id == tv.id, Variant.number == number)) is not None:
        raise HTTPException(409, f"Вариант № {number} уже существует.")
    variant = Variant(test_version_id=tv.id, number=number, generator_version=0, fingerprint=digest, parameters=params)
    db.add(variant)
    db.commit()
    return _variant_view(db, variant, tv.schema)


@router.put("/variants/{variant_id}")
def update_variant(variant_id: UUID, body: VariantUpdatePayload, db: Db, user: Teacher):
    variant = db.get(Variant, variant_id)
    if variant is None:
        raise HTTPException(404, "Вариант не найден.")
    tv = db.get(TestVersion, variant.test_version_id)
    params, digest = _normalize_variant_params(tv.schema, body.parameters)
    dup = db.scalar(select(Variant.id).where(
        Variant.test_version_id == variant.test_version_id,
        Variant.fingerprint == digest,
        Variant.id != variant.id,
    ))
    if dup is not None:
        raise HTTPException(409, "Вариант с такими же параметрами уже существует.")
    variant.parameters = params
    variant.fingerprint = digest
    variant.generator_version = 0
    db.commit()
    return _variant_view(db, variant, tv.schema)


@router.delete("/variants/{variant_id}", status_code=204)
def delete_variant(variant_id: UUID, db: Db, user: Teacher):
    variant = db.get(Variant, variant_id)
    if variant is None:
        raise HTTPException(404, "Вариант не найден.")
    if db.scalar(select(TestRun.id).where(TestRun.variant_id == variant.id).limit(1)) is not None:
        raise HTTPException(409, "Этот вариант уже выдан студенту; удаление запрещено.")
    db.delete(variant)
    db.commit()


# --- Calculation TestVersions ---

@router.get("/test-versions")
def list_test_versions(db: Db, user: Teacher):
    versions = db.execute(
        select(TestVersion, Practice.title)
        .join(Practice, Practice.id == TestVersion.practice_id)
        .order_by(Practice.title, TestVersion.revision.desc())
    ).all()
    return [
        {
            "id": tv.id,
            "practice_id": tv.practice_id,
            "practice_title": practice_title,
            "revision": tv.revision,
            "title": tv.title,
            "schema": tv.schema,
        }
        for tv, practice_title in versions
    ]


@router.put("/test-versions/{test_version_id}")
def update_test_version(test_version_id: UUID, body: TestVersionUpdatePayload, db: Db, user: Teacher):
    tv = db.get(TestVersion, test_version_id)
    if tv is None:
        raise HTTPException(404, "Версия расчётной работы не найдена.")
    schema = dict(tv.schema or {})
    steps = [dict(step) for step in schema.get("steps", [])]
    incoming = {s.key: s for s in body.steps}
    if set(incoming) != {s["key"] for s in steps}:
        raise HTTPException(422, "Нельзя менять состав ключей шагов расчётной работы.")
    for step in steps:
        patch = incoming[step["key"]]
        step["title"] = patch.title
        step["method"] = list(patch.method)
    schema["intro"] = body.intro
    schema["steps"] = steps
    tv.title = body.title
    tv.schema = schema
    db.commit()
    return {"id": tv.id, "title": tv.title, "revision": tv.revision, "schema": tv.schema}


# --- Student Reviews & Attempt Corrections / Resets ---

@router.put("/groups/{group_id}/students/{student_id}/reviews")
def upsert_review(group_id: UUID, student_id: UUID, body: ReviewPayload, db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    membership = db.get(GroupMembership, (group_id, student_id))
    student = db.get(User, student_id)
    if membership is None or student is None or student.role != "student":
        raise HTTPException(404, "Студент не найден в группе.")
    grade = (body.grade or "").strip() or None
    comment = body.comment.strip()
    existing = db.scalar(
        select(StudentReview).where(
            StudentReview.group_id == group_id,
            StudentReview.student_id == student_id,
            StudentReview.kind == body.kind,
            StudentReview.target_key == body.target_key,
        )
    )
    if grade is None and not comment:
        if existing is not None:
            db.delete(existing)
            db.commit()
        return {"deleted": True}
    now = datetime.now(UTC)
    if existing is None:
        existing = StudentReview(
            group_id=group_id, student_id=student_id, kind=body.kind,
            target_key=body.target_key, grade=grade, comment=comment,
            updated_by=user.id, updated_at=now,
        )
        db.add(existing)
    else:
        existing.grade = grade
        existing.comment = comment
        existing.updated_by = user.id
        existing.updated_at = now
    db.commit()
    return {
        "kind": existing.kind,
        "target_key": existing.target_key,
        "grade": existing.grade,
        "comment": existing.comment,
        "updated_at": existing.updated_at,
    }


@router.patch("/groups/{group_id}/students/{student_id}/study-attempts/{attempt_id}")
def patch_study_attempt(group_id: UUID, student_id: UUID, attempt_id: UUID, body: StudyAttemptPatchPayload, db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    sa = db.scalar(
        select(StudyAttempt).where(
            StudyAttempt.id == attempt_id,
            StudyAttempt.group_id == group_id,
            StudyAttempt.student_id == student_id,
        )
    )
    if sa is None:
        raise HTTPException(404, "Попытка не найдена.")
    sa.correct = body.correct
    sa.hinted = body.hinted
    if body.answer is not None:
        sa.answer = body.answer
    db.commit()
    return {"id": sa.id, "number": sa.number, "answer": sa.answer, "correct": sa.correct, "hinted": sa.hinted}


@router.delete("/groups/{group_id}/students/{student_id}/study-attempts/{attempt_id}", status_code=204)
def delete_study_attempt(group_id: UUID, student_id: UUID, attempt_id: UUID, db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    sa = db.scalar(
        select(StudyAttempt).where(
            StudyAttempt.id == attempt_id,
            StudyAttempt.group_id == group_id,
            StudyAttempt.student_id == student_id,
        )
    )
    if sa is None:
        raise HTTPException(404, "Попытка не найдена.")
    topic_id = sa.topic_id
    removed_number = sa.number
    db.execute(delete(Visit).where(
        Visit.group_id == group_id, Visit.student_id == student_id,
        Visit.topic_id == topic_id, Visit.number == removed_number,
    ))
    db.delete(sa)
    db.flush()
    for row in db.scalars(
        select(StudyAttempt)
        .where(StudyAttempt.group_id == group_id, StudyAttempt.student_id == student_id,
               StudyAttempt.topic_id == topic_id, StudyAttempt.number > removed_number)
        .order_by(StudyAttempt.number.asc())
    ):
        row.number -= 1
        db.flush()
    for visit in db.scalars(
        select(Visit)
        .where(Visit.group_id == group_id, Visit.student_id == student_id,
               Visit.topic_id == topic_id, Visit.number > removed_number)
        .order_by(Visit.number.asc())
    ):
        visit.number -= 1
        db.flush()
    db.commit()


@router.delete("/groups/{group_id}/students/{student_id}/study-topics/{slug}/attempts", status_code=204)
def reset_study_topic(group_id: UUID, student_id: UUID, slug: str, db: Db, user: Teacher, revision: int | None = None):
    require_membership(db, group_id, user.id, lock=True)
    subject = toe_subject(db)
    query = select(Topic.id).where(Topic.subject_id == subject.id, Topic.slug == slug)
    if revision is not None:
        query = query.where(Topic.revision == revision)
    topic_ids = list(db.scalars(query).all())
    if not topic_ids:
        raise HTTPException(404, "Блок не найден.")
    db.execute(delete(Visit).where(
        Visit.group_id == group_id, Visit.student_id == student_id, Visit.topic_id.in_(topic_ids)
    ))
    db.execute(delete(StudyAttempt).where(
        StudyAttempt.group_id == group_id, StudyAttempt.student_id == student_id, StudyAttempt.topic_id.in_(topic_ids)
    ))
    db.commit()


@router.delete("/groups/{group_id}/runs/{run_id}", status_code=204)
def reset_practice_run(group_id: UUID, run_id: UUID, db: Db, user: Teacher):
    require_membership(db, group_id, user.id, lock=True)
    run = db.scalar(select(TestRun).where(TestRun.id == run_id, TestRun.group_id == group_id))
    if run is None:
        raise HTTPException(404, "Прохождение расчёта не найдено.")
    db.execute(delete(ProgressEvent).where(ProgressEvent.run_id == run.id))
    db.execute(delete(Visit).where(Visit.run_id == run.id))
    db.execute(delete(RunDiagnostic).where(RunDiagnostic.run_id == run.id))
    db.execute(delete(Attempt).where(Attempt.run_id == run.id))
    db.delete(run)
    db.commit()
