"""Setores vendáveis (spec 167): o pacote que a obra contrata. Setor não contratado some do computador, do celular, do
editor de menus e dos portais; os dados ficam e contratar de novo devolve tudo. Os módulos da spec 125 são opcionais
dentro de um setor. A base (acessos, cadastros, efetivo e equipes, frentes, LGPD…) não se vende: está sempre ligada.

Preço não mora aqui: é da proposta comercial. Igual à spec 125, não é trava da API — é contrato.
"""
from dataclasses import dataclass

from app.modules.obras.domain import modulos as mods
from app.shared.errors import DomainError


@dataclass(frozen=True)
class Setor:
    chave: str
    nome: str
    descricao: str
    web: tuple[str, ...]
    celular: tuple[str, ...] = ()
    portais: tuple[str, ...] = ()  # perfis do portal (lideres/) que só entram com o setor
    depende_de: tuple[str, ...] = ()

    @property
    def modulos(self) -> tuple[str, ...]:
        return tuple(m.chave for m in mods.MODULOS.values() if m.setor == self.chave)


SETORES: dict[str, Setor] = {s.chave: s for s in (
    Setor("planejamento", "Planejamento", "Cronograma P6, WBS/AWP, programação por capacidade, look-ahead, PPC, 90 dias e restrições",
          ("/app/cronograma", "/app/wbs", "/app/catalogo", "/app/programacoes", "/app/pto", "/app/lookahead",
           "/app/indicadores", "/app/plano", "/app/restricoes", "/app/vigente"),
          ("/m/vigente", "/m/restricoes")),
    Setor("campo", "Campo e produção", "Apontamento da produção, ocorrências, fotos, resumo do dia, presença, equipamentos e "
          "os portais do encarregado e do apontador",
          ("/app/desvios", "/app/resumo-dia", "/app/fotos", "/app/hh-apontado", "/app/equipamentos", "/app/presenca",
           "/app/efetivo/identificacao", "/app/lideres"),
          ("/m/lancar", "/m/fotos", "/m/hh-apontado", "/m/ocorrencias", "/m/resumo", "/m/pendencias", "/m/presenca", "/m/indicadores"),
          portais=("lider", "apontador"), depende_de=("planejamento",)),
    Setor("pessoas", "Pessoas", "Organograma, mobilização e vagas",
          ("/app/efetivo/organograma", "/app/efetivo/mobilizacao")),
    Setor("engenharia", "Engenharia", "Documentos controlados, LDO, GRD e take-off do projeto",
          ("/app/documentos", "/app/takeoff"), ("/m/documentos",)),
    Setor("ssma", "SSMA", "Segurança da programação, ASOs e treinamentos, etilômetro, emociograma, auditorias e ações 5W2H",
          ("/app/ssma", "/app/ssma/cadastros", "/app/preventivos", "/app/emociograma", "/app/auditorias", "/app/acoes"),
          ("/m/preventivos", "/m/auditorias", "/m/acoes"), portais=("colaborador",)),
    Setor("medicao", "Medição", "Critério de avanço e aderência financeira",
          ("/app/criterios", "/app/aderencia"), depende_de=("planejamento",)),
)}

# Sempre ligada: não se vende nem desliga.
BASE_WEB = ("/app/acessos", "/app/menu-celular", "/app/marca", "/app/partes", "/app/armazenamento", "/app/exclusoes",
            "/app/importacoes", "/app/frentes", "/app/efetivo", "/app/equipes", "/app/efetivo/setores",
            "/app/efetivo/funcoes", "/app/lgpd")
BASE_CELULAR = ("/m", "/m/notificacoes", "/m/perfil", "/m/lgpd")

PACOTES: dict[str, tuple[str, ...]] = {
    "essencial": ("planejamento", "campo"),
    "completa": tuple(SETORES),
}


def contratados(setores: list[str] | None) -> list[str]:
    """`None` = todos (as obras anteriores à spec 167 não mudam)."""
    return list(SETORES) if setores is None else [c for c in SETORES if c in setores]


def validar_setores(chaves: list[str]) -> list[str] | None:
    """Ordena, tira repetidos e confere as dependências. Devolve `None` quando a obra contrata todos."""
    for c in chaves:
        if c not in SETORES:
            raise DomainError(f"setor desconhecido: {c}", "setores")
    escolhidos = [c for c in SETORES if c in chaves]
    for c in escolhidos:
        falta = [SETORES[d].nome for d in SETORES[c].depende_de if d not in escolhidos]
        if falta:
            raise DomainError(f"{SETORES[c].nome} precisa de {' e '.join(falta)}", "setores")
    return None if len(escolhidos) == len(SETORES) else escolhidos


def contratado(setores: list[str] | None, chave: str) -> bool:
    return chave in contratados(setores)


def telas_desligadas(setores: list[str] | None, modulos_desligados: list[str] | None) -> list[str]:
    """Telas do setor não contratado + telas do módulo desligado dentro de um setor contratado."""
    ligados = set(contratados(setores))
    fora = [u for s in SETORES.values() if s.chave not in ligados for u in (*s.web, *s.celular)]
    for u in mods.telas_desligadas([m for m in modulos_desligados or [] if m in mods.MODULOS and mods.MODULOS[m].setor in ligados]):
        if u not in fora:
            fora.append(u)
    return fora


def setor_do_portal(perfil: str) -> Setor | None:
    return next((s for s in SETORES.values() if perfil in s.portais), None)
