"""Versioned self-checks and group-scoped formative attempts."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("topics", sa.Column("study", sa.JSON().with_variant(postgresql.JSONB(), "postgresql")))
    op.create_table(
        "study_attempts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("topic_id", sa.Uuid(), sa.ForeignKey("topics.id"), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("answer", sa.String(200), nullable=False),
        sa.Column("correct", sa.Boolean(), nullable=False),
        sa.Column("hinted", sa.Boolean(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["group_id", "student_id"], ["group_memberships.group_id", "group_memberships.user_id"]),
        sa.UniqueConstraint("group_id", "topic_id", "student_id", "number", name="study_attempt_number"),
        sa.CheckConstraint("number > 0", name="positive_study_attempt"),
    )


def downgrade() -> None:
    op.drop_table("study_attempts")
    op.drop_column("topics", "study")
