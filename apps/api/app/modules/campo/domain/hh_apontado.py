"""HH apontado por pessoa × atividade no dia (spec 167, parte 2-a — paridade com o Simova).

No fechamento do dia o encarregado/apontador distribui as horas de cada presente da equipe entre as atividades (linhas da
programação) que a equipe tocou no dia. Sem ajuste, a sugestão divide a jornada por igual entre as linhas. Com isso o
índice deixa de ser só o teórico da CPU: HH apontado ÷ quantidade realizada = HH/un real da atividade.

Regras: horas ≥ 0; só aponta quem esteve presente; a soma da pessoa no dia ≤ jornada + extra (padrão 2 h, o limite da
hora extra diária); só nas linhas da equipe no dia.
"""
from collections import defaultdict
from dataclasses import dataclass

from app.shared.errors import DomainError
from app.shared.memoria import Fonte, Memoria, Passo, num

EXTRA_MAX_H = 2.0


@dataclass(frozen=True)
class Apontamento:
    colaborador_id: int
    linha_id: int
    horas: float

    def __post_init__(self):
        if self.horas is None or self.horas < 0:
            raise DomainError("horas não podem ser negativas", "horas")
        if self.horas > 24:
            raise DomainError("mais de 24 horas num dia", "horas")


def sugerir(presentes: tuple[int, ...], linhas: tuple[int, ...], jornada: float) -> tuple[Apontamento, ...]:
    """Jornada de cada presente dividida por igual entre as linhas do dia (centésimos; a última leva a sobra)."""
    if not presentes or not linhas or not jornada or jornada <= 0:
        return ()
    parte = round(jornada / len(linhas), 2)
    out = []
    for c in presentes:
        for i, ln in enumerate(linhas):
            h = parte if i < len(linhas) - 1 else round(jornada - parte * (len(linhas) - 1), 2)
            out.append(Apontamento(c, ln, h))
    return tuple(out)


def conferir(apontamentos: tuple[Apontamento, ...], presentes: set[int], linhas: set[int], jornada: float,
             outras_horas: dict[int, float] | None = None, extra_max: float = EXTRA_MAX_H,
             nomes: dict[int, str] | None = None) -> dict[int, float]:
    """Confere o apontamento do dia da equipe e devolve as horas de cada pessoa (incluindo o que ela já tem em outra
    equipe no mesmo dia, `outras_horas`)."""
    nomes = nomes or {}
    vistos: set[tuple[int, int]] = set()
    total: dict[int, float] = defaultdict(float)
    for a in apontamentos:
        quem = nomes.get(a.colaborador_id, f"colaborador {a.colaborador_id}")
        if (a.colaborador_id, a.linha_id) in vistos:
            raise DomainError(f"{quem}: a mesma atividade duas vezes", "itens")
        vistos.add((a.colaborador_id, a.linha_id))
        if a.linha_id not in linhas:
            raise DomainError(f"{quem}: atividade que não é da equipe neste dia", "linha_id")
        if a.horas and a.colaborador_id not in presentes:
            raise DomainError(f"{quem} não está presente no dia: sem presença não se apontam horas", "colaborador_id")
        total[a.colaborador_id] += a.horas
    limite = (jornada or 0) + extra_max
    for c, h in total.items():
        soma = h + (outras_horas or {}).get(c, 0.0)
        if soma > limite + 1e-9:
            raise DomainError(f"{nomes.get(c, f'colaborador {c}')}: {num(soma)} h no dia passa de {num(limite)} h "
                              f"(jornada {num(jornada)} h + {num(extra_max)} h de extra)", "horas")
    return {c: round(h, 2) for c, h in total.items()}


def memoria_hh_dia(equipe: str, jornada: float, horas_por_pessoa: dict[str, float], presentes: int) -> Memoria:
    apontado = sum(horas_por_pessoa.values())
    return Memoria(
        "hh_apontado", "HH apontado no dia", f"{num(apontado)} h de {num(presentes * jornada)} h disponíveis",
        "HH apontado = Σ horas apontadas de cada presente; disponível = presentes × jornada da equipe",
        tuple(Passo(n, "Σ horas nas atividades", f"{num(h)} h") for n, h in sorted(horas_por_pessoa.items())),
        (Fonte("Jornada", f"{num(jornada)} h/dia", f"Equipe {equipe}", "cadastro de Equipes"),
         Fonte("Presentes", str(presentes), "Presença do dia", "leitura válida (crachá, rosto, manual ou planilha)")))


def indice_real(codigo: str, descricao: str, unidade: str | None, hh_apontado: float, realizado: float,
                hh_un_cpu: float | None, fonte_cpu: str | None = None) -> dict:
    """HH/un real = HH apontado ÷ realizado. Fator = real ÷ CPU (acima de 1 gastou mais HH por unidade que o orçado)."""
    un = unidade or "un"
    real = round(hh_apontado / realizado, 4) if realizado else None
    fator = round(real / hh_un_cpu, 4) if real is not None and hh_un_cpu else None
    passos = [Passo("HH apontado", "Σ horas das pessoas nesta atividade", f"{num(hh_apontado)} h"),
              Passo("Realizado", "Σ realizado nos dias apontados", f"{num(realizado)} {un}")]
    if real is not None:
        passos.append(Passo("HH/un real", f"{num(hh_apontado)} h ÷ {num(realizado)} {un}", f"{num(real, 4)} h/{un}", True))
    if fator is not None:
        passos.append(Passo("Fator × CPU", f"{num(real, 4)} ÷ {num(hh_un_cpu, 4)}", num(fator, 2)))
    notas = () if realizado else ("Sem realizado lançado nos dias apontados: o HH/un real fica em aberto.",)
    mem = Memoria("indice_real", f"HH/un real · {codigo}", f"{num(real, 4)} h/{un}" if real is not None else "—",
                  "HH/un real = HH apontado ÷ quantidade realizada; fator = HH/un real ÷ HH/un da CPU",
                  tuple(passos),
                  (Fonte("HH apontado", f"{num(hh_apontado)} h", "Apontamento de HH", f"atividade {codigo}"),
                   Fonte("HH/un da CPU", num(hh_un_cpu, 4) if hh_un_cpu else "—", fonte_cpu or "CPU da obra (vigente)", descricao)),
                  notas)
    return {"hh_apontado": round(hh_apontado, 2), "realizado": round(realizado, 4), "hh_un_real": real,
            "hh_un_cpu": hh_un_cpu, "fator": fator, "memoria": mem.como_dict()}
