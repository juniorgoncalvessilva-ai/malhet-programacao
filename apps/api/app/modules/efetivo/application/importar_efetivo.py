"""Importação semanal do efetivo (planilha do DP, .xls ou .xlsx).

Pela chave (matrícula): novo → cria; existente → atualiza nome, função e situação e registra o que mudou.
Quem estava cadastrado e não veio no arquivo NÃO é apagado nem sai da equipe: fica marcado "fora do último arquivo".
Registro provisório (sem matrícula) ganha a matrícula quando ela aparece, pelo nome.
"""
from io import BytesIO
from typing import BinaryIO

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.efetivo.domain.efetivo import (
    ColaboradorLido,
    chave_provisoria,
    chave_texto,
    interpretar_planilha,
)
from app.modules.efetivo.domain.efetivo_diario import EfetivoDiario, e_efetivo_diario, interpretar_efetivo_diario
from app.modules.efetivo.infra.models import ColaboradorModel, ImportacaoEfetivoModel, MovimentoEfetivoModel
from app.shared.errors import DomainError


def ler_abas(arquivo: BinaryIO, nome_arquivo: str) -> list[tuple[str, list[list]]]:
    dados = arquivo.read()
    if dados[:4] == b"\xd0\xcf\x11\xe0" or nome_arquivo.lower().endswith(".xls"):
        import xlrd

        try:
            wb = xlrd.open_workbook(file_contents=dados)
        except xlrd.XLRDError as e:
            raise DomainError(f"não consegui abrir o .xls: {e}") from e
        return [(sh.name, [sh.row_values(r) for r in range(sh.nrows)]) for sh in wb.sheets()]
    from openpyxl import load_workbook

    try:
        wb = load_workbook(BytesIO(dados), read_only=True, data_only=True)
    except Exception as e:  # noqa: BLE001
        raise DomainError(f"não consegui abrir a planilha: {e}") from e
    return [(ws.title, [list(r) for r in ws.iter_rows(values_only=True)]) for ws in wb.worksheets]


_CAMPOS = ("empresa", "matricula", "nome", "funcao", "dp", "tipo_mo", "status_original", "situacao",
           "mobilizacao_prevista", "admissao", "demissao", "cracha_vale", "rac2", "paebm")


def _aplicar(m: ColaboradorModel, c: ColaboradorLido, parcial: bool = False) -> None:
    """`parcial` (efetivo diário, spec 165): a planilha do RDO não traz DP, admissão, demissão, RAC… — o que não veio fica."""
    for k in _CAMPOS:
        v = getattr(c, k)
        if parcial and v is None:
            continue
        setattr(m, k, v.value if k == "situacao" else v)
    m.funcao_chave = chave_texto(c.funcao) or None
    if c.cracha and not m.cracha:
        m.cracha = c.cracha
    m.no_ultimo_arquivo = True


def _efetivar(s: Session, obra_id: int, m: ColaboradorModel, c: ColaboradorLido) -> bool:
    """Spec 166: crachá provisório sai quando a planilha traz o da contratante (crachá da linha ou o crachá Vale)."""
    from app.modules.efetivo.application.cracha import efetivar_provisorio

    return efetivar_provisorio(s, obra_id, m, c.cracha) or efetivar_provisorio(s, obra_id, m, m.cracha_vale)


def importar_efetivo(s: Session, obra_id: int, arquivo: BinaryIO, *, nome_arquivo: str, usuario: str) -> dict:
    abas = ler_abas(arquivo, nome_arquivo)
    diario: EfetivoDiario | None = interpretar_efetivo_diario(abas) if e_efetivo_diario(abas) else None
    lidos = diario.pessoas if diario else interpretar_planilha(abas)
    parcial = diario is not None
    imp = ImportacaoEfetivoModel(obra_id=obra_id, arquivo=nome_arquivo[:255], importado_por=usuario, resumo={})
    s.add(imp)
    s.flush()
    existentes = {m.chave: m for m in s.scalars(select(ColaboradorModel).where(ColaboradorModel.obra_id == obra_id))}
    provisorios = {k: m for k, m in existentes.items() if ":NOME:" in k}
    novos = atualizados = crachas_efetivados = 0
    mudancas: dict[str, int] = {}
    vistos: set[int] = set()
    por_chave: dict[str, ColaboradorModel] = {}

    def mov(m: ColaboradorModel, tipo: str, de, para) -> None:
        s.add(MovimentoEfetivoModel(obra_id=obra_id, colaborador_id=m.id, tipo=tipo, de=(str(de)[:150] if de else None),
                                    para=(str(para)[:150] if para else None), importacao_id=imp.id, por=usuario))

    for c in lidos:
        m = existentes.get(c.chave)
        if m is None and ":NOME:" not in c.chave:  # ganhou matrícula: era provisório?
            m = provisorios.get(chave_provisoria(c.empresa, c.nome))
            if m is not None:
                del existentes[m.chave]
                m.chave = c.chave
                m.cadastro_pendente = False  # cadastro simplificado do campo completado pela planilha do DP
                existentes[c.chave] = m
        if m is None and parcial and ":NOME:" in c.chave:
            m = _mesma_pessoa(existentes, c)  # subcontratada sem matrícula no RDO: a que o DP já trouxe
        if m is None:
            m = ColaboradorModel(obra_id=obra_id, chave=c.chave, origem="efetivo", situacao=c.situacao.value,
                                 empresa=c.empresa, nome=c.nome)
            _aplicar(m, c, parcial)
            s.add(m)
            s.flush()
            existentes[c.chave] = m
            mov(m, "ENTRADA", None, c.situacao.rotulo)
            novos += 1
        else:
            if m.situacao != c.situacao.value:
                from app.modules.efetivo.domain.efetivo import Situacao

                mov(m, "SITUACAO", Situacao(m.situacao).rotulo if m.situacao in Situacao._value2member_map_ else m.situacao,
                    c.situacao.rotulo)
                chave = f"{m.situacao}→{c.situacao.value}"
                mudancas[chave] = mudancas.get(chave, 0) + 1
            if chave_texto(m.funcao) != chave_texto(c.funcao):
                mov(m, "FUNCAO", m.funcao, c.funcao)
            if not m.no_ultimo_arquivo:
                mov(m, "SITUACAO", "Fora do arquivo", "Voltou ao arquivo")
            _aplicar(m, c, parcial)
            de_prov = m.cracha
            if _efetivar(s, obra_id, m, c):
                mov(m, "CRACHA", de_prov, m.cracha)
                crachas_efetivados += 1
            atualizados += 1
        vistos.add(m.id)
        por_chave[c.chave] = m
    # limpa linhas do quadro de totais que versões antigas da leitura gravaram como pessoa
    from app.modules.efetivo.domain.efetivo import e_quadro_de_totais

    removidos = 0
    for k, m in list(existentes.items()):
        if m.id not in vistos and m.origem == "efetivo" and (e_quadro_de_totais(m.funcao, m.matricula) or
                                                            not (m.matricula or m.funcao or m.cracha)):
            s.delete(m)
            del existentes[k]
            removidos += 1
    fora = 0
    for m in existentes.values():
        if m.id not in vistos and m.origem == "efetivo" and m.no_ultimo_arquivo:
            m.no_ultimo_arquivo = False
            mov(m, "FORA_DO_ARQUIVO", None, nome_arquivo[:150])
            fora += 1
    extra = {"efetivo_diario": _dia_do_rdo(s, obra_id, diario, por_chave, mov, nome_arquivo)} if diario else {}
    imp.resumo = {"lidos": len(lidos), "novos": novos, "atualizados": atualizados, "crachas_efetivados": crachas_efetivados, "fora_do_arquivo": fora, "linhas_de_total_removidas": removidos,
                  "sem_matricula": sum(1 for c in lidos if not c.matricula), "mudancas_situacao": mudancas, **extra}
    s.flush()
    return {"importacao_id": imp.id, **imp.resumo}


def _dia_do_rdo(s: Session, obra_id: int, d: EfetivoDiario, por_chave: dict[str, ColaboradorModel], mov, arquivo: str) -> dict:
    """Spec 165: a situação do dia vira presença/falta da data do RDO e o turno (NOITE = noturno) da pessoa."""
    from collections import Counter

    from app.modules.presenca.application.planilha import DiaPlanilha, aplicar

    itens: list[DiaPlanilha] = []
    por_situacao: Counter = Counter()
    turnos = 0
    for chave, dia in d.dias.items():
        m = por_chave.get(chave)
        if m is None:
            continue
        por_situacao[dia.rotulo] += 1
        t = dia.turno
        # só troca Diurno ↔ Noturno; turno escrito na ficha (Administrativo, Turno A…) fica
        if t and m.turno != t and (m.turno in (None, "", "Diurno", "Noturno")):
            if m.turno:
                mov(m, "TURNO", m.turno, t)
            m.turno = t
            turnos += 1
        falta = dia.falta()
        itens.append(DiaPlanilha(colaborador_id=m.id, presente=dia.presente, rotulo=dia.rotulo,
                                 motivo=falta[0] if falta else None, observacao=falta[1] if falta else None))
    r = aplicar(s, obra_id, d.data, itens, arquivo)
    return {"data": d.data.isoformat(), "obra_codigo": d.obra_codigo, "por_situacao": dict(por_situacao.most_common()),
            "turno_mudou": turnos, "outra_obra": d.outra_obra, "nao_entendidas": d.nao_entendidas,
            "sem_situacao": d.sem_situacao, **r}


def _mesma_pessoa(existentes: dict[str, ColaboradorModel], c: ColaboradorLido) -> ColaboradorModel | None:
    """Pelo nome (sem acento/caixa): na mesma empresa; senão, se for de uma pessoa só entre os terceiros."""
    from app.modules.efetivo.domain.efetivo import EMPRESA_PROPRIA

    nome = chave_texto(c.nome)
    mesmos = [m for m in existentes.values() if chave_texto(m.nome) == nome and m.empresa != EMPRESA_PROPRIA]
    da_empresa = [m for m in mesmos if chave_texto(m.empresa) == chave_texto(c.empresa)]
    if len(da_empresa) == 1:
        return da_empresa[0]
    return mesmos[0] if len(mesmos) == 1 else None
