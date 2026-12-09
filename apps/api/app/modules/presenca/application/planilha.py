"""Presença e faltas do dia vindas da planilha do efetivo diário (spec 165).

A planilha do RDO diz, para cada pessoa, se trabalhou no dia (PRESENTE, NOITE, abono, home office) ou não (falta com o motivo,
férias, treinamento, afastado). Vira o mesmo registro do campo:
- trabalhou → leitura `planilha` no dia (id_local `planilha-AAAA-MM-DD-<id>`, idempotente), às 23:59 de Brasília para que
  qualquer leitura de crachá/rosto do dia continue sendo a válida (vale a mais cedo, spec 069); a falta do dia sai;
- não trabalhou → falta com o motivo (`presenca_falta`, por "planilha do efetivo"); se o crachá/rosto foi lido no dia, a
  leitura é prova e prevalece (conta em `cracha_prevaleceu`); a presença da própria planilha (reimportação corrigida) sai.
Falta lançada pelo apontador não é trocada pela planilha.
"""
from dataclasses import dataclass
from datetime import date, datetime, time

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.modules.presenca.application import manual
from app.modules.presenca.domain.apontamento import Falta
from app.modules.presenca.infra.models import FaltaModel, LeituraPresencaModel
from app.shared.tempo import FUSO_OBRA

MEIO = "planilha"
POR = "planilha do efetivo"


@dataclass(frozen=True)
class DiaPlanilha:
    colaborador_id: int
    presente: bool
    rotulo: str  # Presente, Noite, Falta…
    motivo: str | None = None
    observacao: str | None = None


def e_prova(lt: LeituraPresencaModel) -> bool:
    """Leitura que é prova de presença: crachá, código, rosto. Marcação à mão do apontador e planilha não são."""
    if lt.meio == MEIO:
        return False
    return not (lt.meio == "manual" and (lt.registrado_por or "").startswith(manual.PREFIXO))


def aplicar(s: Session, obra_id: int, dia: date, itens: list[DiaPlanilha], arquivo: str) -> dict:
    ids = [i.colaborador_id for i in itens]
    leituras: dict[int, list[LeituraPresencaModel]] = {}
    for lt in s.scalars(select(LeituraPresencaModel).where(LeituraPresencaModel.obra_id == obra_id, LeituraPresencaModel.data == dia,
                                                           LeituraPresencaModel.colaborador_id.in_(ids))):
        leituras.setdefault(lt.colaborador_id, []).append(lt)
    faltas = {f.colaborador_id: f for f in s.scalars(select(FaltaModel).where(
        FaltaModel.obra_id == obra_id, FaltaModel.data == dia, FaltaModel.colaborador_id.in_(ids)))}
    hora = datetime.combine(dia, time(23, 59), FUSO_OBRA)
    r = {"presencas": 0, "faltas": 0, "ja_tinham_presenca": 0, "cracha_prevaleceu": 0, "falta_do_apontador": 0}
    for it in itens:
        lts = leituras.get(it.colaborador_id, [])
        if it.presente:
            f = faltas.get(it.colaborador_id)
            if f is not None:
                s.delete(f)
            if any(lt.meio != MEIO for lt in lts):
                r["ja_tinham_presenca"] += 1
            s.execute(insert(LeituraPresencaModel).values(
                obra_id=obra_id, id_local=f"planilha-{dia.isoformat()}-{it.colaborador_id}", colaborador_id=it.colaborador_id,
                data=dia, hora=hora, meio=MEIO, equipe_id=None, dispositivo=arquivo[:120],
                registrado_por=f"{POR} · {it.rotulo}"[:80], valida=not lts,
            ).on_conflict_do_update(constraint="uq_presenca_id_local", set_={"registrado_por": f"{POR} · {it.rotulo}"[:80]}))
            r["presencas"] += 1
            continue
        if any(e_prova(lt) for lt in lts):
            f = faltas.get(it.colaborador_id)
            if f is not None and (f.por or "").startswith(POR):
                s.delete(f)  # a falta que a planilha lançou antes sai: o crachá provou a presença
            r["cracha_prevaleceu"] += 1
            continue
        for lt in lts:
            if lt.meio == MEIO:
                s.delete(lt)
        f = faltas.get(it.colaborador_id)
        if f is not None and not (f.por or "").startswith(POR):
            r["falta_do_apontador"] += 1
            continue
        falta = Falta(it.motivo or "nao_compareceu", it.observacao or ("planilha do efetivo" if it.motivo == "outro" else None))
        if f is None:
            f = FaltaModel(obra_id=obra_id, colaborador_id=it.colaborador_id, data=dia)
            s.add(f)
        f.motivo, f.observacao, f.por = falta.motivo, falta.observacao, POR
        r["faltas"] += 1
    s.flush()
    # a mais cedo do dia vale (spec 069): a planilha (23:59) só vale para quem não teve outra leitura
    for cid in {it.colaborador_id for it in itens if it.presente}:
        manual._revalidar(s, obra_id, cid, dia)
    s.flush()
    return r


def remover_do_dia(s: Session, obra_id: int, dia: date) -> None:
    """Tira o que a planilha lançou no dia (usado nos testes e para refazer a importação do dia do zero)."""
    s.execute(delete(LeituraPresencaModel).where(LeituraPresencaModel.obra_id == obra_id, LeituraPresencaModel.data == dia,
                                                 LeituraPresencaModel.meio == MEIO))
    s.execute(delete(FaltaModel).where(FaltaModel.obra_id == obra_id, FaltaModel.data == dia, FaltaModel.por == POR))
