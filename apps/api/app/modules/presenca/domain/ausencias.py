"""Quem mais falta no período (spec 164): o indicador de presença do apontador.

Dia trabalhado = dia em que a obra teve ao menos uma presença (lida ou apontada) ou uma falta registrada — domingo e feriado
sem ninguém não contam. Para cada pessoa do efetivo, os dias esperados são os dias trabalhados dentro da admissão/demissão
dela; em cada um ela esteve presente, teve falta registrada (com o motivo, justificada ou não) ou ficou sem registro
(ninguém leu o crachá nem apontou). Ausências = esperados − presentes. A lista sai da que mais faltou para a que menos."""
from collections import Counter
from dataclasses import dataclass
from datetime import date

from app.modules.presenca.domain.apontamento import MOTIVOS_FALTA
from app.shared.errors import DomainError
from app.shared.memoria import Fonte, Memoria, Passo, num

MAX_DIAS = 120


@dataclass(frozen=True)
class Pessoa:
    id: int
    nome: str
    matricula: str | None = None
    funcao: str | None = None
    equipe: str | None = None
    admissao: date | None = None
    demissao: date | None = None


def validar_periodo(de: date, ate: date) -> None:
    if de > ate:
        raise DomainError("a data inicial vem antes da final", "de")
    if (ate - de).days + 1 > MAX_DIAS:
        raise DomainError(f"escolha até {MAX_DIAS} dias", "de")


def dias_trabalhados(presentes: set[tuple[int, date]], faltas: dict[tuple[int, date], str], de: date, ate: date) -> list[date]:
    return sorted({d for _c, d in presentes if de <= d <= ate} | {d for _c, d in faltas if de <= d <= ate})


def _pct(a: int, b: int) -> float | None:
    return round(a * 100 / b, 1) if b else None


def _fmt(d: date) -> str:
    return d.strftime("%d/%m")


def ranking(pessoas: list[Pessoa], presentes: set[tuple[int, date]], faltas: dict[tuple[int, date], str],
            de: date, ate: date) -> dict:
    """Uma linha por pessoa com ausência no período (e o resumo de todo mundo), cada número com a memória."""
    validar_periodo(de, ate)
    dias = dias_trabalhados(presentes, faltas, de, ate)
    linhas, motivos = [], Counter()
    tot_esp = tot_pres = sem_aus = 0
    for p in pessoas:
        esperados = [d for d in dias if (p.admissao is None or d >= p.admissao) and (p.demissao is None or d <= p.demissao)]
        if not esperados:
            continue
        pres = [d for d in esperados if (p.id, d) in presentes]
        aus = [d for d in esperados if (p.id, d) not in presentes]
        tot_esp += len(esperados)
        tot_pres += len(pres)
        if not aus:
            sem_aus += 1
            continue
        just = [d for d in aus if (p.id, d) in faltas and MOTIVOS_FALTA.get(faltas[(p.id, d)], ("", False))[1]]
        nao_just = [d for d in aus if (p.id, d) in faltas and d not in just]
        sem_reg = [d for d in aus if (p.id, d) not in faltas]
        for d in aus:
            if (p.id, d) in faltas:
                motivos[faltas[(p.id, d)]] += 1
        passos = tuple(Passo(f"{_fmt(d)}", MOTIVOS_FALTA.get(faltas[(p.id, d)], (faltas[(p.id, d)], False))[0]
                             if (p.id, d) in faltas else "sem registro (ninguém leu o crachá nem apontou)", "ausente") for d in aus)
        mem = Memoria(f"aus:{p.id}", f"Ausências de {p.nome}", f"{len(aus)} de {len(esperados)} dia(s)",
                      "ausências = dias trabalhados esperados − dias presentes",
                      passos=(Passo("Dias trabalhados esperados", "dias com presença ou falta na obra, dentro da admissão", str(len(esperados))),
                              Passo("Presente", "leitura de crachá/rosto ou apontamento", str(len(pres))),
                              Passo("Ausências", f"{len(esperados)} − {len(pres)}", str(len(aus)), True), *passos),
                      fontes=(Fonte("Presença", f"{len(pres)} dia(s)", "leituras de presença", f"{_fmt(de)} a {_fmt(ate)}"),
                              Fonte("Faltas", f"{len(just) + len(nao_just)} registrada(s)", "apontamento do campo", "presença › falta"))).como_dict()
        linhas.append({"colaborador_id": p.id, "nome": p.nome, "matricula": p.matricula, "funcao": p.funcao, "equipe": p.equipe,
                       "esperados": len(esperados), "presentes": len(pres), "ausencias": len(aus), "justificadas": len(just),
                       "nao_justificadas": len(nao_just), "sem_registro": len(sem_reg), "pct_presenca": _pct(len(pres), len(esperados)),
                       "ultima": aus[-1].isoformat(),
                       "dias": [{"data": d.isoformat(), "motivo": faltas.get((p.id, d)),
                                 "rotulo": MOTIVOS_FALTA.get(faltas[(p.id, d)], (faltas[(p.id, d)], False))[0] if (p.id, d) in faltas else "Sem registro"}
                                for d in aus],
                       "memoria": mem})
    linhas.sort(key=lambda x: (-x["ausencias"], -x["nao_justificadas"] - x["sem_registro"], x["nome"]))
    aus_tot = tot_esp - tot_pres
    resumo = Memoria("aus:obra", "Presença no período", f"{num(_pct(tot_pres, tot_esp) or 0, 1)}%",
                     "presença = dias presentes ÷ dias esperados (soma de todas as pessoas)",
                     passos=(Passo("Dias trabalhados", f"{_fmt(de)} a {_fmt(ate)}", str(len(dias))),
                             Passo("Dias esperados", "soma por pessoa, dentro da admissão", str(tot_esp)),
                             Passo("Dias presentes", "soma por pessoa", str(tot_pres)),
                             Passo("Ausências", f"{tot_esp} − {tot_pres}", str(aus_tot), True),
                             Passo("Presença", f"{tot_pres} ÷ {tot_esp}", f"{num(_pct(tot_pres, tot_esp) or 0, 1)}%", True)),
                     fontes=(Fonte("Presença", f"{len(dias)} dia(s) trabalhado(s)", "leituras e apontamentos", "dia com ao menos uma presença ou falta"),))
    return {"de": de.isoformat(), "ate": ate.isoformat(), "dias_trabalhados": [d.isoformat() for d in dias],
            "pessoas": len([p for p in pessoas]), "esperados": tot_esp, "presentes": tot_pres, "ausencias": aus_tot,
            "pct_presenca": _pct(tot_pres, tot_esp), "sem_ausencia": sem_aus, "linhas": linhas,
            "motivos": [{"motivo": k, "rotulo": MOTIVOS_FALTA.get(k, (k, False))[0], "justificada": MOTIVOS_FALTA.get(k, ("", False))[1],
                         "dias": n} for k, n in motivos.most_common()],
            "sem_registro": sum(x["sem_registro"] for x in linhas), "memoria": resumo.como_dict()}
