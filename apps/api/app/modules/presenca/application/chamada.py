"""Chamada de campo em Excel (spec 153): o resultado do apontamento da presença no modelo da obra ("CHAMADA DE CAMPO" e
"EFETIVO GERAL"). Um bloco por equipe com a semana até o dia escolhido; a folha do efetivo mostra o dia."""
from datetime import date
from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as L
from openpyxl.worksheet.pagebreak import Break
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.efetivo.infra.gateway import codigo_normal
from app.modules.efetivo.infra.models import ColaboradorModel
from app.modules.equipes.infra.models import EquipeModel
from app.modules.presenca.domain import chamada as ch
from app.modules.presenca.domain.apontamento import MOTIVOS_FALTA
from app.modules.presenca.infra.models import EmprestimoModel, FaltaModel, IdentificacaoModel, LeituraPresencaModel

FORA = ("DESMOBILIZADO", "DESISTENCIA")
FINO = Side(style="thin", color="FF9AA5B1")
GRADE = Border(left=FINO, right=FINO, top=FINO, bottom=FINO)
CENTRO = Alignment(horizontal="center", vertical="center", wrap_text=True)
ESQ = Alignment(horizontal="left", vertical="center", wrap_text=False)
COR_CODIGO = {"P": ("FFE6F4EA", "FF1E7B34"), "F": ("FFFDE2E1", "FFB42318"), "E": ("FFE0ECFB", "FF1D4ED8"), "-": (None, "FF6B7280")}
FIXAS = (("Nº", 5), ("IDENTIFICADOR", 16), ("MATRICULA", 11), ("NOME", 38), ("FUNÇÃO", 30), ("ADMISSÃO", 11))


def _nome_apontador(por: str | None) -> str | None:
    """"apontador 115900 · ANA CAROLINA" → "ANA CAROLINA"."""
    if not por or not por.startswith("apontador"):
        return None
    return por.split("·", 1)[-1].strip() or None


def _cel(ws, linha: int, col: int, valor=None, *, b=False, fill=None, cor=None, al=CENTRO, borda=True, fmt=None, sz=10):
    c = ws.cell(linha, col)
    if valor is not None:
        c.value = valor
    c.font = Font(name="Calibri", size=sz, bold=b, color=cor)
    if fill:
        c.fill = PatternFill("solid", fgColor=fill)
    if borda:
        c.border = GRADE
    if fmt:
        c.number_format = fmt
    c.alignment = al
    return c


def gerar(s: Session, obra_id: int, dia: date, obra_rotulo: str, marca=None) -> tuple[bytes, dict]:
    from app.shared.marca import cor_excel, inserir_logos

    dias = ch.semana(dia)
    ini, fim = dias[0], dias[-1]
    azul = cor_excel(marca, "FF173761")
    pessoas = {p.id: p for p in s.scalars(select(ColaboradorModel).where(ColaboradorModel.obra_id == obra_id))}
    por_codigo: dict[str, list[int]] = {}
    for p in pessoas.values():
        for k in {codigo_normal(p.cracha), codigo_normal(p.matricula)} - {""}:
            por_codigo.setdefault(k, []).append(p.id)
    achar = lambda cod: (lambda ids: pessoas[ids[0]] if ids and len(set(ids)) == 1 else None)(por_codigo.get(codigo_normal(cod)))  # noqa: E731
    ident = {i.colaborador_id: (i.nfc_serial or i.codigo) for i in s.scalars(select(IdentificacaoModel).where(IdentificacaoModel.obra_id == obra_id))}

    lidas = list(s.scalars(select(LeituraPresencaModel).where(LeituraPresencaModel.obra_id == obra_id, LeituraPresencaModel.data >= ini,
                                                              LeituraPresencaModel.data <= fim, LeituraPresencaModel.valida.is_(True))))
    presente = {(x.colaborador_id, x.data): x for x in lidas}
    faltas = {(f.colaborador_id, f.data): f for f in s.scalars(select(FaltaModel).where(
        FaltaModel.obra_id == obra_id, FaltaModel.data >= ini, FaltaModel.data <= fim))}
    emprest = {(e.colaborador_id, e.data): e for e in s.scalars(select(EmprestimoModel).where(
        EmprestimoModel.obra_id == obra_id, EmprestimoModel.data >= ini, EmprestimoModel.data <= fim))}

    def sit(cid: int, d: date, equipe_id: int | None) -> ch.SituacaoDia:
        e = emprest.get((cid, d))
        fora = e.para_equipe_nome if e and e.para_equipe_id != equipe_id else None
        f = faltas.get((cid, d))
        return ch.SituacaoDia(presente=(cid, d) in presente, falta=f.motivo if f else None, emprestado_para=fora)

    equipes = list(s.scalars(select(EquipeModel).where(EquipeModel.obra_id == obra_id, EquipeModel.ativo.is_(True)).order_by(EquipeModel.nome)))
    blocos, nas_equipes = [], set()
    for e in equipes:
        gente: list[tuple[ColaboradorModel | None, str, str, str | None]] = []  # (pessoa, número, nome, papel)
        vistos: set[int] = set()
        if e.encarregado_cracha or e.encarregado_nome:
            x = achar(e.encarregado_cracha) if e.encarregado_cracha else None
            gente.append((x, e.encarregado_cracha or "", (x.nome if x else e.encarregado_nome) or "", "encarregado"))
            if x:
                vistos.add(x.id)
        for m in sorted(e.membros, key=lambda m: m.nome):
            x = achar(m.cracha)
            if x and x.id in vistos:
                continue
            gente.append((x, m.cracha, x.nome if x else m.nome, None))
            if x:
                vistos.add(x.id)
        nas_equipes |= vistos
        recebidos = sorted({emp.colaborador_id for (cid, _d), emp in emprest.items() if emp.para_equipe_id == e.id and cid not in vistos})
        blocos.append((e, gente, recebidos))

    wb = Workbook()
    ws = wb.active
    ws.title = "CHAMADA DE CAMPO"
    ndias = len(dias)
    ult = len(FIXAS) + 2 * ndias
    for i, (_t, w) in enumerate(FIXAS, start=1):
        ws.column_dimensions[L(i)].width = w
    for i in range(len(FIXAS) + 1, ult + 1):
        ws.column_dimensions[L(i)].width = 5.2
    ws.row_dimensions[1].height = 46
    inserir_logos(ws, marca, ["A1", "D1"], altura_px=52)
    ws.merge_cells(start_row=1, start_column=5, end_row=1, end_column=ult)
    _cel(ws, 1, 5, f"CHAMADA DE CAMPO · semana de {ini:%d/%m} a {fim:%d/%m/%Y} · apontamento até {dia:%d/%m/%Y}", b=True, sz=13, borda=False)
    r = 3
    total_cod: list[list[str]] = []
    efetivo_dia: dict[int, tuple[str, str | None]] = {}  # cid → (equipe, encarregado) para a folha do efetivo
    for e, gente, recebidos in blocos:
        apont = sorted({n for x in lidas if x.equipe_id == e.id for n in [_nome_apontador(x.registrado_por)] if n}
                       | {n for f in faltas.values() if f.equipe_id == e.id for n in [_nome_apontador(f.por)] if n})
        # cabeçalho do bloco (como o modelo)
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=6)
        _cel(ws, r, 1, f"CHAMADA DE CAMPO — {e.nome}", b=True, sz=12, fill=azul, cor="FFFFFFFF", al=ESQ)
        ws.merge_cells(start_row=r, start_column=7, end_row=r, end_column=ult)
        _cel(ws, r, 7, f"APONTADOR: {', '.join(apont) if apont else '—'}", b=True, al=ESQ, fill=azul, cor="FFFFFFFF")
        r += 1
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=4)
        _cel(ws, r, 1, f"Engenheiro Responsável : {e.responsavel or '—'}", al=ESQ, b=True)
        ws.merge_cells(start_row=r, start_column=5, end_row=r, end_column=6)
        _cel(ws, r, 5, f"Encarregado: {(e.encarregado_nome or '—').split('::')[-1].strip()}", al=ESQ, b=True)
        ws.merge_cells(start_row=r, start_column=7, end_row=r, end_column=ult)
        _cel(ws, r, 7, f"Mês: {ch.MESES[dia.month - 1]}", al=ESQ, b=True)
        r += 1
        ws.merge_cells(start_row=r, start_column=1, end_row=r + 1, end_column=6)
        _cel(ws, r, 1, obra_rotulo.upper(), b=True, al=ESQ)
        for i, d in enumerate(dias):
            c0 = len(FIXAS) + 1 + 2 * i
            ws.merge_cells(start_row=r, start_column=c0, end_row=r, end_column=c0 + 1)
            _cel(ws, r, c0, d, b=True, fmt="dd/mm", fill="FFDCE6F1")
            ws.merge_cells(start_row=r + 1, start_column=c0, end_row=r + 1, end_column=c0 + 1)
            _cel(ws, r + 1, c0, ch.DIAS_SEMANA[d.weekday()], b=True, fill="FFDCE6F1")
        r += 2
        for i, (t, _w) in enumerate(FIXAS, start=1):
            _cel(ws, r, i, t, b=True, fill=azul, cor="FFFFFFFF")
        for i in range(ndias):
            _cel(ws, r, len(FIXAS) + 1 + 2 * i, "M", b=True, fill=azul, cor="FFFFFFFF")
            _cel(ws, r, len(FIXAS) + 2 + 2 * i, "T", b=True, fill=azul, cor="FFFFFFFF")
        r += 1
        codigos_bloco: list[list[str]] = []
        notas: list[str] = []
        linhas = [(x, num, nome, papel, False) for x, num, nome, papel in gente] + \
                 [(pessoas[cid], pessoas[cid].matricula or pessoas[cid].cracha or "", pessoas[cid].nome, None, True) for cid in recebidos]
        for n, (x, num, nome, papel, recebido) in enumerate(linhas, start=1):
            if x is not None and not recebido:
                efetivo_dia.setdefault(x.id, (e.nome, e.encarregado_nome))
            _cel(ws, r, 1, n)
            _cel(ws, r, 2, ident.get(x.id) if x else None)
            _cel(ws, r, 3, (x.matricula if x else None) or num)
            _cel(ws, r, 4, nome + (" (ENC.)" if papel == "encarregado" else "") + (" — emprestado" if recebido else ""), al=ESQ)
            _cel(ws, r, 5, x.funcao if x else None, al=ESQ)
            _cel(ws, r, 6, x.admissao if x else None, fmt="dd/mm/yy")
            cods = []
            for i, d in enumerate(dias):
                if x is None:
                    cod = ""
                elif recebido:  # na equipe que recebeu: só os dias em que esteve aqui
                    emp = emprest.get((x.id, d))
                    cod = ("P" if (x.id, d) in presente else "") if emp and emp.para_equipe_id == e.id and d <= dia else ""
                else:
                    cod = ch.codigo(d, dia, sit(x.id, d, e.id), x.admissao)
                cods.append(cod)
                fill, cor = COR_CODIGO.get(cod, (None, None))
                for k in (0, 1):
                    _cel(ws, r, len(FIXAS) + 1 + 2 * i + k, cod, b=bool(cod), fill=fill, cor=cor)
                if x is not None and not recebido and d <= dia:
                    f = faltas.get((x.id, d))
                    if f and cod == "F":
                        notas.append(f"{d:%d/%m} · {nome}: falta — {MOTIVOS_FALTA.get(f.motivo, (f.motivo,))[0]}{' (' + f.observacao + ')' if f.observacao else ''}")
                    emp = emprest.get((x.id, d))
                    if emp and emp.para_equipe_id != e.id:
                        notas.append(f"{d:%d/%m} · {nome}: emprestado à {emp.para_equipe_nome} — {emp.justificativa}")
                if recebido and cod == "P":
                    emp = emprest[(x.id, d)]
                    notas.append(f"{d:%d/%m} · {nome}: veio emprestado da {emp.de_equipe_nome or 'sem equipe'} — {emp.justificativa}")
            codigos_bloco.append(cods)
            r += 1
        # VISTO
        for i in range(ndias):
            c0 = len(FIXAS) + 1 + 2 * i
            ws.merge_cells(start_row=r, start_column=c0, end_row=r, end_column=c0 + 1)
            _cel(ws, r, c0, "VISTO", b=True, sz=8)
        ws.row_dimensions[r].height = 26
        r += 1
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=ult)
        _cel(ws, r, 1, "INFORMAÇÕES ADICIONAIS", b=True, al=ESQ, fill="FFF3F4F6")
        r += 1
        for nota in (notas or ["—"]):
            ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=ult)
            _cel(ws, r, 1, nota, al=ESQ)
            r += 1
        # resumo da chamada
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=6)
        _cel(ws, r, 1, "RESUMO DA CHAMADA", b=True, al=ESQ, fill="FFF3F4F6")
        res = ch.resumo(codigos_bloco, dias, dia)
        for i, d in enumerate(dias):
            c0 = len(FIXAS) + 1 + 2 * i
            ws.merge_cells(start_row=r, start_column=c0, end_row=r, end_column=c0 + 1)
            _cel(ws, r, c0, ch.DIAS_SEMANA[d.weekday()][:3], b=True, fill="FFF3F4F6")
        r += 1
        for rot, k in (("Presentes (P)", "presentes"), ("Faltas (F)", "faltas"), ("Emprestados a outra equipe (E)", "emprestados"),
                       ("Sem apontamento", "sem_apontamento")):
            ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=6)
            _cel(ws, r, 1, rot, al=ESQ)
            for i, x in enumerate(res):
                c0 = len(FIXAS) + 1 + 2 * i
                ws.merge_cells(start_row=r, start_column=c0, end_row=r, end_column=c0 + 1)
                _cel(ws, r, c0, x[k] if x[k] is not None else "", b=k == "presentes")
            r += 1
        total_cod += codigos_bloco
        ws.row_breaks.append(Break(id=r))
        r += 2
    ws.freeze_panes = "A3"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = 9
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0

    # EFETIVO GERAL (o dia escolhido)
    eg = wb.create_sheet("EFETIVO GERAL")
    cab = ["CHAPA", "NOME", "FUNÇÃO", "ADMISSÃO", "EQUIPE", "ENCARREGADO", "STATUS", f"PRESENÇA {dia:%d/%m}", "HORA", "MEIO",
           "MOTIVO / OBSERVAÇÃO", "EMPRESTADO PARA"]
    for i, (t, w) in enumerate(zip(cab, (11, 38, 30, 11, 30, 30, 15, 13, 8, 10, 40, 30)), start=1):
        _cel(eg, 1, i, t, b=True, fill=azul, cor="FFFFFFFF")
        eg.column_dimensions[L(i)].width = w
    from zoneinfo import ZoneInfo

    lin = 2
    contagem = {"P": 0, "F": 0, "E": 0, "": 0, "-": 0}
    for p in sorted(pessoas.values(), key=lambda p: p.nome):
        if p.situacao in FORA and (p.id, dia) not in presente:
            continue
        eq, enc = efetivo_dia.get(p.id, ("SEM EQUIPE", None))
        cod = ch.codigo(dia, dia, sit(p.id, dia, None if eq == "SEM EQUIPE" else next((e.id for e in equipes if e.nome == eq), None)), p.admissao)
        contagem[cod] = contagem.get(cod, 0) + 1
        lt, f, emp = presente.get((p.id, dia)), faltas.get((p.id, dia)), emprest.get((p.id, dia))
        valores = [p.matricula or p.cracha, p.nome, p.funcao, p.admissao, eq, (enc or "").split("::")[-1].strip() or None, p.situacao, cod or "—",
                   lt.hora.astimezone(ZoneInfo("America/Sao_Paulo")).strftime("%H:%M") if lt else None, lt.meio if lt else None,
                   (MOTIVOS_FALTA.get(f.motivo, (f.motivo,))[0] + (f" — {f.observacao}" if f.observacao else "")) if f else (emp.justificativa if emp else None),
                   emp.para_equipe_nome if emp else None]
        for i, v in enumerate(valores, start=1):
            fill, cor = COR_CODIGO.get(cod, (None, None)) if i == 8 else (None, None)
            _cel(eg, lin, i, v, al=ESQ if i in (2, 3, 5, 6, 11, 12) else CENTRO, fmt="dd/mm/yy" if i == 4 else None, fill=fill, cor=cor, b=i == 8)
        lin += 1
    eg.freeze_panes = "C2"
    eg.auto_filter.ref = f"A1:{L(len(cab))}{max(lin - 1, 1)}"

    lg = wb.create_sheet("LEGENDA")
    for i, (cod, txt) in enumerate(ch.LEGENDA, start=1):
        fill, cor = COR_CODIGO.get(cod, (None, None))
        _cel(lg, i, 1, cod or "(vazio)", b=True, fill=fill, cor=cor)
        _cel(lg, i, 2, txt, al=ESQ)
    lg.column_dimensions["A"].width, lg.column_dimensions["B"].width = 10, 80

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue(), {"equipes": len(blocos), "pessoas_dia": lin - 2, "dia": contagem, "semana": [d.isoformat() for d in dias]}
