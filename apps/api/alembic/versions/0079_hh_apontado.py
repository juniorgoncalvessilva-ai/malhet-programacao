"""hh apontado por pessoa x atividade (spec 167)

Revision ID: 0079_hh_apontado
Revises: 0078_obra_setores
Create Date: 2026-12-18 14:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = '0079_hh_apontado'
down_revision: Union[str, Sequence[str], None] = '0078_obra_setores'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'hh_apontado',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('obra_id', sa.Integer(), nullable=False),
        sa.Column('data', sa.Date(), nullable=False),
        sa.Column('colaborador_id', sa.Integer(), nullable=False),
        sa.Column('linha_id', sa.Integer(), nullable=False),
        sa.Column('equipe_id', sa.Integer(), nullable=True),
        sa.Column('horas', sa.Float(), nullable=False),
        sa.Column('origem', sa.String(length=10), nullable=False),
        sa.Column('por', sa.String(length=150), nullable=False),
        sa.Column('atualizado_em', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['obra_id'], ['obra.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['colaborador_id'], ['colaborador.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['linha_id'], ['programacao_linha.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['equipe_id'], ['equipe.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('obra_id', 'data', 'colaborador_id', 'linha_id', name='uq_hh_apontado'),
    )
    op.create_index('ix_hh_apontado_dia', 'hh_apontado', ['obra_id', 'data'])
    op.create_index(op.f('ix_hh_apontado_obra_id'), 'hh_apontado', ['obra_id'])
    op.create_index(op.f('ix_hh_apontado_colaborador_id'), 'hh_apontado', ['colaborador_id'])
    op.create_index(op.f('ix_hh_apontado_linha_id'), 'hh_apontado', ['linha_id'])


def downgrade() -> None:
    op.drop_table('hh_apontado')
