"""Emociograma pelo celular do colaborador (spec 158): entra com a matrícula e a senha do portal (123456 no 1º acesso, como
o encarregado), aceita o termo LGPD da obra, cadastra o rosto e registra como está hoje, assinando pelo rosto.

Nada novo de LGPD nem de rosto: o aceite e a evidência passam pelas mesmas rotas do módulo `lgpd` (spec 074) e o rosto pela
mesma regra da presença (spec 103), com o próprio colaborador como autor — e só para ele mesmo (a pessoa sai do token,
nunca do aparelho).
"""
import io
import json
from datetime import datetime

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.efetivo.infra.models import ColaboradorModel, SetorObraModel
from app.modules.emociograma.domain.emociograma import ESTADOS, ORDEM, Registro, contar, marco_atingido, texto_resumo
from app.modules.emociograma.infra.models import EmociogramaModel
from app.modules.lideres.application.portal import FORA, _sessao
from app.shared.errors import DomainError
from app.shared.offline import validar_id_local
from app.shared.tempo import hoje_local


def _eu(s: Session, token: str | None) -> tuple[int, ColaboradorModel]:
    p, _acesso, c = _sessao(s, token, perfil="colaborador")
    return p.obra_id, c


def _ctx(obra_id: int, c: ColaboradorModel):
    """O mesmo contexto das rotas da obra, com o colaborador como autor (o aceite e a evidência dizem quem colheu)."""
    from app.core.auth import ContextoObra, UsuarioAtual
    from app.modules.obras.domain.obra import PapelObra

    por = f"colaborador {c.matricula or c.cracha or c.id} · {c.nome}"[:80]
    return ContextoObra(obra_id=obra_id, usuario=UsuarioAtual(id=por, email=por), papel=PapelObra.ENCARREGADO,
                        cracha=c.cracha or c.matricula)


def _registro_out(r: EmociogramaModel | None) -> dict | None:
    if r is None:
        return None
    return {"data": r.data.isoformat(), "estado": r.estado, "rotulo": ESTADOS[r.estado]["rotulo"], "hora": r.hora.isoformat(), "meio": r.meio}


def eu(s: Session, token: str | None) -> dict:
    """Tudo o que a tela do colaborador precisa: a pessoa (com o rosto e o consentimento, como a base da presença), o termo
    vigente, se já registrou hoje e o que falta para registrar."""
    from app.modules.lgpd.api.router import _termo_out, consentimento_de, termo_vigente
    from app.modules.presenca.api.router import _pessoa_base
    from app.modules.presenca.domain.presenca import DISTANCIA_MAX

    obra, c = _eu(s, token)
    pessoa = {**_pessoa_base(s, c), "lgpd": consentimento_de(s, obra, c.id)}
    hoje = hoje_local()
    r = s.scalar(select(EmociogramaModel).where(EmociogramaModel.obra_id == obra, EmociogramaModel.colaborador_id == c.id,
                                                EmociogramaModel.data == hoje))
    lgpd = pessoa["lgpd"]
    falta = []
    if lgpd["situacao"] in ("pendente", "desatualizado"):
        falta.append("termo")
    elif lgpd["biometria"] and not pessoa["face"]:
        falta.append("rosto")
    return {"obra_id": obra, "nome": c.nome, "matricula": c.matricula, "funcao": c.funcao, "pessoa": pessoa,
            "termo": _termo_out(termo_vigente(s, obra)), "distancia_max": DISTANCIA_MAX, "hoje": hoje.isoformat(),
            "registro": _registro_out(r), "falta": falta,
            # quem não autorizou o reconhecimento facial assina na tela, sem prejuízo (o termo da obra garante isso)
            "assinatura": "facial" if lgpd["biometria"] else "desenho",
            "estados": [{"estado": k, **ESTADOS[k]} for k in ORDEM]}


def aceitar_termo(s: Session, token: str | None, dados: dict) -> dict:
    """O aceite (ou a recusa) do termo, pela mesma rota da LGPD — sempre do próprio colaborador."""
    from app.modules.lgpd.api.router import AceiteIn, registrar_aceite

    obra, c = _eu(s, token)
    d = AceiteIn.model_validate({**dados, "colaborador_id": c.id})
    return registrar_aceite(d, s, _ctx(obra, c))


def cadastrar_rosto(s: Session, token: str | None, face: list[float], consentimento: bool) -> dict:
    """O rosto do próprio colaborador, pela mesma regra da presença: só com a biometria autorizada no termo e o consentimento."""
    from app.modules.presenca.api.router import VincularIn, vincular

    obra, c = _eu(s, token)
    vincular(VincularIn(colaborador_id=c.id, face=face, consentimento=consentimento), s, _ctx(obra, c))
    return eu(s, token)


def _onde(s: Session, obra_id: int, c: ColaboradorModel) -> tuple[str | None, str | None]:
    from app.modules.presenca.api.router import _chaves, _equipe_por_pessoa

    por, _ = _equipe_por_pessoa(s, obra_id)
    eq = next((por[k] for k in _chaves(c) if k in por), None)
    setor = s.get(SetorObraModel, eq.setor_id) if eq and eq.setor_id else None
    return (eq.nome if eq else None), (setor.nome if setor else None)


def efetivo_ativo(s: Session, obra_id: int) -> int:
    from sqlalchemy import func

    return s.scalar(select(func.count(ColaboradorModel.id)).where(ColaboradorModel.obra_id == obra_id,
                                                                  ColaboradorModel.situacao.not_in(FORA))) or 0


def registrar(s: Session, token: str | None, id_local: str, estado: str, assinatura: dict, foto: bytes | None,
              geo: dict | None, dispositivo: str | None) -> dict:
    """Registro do dia, assinado. Um por pessoa por dia: repetir devolve o que já foi registrado."""
    from app.modules.lgpd.api.router import registrar_evidencia
    from app.modules.notificacoes.application import notificar

    validar_id_local(id_local)
    obra, c = _eu(s, token)
    hoje = hoje_local()
    ja = s.scalar(select(EmociogramaModel).where(EmociogramaModel.obra_id == obra, EmociogramaModel.colaborador_id == c.id,
                                                 EmociogramaModel.data == hoje))
    if ja is not None:
        return {**_registro_out(ja), "repetido": True}
    meio = str((assinatura or {}).get("meio") or "")
    Registro(c.id, hoje, estado, meio)
    info = eu(s, token)
    if info["falta"]:
        raise DomainError("antes de registrar: " + (" e ".join({"termo": "aceite o termo LGPD", "rosto": "cadastre o seu rosto"}[f]
                                                            for f in info["falta"])), "falta")
    if meio != info["assinatura"]:
        raise DomainError("assine pelo rosto" if info["assinatura"] == "facial" else "assine na tela", "assinatura")
    try:
        hora = datetime.fromisoformat(str(assinatura.get("hora")).replace("Z", "+00:00"))
    except ValueError:
        raise DomainError("hora da assinatura inválida", "assinatura") from None
    ev = {"id_local": f"emo-{id_local}"[:64], "origem": "emociograma", "origem_id_local": id_local, "colaborador_id": c.id,
          "meio": meio, "hora": hora.isoformat(), "distancia": assinatura.get("distancia"), "geo": geo,
          "dispositivo": (dispositivo or "")[:200] or None,
          # o estado não vai para a evidência (o relatório de assinaturas é visto por mais gente que o SSMA)
          "documento": f"Emociograma de {hoje.strftime('%d/%m/%Y')}", "desenho": assinatura.get("desenho")}
    arq = UploadFile(io.BytesIO(foto), filename="assinatura.jpg") if foto else None
    e = registrar_evidencia(json.dumps(ev), arq, s, _ctx(obra, c))
    equipe, setor = _onde(s, obra, c)
    efetivo = efetivo_ativo(s, obra)
    antes = [x for (x,) in s.execute(select(EmociogramaModel.estado).where(EmociogramaModel.obra_id == obra, EmociogramaModel.data == hoje))]
    r = EmociogramaModel(obra_id=obra, id_local=id_local, colaborador_id=c.id, data=hoje, estado=estado, hora=hora, nome=c.nome,
                         matricula=c.matricula, funcao=c.funcao, equipe=equipe, setor=setor, evidencia_id=e["id"], meio=meio)
    s.add(r)
    s.flush()
    url, url_m = f"/app/emociograma?data={hoje.isoformat()}", "/m/indicadores/emociograma"
    if estado == "ruim":
        notificar(s, obra, tipo="emociograma", gravidade="atencao", titulo=f"Emociograma: {c.nome} está Ruim hoje",
                  texto=" · ".join(x for x in (c.funcao, equipe) if x) or None, papeis=["seguranca", "admin"], url=url,
                  autor_id=None, chave=f"emociograma-ruim-{r.id}")
    marco = marco_atingido(len(antes), len(antes) + 1, efetivo)
    if marco:
        cont = contar([*antes, estado])
        notificar(s, obra, tipo="emociograma", gravidade="atencao" if cont["ruim"] else "info",
                  titulo=f"Emociograma de hoje: {marco}% do efetivo respondeu", texto=texto_resumo(cont, efetivo),
                  papeis=["seguranca", "admin"], url=url, url_mobile=url_m, chave=f"emociograma-{hoje.isoformat()}-{marco}")
    return {**_registro_out(r), "repetido": False}
