"""obra setores (spec 167)

Revision ID: 0078_obra_setores
Revises: 0077_ultima_rota
Create Date: 2026-12-18 10:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = '0078_obra_setores'
down_revision: Union[str, Sequence[str], None] = '0077_ultima_rota'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # None = todos os setores: as obras de hoje não mudam
    op.add_column('obra', sa.Column('setores', postgresql.JSONB(astext_type=sa.Text()), nullable=True))


def downgrade() -> None:
    op.drop_column('obra', 'setores')
