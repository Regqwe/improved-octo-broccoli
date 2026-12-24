"""Teacher-editable course catalog, active study blocks, and student reviews."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    json_type = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")
    op.create_table(
        "course_levels",
        sa.Column("subject_id", sa.Uuid(), sa.ForeignKey("subjects.id"), primary_key=True),
        sa.Column("id", sa.String(20), primary_key=True),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("short", sa.String(80), nullable=False),
        sa.Column("requires", json_type, nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
    )
    op.create_table(
        "course_documents",
        sa.Column("subject_id", sa.Uuid(), sa.ForeignKey("subjects.id"), primary_key=True),
        sa.Column("key", sa.String(40), primary_key=True),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(40), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("slug", sa.String(80), nullable=False),
        sa.Column("pages", sa.Integer(), nullable=False),
        sa.Column("archived", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.CheckConstraint("kind IN ('lecture', 'practice', 'lab')", name="course_document_kind"),
        sa.CheckConstraint("pages >= 1", name="positive_document_pages"),
        sa.UniqueConstraint("subject_id", "slug", name="course_document_slug"),
    )
    op.create_table(
        "active_topics",
        sa.Column("subject_id", sa.Uuid(), sa.ForeignKey("subjects.id"), primary_key=True),
        sa.Column("slug", sa.String(80), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["subject_id", "slug", "revision"],
            ["topics.subject_id", "topics.slug", "topics.revision"],
            name="active_topic_version",
        ),
    )
    op.create_table(
        "student_reviews",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("group_id", sa.Uuid(), sa.ForeignKey("teaching_groups.id"), nullable=False),
        sa.Column("student_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("target_key", sa.String(100), nullable=False),
        sa.Column("grade", sa.String(40)),
        sa.Column("comment", sa.Text(), nullable=False),
        sa.Column("updated_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("kind IN ('overall', 'study', 'practice')", name="student_review_kind"),
        sa.UniqueConstraint("group_id", "student_id", "kind", "target_key", name="student_review_target"),
    )


def downgrade():
    op.drop_table("student_reviews")
    op.drop_table("active_topics")
    op.drop_table("course_documents")
    op.drop_table("course_levels")
