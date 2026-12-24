"""Versioned diagnostics and per-page activity. Original submissions remain immutable."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    data = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")
    op.create_table(
        "activity_visits",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("run_id", sa.Uuid(), sa.ForeignKey("test_runs.id")),
        sa.Column("topic_id", sa.Uuid(), sa.ForeignKey("topics.id")),
        sa.Column("opened_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("state", sa.String(12), nullable=False),
        sa.Column("start_observed", sa.Boolean(), nullable=False),
        sa.Column("first_input_ms", sa.Integer()),
        sa.Column("submit_ms", sa.Integer()),
        sa.Column("step_ms", data, nullable=False),
        *(sa.Column(name, sa.Integer(), nullable=False) for name in (
            "number", "seq", "elapsed_ms", "active_ms", "hidden_ms", "switches", "edits",
            "hints", "materials", "rejections", "submit_clicks")),
        sa.ForeignKeyConstraint(["group_id", "student_id"], ["group_memberships.group_id", "group_memberships.user_id"]),
        sa.CheckConstraint("(run_id IS NULL AND topic_id IS NOT NULL AND number > 0) OR "
                           "(run_id IS NOT NULL AND topic_id IS NULL AND number = 1)", name="activity_scope"),
        sa.CheckConstraint("active_ms >= 0 AND hidden_ms >= 0 AND active_ms + hidden_ms <= elapsed_ms",
                           name="activity_time"),
    )
    op.create_index("ix_visit_scope", "activity_visits", ["group_id", "student_id", "topic_id", "number"])
    op.create_index("ix_activity_visits_run_id", "activity_visits", ["run_id"])
    op.create_table(
        "run_diagnostics",
        sa.Column("run_id", sa.Uuid(), sa.ForeignKey("attempts.run_id"), primary_key=True),
        sa.Column("rule", sa.String(40), nullable=False),
        sa.Column("checked", sa.Integer(), nullable=False),
        sa.Column("correct", sa.Integer(), nullable=False),
        sa.Column("first_error", sa.String(40)),
        sa.Column("mistakes", data, nullable=False),
    )
    # The regular seed pass backfills earlier submissions, including after offline SQL upgrades.


def downgrade():
    op.drop_table("run_diagnostics")
    op.drop_table("activity_visits")
