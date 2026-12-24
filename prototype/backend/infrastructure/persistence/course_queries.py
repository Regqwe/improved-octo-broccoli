"""Database-backed readers for active levels, study chunks, and course documents."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import ActiveTopic, CourseDocument, CourseLevel, Subject, Topic


def toe_subject(db: Session) -> Subject:
    subject = db.scalar(select(Subject).where(Subject.slug == "toe"))
    if subject is None:
        raise RuntimeError("Предмет ТОЭ не инициализирован.")
    return subject


def load_levels(db: Session) -> list[dict]:
    subject = toe_subject(db)
    rows = db.scalars(
        select(CourseLevel)
        .where(CourseLevel.subject_id == subject.id)
        .order_by(CourseLevel.position, CourseLevel.id)
    ).all()
    return [
        {"id": row.id, "title": row.title, "short": row.short,
         "requires": list(row.requires), "note": row.note, "position": row.position}
        for row in rows
    ]


def load_active_topics(db: Session) -> list[tuple[ActiveTopic, Topic]]:
    subject = toe_subject(db)
    rows = db.execute(
        select(ActiveTopic, Topic)
        .join(Topic, (Topic.subject_id == ActiveTopic.subject_id) &
                     (Topic.slug == ActiveTopic.slug) &
                     (Topic.revision == ActiveTopic.revision))
        .where(ActiveTopic.subject_id == subject.id)
        .order_by(ActiveTopic.position, ActiveTopic.slug)
    ).all()
    return [(active, topic) for active, topic in rows]


def load_active_topic(db: Session, slug: str) -> Topic | None:
    subject = db.scalar(select(Subject).where(Subject.slug == "toe"))
    if subject is None:
        return None
    return db.scalar(
        select(Topic)
        .join(ActiveTopic, (Topic.subject_id == ActiveTopic.subject_id) &
                           (Topic.slug == ActiveTopic.slug) &
                           (Topic.revision == ActiveTopic.revision))
        .where(ActiveTopic.subject_id == subject.id, ActiveTopic.slug == slug, Topic.study.is_not(None))
    )


def load_documents(db: Session, *, include_archived: bool = False) -> list[CourseDocument]:
    subject = toe_subject(db)
    query = select(CourseDocument).where(CourseDocument.subject_id == subject.id)
    if not include_archived:
        query = query.where(CourseDocument.archived.is_(False))
    return list(db.scalars(query.order_by(CourseDocument.position, CourseDocument.key)).all())
