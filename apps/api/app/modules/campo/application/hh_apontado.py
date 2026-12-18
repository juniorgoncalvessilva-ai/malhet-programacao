"""HH apontado por pessoa × atividade (spec 167, parte 2-a): monta o dia da equipe (presentes, atividades do dia na
programação emitida, o que já foi apontado ou a sugestão), grava o apontamento e calcula o índice real por atividade."""
from collections import defaultdict
from datetime import date

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.modules.campo.domain.hh_apontado import EXTRA_MAX_H, Apontamento, conferir, indice_real, memoria_hh_dia, sugerir
from app.modules.campo.infra.models import HhApontadoModel
from app.modules.efetivo.infra.models import ColaboradorModel
from app.modules.equipes.infra.models import EquipeModel
from app.shared.cache_leitura import dict_em_cache
from app.shared.errors import DomainError, NotFoundError
from app.shared.tempo import hoje_local


def _visao(s: Session, obra_id: int, d: date):
    from app.modules.campo.api.router import programacao_do_dia
    from app.modules.planejamento.application import servico as sv

    prog = programacao_do_dia(s, obra_id, d)
    if prog is None:
        return None, None, None
    v = dict_em_cache("visao", obra_id, prog.id, lambda: sv.visao(s, prog))
    datas = [x["data"] for x in v["dias"]]
    return prog, v, datas.index(d.isoformat()) if d.isoformat() in datas else None


def _linhas_do_dia(v: dict, i: int) -> list[dict]:
    """Linhas da programação com previsto ou realizado no dia (as atividades que as equipes tocaram)."""
    out = []
    for loc in v["locais"]:
        for a in loc["areas"]:
            for ln in a["linhas"]:
                prev, real = ln["previsto"][i], ln["realizado"][i]
                if not (prev or real):
                    continue
                out.append({"id": ln["id"], "equipe_id": ln.get("equipe_id"), "codigo": ln["codigo_simova"],
                            "descricao": ln.get("descricao_reduzida") or ln["descricao"], "unidade": ln.get("unidade"),
                            "area": f"{a['codigo']} · {a['descricao']}", "previsto": prev, "realizado": real,
                            "hh_un": (ln.get("calc") or {}).get("hh_un")})
    return out


def _pessoas_da_equipe(s: Session, obra_id: int, e: EquipeModel, d: date) -> list[dict]:
    """Encarregado + membros ativos, menos quem foi emprestado a outra equipe no dia, mais quem esta equipe recebeu."""
    from app.modules.presenca.api.router import _chaves, _composicao
    from app.modules.presenca.application import apontamento as apt
    from app.modules.presenca.application.manual import presentes as presentes_do_dia

    todas = {p.id: p for p in s.scalars(select(ColaboradorModel).where(ColaboradorModel.obra_id == obra_id))}
    por_chave = {k: p for p in todas.values() for k in _chaves(p)}
    pres = presentes_do_dia(s, obra_id, d)
    emp = apt.emprestimos_do_dia(s, obra_id, d)
    out = []
    for p, papel in _composicao(e, por_chave):
        if p.id in emp and emp[p.id]["para_equipe_id"] != e.id:
            continue
        out.append({"id": p.id, "nome": p.nome, "funcao": p.funcao, "papel": papel, "presente": p.id in pres, "recebido": False})
    for cid, x in emp.items():
        if x["para_equipe_id"] == e.id and cid in todas and all(o["id"] != cid for o in out):
            p = todas[cid]
            out.append({"id": p.id, "nome": p.nome, "funcao": p.funcao, "papel": "emprestado", "presente": cid in pres, "recebido": True})
    return sorted(out, key=lambda x: (not x["presente"], x["papel"] != "encarregado", x["nome"]))


def _equipe(s: Session, obra_id: int, equipe_id: int) -> EquipeModel:
    e = s.get(EquipeModel, equipe_id)
    if e is None or e.obra_id != obra_id:
        raise NotFoundError("Equipe", equipe_id)
    return e


def dia_da_equipe(s: Session, obra_id: int, equipe_id: int, d: date) -> dict:
    e = _equipe(s, obra_id, equipe_id)
    jornada = float(e.jornada_horas or 0)
    prog, v, i = _visao(s, obra_id, d)
    linhas = [x for x in _linhas_do_dia(v, i) if x["equipe_id"] == e.id] if v is not None and i is not None else []
    pessoas = _pessoas_da_equipe(s, obra_id, e, d)
    ids_linhas = [x["id"] for x in linhas]
    salvos = list(s.scalars(select(HhApontadoModel).where(HhApontadoModel.obra_id == obra_id, HhApontadoModel.data == d,
                                                          HhApontadoModel.linha_id.in_(ids_linhas)))) if ids_linhas else []
    presentes = tuple(p["id"] for p in pessoas if p["presente"])
    if salvos:
        itens = [{"colaborador_id": x.colaborador_id, "linha_id": x.linha_id, "horas": x.horas} for x in salvos]
    else:
        itens = [{"colaborador_id": a.colaborador_id, "linha_id": a.linha_id, "horas": a.horas}
                 for a in sugerir(presentes, tuple(ids_linhas), jornada)]
    nomes = {p["id"]: p["nome"] for p in pessoas}
    por_pessoa: dict[str, float] = defaultdict(float)
    for x in itens:
        por_pessoa[nomes.get(x["colaborador_id"], str(x["colaborador_id"]))] += x["horas"]
    aviso = None
    if prog is None:
        aviso = "não há programação emitida cobrindo este dia"
    elif not linhas:
        aviso = "a equipe não tem atividade com previsto ou realizado neste dia"
    elif not presentes:
        aviso = "ninguém da equipe está presente neste dia"
    return {"data": d.isoformat(), "equipe": {"id": e.id, "nome": e.nome, "encarregado": e.encarregado_nome, "jornada": jornada},
            "programacao": {"id": prog.id, "titulo": prog.titulo} if prog else None, "linhas": linhas, "pessoas": pessoas,
            "itens": itens, "salvo": bool(salvos), "extra_max": EXTRA_MAX_H, "aviso": aviso,
            "hh_apontado": round(sum(x["horas"] for x in itens), 2), "hh_disponivel": round(len(presentes) * jornada, 2),
            "memoria": memoria_hh_dia(e.nome, jornada, dict(por_pessoa), len(presentes)).como_dict()}


def salvar(s: Session, obra_id: int, equipe_id: int, d: date, itens: list[dict], por: str) -> dict:
    if d > hoje_local():
        raise DomainError("não dá para apontar dia que ainda não chegou", "data")
    ctx = dia_da_equipe(s, obra_id, equipe_id, d)
    linhas = {x["id"] for x in ctx["linhas"]}
    if not linhas:
        raise DomainError(ctx["aviso"] or "nada para apontar", "data")
    aps = tuple(Apontamento(int(x["colaborador_id"]), int(x["linha_id"]), float(x["horas"] or 0)) for x in itens)
    pessoas = {p["id"]: p for p in ctx["pessoas"]}
    fora_da_equipe = [a for a in aps if a.colaborador_id not in pessoas]
    if fora_da_equipe:
        raise DomainError("pessoa que não está na equipe neste dia (traga por empréstimo na presença)", "colaborador_id")
    outras: dict[int, float] = defaultdict(float)
    for x in s.scalars(select(HhApontadoModel).where(HhApontadoModel.obra_id == obra_id, HhApontadoModel.data == d,
                                                     HhApontadoModel.colaborador_id.in_(list(pessoas)),
                                                     HhApontadoModel.linha_id.not_in(list(linhas)))):
        outras[x.colaborador_id] += x.horas
    conferir(aps, {p["id"] for p in ctx["pessoas"] if p["presente"]}, linhas, ctx["equipe"]["jornada"], dict(outras),
             nomes={k: v["nome"] for k, v in pessoas.items()})
    sugestao = {(x["colaborador_id"], x["linha_id"]): x["horas"]
                for x in [{"colaborador_id": a.colaborador_id, "linha_id": a.linha_id, "horas": a.horas}
                          for a in sugerir(tuple(p for p, v in pessoas.items() if v["presente"]), tuple(x["id"] for x in ctx["linhas"]),
                                           ctx["equipe"]["jornada"])]}
    s.execute(delete(HhApontadoModel).where(HhApontadoModel.obra_id == obra_id, HhApontadoModel.data == d,
                                            HhApontadoModel.linha_id.in_(list(linhas))))
    for a in aps:
        if a.horas > 0:
            igual = abs(sugestao.get((a.colaborador_id, a.linha_id), -1) - a.horas) < 1e-9
            s.add(HhApontadoModel(obra_id=obra_id, data=d, colaborador_id=a.colaborador_id, linha_id=a.linha_id,
                                  equipe_id=equipe_id, horas=round(a.horas, 2), origem="sugestao" if igual else "ajuste", por=por[:150]))
    s.flush()
    return dia_da_equipe(s, obra_id, equipe_id, d)


def equipes_do_dia(s: Session, obra_id: int, d: date) -> dict:
    """Equipes com atividade no dia e se o HH já foi apontado (para a lista do fechamento)."""
    prog, v, i = _visao(s, obra_id, d)
    if v is None or i is None:
        return {"data": d.isoformat(), "programacao": None, "equipes": []}
    linhas = _linhas_do_dia(v, i)
    por_eq: dict[int, list[int]] = defaultdict(list)
    for x in linhas:
        if x["equipe_id"]:
            por_eq[x["equipe_id"]].append(x["id"])
    apontado: dict[int, float] = defaultdict(float)
    ids = [x["id"] for x in linhas]
    for x in s.scalars(select(HhApontadoModel).where(HhApontadoModel.obra_id == obra_id, HhApontadoModel.data == d,
                                                     HhApontadoModel.linha_id.in_(ids))) if ids else []:
        apontado[x.linha_id] += x.horas
    eqs = {e.id: e for e in s.scalars(select(EquipeModel).where(EquipeModel.id.in_(list(por_eq))))} if por_eq else {}
    out = []
    for eid, lids in por_eq.items():
        e = eqs.get(eid)
        if e is None:
            continue
        h = round(sum(apontado[x] for x in lids), 2)
        out.append({"id": eid, "nome": e.nome, "encarregado": e.encarregado_nome, "atividades": len(lids),
                    "hh_apontado": h, "apontado": h > 0})
    return {"data": d.isoformat(), "programacao": {"id": prog.id, "titulo": prog.titulo},
            "equipes": sorted(out, key=lambda x: (x["apontado"], x["nome"]))}


def indice(s: Session, obra_id: int, programacao_id: int) -> dict:
    """Índice real de cada atividade da programação: HH apontado ÷ realizado nos dias com apontamento, ao lado do HH/un
    da CPU (com a memória)."""
    from app.modules.planejamento.application import servico as sv
    from app.modules.planejamento.infra.models import ProgramacaoModel

    p = s.get(ProgramacaoModel, programacao_id)
    if p is None or p.obra_id != obra_id:
        raise NotFoundError("Programação", programacao_id)
    v = dict_em_cache("visao", obra_id, p.id, lambda: sv.visao(s, p))
    datas = [x["data"] for x in v["dias"]]
    linhas = {ln["id"]: ln for loc in v["locais"] for a in loc["areas"] for ln in a["linhas"]}
    horas: dict[int, float] = defaultdict(float)
    dias: dict[int, set[str]] = defaultdict(set)
    for x in s.scalars(select(HhApontadoModel).where(HhApontadoModel.obra_id == obra_id,
                                                     HhApontadoModel.linha_id.in_(list(linhas)))) if linhas else []:
        horas[x.linha_id] += x.horas
        dias[x.linha_id].add(x.data.isoformat())
    out = []
    for lid, h in horas.items():
        ln = linhas[lid]
        real = sum(r or 0 for dd, r in zip(datas, ln["realizado"]) if dd in dias[lid])
        out.append({"id": lid, "codigo": ln["codigo_simova"], "descricao": ln.get("descricao_reduzida") or ln["descricao"],
                    "unidade": ln.get("unidade"), "equipe": ln.get("equipe"), "dias": len(dias[lid]),
                    **indice_real(ln["codigo_simova"], ln.get("descricao_reduzida") or ln["descricao"], ln.get("unidade"), h, real,
                                  (ln.get("calc") or {}).get("hh_un"), ln.get("descricao_composicao"))})
    return {"programacao": {"id": p.id, "titulo": p.titulo}, "atividades": sorted(out, key=lambda x: x["codigo"])}
