"""Modo apontador / encarregado pela conta do Malhet (spec 163).

Quem usa o app do celular com a conta (Acessos e usuários) abre as telas do apontador e do encarregado sem digitar a matrícula
e a senha: a conta já está autenticada e o crachá dela na obra (`acesso_obra.cracha`) diz quem é no efetivo. A sessão do
portal sai em nome dessa pessoa — os registros continuam assinados por ela, nunca por outra. Mesmas regras do login pela
matrícula (bloqueio em Links e acessos vale), com uma folga: Planejamento e administração abrem o modo apontador mesmo sem a
função de apontador (para acompanhar e apoiar a apropriação)."""
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.lideres.application.portal import FORA, _pessoa, equipes_lideradas, pode_apontar
from app.modules.lideres.application.rotas import rota_da_obra
from app.modules.lideres.domain.portal import funcao_de_lider
from app.modules.lideres.infra import sessao
from app.modules.lideres.infra.models import LiderAcessoModel
from app.shared.errors import DomainError

PERFIS = ("apontador", "lider")
GESTAO = ("planejador", "admin")
SEM_CRACHA = ("sua conta não está ligada a uma pessoa do efetivo desta obra: peça ao administrador para informar o seu "
              "crachá em Acessos e usuários — ou entre com a matrícula e a senha")


def _cracha_da_conta(s: Session, obra_id: int, usuario_id: str) -> str | None:
    from app.modules.obras.infra.models import AcessoObraModel

    a = s.scalar(select(AcessoObraModel).where(AcessoObraModel.obra_id == obra_id, AcessoObraModel.usuario_id == usuario_id))
    return (a.cracha or "").strip() or None if a else None


def _avaliar(s: Session, obra_id: int, usuario_id: str, papel: str) -> dict:
    cracha = _cracha_da_conta(s, obra_id, usuario_id)
    c = _pessoa(s, obra_id, cracha) if cracha else None
    acesso = s.scalar(select(LiderAcessoModel).where(LiderAcessoModel.obra_id == obra_id, LiderAcessoModel.colaborador_id == c.id)) if c else None
    out: dict = {"cracha": cracha, "pessoa": {"nome": c.nome, "matricula": c.matricula, "funcao": c.funcao} if c else None, "modos": {}}
    from app.modules.obras.domain import setores as sets
    from app.modules.obras.infra.models import ObraModel

    obra = s.get(ObraModel, obra_id)
    for perfil in PERFIS:
        setor = sets.setor_do_portal(perfil)
        if setor is not None and not sets.contratado(obra.setores if obra else None, setor.chave):  # spec 167
            motivo = f"esta obra não contratou o setor {setor.nome}"
        elif not cracha:
            motivo = SEM_CRACHA
        elif c is None:
            motivo = f"o crachá {cracha} da sua conta não foi encontrado no efetivo desta obra: confira em Acessos e usuários"
        elif c.situacao in FORA:
            motivo = f"{c.nome} está {c.situacao.lower()} no efetivo"
        elif acesso is not None and not acesso.ativo:
            motivo = "seu acesso está bloqueado em Links e acessos: fale com o Planejamento"
        elif perfil == "apontador":
            motivo = None if (papel in GESTAO or pode_apontar(s, c, acesso)) else (
                f"{c.nome} não está como apontador: o Planejamento inclui em Links e acessos")
        else:
            lidera = equipes_lideradas(s, obra_id, c, acesso)
            motivo = None if (lidera or (acesso and acesso.cadastrado and acesso.perfil != "apontador") or funcao_de_lider(c.funcao)
                              or papel in GESTAO) else f"{c.nome} não está como líder de equipe: o Planejamento inclui em Links e acessos"
        out["modos"][perfil] = {"pode": motivo is None, "motivo": motivo}
    out["_c"], out["_acesso"] = c, acesso
    return out


def modos(s: Session, obra_id: int, usuario_id: str, papel: str) -> dict:
    """Quais modos a conta abre nesta obra e, para os que não abre, o porquê (o app mostra só os que abre)."""
    d = _avaliar(s, obra_id, usuario_id, papel)
    d.pop("_c"), d.pop("_acesso")
    return d


def abrir(s: Session, obra_id: int, usuario_id: str, papel: str, perfil: str) -> dict:
    """Sessão do portal no perfil pedido, para a pessoa do efetivo ligada à conta (sem pedir a senha do portal)."""
    if perfil not in PERFIS:
        raise DomainError("modo desconhecido", "perfil")
    d = _avaliar(s, obra_id, usuario_id, papel)
    m = d["modos"][perfil]
    if not m["pode"]:
        raise DomainError(m["motivo"], "perfil")
    c, acesso = d["_c"], d["_acesso"]
    if acesso is None:
        acesso = LiderAcessoModel(obra_id=obra_id, colaborador_id=c.id, ativo=True, cadastrado=False, equipes=[], versao=0, perfil=perfil)
        s.add(acesso)
    acesso.ultimo_acesso = datetime.now(timezone.utc)
    acesso.ultima_rota = "apontador" if perfil == "apontador" else "encarregado"
    s.flush()
    # a conta já se autenticou: a sessão não pede para criar a senha do portal (ela continua valendo para o login pela matrícula)
    return {"token": sessao.emitir(acesso.id, obra_id, acesso.versao, False, perfil), "trocar_senha": False, "nome": c.nome,
            "obra_id": obra_id, "rota": rota_da_obra(s, obra_id), "perfil": perfil}
