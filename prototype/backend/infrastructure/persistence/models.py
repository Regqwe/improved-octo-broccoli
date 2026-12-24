from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer, JSON, String, Text, UniqueConstraint, Uuid, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.types import TypeDecorator


class UTCDateTime(TypeDecorator[datetime]):
    """SQLite returns naive timestamps even for timezone=True. All stored times are UTC."""
    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None or value.tzinfo is None:
            return value
        return value.astimezone(UTC)

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


class Base(DeclarativeBase):
    type_annotation_map = {
        datetime: UTCDateTime(),
        dict[str, Any]: JSON().with_variant(JSONB(), "postgresql"),
        list[str]: JSON().with_variant(JSONB(), "postgresql"),
    }


class Entity:
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)


class User(Entity, Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("role IN ('teacher', 'student')", name="user_role"),)

    login: Mapped[str] = mapped_column(String(80), unique=True)
    display_name: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(12))
    password_hash: Mapped[str | None] = mapped_column(String(180))


class LoginSession(Base):
    __tablename__ = "login_sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(index=True)


class TeachingGroup(Entity, Base):
    __tablename__ = "teaching_groups"

    code: Mapped[str] = mapped_column(String(40), unique=True)


class GroupMembership(Base):
    __tablename__ = "group_memberships"
    __table_args__ = (UniqueConstraint("group_id", "roster_number", name="group_roster_number"),)

    group_id: Mapped[UUID] = mapped_column(ForeignKey("teaching_groups.id"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True, index=True)
    roster_number: Mapped[int | None]


class Lesson(Base):
    __tablename__ = "lessons"
    __table_args__ = (
        CheckConstraint("number > 0 AND revision > 0", name="positive_lesson_version"),
    )

    group_id: Mapped[UUID] = mapped_column(ForeignKey("teaching_groups.id"), primary_key=True)
    number: Mapped[int] = mapped_column(primary_key=True)
    revision: Mapped[int]
    content: Mapped[dict[str, Any]]


class Subject(Entity, Base):
    __tablename__ = "subjects"

    slug: Mapped[str] = mapped_column(String(80), unique=True)
    title: Mapped[str] = mapped_column(String(200))


class Topic(Entity, Base):
    __tablename__ = "topics"
    __table_args__ = (UniqueConstraint("subject_id", "slug", "revision", name="topic_revision"),)

    subject_id: Mapped[UUID] = mapped_column(ForeignKey("subjects.id"))
    slug: Mapped[str] = mapped_column(String(80))
    revision: Mapped[int]
    title: Mapped[str] = mapped_column(String(200))
    summary: Mapped[str] = mapped_column(Text)
    study: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql")
    )


class StudyAttempt(Entity, Base):
    __tablename__ = "study_attempts"
    __table_args__ = (
        ForeignKeyConstraint(["group_id", "student_id"], ["group_memberships.group_id", "group_memberships.user_id"]),
        UniqueConstraint("group_id", "topic_id", "student_id", "number", name="study_attempt_number"),
        CheckConstraint("number > 0", name="positive_study_attempt"),
    )

    group_id: Mapped[UUID] = mapped_column(Uuid)
    student_id: Mapped[UUID] = mapped_column(Uuid)
    topic_id: Mapped[UUID] = mapped_column(ForeignKey("topics.id"))
    number: Mapped[int]
    answer: Mapped[str] = mapped_column(String(200))
    correct: Mapped[bool]
    hinted: Mapped[bool]
    recorded_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Material(Entity, Base):
    __tablename__ = "materials"
    __table_args__ = (UniqueConstraint("subject_id", "slug", "revision", name="material_revision"),)

    subject_id: Mapped[UUID] = mapped_column(ForeignKey("subjects.id"))
    slug: Mapped[str] = mapped_column(String(80))
    revision: Mapped[int]
    title: Mapped[str] = mapped_column(String(200))
    origin_url: Mapped[str] = mapped_column(Text)
    source_locator: Mapped[str] = mapped_column(String(200))
    storage_key: Mapped[str | None] = mapped_column(String(200))
    sha256: Mapped[str | None] = mapped_column(String(64))
    media_type: Mapped[str | None] = mapped_column(String(80))
    teacher_only: Mapped[bool] = mapped_column(default=False)


class Lecture(Entity, Base):
    __tablename__ = "lectures"
    __table_args__ = (UniqueConstraint("subject_id", "slug", "revision", name="lecture_revision"),)

    subject_id: Mapped[UUID] = mapped_column(ForeignKey("subjects.id"))
    material_id: Mapped[UUID] = mapped_column(ForeignKey("materials.id"))
    slug: Mapped[str] = mapped_column(String(80))
    revision: Mapped[int]
    title: Mapped[str] = mapped_column(String(200))
    summary: Mapped[str] = mapped_column(Text)


class LectureBlock(Entity, Base):
    __tablename__ = "lecture_blocks"
    __table_args__ = (UniqueConstraint("lecture_id", "position", name="lecture_block_position"),)

    lecture_id: Mapped[UUID] = mapped_column(ForeignKey("lectures.id"))
    topic_id: Mapped[UUID | None] = mapped_column(ForeignKey("topics.id"))
    position: Mapped[int]
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    source_locator: Mapped[str] = mapped_column(String(200))


class Practice(Entity, Base):
    __tablename__ = "practices"
    __table_args__ = (UniqueConstraint("subject_id", "slug", "revision", name="practice_revision"),)

    subject_id: Mapped[UUID] = mapped_column(ForeignKey("subjects.id"))
    topic_id: Mapped[UUID] = mapped_column(ForeignKey("topics.id"))
    slug: Mapped[str] = mapped_column(String(80))
    revision: Mapped[int]
    title: Mapped[str] = mapped_column(String(200))
    summary: Mapped[str] = mapped_column(Text)
    content: Mapped[dict[str, Any]]


class PracticeMaterial(Base):
    __tablename__ = "practice_materials"
    __table_args__ = (UniqueConstraint("practice_id", "position", name="practice_material_position"),)

    practice_id: Mapped[UUID] = mapped_column(ForeignKey("practices.id"), primary_key=True)
    material_id: Mapped[UUID] = mapped_column(ForeignKey("materials.id"), primary_key=True)
    position: Mapped[int]


class TestVersion(Entity, Base):
    __tablename__ = "test_versions"
    __table_args__ = (UniqueConstraint("practice_id", "revision", name="practice_test_revision"),)

    practice_id: Mapped[UUID] = mapped_column(ForeignKey("practices.id"))
    revision: Mapped[int]
    title: Mapped[str] = mapped_column(String(200))
    schema: Mapped[dict[str, Any]]


class Variant(Entity, Base):
    __tablename__ = "variants"
    __table_args__ = (
        UniqueConstraint("test_version_id", "number", name="test_variant_number"),
        UniqueConstraint("test_version_id", "fingerprint", name="test_variant_fingerprint"),
        UniqueConstraint("test_version_id", "id", name="test_variant_id"),
    )

    test_version_id: Mapped[UUID] = mapped_column(ForeignKey("test_versions.id"))
    number: Mapped[int]
    generator_version: Mapped[int]
    fingerprint: Mapped[str] = mapped_column(String(64))
    parameters: Mapped[dict[str, Any]]


class Assignment(Entity, Base):
    __tablename__ = "assignments"
    __table_args__ = (
        UniqueConstraint("group_id", "test_version_id", name="group_test_assignment"),
        UniqueConstraint("id", "group_id", "test_version_id", name="assignment_run_scope"),
    )

    group_id: Mapped[UUID] = mapped_column(ForeignKey("teaching_groups.id"))
    test_version_id: Mapped[UUID] = mapped_column(ForeignKey("test_versions.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class TestRun(Entity, Base):
    __tablename__ = "test_runs"
    __table_args__ = (
        ForeignKeyConstraint(["assignment_id", "group_id", "test_version_id"], ["assignments.id", "assignments.group_id", "assignments.test_version_id"]),
        ForeignKeyConstraint(["group_id", "student_id"], ["group_memberships.group_id", "group_memberships.user_id"]),
        ForeignKeyConstraint(["test_version_id", "variant_id"], ["variants.test_version_id", "variants.id"]),
        UniqueConstraint("assignment_id", "student_id", name="assignment_student_run"),
        UniqueConstraint("assignment_id", "variant_id", name="assignment_variant_run"),
    )

    assignment_id: Mapped[UUID] = mapped_column(Uuid)
    group_id: Mapped[UUID] = mapped_column(Uuid)
    test_version_id: Mapped[UUID] = mapped_column(Uuid)
    student_id: Mapped[UUID] = mapped_column(Uuid, index=True)
    variant_id: Mapped[UUID] = mapped_column(Uuid)
    draft: Mapped[dict[str, Any]] = mapped_column(default=dict)
    diagram: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql"),
        default=None,
    )
    revision: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Attempt(Entity, Base):
    __tablename__ = "attempts"

    run_id: Mapped[UUID] = mapped_column(ForeignKey("test_runs.id"), unique=True)
    answers: Mapped[dict[str, Any]]
    diagram: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql"),
        default=None,
    )
    submitted_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Visit(Base):
    """One cumulative browser observation per page instance and attempt."""
    __tablename__ = "activity_visits"
    __table_args__ = (
        ForeignKeyConstraint(["group_id", "student_id"], ["group_memberships.group_id", "group_memberships.user_id"]),
        CheckConstraint("(run_id IS NULL AND topic_id IS NOT NULL AND number > 0) OR "
                        "(run_id IS NOT NULL AND topic_id IS NULL AND number = 1)", name="activity_scope"),
        CheckConstraint("active_ms >= 0 AND hidden_ms >= 0 AND active_ms + hidden_ms <= elapsed_ms", name="activity_time"),
        Index("ix_visit_scope", "group_id", "student_id", "topic_id", "number"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    group_id: Mapped[UUID] = mapped_column(Uuid)
    student_id: Mapped[UUID] = mapped_column(Uuid)
    run_id: Mapped[UUID | None] = mapped_column(ForeignKey("test_runs.id"), index=True)
    topic_id: Mapped[UUID | None] = mapped_column(ForeignKey("topics.id"))
    number: Mapped[int]
    seq: Mapped[int]
    opened_at: Mapped[datetime]
    updated_at: Mapped[datetime]
    state: Mapped[str] = mapped_column(String(12))
    start_observed: Mapped[bool]
    elapsed_ms: Mapped[int]
    active_ms: Mapped[int]
    hidden_ms: Mapped[int]
    first_input_ms: Mapped[int | None]
    submit_ms: Mapped[int | None]
    switches: Mapped[int]
    edits: Mapped[int]
    hints: Mapped[int]
    materials: Mapped[int]
    rejections: Mapped[int]
    submit_clicks: Mapped[int]
    step_ms: Mapped[dict[str, Any]]


class RunDiagnostic(Base):
    __tablename__ = "run_diagnostics"

    run_id: Mapped[UUID] = mapped_column(ForeignKey("attempts.run_id"), primary_key=True)
    rule: Mapped[str] = mapped_column(String(40))
    checked: Mapped[int]
    correct: Mapped[int]
    first_error: Mapped[str | None] = mapped_column(String(40))
    mistakes: Mapped[dict[str, Any]]


class ProgressEvent(Entity, Base):
    __tablename__ = "progress_events"
    __table_args__ = (
        UniqueConstraint("run_id", "event_key", name="run_event_key"),
        CheckConstraint("kind IN ('test_opened', 'field_filled', 'field_changed', 'step_completed', 'input_rejected', 'test_submitted')", name="progress_event_kind"),
    )

    run_id: Mapped[UUID] = mapped_column(ForeignKey("test_runs.id"))
    event_key: Mapped[str] = mapped_column(String(110))
    kind: Mapped[str] = mapped_column(String(30))
    step_key: Mapped[str | None] = mapped_column(String(40))
    field_key: Mapped[str | None] = mapped_column(String(40))
    revision: Mapped[int]
    recorded_at: Mapped[datetime] = mapped_column(server_default=func.now())


class CourseLevel(Base):
    __tablename__ = "course_levels"

    subject_id: Mapped[UUID] = mapped_column(ForeignKey("subjects.id"), primary_key=True)
    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    position: Mapped[int]
    title: Mapped[str] = mapped_column(String(200))
    short: Mapped[str] = mapped_column(String(80))
    requires: Mapped[list[str]] = mapped_column(default=list)
    note: Mapped[str] = mapped_column(Text, default="")


class CourseDocument(Base):
    __tablename__ = "course_documents"
    __table_args__ = (
        CheckConstraint("kind IN ('lecture', 'practice', 'lab')", name="course_document_kind"),
        CheckConstraint("pages >= 1", name="positive_document_pages"),
        UniqueConstraint("subject_id", "slug", name="course_document_slug"),
    )

    subject_id: Mapped[UUID] = mapped_column(ForeignKey("subjects.id"), primary_key=True)
    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    position: Mapped[int]
    code: Mapped[str] = mapped_column(String(40))
    kind: Mapped[str] = mapped_column(String(16))
    slug: Mapped[str] = mapped_column(String(80))
    pages: Mapped[int]
    archived: Mapped[bool] = mapped_column(Boolean, default=False)


class ActiveTopic(Base):
    __tablename__ = "active_topics"
    __table_args__ = (
        ForeignKeyConstraint(
            ["subject_id", "slug", "revision"],
            ["topics.subject_id", "topics.slug", "topics.revision"],
            name="active_topic_version",
        ),
    )

    subject_id: Mapped[UUID] = mapped_column(ForeignKey("subjects.id"), primary_key=True)
    slug: Mapped[str] = mapped_column(String(80), primary_key=True)
    revision: Mapped[int]
    position: Mapped[int]


class StudentReview(Entity, Base):
    __tablename__ = "student_reviews"
    __table_args__ = (
        CheckConstraint("kind IN ('overall', 'study', 'practice')", name="student_review_kind"),
        UniqueConstraint("group_id", "student_id", "kind", "target_key", name="student_review_target"),
    )

    group_id: Mapped[UUID] = mapped_column(ForeignKey("teaching_groups.id"))
    student_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    kind: Mapped[str] = mapped_column(String(16))
    target_key: Mapped[str] = mapped_column(String(100))
    grade: Mapped[str | None] = mapped_column(String(40))
    comment: Mapped[str] = mapped_column(Text, default="")
    updated_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    updated_at: Mapped[datetime] = mapped_column(default=lambda: datetime.now(UTC))
