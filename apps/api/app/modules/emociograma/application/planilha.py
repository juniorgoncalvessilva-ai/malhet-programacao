"""Lista do emociograma com assinatura (spec 158), em Excel para o SSMA: quem respondeu, como está, a hora e a assinatura
(rosto ou desenho na tela, com o código de integridade da evidência) e, na outra aba, quem não respondeu."""
import base64
from datetime import date, datetime
from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from sqlalchemy.orm import Session

from app.modules.emociograma.application.consultas import lista
from app.modules.emociograma.domain.emociograma import ESTADOS, ORDEM
from app.shared.tempo import FUSO_OBRA

FINO = Side(style="thin", color="FF9AA5B1")
GRADE = Border(left=FINO, right=FINO, top=FINO, bottom=FINO)
CENTRO = Alignment(horizontal="center", vertical="center", wrap_text=True)
ESQ = Alignment(horizontal="left", vertical="center", wrap_text=True)
COLUNAS = (("Nº", 5), ("NOME", 36), ("MATRÍCULA", 12), ("FUNÇÃO", 26), ("EQUIPE", 24), ("COMO ESTÁ", 13), ("HORA", 8),
           ("ASSINATURA", 34))


def _hora(iso: str) -> str:
    return datetime.fromisoformat(iso).astimezone(FUSO_OBRA).strftime("%H:%M")


def gerar(s: Session, obra_id: int, dia: date | None, obra_rotulo: str) -> tuple[bytes, str]:
    from openpyxl.drawing.image import Image as XlImage

    from app.shared.marca import cor_excel, inserir_logos, marca_da_obra

    d = lista(s, obra_id, dia)
    dia = date.fromisoformat(d["data"])
    marca = marca_da_obra(s, obra_id)
    cor = cor_excel(marca, "FF173761")
    wb = Workbook()
    ws = wb.active
    ws.title = "EMOCIOGRAMA"
    for i, (_t, w) in enumerate(COLUNAS, start=1):
        ws.column_dimensions[chr(64 + i)].width = w
    ws.row_dimensions[1].height = 46
    ws.merge_cells("C1:F1")
    ws["C1"] = "EMOCIOGRAMA — LISTA COM ASSINATURA"
    ws["C1"].font = Font(bold=True, size=14, color=cor)
    ws["C1"].alignment = CENTRO
    ws["A2"] = f"Obra: {obra_rotulo}"
    ws["E2"] = f"Data: {dia.strftime('%d/%m/%Y')}"
    c = d["contagem"]
    ws["A3"] = (f"Responderam {d['respostas']} de {d['efetivo']} · " +
                " · ".join(f"{ESTADOS[k]['rotulo']}: {c[k]}" for k in ORDEM))
    for cel in ("A2", "E2", "A3"):
        ws[cel].font = Font(bold=True)
    linha = 5
    for i, (t, _w) in enumerate(COLUNAS, start=1):
        x = ws.cell(linha, i, t)
        x.font, x.alignment, x.border = Font(bold=True, color="FFFFFFFF"), CENTRO, GRADE
        x.fill = PatternFill("solid", fgColor=cor)
    for n, it in enumerate(d["itens"], start=1):
        linha += 1
        ev = it["evidencia"] or {}
        assin = f"{it['meio_rotulo']} · {_hora(it['hora'])}" + (f" · cód. {ev['hash'][:12]}" if ev.get("hash") else "")
        valores = (n, it["nome"], it["matricula"], it["funcao"], it["equipe"], it["rotulo"], _hora(it["hora"]), assin)
        for i, v in enumerate(valores, start=1):
            x = ws.cell(linha, i, v)
            x.border, x.alignment = GRADE, CENTRO if i in (1, 3, 6, 7) else ESQ
        est = ws.cell(linha, 6)
        est.fill = PatternFill("solid", fgColor="FF" + ESTADOS[it["estado"]]["cor"].lstrip("#"))
        est.font = Font(bold=True, color="FF000000" if it["estado"] == "regular" else "FFFFFFFF")
        ws.row_dimensions[linha].height = 34
        desenho = ev.get("desenho")
        if desenho and desenho.startswith("data:image/png;base64,"):
            try:  # a assinatura desenhada na tela vai como imagem na célula
                img = XlImage(BytesIO(base64.b64decode(desenho.split(",", 1)[1])))
                img.width, img.height = 110, 42
                ws.add_image(img, f"H{linha}")
                ws.cell(linha, 8).alignment = Alignment(horizontal="right", vertical="bottom", wrap_text=True)
            except Exception:  # noqa: BLE001 — sem a imagem, fica o texto
                pass
    ws.cell(linha + 2, 1, "Assinatura pelo rosto: comparada com o rosto cadastrado do próprio colaborador (com aceite LGPD). "
                          "O código é o início do hash SHA-256 da evidência, conferível no relatório de assinaturas (LGPD).").font = Font(italic=True, size=9)
    ws.print_title_rows = "5:5"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    inserir_logos(ws, marca, ["A1", "G1"], altura_px=44)

    f = wb.create_sheet("NÃO RESPONDERAM")
    for i, (t, w) in enumerate((("Nº", 5), ("NOME", 38), ("MATRÍCULA", 12), ("FUNÇÃO", 30)), start=1):
        f.column_dimensions[chr(64 + i)].width = w
        x = f.cell(1, i, t)
        x.font, x.alignment, x.border = Font(bold=True, color="FFFFFFFF"), CENTRO, GRADE
        x.fill = PatternFill("solid", fgColor=cor)
    for n, p in enumerate(d["faltam"], start=1):
        for i, v in enumerate((n, p["nome"], p["matricula"], p["funcao"]), start=1):
            f.cell(n + 1, i, v).border = GRADE
    out = BytesIO()
    wb.save(out)
    return out.getvalue(), f"emociograma-{dia.isoformat()}.xlsx"
