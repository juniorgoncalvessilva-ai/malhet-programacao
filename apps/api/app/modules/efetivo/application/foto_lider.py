"""Fotos dos líderes no organograma (spec 157): guardar (com a autorização registrada), listar e apagar."""
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.arquivos.application import servico as arquivos
from app.modules.arquivos.application.registro import Usuario, registrar
from app.modules.arquivos.infra.models import ArquivoModel
from app.modules.efetivo.domain.foto_lider import AUTORIZACAO, FotoLider
from app.modules.efetivo.infra.models import ColaboradorModel, FotoLiderModel
from app.shared.errors import NotFoundError


def _pessoa(s: Session, obra_id: int, colaborador_id: int) -> ColaboradorModel:
    p = s.get(ColaboradorModel, colaborador_id)
    if not p or p.obra_id != obra_id:
        raise NotFoundError("Colaborador", colaborador_id)
    return p


def guardar(s: Session, obra_id: int, colaborador_id: int, dados: bytes, mime: str, autorizado: bool, por: str) -> FotoLiderModel:
    FotoLider(colaborador_id, mime, len(dados), autorizado)
    p = _pessoa(s, obra_id, colaborador_id)
    atual = s.scalar(select(FotoLiderModel).where(FotoLiderModel.obra_id == obra_id, FotoLiderModel.colaborador_id == colaborador_id))
    a = arquivos.guardar(s, obra_id, dados, mime, "avatar-lider", titulo=p.nome, sensivel=True,
                         ligacoes={"colaborador": p.id}, origem=f"foto_lider:{p.id}")
    antigo = None
    if atual:
        antigo = s.get(ArquivoModel, atual.arquivo_id)
        atual.arquivo_id, atual.autorizacao, atual.autorizado_por = a.id, AUTORIZACAO, por
        atual.autorizado_em = datetime.now(timezone.utc)
        f = atual
    else:
        f = FotoLiderModel(obra_id=obra_id, colaborador_id=p.id, arquivo_id=a.id, autorizacao=AUTORIZACAO, autorizado_por=por)
        s.add(f)
    s.flush()
    if antigo:
        arquivos.apagar(s, antigo)
    return f


def apagar(s: Session, obra_id: int, colaborador_id: int) -> None:
    f = s.scalar(select(FotoLiderModel).where(FotoLiderModel.obra_id == obra_id, FotoLiderModel.colaborador_id == colaborador_id))
    if not f:
        raise NotFoundError("Foto do líder", colaborador_id)
    a = s.get(ArquivoModel, f.arquivo_id)
    s.delete(f)
    s.flush()
    if a:
        arquivos.apagar(s, a)


def listar(s: Session, obra_id: int) -> list[dict]:
    return [{"colaborador_id": f.colaborador_id, "versao": f.arquivo_id, "autorizado_por": f.autorizado_por,
             "autorizado_em": f.autorizado_em.isoformat() if f.autorizado_em else None}
            for f in s.scalars(select(FotoLiderModel).where(FotoLiderModel.obra_id == obra_id))]


def abrir(s: Session, obra_id: int, colaborador_id: int, mini: bool) -> tuple[bytes, str]:
    f = s.scalar(select(FotoLiderModel).where(FotoLiderModel.obra_id == obra_id, FotoLiderModel.colaborador_id == colaborador_id))
    a = s.get(ArquivoModel, f.arquivo_id) if f else None
    if not a:
        raise NotFoundError("Foto do líder", colaborador_id)
    usar_mini = mini and a.tem_miniatura
    return arquivos.abrir(s, a, mini=usar_mini), "image/jpeg" if usar_mini else a.mime


def _em_uso():
    return select(FotoLiderModel.arquivo_id)


registrar(Usuario("fotos dos líderes", ("avatar-lider",), lambda s, limite: 0, _em_uso))
