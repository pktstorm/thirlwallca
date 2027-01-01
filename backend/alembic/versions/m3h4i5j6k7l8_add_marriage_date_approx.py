"""mark marriages whose day isn't known

Revision ID: m3h4i5j6k7l8
Revises: l2g3h4i5j6k7
Create Date: 2027-01-01

"""
from typing import Sequence, Union
from alembic import op

revision: str = "m3h4i5j6k7l8"
down_revision: Union[str, None] = "l2g3h4i5j6k7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE relationships ADD COLUMN IF NOT EXISTS marriage_date_approx BOOLEAN NOT NULL DEFAULT false")
    # The import saved a year on its own as 1 January, with nothing to say so
    op.execute("""
        UPDATE relationships SET marriage_date_approx = true
        WHERE EXTRACT(month FROM marriage_date) = 1 AND EXTRACT(day FROM marriage_date) = 1
    """)


def downgrade() -> None:
    op.execute("ALTER TABLE relationships DROP COLUMN IF EXISTS marriage_date_approx")
