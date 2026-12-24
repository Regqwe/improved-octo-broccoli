"""Store student vector diagrams on test runs and submitted attempts."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    json_type = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")
    op.add_column("test_runs", sa.Column("diagram", json_type, nullable=True))
    op.add_column("attempts", sa.Column("diagram", json_type, nullable=True))


def downgrade():
    op.drop_column("attempts", "diagram")
    op.drop_column("test_runs", "diagram")
