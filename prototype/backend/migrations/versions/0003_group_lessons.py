"""Each group has its own ordered lesson plan."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "lessons",
        sa.Column("group_id", sa.Uuid(), sa.ForeignKey("teaching_groups.id"), primary_key=True),
        sa.Column("number", sa.Integer(), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("content", sa.JSON().with_variant(postgresql.JSONB(), "postgresql"), nullable=False),
        sa.CheckConstraint("number > 0 AND revision > 0", name="positive_lesson_version"),
    )


def downgrade():
    op.drop_table("lessons")
