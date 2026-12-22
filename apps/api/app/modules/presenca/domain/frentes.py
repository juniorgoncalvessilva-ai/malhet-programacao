"""Frente de serviço na presença (spec 168): a leitura do crachá leva a frente (área) escolhida no celular.

- Frente do dia da pessoa = a da leitura **mais recente** do dia que tem frente (a duplicada de outro celular também conta:
  é ela que diz onde a pessoa foi parar). Sem leitura com frente = sem frente.
- Movimentação de frente = num dia de presença com frente, a frente é outra que a do **dia anterior com frente** (até
  `JANELA_DIAS` antes). Dia sem frente não quebra a sequência; voltar à mesma frente não é movimento.
Sem banco: entra a lista de leituras, sai o resultado (com a memória de cálculo).
"""
from dataclasses import dataclass
from datetime import date, datetime

from app.shared.memoria import Fonte, Memoria, Passo

JANELA_DIAS = 30


def frente_do_dia(leituras: list[tuple[datetime, int | None]]) -> int | None:
    """(hora, area_id) das leituras da pessoa no dia → a frente da mais recente que tem frente."""
    com = [x for x in leituras if x[1] is not None]
    return max(com, key=lambda x: x[0])[1] if com else None


def frentes_por_dia(leituras: list[tuple[int, date, datetime, int | None]]) -> dict[int, dict[date, int]]:
    """(colaborador, data, hora, area_id) → colaborador → {data: frente do dia} (só os dias com frente)."""
    grupos: dict[tuple[int, date], list[tuple[datetime, int | None]]] = {}
    for cid, d, h, a in leituras:
        grupos.setdefault((cid, d), []).append((h, a))
    out: dict[int, dict[date, int]] = {}
    for (cid, d), ls in grupos.items():
        f = frente_do_dia(ls)
        if f is not None:
            out.setdefault(cid, {})[d] = f
    return out


@dataclass(frozen=True)
class MovimentoFrente:
    colaborador_id: int
    de_data: date
    de_area: int
    para_data: date
    para_area: int

    @property
    def dias(self) -> int:
        return (self.para_data - self.de_data).days


def movimentos(por_dia: dict[int, dict[date, int]], de: date, ate: date, janela: int = JANELA_DIAS) -> list[MovimentoFrente]:
    """Trocas de frente com o dia de chegada entre `de` e `ate`, comparando com o dia anterior com frente (até `janela` dias)."""
    out: list[MovimentoFrente] = []
    for cid, dias in por_dia.items():
        seq = sorted(dias.items())
        for (d0, a0), (d1, a1) in zip(seq, seq[1:]):
            if de <= d1 <= ate and a0 != a1 and (d1 - d0).days <= janela:
                out.append(MovimentoFrente(cid, d0, a0, d1, a1))
    return sorted(out, key=lambda m: (m.para_data, m.colaborador_id), reverse=True)


def memoria_movimentos(movs: list[MovimentoFrente], de: date, ate: date, nomes: dict[int, str],
                       frentes: dict[int, str]) -> Memoria:
    fmt = lambda d: d.strftime("%d/%m")  # noqa: E731
    passos = [Passo(nomes.get(m.colaborador_id, f"#{m.colaborador_id}"),
                    f"{fmt(m.de_data)} em {frentes.get(m.de_area, '?')} → {fmt(m.para_data)} em {frentes.get(m.para_area, '?')}",
                    "mudou") for m in movs[:60]]
    pessoas = len({m.colaborador_id for m in movs})
    return Memoria(
        chave="movimentos_frente", titulo="Quem mudou de frente", valor=f"{len(movs)} movimentação(ões)",
        formula="frente do dia ≠ frente do dia de presença anterior com frente",
        passos=(*passos, Passo("Total", f"{len(movs)} troca(s) de {pessoas} pessoa(s) de {fmt(de)} a {fmt(ate)}",
                               str(len(movs)), True)),
        fontes=(Fonte("Leituras de presença", str(len(movs)), "Apropriação (app de campo)",
                      "frente escolhida no celular ao ler o crachá"),),
        notas=("Frente do dia = a da leitura mais recente do dia que tem frente.",
               f"Compara com o último dia com frente nos {JANELA_DIAS} dias anteriores; dia sem frente não conta.",
               *(("Mostrando as 60 primeiras.",) if len(movs) > 60 else ())))
