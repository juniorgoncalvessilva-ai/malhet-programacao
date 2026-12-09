"""Efetivo diário da obra (spec 165) — o modelo do RDO, além da planilha "EFETIVO GERAL" do DP (que continua valendo).

Layout: título "EFETIVO DIÁRIO DA OBRA 310 - …", "DATA DO RDO: 08/12/2026" e o cabeçalho
TIPO MO | CT - VALE | MATRÍCULA | Nomes | FUNÇÃO | EQUIVALÊNCIA RDO | SITUAÇÃO | MOTIVO / FALTA | LOCAL (OBRA).
A 1ª aba é o efetivo próprio (matrícula = chave = crachá); abas com a coluna EMPRESA são subcontratadas (a empresa vem da
linha). Abas sem esse cabeçalho (quadro-resumo) são ignoradas.

A SITUAÇÃO é do dia do RDO e diz duas coisas:
- mobilização: estar na lista = mobilizado (AFASTADO = afastado);
- o dia: PRESENTE = mobilizado e presente na obra; NOITE = presente no turno da noite; ABONO (abono do crachá) e HOME OFFICE
  = trabalhou; FALTA (motivo na coluna seguinte), FÉRIAS, TREINAMENTO e AFASTADO = ausência com o motivo.
Quem está em outra obra (LOCAL com outro código) não entra.
"""
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import date

from app.modules.efetivo.domain.efetivo import (
    EMPRESA_PROPRIA,
    ColaboradorLido,
    Situacao,
    _data,
    chave_provisoria,
    chave_texto,
    e_quadro_de_totais,
    normalizar_matricula,
)
from app.shared.errors import DomainError

_COLUNAS = {
    "TIPO MO": "tipo_mo", "TIPO DE MO": "tipo_mo", "CT - VALE": "vale", "VALE": "vale", "MATRICULA": "matricula",
    "NOMES": "nome", "NOME": "nome", "FUNCAO": "funcao", "EQUIVALENCIA RDO": "equivalencia", "SITUACAO": "situacao",
    "MOTIVO / FALTA": "motivo", "MOTIVO DA FALTA": "motivo", "MOTIVO": "motivo", "LOCAL (OBRA)": "local", "LOCAL": "local",
    "EMPRESA": "empresa",
}

# situação do dia (texto da planilha, sem acento) → (código, presente)
_DIA = {
    "PRESENTE": ("presente", True), "NOITE": ("noite", True), "ABONO": ("abono", True), "ABONO CRACHA": ("abono", True),
    "HOMEOFFCE": ("home_office", True), "HOMEOFFICE": ("home_office", True), "HOME OFFICE": ("home_office", True),
    "FALTA": ("falta", False), "FATA": ("falta", False), "FERIAS": ("ferias", False), "TREINAMENTO": ("treinamento", False),
    "AFASTADO": ("afastado", False),
}
ROTULO_DIA = {"presente": "Presente", "noite": "Noite", "abono": "Abono do crachá", "home_office": "Home office",
              "falta": "Falta", "ferias": "Férias", "treinamento": "Treinamento", "afastado": "Afastado"}
# ausência → motivo da falta (presenca/domain/apontamento.py::MOTIVOS_FALTA)
_MOTIVO_AUSENCIA = {"ferias": "ferias", "treinamento": "treinamento", "afastado": "afastado"}


@dataclass(frozen=True)
class DiaDaPessoa:
    chave: str
    codigo: str  # presente | noite | abono | home_office | falta | ferias | treinamento | afastado
    texto: str  # como veio na planilha
    motivo_texto: str | None = None

    @property
    def presente(self) -> bool:
        return self.codigo in ("presente", "noite", "abono", "home_office")

    @property
    def turno(self) -> str | None:
        """NOITE = turno da noite; PRESENTE = turno do dia. Os demais não dizem o turno."""
        return "Noturno" if self.codigo == "noite" else "Diurno" if self.codigo == "presente" else None

    @property
    def rotulo(self) -> str:
        return ROTULO_DIA[self.codigo]

    def falta(self) -> tuple[str, str | None] | None:
        """(motivo, observação) da ausência, no padrão das faltas do apontador; None se trabalhou."""
        if self.presente:
            return None
        if self.codigo in _MOTIVO_AUSENCIA:
            return _MOTIVO_AUSENCIA[self.codigo], self.motivo_texto
        m = chave_texto(self.motivo_texto)
        if not m:
            return "nao_compareceu", None
        if "ATEST" in m:
            return "atestado", self.motivo_texto
        if "FERIAS" in m:
            return "ferias", self.motivo_texto
        if "FOLGA" in m or "COMPENS" in m:
            return "folga", self.motivo_texto
        if "TREIN" in m or "INTEGRA" in m:
            return "treinamento", self.motivo_texto
        return "outro", self.motivo_texto  # "forum", "troca"… fica na observação


@dataclass(frozen=True)
class EfetivoDiario:
    data: date
    obra_codigo: str | None
    pessoas: list[ColaboradorLido]
    dias: dict[str, DiaDaPessoa]
    outra_obra: int = 0
    nao_entendidas: dict[str, int] = field(default_factory=dict)  # situação que não sei ler → quantas
    sem_situacao: int = 0


def _celula_titulo(linhas: list[list], padrao: str) -> str | None:
    for ln in linhas[:6]:
        for c in ln:
            if isinstance(c, str) and re.search(padrao, chave_texto(c)):
                return c
    return None


def _cabecalho(linhas: list[list]) -> tuple[int, dict[str, int]] | None:
    for i, ln in enumerate(linhas[:12]):
        achados: dict[str, int] = {}
        for j, c in enumerate(ln):
            k = chave_texto(str(c)) if c is not None else ""
            if k in _COLUNAS and _COLUNAS[k] not in achados:
                achados[_COLUNAS[k]] = j
        if {"nome", "funcao", "situacao"} <= set(achados):
            return i, achados
    return None


def e_efetivo_diario(abas: list[tuple[str, list[list]]]) -> bool:
    """A 1ª aba tem o título do efetivo diário ou o cabeçalho com SITUAÇÃO (o do DP tem STATUS)."""
    if not abas:
        return False
    linhas = abas[0][1]
    return bool(_celula_titulo(linhas, r"EFETIVO DIARIO")) or _cabecalho(linhas) is not None


def data_do_rdo(linhas: list[list]) -> date | None:
    t = _celula_titulo(linhas, r"DATA DO RDO")
    if t:
        m = re.search(r"(\d{1,2}/\d{1,2}/\d{2,4})", t)
        return _data(m.group(1)) if m else None
    return None


def codigo_obra(texto) -> str | None:
    """'310 - VALE MINA DO BRUCUTU' → '310'; 'EFETIVO DIÁRIO DA OBRA 310 - …' → '310'."""
    t = chave_texto(str(texto or ""))
    m = re.search(r"OBRA\s+(\d+)", t) or re.match(r"(\d+)", t)
    return m.group(1) if m else None


def interpretar_efetivo_diario(abas: list[tuple[str, list[list]]], data_padrao: date | None = None) -> EfetivoDiario:
    if not abas:
        raise DomainError("planilha vazia")
    primeira = abas[0][1]
    dia = data_do_rdo(primeira) or data_padrao
    if dia is None:
        raise DomainError("não achei a data do RDO (\"DATA DO RDO: dd/mm/aaaa\") na planilha do efetivo diário")
    obra = codigo_obra(_celula_titulo(primeira, r"EFETIVO DIARIO DA OBRA"))
    pessoas: dict[str, ColaboradorLido] = {}
    dias: dict[str, DiaDaPessoa] = {}
    outra = sem = 0
    nao: Counter = Counter()
    for i, (nome_aba, linhas) in enumerate(abas):
        cab = _cabecalho(linhas)
        if cab is None:
            continue  # quadro-resumo (RDA × RH), aba sem pessoas
        ini, cols = cab
        principal = i == 0

        for ln in linhas[ini + 1:]:
            def cel(k, ln=ln, cols=cols):
                j = cols.get(k)
                return ln[j] if j is not None and j < len(ln) else None

            nome = " ".join(str(cel("nome") or "").split())
            if not nome or nome.replace(".", "").isdigit() or chave_texto(nome) == "TOTAL":
                continue
            if e_quadro_de_totais(cel("funcao"), cel("matricula")):
                continue
            local = codigo_obra(cel("local"))
            if obra and local and local != obra:
                outra += 1
                continue
            empresa = EMPRESA_PROPRIA if principal else (" ".join(str(cel("empresa") or "").split()).title()
                                                         or " ".join(nome_aba.split()).title())
            mat = normalizar_matricula(cel("matricula"))
            if principal:
                chave = mat or chave_provisoria(empresa, nome)
            else:
                chave = f"{chave_texto(empresa)}:{mat}" if mat else chave_provisoria(empresa, nome)
            if chave in pessoas:
                continue
            st_bruta = " ".join(str(cel("situacao") or "").split())
            st = chave_texto(st_bruta)
            cod = _DIA.get(st) or _DIA.get(st.replace(" ", ""))
            situacao = Situacao.AFASTADO if cod and cod[0] == "afastado" else Situacao.MOBILIZADO
            vale = cel("vale")
            vale_txt = (normalizar_matricula(vale) if isinstance(vale, (int, float)) else
                        (" ".join(str(vale).split())[:20] or None) if vale not in (None, "") else None)
            tipo = " ".join(str(cel("tipo_mo") or "").split()).upper() or None
            pessoas[chave] = ColaboradorLido(
                chave=chave, empresa=empresa, matricula=mat, cracha=mat if principal else None, nome=nome[:150],
                funcao=(" ".join(str(cel("funcao") or "").split()) or None), dp=None, tipo_mo=tipo,
                status_original=(st_bruta[:30] or None), situacao=situacao, mobilizacao_prevista=None, admissao=None,
                demissao=None, cracha_vale=vale_txt, rac2=None, paebm=None)
            if cod:
                motivo = " ".join(str(cel("motivo") or "").split())[:300] or None
                dias[chave] = DiaDaPessoa(chave=chave, codigo=cod[0], texto=st_bruta, motivo_texto=motivo)
            elif st:
                nao[st_bruta] += 1
            else:
                sem += 1
    if not pessoas:
        raise DomainError("não achei pessoas no efetivo diário (cabeçalho com Nomes, FUNÇÃO e SITUAÇÃO)")
    return EfetivoDiario(data=dia, obra_codigo=obra, pessoas=list(pessoas.values()), dias=dias, outra_obra=outra,
                         nao_entendidas=dict(nao), sem_situacao=sem)
