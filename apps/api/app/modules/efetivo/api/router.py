"""Efetivo e mobilização: importação semanal, equipes montadas pelo efetivo, de-para de funções e organograma."""
from datetime import date

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.auth import ContextoObra, ler, planejar
from app.core.db import get_session
from app.modules.efetivo.application import foto_lider
from app.modules.efetivo.application.importar_efetivo import importar_efetivo
from app.modules.efetivo.application.cracha import trocar_cracha
from app.modules.efetivo.domain.efetivo import (
    EMPRESA_PROPRIA,
    Situacao,
    chave_texto,
    cracha_provisorio,
    proximo_provisorio,
    sugerir_recurso,
)
from app.modules.efetivo.domain.organograma import (
    CORES_PADRAO,
    DisciplinaOrg,
    PessoaOrg,
    SetorOrg,
    filtrar,
    montar_organograma,
    validar_cor,
    validar_cores,
)
from app.modules.efetivo.infra.gateway import codigo_normal, depara
from app.modules.efetivo.infra.models import (
    ColaboradorModel,
    DeParaFuncaoModel,
    ImportacaoEfetivoModel,
    MovimentoEfetivoModel,
    OrganogramaConfigModel,
    SetorObraModel,
    SubsetorObraModel,
)
from app.modules.equipes.infra.models import EquipeMembroModel, EquipeModel
from app.shared.errors import DomainError, NotFoundError

router = APIRouter(prefix="/efetivo", tags=["efetivo e mobilização"])


class ColaboradorOut(BaseModel):
    id: int
    chave: str
    empresa: str
    matricula: str | None
    cracha: str | None
    cracha_provisorio: bool = False  # spec 166: PROV… até chegar o crachá da contratante
    nome: str
    funcao: str | None
    funcao_composicao: str | None
    dp: str | None
    tipo_mo: str | None
    status_original: str | None
    situacao: str
    situacao_rotulo: str
    mobilizacao_prevista: date | None
    admissao: date | None
    demissao: date | None
    cracha_vale: str | None
    rac2: bool | None
    paebm: bool | None
    no_ultimo_arquivo: bool
    equipe_id: int | None = None
    equipe: str | None = None
    encarregado_de: str | None = None  # equipe que a pessoa encarrega


def _rotulo(sit: str) -> str:
    return Situacao(sit).rotulo if sit in Situacao._value2member_map_ else sit


def _vinculos(s: Session, obra_id: int) -> tuple[dict[str, EquipeModel], dict[str, EquipeModel]]:
    """crachá → equipe em que está (membro) e crachá → equipe que encarrega."""
    equipes = {e.id: e for e in s.scalars(select(EquipeModel).where(EquipeModel.obra_id == obra_id))}
    # pelo número normalizado: "099800" na equipe é a matrícula "99800" do DP
    membro = {codigo_normal(m.cracha): equipes[m.equipe_id] for e in equipes.values() for m in e.membros if codigo_normal(m.cracha)}
    enc = {codigo_normal(e.encarregado_cracha): e for e in equipes.values() if codigo_normal(e.encarregado_cracha)}
    return membro, enc


def _da_pessoa(m: ColaboradorModel, mapa: dict):
    for numero in (m.cracha, m.matricula):
        k = codigo_normal(numero)
        if k and k in mapa:
            return mapa[k]
    return None


def _out(m: ColaboradorModel, membro: dict, enc: dict, dp: dict) -> ColaboradorOut:
    eq = _da_pessoa(m, membro)
    e_enc = _da_pessoa(m, enc)
    d = dp.get(m.funcao_chave or "")
    return ColaboradorOut(
        id=m.id, chave=m.chave, empresa=m.empresa, matricula=m.matricula, cracha=m.cracha,
        cracha_provisorio=cracha_provisorio(m.cracha), nome=m.nome, funcao=m.funcao,
        funcao_composicao=(d.recurso if d and not d.ignorar else None), dp=m.dp, tipo_mo=m.tipo_mo,
        status_original=m.status_original, situacao=m.situacao, situacao_rotulo=_rotulo(m.situacao),
        mobilizacao_prevista=m.mobilizacao_prevista, admissao=m.admissao, demissao=m.demissao,
        cracha_vale=m.cracha_vale, rac2=m.rac2, paebm=m.paebm, no_ultimo_arquivo=m.no_ultimo_arquivo,
        equipe_id=(eq or e_enc).id if (eq or e_enc) else None, equipe=(eq or e_enc).nome if (eq or e_enc) else None,
        encarregado_de=e_enc.nome if e_enc else None)


def _colab(s: Session, c: ContextoObra, cid: int) -> ColaboradorModel:
    m = s.get(ColaboradorModel, cid)
    if m is None or m.obra_id != c.obra_id:
        raise NotFoundError("Colaborador", cid)
    return m


# ---- importação e consulta ------------------------------------------------------------------------------
@router.post("/importar")
def importar(arquivo: UploadFile = File(...), s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Planilha de efetivo do DP (.xls/.xlsx). Atualiza pela matrícula; a composição das equipes não muda, só o vínculo
    das pessoas (número antes do nome → matrícula)."""
    r = importar_efetivo(s, c.obra_id, arquivo.file, nome_arquivo=arquivo.filename or "efetivo.xls",
                         usuario=c.usuario.id)
    from app.modules.equipes.application.vincular_efetivo import vincular_equipes

    return {**r, "vinculo_equipes": vincular_equipes(s, c.obra_id)}


@router.get("/colaboradores", response_model=list[ColaboradorOut])
def listar(situacao: str | None = None, empresa: str | None = None, q: str | None = None, sem_equipe: bool = False,
           s: Session = Depends(get_session), c: ContextoObra = Depends(ler)):
    stmt = select(ColaboradorModel).where(ColaboradorModel.obra_id == c.obra_id)
    if situacao:
        stmt = stmt.where(ColaboradorModel.situacao.in_(situacao.split(",")))
    if empresa:
        stmt = stmt.where(ColaboradorModel.empresa.in_(empresa.split("|")))
    if q:
        stmt = stmt.where(or_(ColaboradorModel.nome.ilike(f"%{q}%"), ColaboradorModel.matricula.ilike(f"{q}%"),
                              ColaboradorModel.funcao.ilike(f"%{q}%")))
    membro, enc = _vinculos(s, c.obra_id)
    dp = depara(s, c.obra_id)
    out = [_out(m, membro, enc, dp) for m in s.scalars(stmt.order_by(ColaboradorModel.nome))]
    return [o for o in out if not (sem_equipe and o.equipe_id)]


@router.get("/resumo")
def resumo(s: Session = Depends(get_session), c: ContextoObra = Depends(ler)):
    cs = list(s.scalars(select(ColaboradorModel).where(ColaboradorModel.obra_id == c.obra_id)))
    membro, enc = _vinculos(s, c.obra_id)
    dp = depara(s, c.obra_id)
    por_sit: dict[str, int] = {}
    for m in cs:
        por_sit[m.situacao] = por_sit.get(m.situacao, 0) + 1
    ativos = [m for m in cs if Situacao(m.situacao).ativo]
    ult = s.scalar(select(ImportacaoEfetivoModel).where(ImportacaoEfetivoModel.obra_id == c.obra_id)
                   .order_by(ImportacaoEfetivoModel.id.desc()).limit(1))
    # spec 161: a mesma regra da coluna Equipe (número normalizado, crachá ou matrícula) — antes comparava o crachá cru
    # spec 166: desmobilizado é quem saiu (desmobilizado/desistência); em mobilização (em processo, aguardando crachá,
    # previsto) já em equipe é outro aviso — a pessoa pode estar trabalhando e o STATUS do DP ainda não virou "V"
    def saiu(m: ColaboradorModel) -> bool:
        return Situacao(m.situacao).saiu

    desm = [m for m in cs if saiu(m) and _da_pessoa(m, membro)]
    desm_em_equipe = [m.nome for m in desm]
    desm_encarregando = [f"{m.nome} ({_da_pessoa(m, enc).nome})" for m in cs if saiu(m) and _da_pessoa(m, enc)]
    mob_em_equipe = [m for m in cs if Situacao(m.situacao).em_mobilizacao and (_da_pessoa(m, membro) or _da_pessoa(m, enc))]
    funcoes_sem = {m.funcao_chave for m in ativos if m.funcao_chave and not (m.funcao_chave in dp and (dp[m.funcao_chave].recurso or dp[m.funcao_chave].ignorar))}
    return {
        "total": len(cs), "por_situacao": por_sit,
        "por_empresa": {e: sum(1 for m in ativos if m.empresa == e) for e in sorted({m.empresa for m in ativos})},
        "ativos": len(ativos), "em_mobilizacao": sum(1 for m in cs if Situacao(m.situacao).em_mobilizacao),
        "sem_equipe": sum(1 for m in ativos if not (_da_pessoa(m, membro) or _da_pessoa(m, enc))),
        "fora_do_ultimo_arquivo": sum(1 for m in cs if not m.no_ultimo_arquivo),
        "desmobilizados_em_equipe": desm_em_equipe[:50], "desmobilizados_em_equipe_total": len(desm_em_equipe),
        "desmobilizados_em_equipe_ids": [m.id for m in desm],
        "desmobilizados_encarregando": desm_encarregando[:50],
        "em_mobilizacao_em_equipe": [{"id": m.id, "nome": m.nome, "situacao": Situacao(m.situacao).rotulo,
                                      "status_planilha": m.status_original} for m in mob_em_equipe[:50]],
        "em_mobilizacao_em_equipe_total": len(mob_em_equipe),
        "crachas_provisorios": sum(1 for m in cs if cracha_provisorio(m.cracha)),
        "funcoes_sem_depara": len(funcoes_sem),
        "ultima_importacao": ({"arquivo": ult.arquivo, "em": ult.importado_em.isoformat(), "resumo": ult.resumo}
                              if ult else None),
    }


@router.get("/movimentos")
def movimentos(colaborador_id: int | None = None, limite: int = 200, s: Session = Depends(get_session),
               c: ContextoObra = Depends(ler)):
    stmt = (select(MovimentoEfetivoModel, ColaboradorModel.nome)
            .join(ColaboradorModel, ColaboradorModel.id == MovimentoEfetivoModel.colaborador_id)
            .where(MovimentoEfetivoModel.obra_id == c.obra_id))
    if colaborador_id:
        stmt = stmt.where(MovimentoEfetivoModel.colaborador_id == colaborador_id)
    return [{"id": mv.id, "colaborador_id": mv.colaborador_id, "nome": nome, "tipo": mv.tipo, "de": mv.de,
             "para": mv.para, "em": mv.em.isoformat()}
            for mv, nome in s.execute(stmt.order_by(MovimentoEfetivoModel.id.desc()).limit(min(limite, 1000)))]


class CrachaIn(BaseModel):
    cracha: str | None = Field(None, max_length=20)


@router.put("/colaboradores/{cid}/cracha", response_model=ColaboradorOut)
def definir_cracha(cid: int, d: CrachaIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Crachá do Simova para quem não tem matrícula própria (terceiros)."""
    m = _colab(s, c, cid)
    novo = (d.cracha or "").strip() or None
    if novo and s.scalar(select(ColaboradorModel).where(ColaboradorModel.obra_id == c.obra_id,
                                                        ColaboradorModel.cracha == novo, ColaboradorModel.id != m.id)):
        raise DomainError(f"o crachá {novo} já é de outra pessoa", "cracha")
    if novo and cracha_provisorio(novo) and novo != m.cracha:
        raise DomainError("PROV… é o crachá provisório do sistema — digite o crachá da contratante", "cracha")
    antigo = m.cracha
    # spec 166: as equipes da obra (membro e encarregado) passam ao número novo; sair do crachá provisório vai ao histórico
    trocar_cracha(s, c.obra_id, m, novo)
    if antigo != novo:
        s.add(MovimentoEfetivoModel(obra_id=c.obra_id, colaborador_id=m.id, tipo="CRACHA", de=antigo, para=novo,
                                    por=c.usuario.id))
    s.flush()
    membro, enc = _vinculos(s, c.obra_id)
    return _out(m, membro, enc, depara(s, c.obra_id))


class CrachasIn(BaseModel):
    colaboradores: list[int]
    provisorio: bool = False  # quem ficar sem número recebe o crachá provisório PROV… (spec 166)


@router.post("/colaboradores/crachas/automatico")
def crachas_automaticos(d: CrachasIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Spec 166: quem não tem crachá do Simova (terceiros) recebe o crachá Vale da planilha ou, sem ele, a matrícula da
    empresa — só se o número não for de outra pessoa da obra (crachá ou matrícula, normalizados). Quem tem crachá fica."""
    todos = list(s.scalars(select(ColaboradorModel).where(ColaboradorModel.obra_id == c.obra_id)))
    dono: dict[str, set[int]] = {}
    for m in todos:  # o crachá Vale de outra pessoa também não serve
        for n in _numeros(m) | ({codigo_normal(m.cracha_vale)} - {""}):
            dono.setdefault(n, set()).add(m.id)
    alvo = {cid for cid in d.colaboradores}
    definidos, conflitos, sem_numero = [], [], []
    for m in todos:
        if m.id not in alvo or m.cracha:
            continue
        opcoes = [(m.cracha_vale, "crachá Vale"), (m.matricula, "matrícula")]
        escolhido = None
        for numero, origem in opcoes:
            n = codigo_normal(numero)
            if not n:
                continue
            outros = dono.get(n, set()) - {m.id}
            if outros:
                quem = next(x.nome for x in todos if x.id in outros)
                conflitos.append({"id": m.id, "nome": m.nome, "numero": str(numero).strip(), "origem": origem, "de": quem})
                continue
            escolhido = (str(numero).strip()[:20], origem, n)
            break
        if escolhido is None:
            if not any(codigo_normal(x) for x, _ in opcoes):
                sem_numero.append({"id": m.id, "nome": m.nome})
            continue
        m.cracha = escolhido[0]
        dono.setdefault(escolhido[2], set()).add(m.id)
        definidos.append({"id": m.id, "nome": m.nome, "cracha": m.cracha, "origem": escolhido[1]})
    resolvidos = {x["id"] for x in definidos}
    provisorios = []
    if d.provisorio:  # até o crachá da contratante chegar: entra em equipe, presença e organograma; não vai ao Simova
        usados = [m.cracha for m in todos if m.cracha]
        for m in todos:
            if m.id in alvo and not m.cracha:
                m.cracha = proximo_provisorio(usados)
                usados.append(m.cracha)
                provisorios.append({"id": m.id, "nome": m.nome, "cracha": m.cracha})
                s.add(MovimentoEfetivoModel(obra_id=c.obra_id, colaborador_id=m.id, tipo="CRACHA", de=None,
                                            para=f"{m.cracha} (provisório)", por=c.usuario.id))
                resolvidos.add(m.id)
    s.flush()
    # quem ainda ficou sem crachá: não entra em equipe (a tela leva só os outros e avisa)
    conflitos = [x for x in conflitos if x["id"] not in resolvidos]
    sem_numero = [x for x in sem_numero if x["id"] not in resolvidos]
    return {"definidos": definidos, "provisorios": provisorios, "conflitos": conflitos, "sem_numero": sem_numero,
            "sem_cracha_ids": sorted({x["id"] for x in conflitos + sem_numero})}


# ---- ficha do colaborador: criar, editar, excluir (spec 087) ------------------------------------------
_FICHA = ("apelido", "email_corporativo", "centro_custo", "tipo_contrato", "turno", "horas_dia", "alojamento",
          "folga_campo", "fim_experiencia", "brigadista", "periculosidade", "insalubridade", "cnh_categoria",
          "cnh_validade", "observacoes")


class FichaIn(BaseModel):
    nome: str = Field(min_length=3, max_length=150)
    empresa: str = Field(EMPRESA_PROPRIA, max_length=80)
    matricula: str | None = Field(None, max_length=20)
    cracha: str | None = Field(None, max_length=20)
    funcao: str | None = Field(None, max_length=120)
    situacao: Situacao = Situacao.EM_PROCESSO
    dp: str | None = Field(None, max_length=20)
    tipo_mo: str | None = Field(None, max_length=10)
    admissao: date | None = None
    demissao: date | None = None
    mobilizacao_prevista: date | None = None
    apelido: str | None = Field(None, max_length=60)
    email_corporativo: str | None = Field(None, max_length=120)
    centro_custo: str | None = Field(None, max_length=60)
    tipo_contrato: str | None = Field(None, max_length=30)
    turno: str | None = Field(None, max_length=30)
    horas_dia: float | None = None
    alojamento: str | None = Field(None, max_length=40)
    folga_campo: str | None = Field(None, max_length=30)
    fim_experiencia: date | None = None
    brigadista: bool = False
    periculosidade: bool = False
    insalubridade: bool = False
    cnh_categoria: str | None = Field(None, max_length=5)
    cnh_validade: date | None = None
    observacoes: str | None = Field(None, max_length=2000)


def _limpo(v):
    if isinstance(v, str):
        v = " ".join(v.split()) if "\n" not in v else v.strip()
        return v or None
    return v


def _ficha_out(m: ColaboradorModel, s: Session, obra_id: int) -> dict:
    membro, enc = _vinculos(s, obra_id)
    base = _out(m, membro, enc, depara(s, obra_id)).model_dump()
    return {**base, **{k: getattr(m, k) for k in _FICHA}, "origem": m.origem, "cadastro_pendente": m.cadastro_pendente,
            "criado_em": m.criado_em, "atualizado_em": m.atualizado_em}


def _gravar_ficha(s: Session, c: ContextoObra, m: ColaboradorModel, d: FichaIn, novo: bool = False) -> None:
    from app.modules.efetivo.domain.efetivo import Ficha, chave_cadastro, normalizar_matricula

    nome = " ".join(d.nome.split()).upper()
    empresa = " ".join(d.empresa.split()) or EMPRESA_PROPRIA
    Ficha(nome=nome, empresa=empresa, situacao=d.situacao, email_corporativo=_limpo(d.email_corporativo),
          horas_dia=d.horas_dia, cnh_categoria=_limpo(d.cnh_categoria), tipo_contrato=_limpo(d.tipo_contrato),
          admissao=d.admissao, demissao=d.demissao)
    mat = normalizar_matricula(d.matricula) if d.matricula else None
    chave = chave_cadastro(empresa, mat, nome)
    outro = s.scalar(select(ColaboradorModel).where(ColaboradorModel.obra_id == c.obra_id, ColaboradorModel.chave == chave,
                                                    ColaboradorModel.id != (m.id or 0)))
    if outro is not None:
        raise DomainError(f"{outro.nome} já está no efetivo com {'a matrícula ' + mat if mat else 'esse nome'}", "matricula" if mat else "nome")
    cracha = _limpo(d.cracha) or (mat if empresa == EMPRESA_PROPRIA else None)
    if cracha and s.scalar(select(ColaboradorModel).where(ColaboradorModel.obra_id == c.obra_id, ColaboradorModel.cracha == cracha,
                                                          ColaboradorModel.id != (m.id or 0))):
        raise DomainError(f"o crachá {cracha} já é de outra pessoa", "cracha")
    if not novo:
        if m.situacao != d.situacao.value:
            s.add(MovimentoEfetivoModel(obra_id=c.obra_id, colaborador_id=m.id, tipo="SITUACAO", de=_rotulo(m.situacao),
                                        para=d.situacao.rotulo, por=c.usuario.id))
        if chave_texto(m.funcao) != chave_texto(d.funcao):
            s.add(MovimentoEfetivoModel(obra_id=c.obra_id, colaborador_id=m.id, tipo="FUNCAO", de=m.funcao, para=_limpo(d.funcao),
                                        por=c.usuario.id))
        if m.cracha and m.cracha != cracha:  # leva o crachá novo para as equipes
            for mb in s.scalars(select(EquipeMembroModel).where(EquipeMembroModel.cracha == m.cracha)):
                mb.cracha = cracha
            for e in s.scalars(select(EquipeModel).where(EquipeModel.obra_id == c.obra_id, EquipeModel.encarregado_cracha == m.cracha)):
                e.encarregado_cracha = cracha
    m.chave, m.nome, m.empresa, m.matricula, m.cracha = chave, nome[:150], empresa, mat, cracha
    m.funcao = _limpo(d.funcao)
    m.funcao_chave = chave_texto(m.funcao) or None
    m.situacao, m.dp, m.tipo_mo = d.situacao.value, _limpo(d.dp), (_limpo(d.tipo_mo) or "").upper() or None
    m.admissao, m.demissao, m.mobilizacao_prevista = d.admissao, d.demissao, d.mobilizacao_prevista
    for k in _FICHA:
        setattr(m, k, _limpo(getattr(d, k)))
    if mat:
        m.cadastro_pendente = False
    if novo:
        s.add(m)
    s.flush()
    if novo:
        s.add(MovimentoEfetivoModel(obra_id=c.obra_id, colaborador_id=m.id, tipo="ENTRADA", de=None,
                                    para=f"{d.situacao.rotulo} (cadastro manual)", por=c.usuario.id))
        s.flush()


@router.get("/colaboradores/{cid}")
def ficha(cid: int, s: Session = Depends(get_session), c: ContextoObra = Depends(ler)):
    return _ficha_out(_colab(s, c, cid), s, c.obra_id)


@router.post("/colaboradores", status_code=201)
def criar_colaborador(d: FichaIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Cadastro manual (quem ainda não veio na planilha do DP). Com matrícula, a próxima importação atualiza o mesmo
    registro; sem matrícula, a chave é provisória pelo nome e se completa quando a matrícula chegar."""
    m = ColaboradorModel(obra_id=c.obra_id, origem="manual", no_ultimo_arquivo=False)
    _gravar_ficha(s, c, m, d, novo=True)
    return _ficha_out(m, s, c.obra_id)


@router.put("/colaboradores/{cid}")
def atualizar_colaborador(cid: int, d: FichaIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    m = _colab(s, c, cid)
    _gravar_ficha(s, c, m, d)
    return _ficha_out(m, s, c.obra_id)


def historico_que_impede(s: Session, obra_id: int, cid: int) -> list[str]:
    """Registros que são prova (presença, assinaturas, aceite LGPD, testes): com eles não se exclui, desmobiliza-se."""
    from app.modules.lgpd.infra.models import AceiteLgpdModel, EvidenciaAssinaturaModel
    from app.modules.presenca.infra.models import LeituraPresencaModel
    from app.modules.preventivos.infra.models import TestePreventivoModel

    out = []
    for modelo, rotulo in ((LeituraPresencaModel, "leituras de presença"), (AceiteLgpdModel, "termos LGPD"),
                           (EvidenciaAssinaturaModel, "assinaturas"), (TestePreventivoModel, "testes de etilômetro")):
        n = s.scalar(select(func.count()).select_from(modelo).where(modelo.colaborador_id == cid))
        if n:
            out.append(f"{n} {rotulo}")
    return out


@router.delete("/colaboradores/{cid}", status_code=204)
def excluir_colaborador(cid: int, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Só quem foi cadastrado por engano: com histórico de presença/assinaturas o registro é prova — desmobilize."""
    m = _colab(s, c, cid)
    prova = historico_que_impede(s, c.obra_id, cid)
    if prova:
        raise DomainError(f"{m.nome} tem {', '.join(prova)}: mude a situação para Desmobilizado em vez de excluir")
    if m.cracha and s.scalar(select(EquipeModel).where(EquipeModel.obra_id == c.obra_id, EquipeModel.encarregado_cracha == m.cracha)):
        raise DomainError(f"{m.nome} é encarregado de uma equipe: troque o encarregado antes")
    _tirar_de_equipes(s, c.obra_id, m)
    s.delete(m)


# ---- equipes montadas pelo efetivo ----------------------------------------------------------------------
def _numeros(m: ColaboradorModel) -> set[str]:
    """Os números pelos quais a pessoa aparece numa equipe: crachá e matrícula, normalizados (spec 151)."""
    return {k for k in (codigo_normal(m.cracha), codigo_normal(m.matricula)) if k}


def _tirar_de_equipes(s: Session, obra_id: int, m: ColaboradorModel) -> str | None:
    saiu = None
    nums = _numeros(m)
    for e in s.scalars(select(EquipeModel).where(EquipeModel.obra_id == obra_id)):
        for mb in list(e.membros):
            if codigo_normal(mb.cracha) in nums:
                e.membros.remove(mb)
                saiu = e.nome
    return saiu


def _mover(s: Session, c: ContextoObra, m: ColaboradorModel, equipe: EquipeModel | None) -> list[str]:
    """Põe na equipe ou tira de todas. Ao tirar, devolve as equipes de onde saiu (vazio = já estava sem equipe)."""
    if equipe is None:
        return _tirar(s, c, m)
    if not m.cracha:
        raise DomainError(f"{m.nome} não tem crachá/matrícula: defina o crachá antes de colocar em equipe")
    if equipe is not None and equipe.encarregado_cracha == m.cracha:
        raise DomainError(f"{m.nome} é o encarregado de {equipe.nome}")
    from app.modules.equipes.application.alocacao import Alocador

    al = Alocador(s, c.obra_id, c.usuario.id)
    nums = _numeros(m)
    if any(codigo_normal(x.cracha) in nums for x in equipe.membros):
        return []  # já está nesta equipe
    # entra e sai sozinho da outra equipe (líder pode ficar em mais de uma) — spec 107
    al.incluir(equipe, m.cracha, m.nome)
    return []


def _tirar(s: Session, c: ContextoObra, m: ColaboradorModel) -> list[str]:
    """Sai de todas as equipes em que é funcionário(a) — pelo crachá ou pela matrícula, normalizados, como a coluna Equipe
    mostra (spec 161: antes só o crachá escrito igual saía e a tela dizia "sucesso"). Cada saída vai ao histórico."""
    from app.modules.equipes.application.alocacao import Alocador

    nums = _numeros(m)
    if not nums:
        return []
    al = Alocador(s, c.obra_id, c.usuario.id)
    saiu: list[str] = []
    for e in s.scalars(select(EquipeModel).where(EquipeModel.obra_id == c.obra_id)):
        for mb in [x for x in e.membros if codigo_normal(x.cracha) in nums]:
            e.membros.remove(mb)
            al.saiu(e, mb.cracha)
            saiu.append(e.nome)
    return saiu


def _equipe(s: Session, c: ContextoObra, eid: int) -> EquipeModel:
    e = s.get(EquipeModel, eid)
    if e is None or e.obra_id != c.obra_id:
        raise NotFoundError("Equipe", eid)
    return e


class MoverIn(BaseModel):
    colaboradores: list[int]
    equipe_id: int | None = None  # None = tirar da equipe


@router.put("/equipe")
def mover(d: MoverIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Coloca (ou tira) colaboradores numa equipe. Cada pessoa fica em uma equipe só."""
    e = _equipe(s, c, d.equipe_id) if d.equipe_id else None
    sem = [m.nome for m in (_colab(s, c, x) for x in d.colaboradores) if not m.cracha]
    if sem and e is not None:
        raise DomainError(f"sem crachá/matrícula (defina o crachá ou tire da seleção): {', '.join(sem)}", "colaboradores")
    tirados, ja_sem = [], []
    pessoas = [_colab(s, c, cid) for cid in d.colaboradores]
    for m in pessoas:
        saiu = _mover(s, c, m, e)
        if e is None:
            (tirados if saiu else ja_sem).append(m.nome)
    s.flush()
    if e is not None:
        return {"movidos": len(d.colaboradores), "equipe": e.nome}
    # confere depois de gravar: ninguém pode continuar como funcionário de equipe; encarregado só sai trocando o encarregado
    membro, enc = _vinculos(s, c.obra_id)
    ainda = [m.nome for m in pessoas if _da_pessoa(m, membro)]
    encarregando = [f"{m.nome} ({_da_pessoa(m, enc).nome})" for m in pessoas if _da_pessoa(m, enc)]
    return {"movidos": len(tirados), "equipe": None, "tirados": tirados, "ja_sem_equipe": ja_sem, "ainda_em_equipe": ainda,
            "encarregando": encarregando}


class NovaEquipeIn(BaseModel):
    nome: str = Field("", max_length=120)
    disciplina_padrao: str | None = None  # nome no padrão da obra, número automático (spec 107)
    encarregado_id: int
    colaboradores: list[int] = []
    turno: str | None = "Diurno"
    jornada_horas: float = Field(9.0, gt=0, le=24)
    responsavel: str | None = None
    codigo_simova: str | None = None
    # spec 166: a equipe já sai do efetivo com os líderes e o lugar no organograma
    responsavel_id: int | None = None  # engenheiro/responsável (pessoa do efetivo)
    supervisor_id: int | None = None
    setor_id: int | None = None
    subsetor_id: int | None = None  # disciplina do setor


@router.post("/equipes", status_code=201)
def criar_equipe(d: NovaEquipeIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Cria a equipe com o encarregado e os colaboradores escolhidos no efetivo."""
    if d.disciplina_padrao is not None:
        from app.modules.equipes.application.nome import nome_da_nova_equipe

        d.nome = nome_da_nova_equipe(s, c.obra_id, d.disciplina_padrao)
    if len(d.nome.strip()) < 2:
        raise DomainError("dê um nome à equipe", "nome")
    if s.scalar(select(EquipeModel).where(EquipeModel.obra_id == c.obra_id, EquipeModel.nome == d.nome.strip())):
        raise DomainError(f"já existe a equipe {d.nome}", "nome")
    enc = _colab(s, c, d.encarregado_id)
    resp = _colab(s, c, d.responsavel_id) if d.responsavel_id else None
    sup = _colab(s, c, d.supervisor_id) if d.supervisor_id else None
    setor_id, subsetor_id = _lugar_no_organograma(s, c.obra_id, d.setor_id, d.subsetor_id)
    sem = [m.nome for m in (_colab(s, c, x) for x in d.colaboradores) if not m.cracha]
    if sem:
        raise DomainError(f"sem crachá/matrícula (defina o crachá ou tire da seleção): {', '.join(sem)}", "colaboradores")
    if not enc.cracha:
        raise DomainError(f"o encarregado {enc.nome} não tem crachá/matrícula", "encarregado_id")
    outra = s.scalar(select(EquipeModel).where(EquipeModel.obra_id == c.obra_id,
                                               EquipeModel.encarregado_cracha == enc.cracha))
    if outra:
        raise DomainError(f"{enc.nome} já encarrega a equipe {outra.nome}", "encarregado_id")
    codigo = (d.codigo_simova or "").strip() or None
    if codigo is None:
        usados = [int(x) for x in s.scalars(select(EquipeModel.codigo_simova).where(EquipeModel.obra_id == c.obra_id))
                  if x and str(x).isdigit()]
        codigo = str(max(usados, default=0) + 1)
    e = EquipeModel(obra_id=c.obra_id, nome=d.nome.strip(), encarregado_cracha=enc.cracha,
                    encarregado_nome=enc.nome, jornada_horas=d.jornada_horas, turno=d.turno,
                    responsavel=(resp.nome[:150] if resp else d.responsavel), codigo_simova=codigo, ativo=True,
                    responsavel_id=resp.id if resp else None, supervisor_id=sup.id if sup else None,
                    setor_id=setor_id, subsetor_id=subsetor_id)
    s.add(e)
    s.flush()
    _tirar_de_equipes(s, c.obra_id, enc)
    for cid in d.colaboradores:
        if cid != enc.id:
            _mover(s, c, _colab(s, c, cid), e)
    s.flush()
    return {"id": e.id, "nome": e.nome, "codigo_simova": e.codigo_simova, "membros": len(e.membros)}


def _lugar_no_organograma(s: Session, obra_id: int, setor_id: int | None, subsetor_id: int | None) -> tuple[int | None, int | None]:
    """Setor e disciplina da obra; a disciplina leva o setor dela (escolher só a disciplina basta)."""
    if subsetor_id:
        sub = s.get(SubsetorObraModel, subsetor_id)
        if sub is None or sub.obra_id != obra_id:
            raise NotFoundError("Disciplina", subsetor_id)
        if setor_id and setor_id != sub.setor_id:
            raise DomainError("a disciplina escolhida é de outro setor", "subsetor_id")
        return sub.setor_id, sub.id
    if setor_id:
        st = s.get(SetorObraModel, setor_id)
        if st is None or st.obra_id != obra_id:
            raise NotFoundError("Setor", setor_id)
        return st.id, None
    return None, None


# ---- de-para de funções ---------------------------------------------------------------------------------
def _recursos_cpu(s: Session, obra_id: int) -> list[str]:
    from app.modules.referencias.infra.models import CpuRecursoModel, VersaoReferenciaModel

    vid = s.scalar(select(VersaoReferenciaModel.id).where(
        VersaoReferenciaModel.obra_id == obra_id, VersaoReferenciaModel.tipo == "CPU", VersaoReferenciaModel.vigente.is_(True)))
    if vid is None:
        return []
    return sorted(set(s.scalars(select(CpuRecursoModel.recurso).where(CpuRecursoModel.versao_id == vid,
                                                                      CpuRecursoModel.tipo == "MOD"))))


@router.get("/funcoes")
def funcoes(s: Session = Depends(get_session), c: ContextoObra = Depends(ler)):
    """Funções do efetivo (como o DP escreve) com quantas pessoas, o de-para atual e a sugestão pela CPU."""
    cs = list(s.scalars(select(ColaboradorModel).where(ColaboradorModel.obra_id == c.obra_id)))
    dp = depara(s, c.obra_id)
    recursos = _recursos_cpu(s, c.obra_id)
    grupos: dict[str, dict] = {}
    for m in cs:
        if not m.funcao_chave:
            continue
        g = grupos.setdefault(m.funcao_chave, {"funcao": m.funcao, "total": 0, "ativos": 0})
        g["total"] += 1
        g["ativos"] += 1 if Situacao(m.situacao).ativo else 0
    for k, d in dp.items():
        grupos.setdefault(k, {"funcao": d.funcao, "total": 0, "ativos": 0})
    out = []
    for k, g in grupos.items():
        d = dp.get(k)
        out.append({"funcao_chave": k, **g, "recurso": d.recurso if d else None, "ignorar": d.ignorar if d else False,
                    "definido": bool(d and (d.recurso or d.ignorar)), "criada_na_obra": bool(d and d.criada_na_obra),
                    "sugestao": sugerir_recurso(g["funcao"], recursos)})
    out.sort(key=lambda x: (x["definido"], -x["ativos"], x["funcao"]))
    return {"recursos_cpu": recursos, "funcoes": out}


class DeParaItem(BaseModel):
    funcao: str
    recurso: str | None = None
    ignorar: bool = False


class DeParaIn(BaseModel):
    itens: list[DeParaItem]


@router.put("/funcoes")
def salvar_funcoes(d: DeParaIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    dp = depara(s, c.obra_id)
    n = 0
    for it in d.itens:
        k = chave_texto(it.funcao)
        if not k:
            continue
        rec = " ".join((it.recurso or "").split()) or None
        m = dp.get(k)
        if rec is None and not it.ignorar:  # limpar o de-para (a função criada na obra continua na lista)
            if m is not None:
                if m.criada_na_obra:
                    m.recurso, m.ignorar, m.atualizado_por = None, False, c.usuario.id
                else:
                    s.delete(m)
                n += 1
            continue
        if m is None:
            m = DeParaFuncaoModel(obra_id=c.obra_id, funcao_chave=k, funcao=" ".join(it.funcao.split())[:120])
            s.add(m)
            dp[k] = m
        m.recurso, m.ignorar, m.atualizado_por = (None if it.ignorar else rec[:120] if rec else None), it.ignorar, c.usuario.id
        n += 1
    s.flush()
    return {"salvos": n}


@router.post("/funcoes/sugeridas")
def aplicar_sugestoes(s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Grava a sugestão para as funções ainda sem de-para (não mexe nas já definidas)."""
    lista = funcoes(s, c)["funcoes"]
    itens = [DeParaItem(funcao=f["funcao"], recurso=f["sugestao"]) for f in lista if not f["definido"] and f["sugestao"]]
    salvar_funcoes(DeParaIn(itens=itens), s, c)
    return {"aplicadas": len(itens)}


class NovaFuncaoIn(BaseModel):
    funcao: str = Field(min_length=3, max_length=120)
    recurso: str | None = Field(None, max_length=120)


@router.get("/funcoes/lista")
def lista_funcoes(s: Session = Depends(get_session), c: ContextoObra = Depends(ler)):
    """Funções de contratação da obra (spec 089) para os formulários: vaga, nova aquisição, ficha."""
    from app.modules.efetivo.infra.gateway import funcoes_de_contratacao

    return [f.__dict__ for f in funcoes_de_contratacao(s, c.obra_id).values()]


@router.post("/funcoes/nova", status_code=201)
def nova_funcao(d: NovaFuncaoIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Cria uma função de contratação padronizada. O de-para com a CPU pode ser feito depois."""
    from app.modules.efetivo.infra.gateway import funcoes_de_contratacao

    nome = " ".join(d.funcao.split()).upper()
    k = chave_texto(nome)
    existente = funcoes_de_contratacao(s, c.obra_id).get(k)
    if existente is not None:
        raise DomainError(f"a função {existente.funcao} já existe", "funcao")
    rec = " ".join((d.recurso or "").split()) or None
    m = DeParaFuncaoModel(obra_id=c.obra_id, funcao_chave=k, funcao=nome[:120], recurso=rec[:120] if rec else None,
                          ignorar=False, criada_na_obra=True, atualizado_por=c.usuario.id)
    s.add(m)
    s.flush()
    return {"funcao_chave": k, "funcao": m.funcao, "recurso": m.recurso, "pessoas": 0, "criada_na_obra": True}


@router.delete("/funcoes/{funcao_chave}", status_code=204)
def excluir_funcao(funcao_chave: str, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Só a função criada na obra e sem uso (pessoas, vagas ou processos de mobilização)."""
    from app.modules.mobilizacao.infra.models import ProcessoMobilizacaoModel, VagaModel

    m = s.scalar(select(DeParaFuncaoModel).where(DeParaFuncaoModel.obra_id == c.obra_id, DeParaFuncaoModel.funcao_chave == funcao_chave))
    if m is None or not m.criada_na_obra:
        raise DomainError("só a função criada na obra pode ser excluída (as do DP saem da planilha)")
    usos = [(ColaboradorModel, ColaboradorModel.funcao_chave, "pessoa(s)"), (VagaModel, VagaModel.funcao_chave, "vaga(s)"),
            (ProcessoMobilizacaoModel, ProcessoMobilizacaoModel.funcao_chave, "processo(s) de mobilização")]
    em_uso = []
    for modelo, col, rot in usos:
        n = s.scalar(select(func.count()).select_from(modelo).where(modelo.obra_id == c.obra_id, col == funcao_chave))
        if n:
            em_uso.append(f"{n} {rot}")
    if em_uso:
        raise DomainError(f"{m.funcao} está em uso: {', '.join(em_uso)}")
    s.delete(m)


# ---- organograma ---------------------------------------------------------------------------------------
def frentes_das_equipes(s: Session, obra_id: int) -> dict[int, tuple[str | None, str | None]]:
    """equipe → (frente, área) para o organograma por frente. Vale a frente escolhida na equipe (código da área ou
    do local, em `frente_codigo`); sem ela, a área onde a equipe mais aparece na programação mais recente dela."""
    from collections import Counter

    from app.modules.frentes.infra.models import AreaFrenteModel, LocalFrenteModel
    from app.modules.planejamento.infra.models import LinhaProgramacaoModel, ProgramacaoModel

    locais = {x.id: x for x in s.scalars(select(LocalFrenteModel).where(LocalFrenteModel.obra_id == obra_id))}
    areas = {x.id: x for x in s.scalars(select(AreaFrenteModel).where(AreaFrenteModel.obra_id == obra_id))}
    area_cod = {a.codigo: a for a in areas.values()}
    local_cod = {x.codigo: x for x in locais.values()}
    rot_local = lambda x: f"{x.codigo} · {x.descricao}"  # noqa: E731
    rot_area = lambda a: f"{a.codigo} · {a.descricao}"  # noqa: E731
    # programação mais recente de cada equipe → área mais frequente nela
    ultima: dict[int, int] = {}
    contagem: dict[int, Counter] = {}
    for eq, area_id, pid in s.execute(select(LinhaProgramacaoModel.equipe_id, LinhaProgramacaoModel.area_id, ProgramacaoModel.id)
                                      .join(ProgramacaoModel, ProgramacaoModel.id == LinhaProgramacaoModel.programacao_id)
                                      .where(ProgramacaoModel.obra_id == obra_id, LinhaProgramacaoModel.equipe_id.is_not(None))
                                      .order_by(ProgramacaoModel.inicio.desc(), ProgramacaoModel.id.desc())):
        if ultima.setdefault(eq, pid) != pid or area_id not in areas:
            continue
        contagem.setdefault(eq, Counter())[area_id] += 1
    out: dict[int, tuple[str | None, str | None]] = {}
    for e in s.scalars(select(EquipeModel).where(EquipeModel.obra_id == obra_id)):
        cod = (e.frente_codigo or "").strip()
        if cod in area_cod:
            a = area_cod[cod]
            out[e.id] = (rot_local(locais[a.local_id]) if a.local_id in locais else None, rot_area(a))
        elif cod in local_cod:
            out[e.id] = (rot_local(local_cod[cod]), None)
        elif e.id in contagem:
            a = areas[contagem[e.id].most_common(1)[0][0]]
            out[e.id] = (rot_local(locais[a.local_id]) if a.local_id in locais else None, rot_area(a))
    return out


def _config(s: Session, obra_id: int) -> OrganogramaConfigModel:
    cfg = s.scalar(select(OrganogramaConfigModel).where(OrganogramaConfigModel.obra_id == obra_id))
    if cfg is None:
        cfg = OrganogramaConfigModel(obra_id=obra_id, cores={})
        s.add(cfg)
        s.flush()
    return cfg


def _cores(cfg: OrganogramaConfigModel | None) -> dict:
    return {**CORES_PADRAO, **((cfg.cores if cfg else None) or {})}


@router.get("/organograma")
def organograma(q: str | None = None, vista: str = "setor", s: Session = Depends(get_session), c: ContextoObra = Depends(ler)):
    """vista=setor: Obra → Setor → Disciplina → Equipe → Função; vista=frente: Obra → Setor → Frente → Área → Equipe."""
    from app.modules.obras.infra.models import ObraModel

    obra = s.get(ObraModel, c.obra_id)
    todos = list(s.scalars(select(ColaboradorModel).where(ColaboradorModel.obra_id == c.obra_id)))
    por_id = {m.id: m for m in todos}
    cs = {m.cracha: m for m in todos if m.cracha}
    cfg = s.scalar(select(OrganogramaConfigModel).where(OrganogramaConfigModel.obra_id == c.obra_id))
    geral = por_id.get(cfg.responsavel_id) if cfg and cfg.responsavel_id else None
    setores_m = list(s.scalars(select(SetorObraModel).where(SetorObraModel.obra_id == c.obra_id)))
    disc_m = list(s.scalars(select(SubsetorObraModel).where(SubsetorObraModel.obra_id == c.obra_id)))
    setor_nome = {st.id: st.nome for st in setores_m}
    disc_nome = {d.id: (d.setor_id, d.nome) for d in disc_m}
    # responsáveis (obra, setores, disciplinas) aparecem só na própria caixa: fora das listas de funções e da contagem
    responsaveis = {m.id for m in [geral, *(por_id.get(x.responsavel_id) for x in [*setores_m, *disc_m])] if m is not None}
    equipes_ativas = list(s.scalars(select(EquipeModel).where(EquipeModel.obra_id == c.obra_id, EquipeModel.ativo.is_(True))))
    # responsáveis (engenheiros) das equipes: caixa própria abaixo do dono do setor, fora das listas de funções
    responsaveis |= {e.responsavel_id for e in equipes_ativas if e.responsavel_id}
    responsaveis |= {e.supervisor_id for e in equipes_ativas if e.supervisor_id}
    pessoas: list[PessoaOrg] = []
    na_equipe: set[str] = set()
    por_frente = vista == "frente"
    frente_de = frentes_das_equipes(s, c.obra_id) if por_frente else {}
    for e in equipes_ativas:
        enc = cs.get(e.encarregado_cracha or "")
        disciplina = None
        if setores_m:  # com setores cadastrados, vale o setor (e a disciplina) da equipe
            setor = setor_nome.get(e.setor_id) if e.setor_id else None
            d = disc_nome.get(e.subsetor_id) if e.subsetor_id else None
            if d and d[0] == e.setor_id:
                disciplina = d[1]
        else:
            setor = e.frente_codigo or (enc.dp if enc else None)
        base = {"equipe": e.nome, "encarregado": enc.nome if enc else e.encarregado_nome, "setor": setor,
                "disciplina": disciplina, "turno": e.turno or "", "equipe_id": e.id,
                "lider": e.lider.nome if e.lider else None,
                "lider_funcao": e.lider.funcao if e.lider else None,
                "supervisor": e.supervisor.nome if e.supervisor else None,
                "supervisor_funcao": e.supervisor.funcao if e.supervisor else None}
        if por_frente:
            base["frente"], base["area"] = frente_de.get(e.id, (None, None))
        for mb in e.membros:
            m = cs.get(mb.cracha)
            if m is not None and (Situacao(m.situacao).saiu or m.id in responsaveis):
                na_equipe.add(mb.cracha)
                continue  # desmobilizado (alerta no efetivo; em mobilização aparece — spec 166) ou responsável (já está na caixa dele)
            pessoas.append(PessoaOrg(mb.cracha, m.nome if m else mb.nome, (m.funcao if m else None) or mb.funcao or "",
                                     "equipe", papel="membro", **base))
            na_equipe.add(mb.cracha)
        if enc is not None and enc.id not in responsaveis:
            pessoas.append(PessoaOrg(enc.cracha, enc.nome, enc.funcao or "Encarregado", "equipe", papel="encarregado", **base))
            na_equipe.add(enc.cracha)
    for m in todos:
        sit = Situacao(m.situacao)
        if m.cracha in na_equipe or m.id in responsaveis:
            continue
        if sit.ativo:
            pessoas.append(PessoaOrg(m.cracha or m.matricula or "", m.nome, m.funcao or "", "sem-equipe"))
        elif sit.em_mobilizacao:
            pessoas.append(PessoaOrg(m.cracha or m.matricula or "", m.nome, m.funcao or "", "mobilizacao"))
    nome_de = lambda cid: por_id[cid].nome if cid in por_id else None  # noqa: E731
    setores = [SetorOrg(st.nome, nome_de(st.responsavel_id), st.cor, st.ordem,
                        tuple(DisciplinaOrg(d.nome, nome_de(d.responsavel_id), d.cor, d.ordem)
                              for d in disc_m if d.setor_id == st.id))
               for st in setores_m]
    raiz = montar_organograma(obra.nome if obra else "Obra", pessoas, setores, geral.nome if geral else None, por_frente)
    vis = filtrar(raiz, q or "")
    return {"raiz": vis.como_dict() if vis else None, "total": raiz.qtd, "cores": _cores(cfg), "bracos": (cfg.bracos if cfg else None) or {}}


# ---- setores da obra e configuração do organograma -----------------------------------------------------
class PessoaRef(BaseModel):
    id: int
    nome: str
    matricula: str | None
    funcao: str | None
    situacao: str


class SetorIn(BaseModel):
    nome: str = Field(min_length=1, max_length=80)
    cor: str | None = None
    ordem: int = 0
    responsavel_id: int | None = None
    equipes: list[int] = []


class ConfigIn(BaseModel):
    responsavel_id: int | None = None
    cores: dict[str, str] = {}


def _ref(m: ColaboradorModel | None) -> PessoaRef | None:
    return PessoaRef(id=m.id, nome=m.nome, matricula=m.matricula, funcao=m.funcao, situacao=m.situacao) if m else None


def _colaborador(s: Session, obra_id: int, cid: int | None) -> ColaboradorModel | None:
    if cid is None:
        return None
    m = s.get(ColaboradorModel, cid)
    if m is None or m.obra_id != obra_id:
        raise NotFoundError("Colaborador", cid)
    return m


@router.get("/setores")
def listar_setores(s: Session = Depends(get_session), c: ContextoObra = Depends(ler)):
    cfg = s.scalar(select(OrganogramaConfigModel).where(OrganogramaConfigModel.obra_id == c.obra_id))
    equipes = list(s.scalars(select(EquipeModel).where(EquipeModel.obra_id == c.obra_id).order_by(EquipeModel.nome)))
    setores = list(s.scalars(select(SetorObraModel).where(SetorObraModel.obra_id == c.obra_id)
                             .order_by(SetorObraModel.ordem, SetorObraModel.nome)))
    discs = list(s.scalars(select(SubsetorObraModel).where(SubsetorObraModel.obra_id == c.obra_id)
                           .order_by(SubsetorObraModel.ordem, SubsetorObraModel.nome)))
    resp = lambda cid: _ref(s.get(ColaboradorModel, cid) if cid else None)  # noqa: E731
    eq_ref = lambda e: {"id": e.id, "nome": e.nome}  # noqa: E731
    return {
        "setores": [{"id": st.id, "nome": st.nome, "cor": st.cor, "ordem": st.ordem, "responsavel": resp(st.responsavel_id),
                     "equipes": [eq_ref(e) for e in equipes if e.setor_id == st.id],
                     "disciplinas": [{"id": d.id, "nome": d.nome, "cor": d.cor, "ordem": d.ordem, "setor_id": st.id,
                                      "responsavel": resp(d.responsavel_id),
                                      "equipes": [eq_ref(e) for e in equipes if e.subsetor_id == d.id]}
                                     for d in discs if d.setor_id == st.id]}
                    for st in setores],
        "equipes": [{"id": e.id, "nome": e.nome, "setor_id": e.setor_id, "subsetor_id": e.subsetor_id, "ativo": e.ativo}
                    for e in equipes],
        "responsavel_geral": _ref(s.get(ColaboradorModel, cfg.responsavel_id) if cfg and cfg.responsavel_id else None),
        "cores": _cores(cfg),
        "cores_padrao": CORES_PADRAO,
    }


def _salvar_setor(s: Session, c: ContextoObra, st: SetorObraModel, d: SetorIn) -> dict:
    nome = " ".join(d.nome.split())
    outro = s.scalar(select(SetorObraModel).where(SetorObraModel.obra_id == c.obra_id, SetorObraModel.nome == nome,
                                                  SetorObraModel.id != (st.id or 0)))
    if outro is not None:
        raise DomainError(f"já existe o setor {nome}")
    st.nome, st.cor, st.ordem = nome, validar_cor(d.cor), d.ordem
    st.responsavel_id = _colaborador(s, c.obra_id, d.responsavel_id).id if d.responsavel_id else None
    s.add(st)
    s.flush()
    for e in s.scalars(select(EquipeModel).where(EquipeModel.obra_id == c.obra_id)):
        if e.id in d.equipes:
            if e.setor_id != st.id:
                e.subsetor_id = None  # disciplina é de outro setor
            e.setor_id = st.id
        elif e.setor_id == st.id:
            e.setor_id = e.subsetor_id = None
    s.flush()
    return {"id": st.id, "nome": st.nome}


@router.post("/setores", status_code=201)
def criar_setor(d: SetorIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    return _salvar_setor(s, c, SetorObraModel(obra_id=c.obra_id), d)


@router.put("/setores/{setor_id}")
def atualizar_setor(setor_id: int, d: SetorIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    st = s.get(SetorObraModel, setor_id)
    if st is None or st.obra_id != c.obra_id:
        raise NotFoundError("Setor", setor_id)
    return _salvar_setor(s, c, st, d)


@router.delete("/setores/{setor_id}", status_code=204)
def excluir_setor(setor_id: int, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    st = s.get(SetorObraModel, setor_id)
    if st is None or st.obra_id != c.obra_id:
        raise NotFoundError("Setor", setor_id)
    for e in s.scalars(select(EquipeModel).where(EquipeModel.setor_id == st.id)):
        e.setor_id = e.subsetor_id = None
    for dsc in s.scalars(select(SubsetorObraModel).where(SubsetorObraModel.setor_id == st.id)):
        s.delete(dsc)
    s.flush()
    s.delete(st)


# ---- disciplinas (subsetores) ---------------------------------------------------------------------------
def _salvar_disciplina(s: Session, c: ContextoObra, dsc: SubsetorObraModel, d: SetorIn) -> dict:
    nome = " ".join(d.nome.split())
    outro = s.scalar(select(SubsetorObraModel).where(SubsetorObraModel.setor_id == dsc.setor_id,
                                                     SubsetorObraModel.nome == nome, SubsetorObraModel.id != (dsc.id or 0)))
    if outro is not None:
        raise DomainError(f"já existe a disciplina {nome} neste setor")
    dsc.nome, dsc.cor, dsc.ordem = nome, validar_cor(d.cor), d.ordem
    dsc.responsavel_id = _colaborador(s, c.obra_id, d.responsavel_id).id if d.responsavel_id else None
    s.add(dsc)
    s.flush()
    for e in s.scalars(select(EquipeModel).where(EquipeModel.obra_id == c.obra_id)):
        if e.id in d.equipes:  # entra na disciplina e, com ela, no setor
            e.setor_id, e.subsetor_id = dsc.setor_id, dsc.id
        elif e.subsetor_id == dsc.id:
            e.subsetor_id = None  # sai da disciplina e continua no setor
    s.flush()
    return {"id": dsc.id, "nome": dsc.nome, "setor_id": dsc.setor_id}


def _disciplina(s: Session, c: ContextoObra, did: int) -> SubsetorObraModel:
    dsc = s.get(SubsetorObraModel, did)
    if dsc is None or dsc.obra_id != c.obra_id:
        raise NotFoundError("Disciplina", did)
    return dsc


@router.post("/setores/{setor_id}/disciplinas", status_code=201)
def criar_disciplina(setor_id: int, d: SetorIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    st = s.get(SetorObraModel, setor_id)
    if st is None or st.obra_id != c.obra_id:
        raise NotFoundError("Setor", setor_id)
    return _salvar_disciplina(s, c, SubsetorObraModel(obra_id=c.obra_id, setor_id=st.id), d)


@router.put("/disciplinas/{disciplina_id}")
def atualizar_disciplina(disciplina_id: int, d: SetorIn, s: Session = Depends(get_session),
                         c: ContextoObra = Depends(planejar)):
    return _salvar_disciplina(s, c, _disciplina(s, c, disciplina_id), d)


@router.delete("/disciplinas/{disciplina_id}", status_code=204)
def excluir_disciplina(disciplina_id: int, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    dsc = _disciplina(s, c, disciplina_id)
    for e in s.scalars(select(EquipeModel).where(EquipeModel.subsetor_id == dsc.id)):
        e.subsetor_id = None  # equipes continuam no setor
    s.delete(dsc)


@router.put("/organograma/config")
def salvar_config(d: ConfigIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Responsável geral da obra (pessoa do efetivo) e cores dos níveis (obra, setor, equipe, função)."""
    cfg = _config(s, c.obra_id)
    cfg.responsavel_id = _colaborador(s, c.obra_id, d.responsavel_id).id if d.responsavel_id else None
    cfg.cores = validar_cores(d.cores)
    s.flush()
    return {"responsavel_geral": _ref(s.get(ColaboradorModel, cfg.responsavel_id) if cfg.responsavel_id else None),
            "cores": _cores(cfg)}


# ---- foto do líder no organograma gerencial (spec 157) ----
@router.get("/fotos-lideres")
def fotos_lideres(s: Session = Depends(get_session), c: ContextoObra = Depends(ler)):
    """Quem da liderança tem foto (com a autorização registrada); `versao` muda quando a foto é trocada."""
    return foto_lider.listar(s, c.obra_id)


@router.get("/fotos-lideres/{colaborador_id}")
def foto_do_lider(colaborador_id: int, mini: bool = False, s: Session = Depends(get_session), c: ContextoObra = Depends(ler)):
    dados, mime = foto_lider.abrir(s, c.obra_id, colaborador_id, mini)
    return Response(dados, media_type=mime, headers={"Cache-Control": "private, max-age=86400"})


@router.post("/fotos-lideres/{colaborador_id}", status_code=201)
def enviar_foto_lider(colaborador_id: int, autorizado: bool = Form(False), arquivo: UploadFile = File(...),
                      s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Foto do líder: só com a declaração de que a pessoa autorizou (fica registrado quem declarou e quando)."""
    dados = arquivo.file.read(4 * 1024 * 1024)
    f = foto_lider.guardar(s, c.obra_id, colaborador_id, dados, arquivo.content_type or "", autorizado, c.usuario.id)
    return {"colaborador_id": f.colaborador_id, "versao": f.arquivo_id}


@router.delete("/fotos-lideres/{colaborador_id}", status_code=204)
def apagar_foto_lider(colaborador_id: int, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    foto_lider.apagar(s, c.obra_id, colaborador_id)


class BracoIn(BaseModel):
    chave: str = Field(max_length=200)
    lado: str | None = None  # None = ligação normal (por baixo)


@router.put("/organograma/braco")
def braco(d: BracoIn, s: Session = Depends(get_session), c: ContextoObra = Depends(planejar)):
    """Spec 160: marca a equipe/líder que sai da lateral do card do pai (outro braço) — ou volta à ligação normal."""
    from app.modules.efetivo.domain.organograma import validar_braco

    chave, lado = validar_braco(d.chave, d.lado)
    cfg = _config(s, c.obra_id)
    novo = dict(cfg.bracos or {})
    if lado:
        novo[chave] = lado
    else:
        novo.pop(chave, None)
    cfg.bracos = novo
    s.flush()
    return {"bracos": novo}
