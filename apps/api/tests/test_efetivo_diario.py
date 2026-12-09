"""Spec 165: planilha do efetivo diário (RDO) — mais um modelo de importação do efetivo, sem tirar o do DP.
PRESENTE = mobilizado e presente na obra; NOITE = presente no turno da noite; FALTA/férias/treinamento/afastado = ausência
com o motivo. Dados fictícios: planilhas com nomes/crachás reais não vão para o git."""
from datetime import date, datetime, timezone
from io import BytesIO

from openpyxl import Workbook
from sqlalchemy import select

from app.modules.efetivo.application.importar_efetivo import ler_abas
from app.modules.efetivo.domain.efetivo import Situacao
from app.modules.efetivo.domain.efetivo_diario import codigo_obra, e_efetivo_diario, interpretar_efetivo_diario
from tests.test_efetivo import efetivo

DIA = date(2026, 12, 8)
CAB = ["TIPO MO", "CT - VALE", "MATRÍCULA", "Nomes", "FUNÇÃO", "EQUIVALÊNCIA RDO", "SITUAÇÃO", "MOTIVO / FALTA", "LOCAL (OBRA)", "Colunas1"]
OBRA = "310 - OBRA TESTE"


def diario(extra_proprios: list[list] | None = None) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "CONTRATADA"
    ws.append(["EFETIVO DIÁRIO DA OBRA 310 - OBRA TESTE"])
    ws.append(["RELATÓRIO DIÁRIO DA OBRA"])
    ws.append(["CONTRATADA: EMPRESA TESTE"])
    ws.append(["CONTRATO: 1", None, None, None, None, None, "DATA DO RDO: 08/12/2026"])
    ws.append(CAB)
    for ln in [
        ["MOI", None, "115.011", "ENCARREGADO TESTE UM", "ENCARREGADO DE FORMAS", "ENCARREGADO", "PRESENTE", None, OBRA],
        ["MOD", None, "115.013", "PEDREIRO TESTE DOIS", "PEDREIRO", "PEDREIRO", "NOITE", None, OBRA],
        ["MOD", None, "115.014", "SERVENTE TESTE TRES", "SERVENTE", "SERVENTE", "FALTA ", "ATESTADO", None],
        ["MOD", None, "115.030", "FALTOSO TESTE", "SERVENTE", "SERVENTE", "falta", None, OBRA],
        ["MOD", None, "115.031", "FORUM TESTE", "SERVENTE", "SERVENTE", "FALTA", "forum", OBRA],
        ["MOI", None, "115.032", "FERIAS TESTE", "ALMOXARIFE", "ALMOXARIFE", "FÉRIAS ", None, OBRA],
        ["MOI", None, "115.033", "AFASTADO TESTE", "ALMOXARIFE", "ALMOXARIFE", "AFASTADO", None, OBRA],
        ["MOI", None, "115.034", "CASA TESTE", "ANALISTA", "ANALISTA", "HOMEOFFCE", None, OBRA],
        ["MOD", None, "115.035", "OUTRA OBRA TESTE", "SERVENTE", "SERVENTE", "PRESENTE", None, "308 - OUTRA"],
        *(extra_proprios or []),
        ["Total", None, None, None, None, None, None, None, None],
    ]:
        ws.append(ln)
    r = wb.create_sheet("Planilha1")  # quadro-resumo: não é gente
    r.append(["RDA", "PLANILHA RH", None, "PRESENTE", "ABONO CRACHÁ", "HOME OFFICE", "SUBCONTRATADOS", "NOITE"])
    r.append(["Servente", "SERVENTE", 26, 25, 0, 0, 1, 1])
    t = wb.create_sheet("SUBCONTRATADAS")
    t.append(["EFETIVO DIÁRIO DA OBRA 310 - OBRA TESTE"])
    t.append([None])
    t.append([None])
    t.append(["CONTRATO: ", None, None, None, None, None, "DATA DO RDO: 08/12/2026"])
    t.append(["TIPO MO", "VALE", "EMPRESA", "NOME", "FUNÇÃO", "EQUIVALÊNCIA RDO", "SITUAÇÃO", "MOTIVO DA FALTA", "LOCAL (OBRA)"])
    t.append(["MOP", 995758794, "LOCMASTER", "Motorista Terceiro", "MOTORISTA", "MOTORISTA", "PRESENTE", None, OBRA])
    t.append(["MOD", "CT67822", "GUINDASTES X", "OPERADOR LONGE", "OPERADOR DE GUINDASTE", None, None, None, "308 - OUTRA"])
    t.append([None, "CT68210", "SOLO Y", "SONDADOR TESTE", "SONDADOR", None, None, None, None])
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_ler_o_efetivo_diario():
    abas = ler_abas(BytesIO(diario()), "efetivo.xlsx")
    assert e_efetivo_diario(abas) and not e_efetivo_diario(ler_abas(BytesIO(efetivo(1)), "EFETIVO.xlsx"))
    d = interpretar_efetivo_diario(abas)
    assert (d.data, d.obra_codigo, d.outra_obra) == (DIA, "310", 2)
    nomes = {p.nome: p for p in d.pessoas}
    assert "OUTRA OBRA TESTE" not in nomes and "OPERADOR LONGE" not in nomes and "Total" not in nomes
    assert nomes["ENCARREGADO TESTE UM"].chave == "115011" and nomes["ENCARREGADO TESTE UM"].situacao is Situacao.MOBILIZADO
    assert nomes["AFASTADO TESTE"].situacao is Situacao.AFASTADO
    assert nomes["Motorista Terceiro"].empresa == "Locmaster" and nomes["Motorista Terceiro"].cracha_vale == "995758794"
    assert nomes["SONDADOR TESTE"].cracha_vale == "CT68210" and d.sem_situacao == 1
    dia = {p.nome: d.dias[p.chave] for p in d.pessoas if p.chave in d.dias}
    assert dia["ENCARREGADO TESTE UM"].presente and dia["ENCARREGADO TESTE UM"].turno == "Diurno"
    assert dia["PEDREIRO TESTE DOIS"].presente and dia["PEDREIRO TESTE DOIS"].turno == "Noturno"
    assert dia["SERVENTE TESTE TRES"].falta() == ("atestado", "ATESTADO")
    assert dia["FALTOSO TESTE"].falta() == ("nao_compareceu", None)
    assert dia["FORUM TESTE"].falta() == ("outro", "forum")
    assert dia["FERIAS TESTE"].falta() == ("ferias", None) and dia["AFASTADO TESTE"].falta() == ("afastado", None)
    assert dia["CASA TESTE"].presente and dia["CASA TESTE"].turno is None
    assert codigo_obra("310 - VALE") == "310" and codigo_obra(None) is None


def test_importar_o_diario_lanca_presenca_falta_e_turno(client):
    from app.core.db import SessionLocal
    from app.modules.efetivo.infra.models import ColaboradorModel
    from app.modules.presenca.infra.models import FaltaModel, LeituraPresencaModel

    assert client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))}).status_code == 200
    antes = {c["nome"]: c for c in client.get("/api/efetivo/colaboradores").json()}
    r = client.post("/api/efetivo/importar", files={"arquivo": ("diario.xlsx", diario())})
    assert r.status_code == 200, r.text
    d = r.json()["efetivo_diario"]
    assert d["data"] == "2026-12-08" and d["outra_obra"] == 2
    assert d["presencas"] == 4 and d["faltas"] == 5  # presente, noite, home office, subcontratada · atestado, falta, forum, férias, afastado
    assert d["por_situacao"]["Noite"] == 1
    cs = {c["nome"]: c for c in client.get("/api/efetivo/colaboradores").json()}
    # o DP continua valendo: admissão do DP fica; o terceiro do DP é a mesma pessoa da subcontratada (sem duplicar)
    assert cs["ENCARREGADO TESTE UM"]["admissao"] == antes["ENCARREGADO TESTE UM"]["admissao"] is not None
    assert sum(1 for n in cs if n.upper() == "MOTORISTA TERCEIRO") == 1
    assert cs["SERVENTE TESTE TRES"]["situacao"] == "MOBILIZADO"
    assert "OUTRA OBRA TESTE" not in cs and cs["AFASTADO TESTE"]["situacao"] == "AFASTADO"
    with SessionLocal() as s:
        m = {x.nome: x for x in s.scalars(select(ColaboradorModel).where(ColaboradorModel.nome.in_(list(cs))))}
        assert m["PEDREIRO TESTE DOIS"].turno == "Noturno" and m["ENCARREGADO TESTE UM"].turno == "Diurno"
        obra = m["ENCARREGADO TESTE UM"].obra_id
        lts = {x.colaborador_id: x for x in s.scalars(select(LeituraPresencaModel).where(
            LeituraPresencaModel.obra_id == obra, LeituraPresencaModel.data == DIA))}
        assert lts[m["ENCARREGADO TESTE UM"].id].meio == "planilha" and lts[m["ENCARREGADO TESTE UM"].id].valida
        assert "Noite" in lts[m["PEDREIRO TESTE DOIS"].id].registrado_por
        fs = {f.colaborador_id: f for f in s.scalars(select(FaltaModel).where(FaltaModel.obra_id == obra, FaltaModel.data == DIA))}
        assert fs[m["SERVENTE TESTE TRES"].id].motivo == "atestado" and fs[m["FORUM TESTE"].id].observacao == "forum"
        # crachá lido no dia de quem a planilha diz que faltou: é prova, vale o crachá
        s.add(LeituraPresencaModel(obra_id=obra, id_local="nfc-teste-165", colaborador_id=m["FALTOSO TESTE"].id, data=DIA,
                                   hora=datetime(2026, 12, 8, 10, 5, tzinfo=timezone.utc), meio="nfc", registrado_por="teste",
                                   valida=True))
        s.commit()
    # reimportar o mesmo dia não duplica e respeita o crachá
    r2 = client.post("/api/efetivo/importar", files={"arquivo": ("diario.xlsx", diario())}).json()["efetivo_diario"]
    assert r2["cracha_prevaleceu"] == 1 and r2["faltas"] == 4 and r2["presencas"] == 4
    with SessionLocal() as s:
        n = s.scalars(select(LeituraPresencaModel).where(LeituraPresencaModel.obra_id == obra, LeituraPresencaModel.data == DIA,
                                                         LeituraPresencaModel.meio == "planilha")).all()
        assert len(n) == 4
        # quem teve o crachá lido: a falta que a planilha tinha lançado sai e a leitura é a presença válida do dia
        assert s.scalar(select(LeituraPresencaModel).where(LeituraPresencaModel.id_local == "nfc-teste-165")).valida
        assert s.scalar(select(FaltaModel).where(FaltaModel.obra_id == obra, FaltaModel.data == DIA,
                                                 FaltaModel.colaborador_id == m["FALTOSO TESTE"].id)) is None
    # o modelo do DP continua importando como antes
    assert client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(2))}).json().get("efetivo_diario") is None
