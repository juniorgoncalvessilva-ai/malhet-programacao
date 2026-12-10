"""Trocar o crachá de uma pessoa leva junto as equipes (membro e encarregado) — spec 166.

O crachá é a chave da pessoa na equipe (layout do Simova). Ao trocar o provisório (PROV…) pelo da contratante, ou corrigir um
crachá digitado, as equipes da obra passam a apontar o número novo; nada sai da equipe."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.efetivo.domain.efetivo import cracha_provisorio
from app.modules.efetivo.infra.gateway import codigo_normal
from app.modules.efetivo.infra.models import ColaboradorModel
from app.modules.equipes.infra.models import EquipeMembroModel, EquipeModel


def numero_livre(s: Session, obra_id: int, numero: str | None, dono_id: int) -> bool:
    """O número (normalizado) não é crachá, matrícula nem crachá Vale de outra pessoa da obra."""
    n = codigo_normal(numero)
    if not n:
        return False
    for m in s.scalars(select(ColaboradorModel).where(ColaboradorModel.obra_id == obra_id, ColaboradorModel.id != dono_id)):
        if n in {codigo_normal(m.cracha), codigo_normal(m.matricula), codigo_normal(m.cracha_vale)}:
            return False
    return True


def trocar_cracha(s: Session, obra_id: int, m: ColaboradorModel, novo: str | None) -> None:
    antigo = m.cracha
    if antigo and novo and antigo != novo:
        equipes = select(EquipeModel.id).where(EquipeModel.obra_id == obra_id)
        for mb in s.scalars(select(EquipeMembroModel).where(EquipeMembroModel.equipe_id.in_(equipes),
                                                            EquipeMembroModel.cracha == antigo)):
            mb.cracha = novo
        for e in s.scalars(select(EquipeModel).where(EquipeModel.obra_id == obra_id, EquipeModel.encarregado_cracha == antigo)):
            e.encarregado_cracha = novo
    m.cracha = novo


def efetivar_provisorio(s: Session, obra_id: int, m: ColaboradorModel, candidato: str | None) -> bool:
    """Pessoa com crachá provisório recebe o da contratante (o da planilha ou o crachá Vale), se o número for livre."""
    if not cracha_provisorio(m.cracha) or not candidato or cracha_provisorio(candidato):
        return False
    if not numero_livre(s, obra_id, candidato, m.id):
        return False
    trocar_cracha(s, obra_id, m, str(candidato).strip()[:20])
    return True
