"""frente de serviço na leitura de presença (spec 168)

Revision ID: 0080_presenca_frente
Revises: 0079_hh_apontado
Create Date: 2026-12-22 09:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = '0080_presenca_frente'
down_revision: Union[str, Sequence[str], None] = '0079_hh_apontado'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('presenca_leitura', sa.Column('area_id', sa.Integer(), nullable=True))
    op.create_foreign_key('fk_presenca_leitura_area', 'presenca_leitura', 'area_frente', ['area_id'], ['id'], ondelete='SET NULL')


def downgrade() -> None:
    op.drop_constraint('fk_presenca_leitura_area', 'presenca_leitura', type_='foreignkey')
    op.drop_column('presenca_leitura', 'area_id')
