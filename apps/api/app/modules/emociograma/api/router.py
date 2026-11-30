"""Emociograma (spec 158) dentro da obra: o indicador agregado (todos os liberados) e a lista com assinatura (SSMA)."""
from datetime import date

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.core.auth import ContextoObra, ler, negar
from app.core.db import get_session
from app.modules.emociograma.application import consultas
from app.modules.obras.domain.obra import PapelObra

router = APIRouter(prefix="/emociograma", tags=["Emociograma (SSMA)"])


async def ssma(c: ContextoObra = Depends(ler)) -> ContextoObra:
    """Quem vê o estado de cada pessoa pelo nome: a segurança (SSMA) e a administração da obra."""
    if not (c.papel == PapelObra.SEGURANCA or c.papel.pode(PapelObra.ADMIN)):
        raise negar("só o SSMA e a administração da obra veem as respostas pelo nome; o indicador mostra os números")
    return c


@router.get("/indicador")
def indicador(dias: int = 14, ate: date | None = None, s: Session = Depends(get_session), c: ContextoObra = Depends(ler)):
    return consultas.indicador(s, c.obra_id, dias, ate)


@router.get("/lista")
def lista(data: date | None = None, s: Session = Depends(get_session), c: ContextoObra = Depends(ssma)):
    return consultas.lista(s, c.obra_id, data)


@router.get("/lista.xlsx")
def lista_xlsx(data: date | None = None, s: Session = Depends(get_session), c: ContextoObra = Depends(ssma)):
    from app.modules.emociograma.application.planilha import gerar
    from app.modules.obras.infra.models import ObraModel

    o = s.get(ObraModel, c.obra_id)
    conteudo, nome = gerar(s, c.obra_id, data, f"{o.codigo} - {o.nome}" if o else "")
    return Response(conteudo, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{nome}"'})


@router.post("/{colaborador_id}/redefinir-senha")
def redefinir_senha(colaborador_id: int, s: Session = Depends(get_session), c: ContextoObra = Depends(ssma)):
    """Esqueceu a senha: volta para 123456 (a mesma senha do portal do encarregado, se ele também for líder)."""
    from app.modules.lideres.application import gestao

    gestao.redefinir(s, c.obra_id, colaborador_id)
    return {"ok": True}


@router.get("/link")
def link(s: Session = Depends(get_session), c: ContextoObra = Depends(ler)):
    """O endereço que o SSMA manda para todo o efetivo da obra (`/emociograma/<empresa>/<obra>`)."""
    from app.modules.lideres.application.rotas import rota_da_obra

    return {"endereco": rota_da_obra(s, c.obra_id)["endereco_emociograma"]}
