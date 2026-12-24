from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .course_queries import load_active_topics, load_levels
from .models import GroupMembership, StudyAttempt, Subject, Topic, User


def active_topics():
    return select(Topic).join(Subject).where(Subject.slug == "toe", Topic.study.is_not(None))


def study_overview(db: Session, group_id: UUID, student_id: UUID | None) -> dict:
    total = db.scalar(select(func.count()).select_from(GroupMembership).join(User).where(
        GroupMembership.group_id == group_id, User.role == "student"
    )) if student_id is None else 1
    # Separate attempts from people. Repeating a question cannot improve the first-response rate.
    a = StudyAttempt
    row = func.row_number().over(partition_by=(a.topic_id, a.student_id), order_by=a.number.desc())
    query = select(a.topic_id, a.number, a.correct, a.hinted, a.recorded_at, row.label("rank")).where(a.group_id == group_id)
    if student_id is not None:
        query = query.where(a.student_id == student_id)
    s = query.subquery().c
    summaries = db.execute(select(
        s.topic_id,
        func.count().label("attempts"),
        func.count().filter(s.correct).label("correct"),
        func.count().filter(s.hinted).label("hints"),
        func.count().filter(s.number == 1).label("participants"),
        func.count().filter(s.number == 1, s.correct).label("first_correct"),
        func.count().filter(s.rank == 1, s.correct).label("latest_correct"),
        func.count().filter(s.rank == 1, s.correct, ~s.hinted).label("without_hint"),
        func.max(s.recorded_at).label("last_at"),
    ).group_by(s.topic_id)).mappings()
    stats = {r["topic_id"]: {k: v for k, v in r.items() if k != "topic_id"} for r in summaries}
    chunks = []
    for _active, topic in load_active_topics(db):
        content = topic.study
        chunks.append({"slug": topic.slug, "revision": topic.revision, "level": content["level"], "title": topic.title,
                       "summary": topic.summary, "pages": content["pages"], "formula": content["formula"],
                       "stats": stats.get(topic.id)})
    levels = [{k: v for k, v in lvl.items() if k != "position"} for lvl in load_levels(db)]
    return {"levels": levels, "chunks": chunks, "total": total}


def attempts_for(group_id: UUID, topic_id: UUID, student_id: UUID):
    return select(StudyAttempt).where(StudyAttempt.group_id == group_id, StudyAttempt.topic_id == topic_id,
                                       StudyAttempt.student_id == student_id)
