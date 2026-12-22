"""Chamada de campo em Excel (spec 153): o resultado do apontamento da presença no modelo da obra ("CHAMADA DE CAMPO" e
"EFETIVO GERAL"). Um bloco por equipe com a semana até o dia escolhido; a folha do efetivo mostra o dia.
Spec 168: frente de serviço do dia em cada pessoa, mudanças de frente nas informações adicionais e a aba "FRENTES DE SERVIÇO"."""
from datetime import date, timedelta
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
FIXAS = (("Nº", 5), ("IDENTIFICADOR", 16), ("MATRICULA", 11), ("NOME", 38), ("FUNÇÃO", 30), ("ADMISSÃO", 11), ("FRENTE", 14))
NF = len(FIXAS)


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

    # spec 168: frente de serviço do dia (a leitura mais recente com frente) e quem mudou de frente na semana
    from app.modules.presenca.domain.frentes import JANELA_DIAS, movimentos
    from app.modules.presenca.infra.frentes import frentes_da_obra, frentes_no_periodo

    frentes = frentes_da_obra(s, obra_id)
    fr_dia = frentes_no_periodo(s, obra_id, ini - timedelta(days=JANELA_DIAS), fim)
    movs = movimentos(fr_dia, ini, min(dia, fim))
    mov_de = {(m.colaborador_id, m.para_data): m for m in movs}
    cod_fr = lambda a: frentes[a]["codigo"] if a in frentes else "?"  # noqa: E731
    rot_fr = lambda a: f"{frentes[a]['codigo']} · {frentes[a]['descricao']}" if a in frentes else "?"  # noqa: E731
    frente_em = lambda cid, d: fr_dia.get(cid, {}).get(d)  # noqa: E731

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
    ult = NF + 2 * ndias
    for i, (_t, w) in enumerate(FIXAS, start=1):
        ws.column_dimensions[L(i)].width = w
    for i in range(NF + 1, ult + 1):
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
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=NF)
        _cel(ws, r, 1, f"CHAMADA DE CAMPO — {e.nome}", b=True, sz=12, fill=azul, cor="FFFFFFFF", al=ESQ)
        ws.merge_cells(start_row=r, start_column=NF + 1, end_row=r, end_column=ult)
        _cel(ws, r, NF + 1, f"APONTADOR: {', '.join(apont) if apont else '—'}", b=True, al=ESQ, fill=azul, cor="FFFFFFFF")
        r += 1
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=4)
        _cel(ws, r, 1, f"Engenheiro Responsável : {e.responsavel or '—'}", al=ESQ, b=True)
        ws.merge_cells(start_row=r, start_column=5, end_row=r, end_column=NF)
        _cel(ws, r, 5, f"Encarregado: {(e.encarregado_nome or '—').split('::')[-1].strip()}", al=ESQ, b=True)
        ws.merge_cells(start_row=r, start_column=NF + 1, end_row=r, end_column=ult)
        no_dia: dict[int, int] = {}
        for x, *_ in gente:
            if x is not None and (a := frente_em(x.id, dia)) is not None:
                no_dia[a] = no_dia.get(a, 0) + 1
        for cid in recebidos:
            if (a := frente_em(cid, dia)) is not None:
                no_dia[a] = no_dia.get(a, 0) + 1
        fr_txt = ", ".join(f"{cod_fr(a)} ({n})" for a, n in sorted(no_dia.items(), key=lambda kv: frentes.get(kv[0], {}).get("ordem", 0)))
        _cel(ws, r, NF + 1, f"Mês: {ch.MESES[dia.month - 1]}   ·   Frentes em {dia:%d/%m}: {fr_txt or '—'}", al=ESQ, b=True)
        r += 1
        ws.merge_cells(start_row=r, start_column=1, end_row=r + 1, end_column=NF)
        _cel(ws, r, 1, obra_rotulo.upper(), b=True, al=ESQ)
        for i, d in enumerate(dias):
            c0 = NF + 1 + 2 * i
            ws.merge_cells(start_row=r, start_column=c0, end_row=r, end_column=c0 + 1)
            _cel(ws, r, c0, d, b=True, fmt="dd/mm", fill="FFDCE6F1")
            ws.merge_cells(start_row=r + 1, start_column=c0, end_row=r + 1, end_column=c0 + 1)
            _cel(ws, r + 1, c0, ch.DIAS_SEMANA[d.weekday()], b=True, fill="FFDCE6F1")
        r += 2
        for i, (t, _w) in enumerate(FIXAS, start=1):
            _cel(ws, r, i, f"FRENTE {dia:%d/%m}" if t == "FRENTE" else t, b=True, fill=azul, cor="FFFFFFFF")
        for i in range(ndias):
            _cel(ws, r, NF + 1 + 2 * i, "M", b=True, fill=azul, cor="FFFFFFFF")
            _cel(ws, r, NF + 2 + 2 * i, "T", b=True, fill=azul, cor="FFFFFFFF")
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
            a_dia = frente_em(x.id, dia) if x else None
            _cel(ws, r, 7, cod_fr(a_dia) if a_dia is not None else None)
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
                    _cel(ws, r, NF + 1 + 2 * i + k, cod, b=bool(cod), fill=fill, cor=cor)
                if x is not None and not recebido and d <= dia:
                    f = faltas.get((x.id, d))
                    if f and cod == "F":
                        notas.append(f"{d:%d/%m} · {nome}: falta — {MOTIVOS_FALTA.get(f.motivo, (f.motivo,))[0]}{' (' + f.observacao + ')' if f.observacao else ''}")
                    emp = emprest.get((x.id, d))
                    if emp and emp.para_equipe_id != e.id:
                        notas.append(f"{d:%d/%m} · {nome}: emprestado à {emp.para_equipe_nome} — {emp.justificativa}")
                m = mov_de.get((x.id, d)) if x is not None and d <= dia and (not recebido or cod == "P") else None
                if m is not None:
                    notas.append(f"{d:%d/%m} · {nome}: mudou de frente — {rot_fr(m.de_area)} (em {m.de_data:%d/%m}) → {rot_fr(m.para_area)}")
                if recebido and cod == "P":
                    emp = emprest[(x.id, d)]
                    notas.append(f"{d:%d/%m} · {nome}: veio emprestado da {emp.de_equipe_nome or 'sem equipe'} — {emp.justificativa}")
            codigos_bloco.append(cods)
            r += 1
        # VISTO
        for i in range(ndias):
            c0 = NF + 1 + 2 * i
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
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=NF)
        _cel(ws, r, 1, "RESUMO DA CHAMADA", b=True, al=ESQ, fill="FFF3F4F6")
        res = ch.resumo(codigos_bloco, dias, dia)
        for i, d in enumerate(dias):
            c0 = NF + 1 + 2 * i
            ws.merge_cells(start_row=r, start_column=c0, end_row=r, end_column=c0 + 1)
            _cel(ws, r, c0, ch.DIAS_SEMANA[d.weekday()][:3], b=True, fill="FFF3F4F6")
        r += 1
        for rot, k in (("Presentes (P)", "presentes"), ("Faltas (F)", "faltas"), ("Emprestados a outra equipe (E)", "emprestados"),
                       ("Sem apontamento", "sem_apontamento")):
            ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=NF)
            _cel(ws, r, 1, rot, al=ESQ)
            for i, x in enumerate(res):
                c0 = NF + 1 + 2 * i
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
           "MOTIVO / OBSERVAÇÃO", "EMPRESTADO PARA", "FRENTE DE SERVIÇO", "VEIO DA FRENTE"]
    for i, (t, w) in enumerate(zip(cab, (11, 38, 30, 11, 30, 30, 15, 13, 8, 10, 40, 30, 40, 40)), start=1):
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
                   emp.para_equipe_nome if emp else None,
                   rot_fr(frente_em(p.id, dia)) if lt and frente_em(p.id, dia) is not None else None,
                   (f"{rot_fr(mov_de[(p.id, dia)].de_area)} (em {mov_de[(p.id, dia)].de_data:%d/%m})" if lt and (p.id, dia) in mov_de else None)]
        for i, v in enumerate(valores, start=1):
            fill, cor = COR_CODIGO.get(cod, (None, None)) if i == 8 else (None, None)
            _cel(eg, lin, i, v, al=ESQ if i in (2, 3, 5, 6, 11, 12, 13, 14) else CENTRO, fmt="dd/mm/yy" if i == 4 else None, fill=fill, cor=cor, b=i == 8)
        lin += 1
    eg.freeze_panes = "C2"
    eg.auto_filter.ref = f"A1:{L(len(cab))}{max(lin - 1, 1)}"

    _aba_frentes(wb, dia, dias, azul, pessoas, presente, efetivo_dia, emprest, frentes, frente_em, mov_de, movs, rot_fr)

    lg = wb.create_sheet("LEGENDA")
    for i, (cod, txt) in enumerate(ch.LEGENDA, start=1):
        fill, cor = COR_CODIGO.get(cod, (None, None))
        _cel(lg, i, 1, cod or "(vazio)", b=True, fill=fill, cor=cor)
        _cel(lg, i, 2, txt, al=ESQ)
    n_leg = len(ch.LEGENDA)
    _cel(lg, n_leg + 2, 1, "FRENTE", b=True)
    _cel(lg, n_leg + 2, 2, "Frente de serviço escolhida no celular ao ler o crachá; vale a leitura mais recente do dia com frente", al=ESQ)
    lg.column_dimensions["A"].width, lg.column_dimensions["B"].width = 10, 80

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue(), {"equipes": len(blocos), "pessoas_dia": lin - 2, "dia": contagem, "semana": [d.isoformat() for d in dias],
                            "frentes_no_dia": len({a for por in fr_dia.values() for d, a in por.items() if d == dia}),
                            "mudancas_de_frente": len(movs)}


def _aba_frentes(wb, dia, dias, azul, pessoas, presente, efetivo_dia, emprest, frentes, frente_em, mov_de, movs, rot_fr) -> None:
    """Aba "FRENTES DE SERVIÇO" (spec 168): os presentes do dia por frente → equipe, quem estava sem frente e as mudanças de
    frente da semana."""
    from zoneinfo import ZoneInfo

    fs = wb.create_sheet("FRENTES DE SERVIÇO")
    cab = ("LOCAL / FRENTE", "EQUIPE", "CHAPA", "NOME", "FUNÇÃO", "HORA", "MEIO", "VEIO DA FRENTE")
    for i, w in enumerate((40, 30, 11, 38, 30, 8, 10, 40), start=1):
        fs.column_dimensions[L(i)].width = w
    fs.merge_cells(start_row=1, start_column=1, end_row=1, end_column=len(cab))
    _cel(fs, 1, 1, f"FRENTES DE SERVIÇO · presentes em {dia:%d/%m/%Y}", b=True, sz=13, borda=False, al=ESQ)
    r = 3
    for i, t in enumerate(cab, start=1):
        _cel(fs, r, i, t, b=True, fill=azul, cor="FFFFFFFF")
    r += 1

    def equipe_de(cid: int) -> str:
        emp = emprest.get((cid, dia))
        if emp is not None:
            return f"{emp.para_equipe_nome} (emprestado)"
        return efetivo_dia.get(cid, ("SEM EQUIPE", None))[0]

    def hora(cid: int):
        lt = presente.get((cid, dia))
        return (lt.hora.astimezone(ZoneInfo("America/Sao_Paulo")).strftime("%H:%M"), lt.meio) if lt else (None, None)

    presentes = [cid for (cid, d) in presente if d == dia]
    por_frente: dict[int, list[int]] = {}
    sem = []
    for cid in presentes:
        a = frente_em(cid, dia)
        (por_frente.setdefault(a, []) if a is not None else sem).append(cid)
    local_atual = None
    for a, ids in sorted(por_frente.items(), key=lambda kv: frentes.get(kv[0], {}).get("ordem", 10**6)):
        f = frentes.get(a)
        if f and f["local"] != local_atual:
            local_atual = f["local"]
            fs.merge_cells(start_row=r, start_column=1, end_row=r, end_column=len(cab))
            _cel(fs, r, 1, f"LOCAL {local_atual}", b=True, al=ESQ, fill="FFF3F4F6")
            r += 1
        fs.merge_cells(start_row=r, start_column=1, end_row=r, end_column=len(cab))
        _cel(fs, r, 1, f"{rot_fr(a)} — {len(ids)} presente(s)", b=True, al=ESQ, fill="FFDCE6F1")
        r += 1
        for cid in sorted(ids, key=lambda c: (equipe_de(c), pessoas[c].nome)):
            p, (h, meio) = pessoas[cid], hora(cid)
            m = mov_de.get((cid, dia))
            for i, v in enumerate((f["codigo"] if f else "?", equipe_de(cid), p.matricula or p.cracha, p.nome, p.funcao, h, meio,
                                   f"{rot_fr(m.de_area)} (em {m.de_data:%d/%m})" if m else None), start=1):
                _cel(fs, r, i, v, al=ESQ if i in (1, 2, 4, 5, 8) else CENTRO)
            r += 1
    if sem:
        fs.merge_cells(start_row=r, start_column=1, end_row=r, end_column=len(cab))
        _cel(fs, r, 1, f"SEM FRENTE — {len(sem)} presente(s) lidos sem frente de serviço escolhida", b=True, al=ESQ, fill="FFFDE2E1")
        r += 1
        for cid in sorted(sem, key=lambda c: (equipe_de(c), pessoas[c].nome)):
            p, (h, meio) = pessoas[cid], hora(cid)
            for i, v in enumerate(("—", equipe_de(cid), p.matricula or p.cracha, p.nome, p.funcao, h, meio, None), start=1):
                _cel(fs, r, i, v, al=ESQ if i in (1, 2, 4, 5, 8) else CENTRO)
            r += 1
    if not presentes:
        fs.merge_cells(start_row=r, start_column=1, end_row=r, end_column=len(cab))
        _cel(fs, r, 1, "Ninguém com presença neste dia.", al=ESQ)
        r += 1

    # mudanças de frente da semana (até o dia escolhido)
    r += 2
    fs.merge_cells(start_row=r, start_column=1, end_row=r, end_column=len(cab))
    _cel(fs, r, 1, f"MUDANÇA DE FRENTE · semana de {dias[0]:%d/%m} a {min(dia, dias[-1]):%d/%m} "
                   "(frente do dia × último dia com frente, até 30 dias antes)", b=True, al=ESQ, fill=azul, cor="FFFFFFFF")
    r += 1
    for i, t in enumerate(("DIA", "EQUIPE", "CHAPA", "NOME", "FUNÇÃO", "ANTES EM", "DE → PARA", None), start=1):
        _cel(fs, r, i, t, b=True, fill="FFDCE6F1")
    fs.merge_cells(start_row=r, start_column=7, end_row=r, end_column=8)
    r += 1
    for m in sorted(movs, key=lambda m: (m.para_data, pessoas[m.colaborador_id].nome if m.colaborador_id in pessoas else "")):
        p = pessoas.get(m.colaborador_id)
        eq = efetivo_dia.get(m.colaborador_id, ("SEM EQUIPE", None))[0]
        for i, v in enumerate((m.para_data, eq, (p.matricula or p.cracha) if p else None, p.nome if p else "?", p.funcao if p else None,
                               m.de_data, f"{rot_fr(m.de_area)} → {rot_fr(m.para_area)}", None), start=1):
            _cel(fs, r, i, v, al=ESQ if i in (2, 4, 5, 7) else CENTRO, fmt="dd/mm" if i in (1, 6) else None)
        fs.merge_cells(start_row=r, start_column=7, end_row=r, end_column=8)
        r += 1
    if not movs:
        fs.merge_cells(start_row=r, start_column=1, end_row=r, end_column=len(cab))
        _cel(fs, r, 1, "Ninguém mudou de frente na semana.", al=ESQ)
    fs.freeze_panes = "A4"
    fs.page_setup.orientation = "landscape"
    fs.page_setup.paperSize = 9
    fs.sheet_properties.pageSetUpPr.fitToPage = True
    fs.page_setup.fitToWidth, fs.page_setup.fitToHeight = 1, 0
