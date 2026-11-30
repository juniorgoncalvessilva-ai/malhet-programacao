"""Emociograma (spec 158): como cada pessoa do efetivo está hoje — Ótimo/Bom, Regular ou Ruim —, registrado por ela mesma
no celular e assinado pelo rosto (ou na tela, para quem não autorizou a biometria), sob a guarda da equipe de SSMA.

Regras:
- Um registro por pessoa por dia; o primeiro vale (é assinado, vai para a lista com assinatura).
- O estado de cada pessoa é dado de saúde/bem-estar: só o SSMA (segurança) e a administração da obra veem nomes. O
  indicador aberto a todos mostra só números agregados, e um grupo (equipe/setor) com menos de MIN_GRUPO respostas não é
  aberto — junta em "Outros", para ninguém ser identificado pela conta.
- Resumo ao SSMA quando as respostas do dia passam de 25%, 50%, 75% e 100% do efetivo; cada "Ruim" avisa na hora.
"""
from dataclasses import dataclass
from datetime import date

from app.shared.errors import DomainError
from app.shared.memoria import Fonte, Memoria, Passo, num

ESTADOS = {
    "bom": {"rotulo": "Ótimo/Bom", "cor": "#22A447"},
    "regular": {"rotulo": "Regular", "cor": "#F2B705"},
    "ruim": {"rotulo": "Ruim", "cor": "#D93025"},
}
ORDEM = ("bom", "regular", "ruim")
MIN_GRUPO = 3
MARCOS = (25, 50, 75, 100)
MEIOS_ASSINATURA = ("facial", "desenho")
ORIGEM = "Emociograma (registro do próprio colaborador, assinado no celular)"


@dataclass(frozen=True)
class Registro:
    colaborador_id: int
    data: date
    estado: str
    meio: str

    def __post_init__(self) -> None:
        if self.estado not in ESTADOS:
            raise DomainError("escolha como você está hoje: Ótimo/Bom, Regular ou Ruim", "estado")
        if self.meio not in MEIOS_ASSINATURA:
            raise DomainError("assine pelo rosto (ou na tela, se não autorizou o reconhecimento facial)", "assinatura")


def pct(a: int, b: int) -> float:
    return round(a * 100 / b, 1) if b else 0.0


def contar(estados: list[str]) -> dict[str, int]:
    return {k: sum(1 for e in estados if e == k) for k in ORDEM}


def marco_atingido(antes: int, depois: int, efetivo: int) -> int | None:
    """O maior marco (25/50/75/100% do efetivo) que a resposta nova fez passar; None se nenhum."""
    if efetivo <= 0:
        return None
    passou = [m for m in MARCOS if pct(antes, efetivo) < m <= pct(depois, efetivo)]
    return passou[-1] if passou else None


def texto_resumo(c: dict[str, int], efetivo: int) -> str:
    total = sum(c.values())
    partes = [f"{c[k]} {ESTADOS[k]['rotulo'].lower()} ({num(pct(c[k], total), 0)}%)" for k in ORDEM]
    return f"{total} de {efetivo} responderam ({num(pct(total, efetivo), 0)}%): " + " · ".join(partes)


def memoria_dia(chave: str, titulo: str, c: dict[str, int], efetivo: int, dia: date) -> Memoria:
    total = sum(c.values())
    passos = [Passo(ESTADOS[k]["rotulo"], f"{c[k]} ÷ {total} × 100", f"{num(pct(c[k], total), 1)}%") for k in ORDEM]
    passos.append(Passo("Participação", f"{total} ÷ {efetivo} × 100", f"{num(pct(total, efetivo), 1)}%", True))
    return Memoria(chave, titulo, f"{total} de {efetivo}", "respostas de cada estado ÷ respostas do dia × 100; participação = "
                   "respostas ÷ efetivo ativo (mobilizado, sem desmobilizados e desistências)", tuple(passos),
                   (Fonte("Respostas do dia", dia.strftime("%d/%m/%Y"), ORIGEM, "um registro por pessoa por dia"),
                    Fonte("Efetivo ativo", str(efetivo), "Efetivo da obra (planilha do DP)", "situação diferente de desmobilizado/desistência")))


def agrupar(linhas: list[tuple[str | None, str]]) -> list[dict]:
    """(grupo, estado) → contagem por grupo; grupos com menos de MIN_GRUPO respostas viram "Outros" (anonimato)."""
    por: dict[str, list[str]] = {}
    for g, e in linhas:
        por.setdefault(g or "Sem equipe", []).append(e)
    abertos, outros = [], []
    for g, es in sorted(por.items(), key=lambda x: (-len(x[1]), x[0])):
        if len(es) >= MIN_GRUPO:
            abertos.append({"grupo": g, **contar(es), "total": len(es)})
        else:
            outros += es
    if outros:
        abertos.append({"grupo": f"Outros (grupos com menos de {MIN_GRUPO} respostas)", **contar(outros), "total": len(outros)})
    return abertos
