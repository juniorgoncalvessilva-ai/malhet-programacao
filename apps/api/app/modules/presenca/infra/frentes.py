"""Frente de serviço das leituras de presença (spec 168): a lista de frentes da obra, a frente do dia e as movimentações.
Usado pela tela (Presença do dia) e pela chamada de campo em Excel."""
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.presenca.domain.frentes import JANELA_DIAS, MovimentoFrente, frente_do_dia, frentes_por_dia, movimentos
from app.modules.presenca.infra.models import LeituraPresencaModel


def frentes_da_obra(s: Session, obra_id: int) -> dict[int, dict]:
    """Frentes de serviço da obra: área (CWA) com o Local, na ordem das Frentes."""
    from app.modules.frentes.infra.models import AreaFrenteModel, LocalFrenteModel

    linhas = s.execute(select(AreaFrenteModel, LocalFrenteModel).join(LocalFrenteModel, LocalFrenteModel.id == AreaFrenteModel.local_id)
                       .where(AreaFrenteModel.obra_id == obra_id)
                       .order_by(LocalFrenteModel.ordem, LocalFrenteModel.codigo, AreaFrenteModel.ordem, AreaFrenteModel.codigo))
    return {a.id: {"id": a.id, "codigo": a.codigo, "descricao": a.descricao, "local": f"{lc.codigo} · {lc.descricao}",
                   "ativo": bool(a.ativo and lc.ativo), "ordem": i}
            for i, (a, lc) in enumerate(linhas)}


def frente_por_pessoa(leituras: list[LeituraPresencaModel]) -> dict[int, int]:
    """colaborador → frente do dia (a da leitura mais recente com frente), das leituras de um dia."""
    grupos: dict[int, list] = {}
    for x in leituras:
        grupos.setdefault(x.colaborador_id, []).append((x.hora, x.area_id))
    return {cid: f for cid, ls in grupos.items() if (f := frente_do_dia(ls)) is not None}


def frentes_no_periodo(s: Session, obra_id: int, de: date, ate: date) -> dict[int, dict[date, int]]:
    """colaborador → {dia: frente do dia}, do dia `de` ao `ate` (só os dias com frente)."""
    linhas = s.execute(select(LeituraPresencaModel.colaborador_id, LeituraPresencaModel.data, LeituraPresencaModel.hora,
                              LeituraPresencaModel.area_id).where(
        LeituraPresencaModel.obra_id == obra_id, LeituraPresencaModel.area_id.is_not(None),
        LeituraPresencaModel.data >= de, LeituraPresencaModel.data <= ate))
    return frentes_por_dia([tuple(x) for x in linhas])


def movimentos_frente(s: Session, obra_id: int, de: date, ate: date) -> list[MovimentoFrente]:
    """Movimentações de frente com chegada entre `de` e `ate`, a partir das leituras com frente."""
    return movimentos(frentes_no_periodo(s, obra_id, de - timedelta(days=JANELA_DIAS), ate), de, ate)
