"""Chamada de campo (spec 153): o resultado do apontamento da presença no modelo da obra — por equipe, a semana de segunda a
sábado com manhã/tarde e um código por dia, VISTO, informações adicionais e o resumo da chamada.

Códigos: P presente (leitura válida do dia: crachá, rosto, código ou apontada), F falta (o motivo vai nas informações
adicionais), E presente mas emprestado a outra equipe (aparece na equipe que recebeu como P), "-" antes da admissão; vazio =
sem apontamento (ou dia depois do escolhido)."""
from dataclasses import dataclass
from datetime import date, timedelta

DIAS_SEMANA = ("Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo")
MESES = ("JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO")
LEGENDA = (("P", "Presente (crachá, rosto, código ou apontado pelo apontador)"),
           ("F", "Falta (motivo nas informações adicionais)"),
           ("E", "Presente, emprestado a outra equipe no dia (conta na equipe que recebeu)"),
           ("-", "Antes da admissão"),
           ("", "Sem apontamento"))


def semana(dia: date) -> list[date]:
    """Segunda a sábado da semana do dia (como a chamada da obra); domingo entra só se o dia escolhido for domingo."""
    seg = dia - timedelta(days=dia.weekday())
    dias = [seg + timedelta(days=i) for i in range(6)]
    return dias + [dia] if dia.weekday() == 6 else dias


@dataclass(frozen=True)
class SituacaoDia:
    presente: bool = False
    falta: str | None = None  # motivo
    emprestado_para: str | None = None  # equipe que recebeu (vista da equipe de origem)


def codigo(d: date, ate: date, sit: SituacaoDia | None, admissao: date | None) -> str:
    if d > ate:
        return ""
    if admissao and d < admissao:
        return "-"
    if sit is None:
        return ""
    if sit.presente:
        return "E" if sit.emprestado_para else "P"
    if sit.falta:
        return "F"
    if sit.emprestado_para:
        return "E"
    return ""


def resumo(codigos_por_pessoa: list[list[str]], dias: list[date], ate: date) -> list[dict]:
    """Por dia: presentes, faltas, emprestados e sem apontamento (só até o dia escolhido)."""
    out = []
    for i, d in enumerate(dias):
        col = [cs[i] for cs in codigos_por_pessoa]
        out.append({"data": d, "presentes": col.count("P"), "faltas": col.count("F"), "emprestados": col.count("E"),
                    "sem_apontamento": sum(1 for c in col if c == "") if d <= ate else None})
    return out
