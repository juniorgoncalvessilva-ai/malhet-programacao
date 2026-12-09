"""Indicador de ausências do período (spec 164): carrega presenças válidas, faltas e o efetivo da obra e entrega ao domínio."""
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.efetivo.infra.models import ColaboradorModel
from app.modules.presenca.application.apontamento import FORA, equipe_da_pessoa, equipes_ativas
from app.modules.presenca.domain.ausencias import Pessoa, ranking, validar_periodo
from app.modules.presenca.infra.models import FaltaModel, LeituraPresencaModel
from app.shared.tempo import hoje_local


def indicador(s: Session, obra_id: int, de: date | None = None, ate: date | None = None, equipe_id: int | None = None) -> dict:
    ate = ate or hoje_local()
    de = de or ate - timedelta(days=29)
    validar_periodo(de, ate)
    equipes = equipes_ativas(s, obra_id)
    pessoas = []
    for x in s.scalars(select(ColaboradorModel).where(ColaboradorModel.obra_id == obra_id).order_by(ColaboradorModel.nome)):
        # quem saiu antes do período não conta; desmobilizado sem data de saída também não
        if x.situacao in FORA and not (x.demissao and x.demissao >= de):
            continue
        e = equipe_da_pessoa(equipes, x)
        if equipe_id is not None and (e is None or e.id != equipe_id):
            continue
        pessoas.append(Pessoa(x.id, x.nome, x.matricula, x.funcao, e.nome if e else None, x.admissao, x.demissao))
    L = LeituraPresencaModel
    presentes = {(c, d) for c, d in s.execute(select(L.colaborador_id, L.data).where(
        L.obra_id == obra_id, L.data >= de, L.data <= ate, L.valida.is_(True)))}
    F = FaltaModel
    faltas = {(c, d): m for c, d, m in s.execute(select(F.colaborador_id, F.data, F.motivo).where(
        F.obra_id == obra_id, F.data >= de, F.data <= ate))}
    # dias trabalhados contam a obra toda, mesmo filtrando uma equipe (o dia em que a obra trabalhou vale para todos)
    out = ranking(pessoas, presentes, faltas, de, ate)
    out["equipes"] = [{"id": e.id, "nome": e.nome} for e in equipes]
    out["equipe_id"] = equipe_id
    return out
