"""Emociograma (spec 158): a lista do dia com a assinatura de cada um (SSMA) e o indicador agregado (todos)."""
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.emociograma.application.portal import efetivo_ativo
from app.modules.emociograma.domain.emociograma import ESTADOS, ORDEM, agrupar, contar, memoria_dia, pct
from app.modules.emociograma.infra.models import EmociogramaModel
from app.modules.lgpd.infra.models import EvidenciaAssinaturaModel
from app.shared.memoria import pacote
from app.shared.tempo import hoje_local

MEIO = {"facial": "Rosto", "desenho": "Na tela"}


def _do_dia(s: Session, obra_id: int, dia: date) -> list[EmociogramaModel]:
    return list(s.scalars(select(EmociogramaModel).where(EmociogramaModel.obra_id == obra_id, EmociogramaModel.data == dia)
                          .order_by(EmociogramaModel.hora)))


def lista(s: Session, obra_id: int, dia: date | None) -> dict:
    """Quem respondeu no dia, como está, a hora e a assinatura (meio, código da evidência) — e quem ainda não respondeu."""
    from app.modules.efetivo.infra.models import ColaboradorModel
    from app.modules.lideres.application.portal import FORA

    dia = dia or hoje_local()
    regs = _do_dia(s, obra_id, dia)
    evs = {e.id: e for e in s.scalars(select(EvidenciaAssinaturaModel).where(
        EvidenciaAssinaturaModel.id.in_([r.evidencia_id for r in regs if r.evidencia_id])))} if regs else {}
    responderam = {r.colaborador_id for r in regs}
    faltam = [{"id": p.id, "nome": p.nome, "matricula": p.matricula, "funcao": p.funcao}
              for p in s.scalars(select(ColaboradorModel).where(ColaboradorModel.obra_id == obra_id, ColaboradorModel.situacao.not_in(FORA))
                                 .order_by(ColaboradorModel.nome)) if p.id not in responderam]
    efetivo = len(faltam) + len(responderam)
    cont = contar([r.estado for r in regs])
    itens = []
    for r in regs:
        e = evs.get(r.evidencia_id)
        itens.append({"id": r.id, "colaborador_id": r.colaborador_id, "nome": r.nome, "matricula": r.matricula, "funcao": r.funcao,
                      "equipe": r.equipe, "setor": r.setor, "estado": r.estado, "rotulo": ESTADOS[r.estado]["rotulo"],
                      "hora": r.hora.isoformat(), "meio": r.meio, "meio_rotulo": MEIO.get(r.meio, r.meio),
                      "evidencia": {"id": e.id, "hash": e.hash, "tem_foto": bool(e.foto_tipo), "desenho": e.desenho,
                                    "distancia": e.distancia, "observacao": e.observacao} if e else None})
    return {"data": dia.isoformat(), "efetivo": efetivo, "contagem": cont, "respostas": len(regs), "itens": itens, "faltam": faltam,
            **pacote(memoria_dia("emo:dia", f"Emociograma de {dia.strftime('%d/%m/%Y')}", cont, efetivo, dia))}


def indicador(s: Session, obra_id: int, dias: int = 14, ate: date | None = None) -> dict:
    """Para todos os liberados: só números. Dia a dia (participação e cada estado) e, no último dia, por setor e por equipe —
    grupos com poucas respostas juntam em "Outros" para ninguém ser identificado."""
    ate = ate or hoje_local()
    de = ate - timedelta(days=max(1, min(dias, 90)) - 1)
    efetivo = efetivo_ativo(s, obra_id)
    regs = list(s.scalars(select(EmociogramaModel).where(EmociogramaModel.obra_id == obra_id, EmociogramaModel.data >= de,
                                                          EmociogramaModel.data <= ate)))
    por_dia: dict[date, list[str]] = {}
    for r in regs:
        por_dia.setdefault(r.data, []).append(r.estado)
    serie = []
    d = de
    while d <= ate:
        c = contar(por_dia.get(d, []))
        tot = sum(c.values())
        serie.append({"data": d.isoformat(), **c, "respostas": tot, "participacao": pct(tot, efetivo),
                      **{f"pct_{k}": pct(c[k], tot) for k in ORDEM}})
        d += timedelta(days=1)
    do_dia = [r for r in regs if r.data == ate]
    hoje = contar([r.estado for r in do_dia])
    periodo = contar([r.estado for r in regs])
    mems = [memoria_dia("emo:hoje", f"Emociograma de {ate.strftime('%d/%m/%Y')}", hoje, efetivo, ate)]
    return {"de": de.isoformat(), "ate": ate.isoformat(), "efetivo": efetivo, "hoje": {**hoje, "respostas": sum(hoje.values())},
            "periodo": {**periodo, "respostas": sum(periodo.values())}, "serie": serie,
            "por_setor": agrupar([(r.setor, r.estado) for r in do_dia]), "por_equipe": agrupar([(r.equipe, r.estado) for r in do_dia]),
            "estados": [{"estado": k, **ESTADOS[k]} for k in ORDEM], **pacote(*mems)}
