"""Spec 168: frente de serviço na leitura de presença — frente do dia, troca no dia e movimentação entre dias."""
from datetime import date, datetime, timezone

from app.modules.presenca.domain.frentes import frente_do_dia, frentes_por_dia, memoria_movimentos, movimentos
from tests.test_efetivo import efetivo

LISTA = ("CWA\tAtivo\tDESCRICAO CWA\tLocal\n004.05\tED-1800AA-01\tGalpão de resíduos\tNovo CMD\n"
         "004.06\tED-1800AA-02\tSubestação\tNovo CMD")


def h(d: str, hh: int) -> datetime:
    return datetime.fromisoformat(f"{d}T{hh:02d}:00:00+00:00")


def test_frente_do_dia_e_a_mais_recente_com_frente():
    assert frente_do_dia([(h("2026-12-01", 7), 1), (h("2026-12-01", 13), 2), (h("2026-12-01", 15), None)]) == 2
    assert frente_do_dia([(h("2026-12-01", 7), None)]) is None and frente_do_dia([]) is None


def test_movimentos_pula_dia_sem_frente_e_volta_nao_conta():
    d = lambda x: date(2026, 12, x)  # noqa: E731
    lt = [(1, d(1), h("2026-12-01", 7), 10), (1, d(2), h("2026-12-02", 7), None),  # dia sem frente não quebra
          (1, d(3), h("2026-12-03", 7), 20),  # 10 → 20
          (2, d(1), h("2026-12-01", 7), 10), (2, d(3), h("2026-12-03", 7), 10),  # mesma frente: não é movimento
          (3, d(1), h("2026-12-01", 7), 10), (3, d(2), h("2026-12-02", 7), 20), (3, d(3), h("2026-12-03", 7), 10)]
    por = frentes_por_dia(lt)
    assert por[1] == {d(1): 10, d(3): 20}
    ms = movimentos(por, d(1), d(3))
    assert {(m.colaborador_id, m.de_area, m.para_area, m.para_data.day) for m in ms} == {(1, 10, 20, 3), (3, 10, 20, 2), (3, 20, 10, 3)}
    assert next(m for m in ms if m.colaborador_id == 1).dias == 2
    assert [m.colaborador_id for m in movimentos(por, d(3), d(3))] == [3, 1]
    assert movimentos({1: {d(1): 10, date(2027, 1, 20): 20}}, d(1), date(2027, 1, 31)) == []  # além da janela de 30 dias
    mem = memoria_movimentos(ms, d(1), d(3), {1: "ANA", 3: "BIA"}, {10: "004.05 · A", 20: "004.06 · B"})
    assert mem.valor == "3 movimentação(ões)" and any("ANA" == p.descricao for p in mem.passos)


def _cenario(client) -> tuple[dict, list[dict]]:
    client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))})
    cs = {c["nome"]: c for c in client.get("/api/efetivo/colaboradores").json()}
    client.post("/api/efetivo/equipes", json={"nome": "EQUIPE.1_FORMA", "encarregado_id": cs["ENCARREGADO TESTE UM"]["id"],
                                              "colaboradores": [cs["PEDREIRO TESTE DOIS"]["id"]]})
    assert client.post("/api/frentes/importar", json={"texto": LISTA}).status_code in (200, 201)
    areas = client.get("/api/frentes").json()[0]["areas"]
    return cs, sorted(areas, key=lambda a: a["codigo"])


def _ler(client, n: int, cid: int, dia: str, hora: int, area: int | None):
    r = client.post("/api/presenca/leituras", json={"leituras": [{"id_local": f"cel1-frente-{n:04d}", "colaborador_id": cid,
                                                                  "data": dia, "hora": h(dia, hora).isoformat(), "meio": "nfc",
                                                                  "area_id": area}]})
    assert r.status_code == 200, r.text
    return r.json()


def test_leitura_com_frente_dia_e_movimentos(client):
    cs, (a1, a2) = _cenario(client)
    base = client.get("/api/presenca/base").json()
    assert [f["codigo"] for f in base["frentes"]] == ["004.05", "004.06"] and base["frentes"][0]["local"].endswith("Novo CMD")
    pedreiro, enc = cs["PEDREIRO TESTE DOIS"]["id"], cs["ENCARREGADO TESTE UM"]["id"]
    _ler(client, 1, pedreiro, "2026-12-01", 10, a1["id"])
    _ler(client, 2, enc, "2026-12-01", 10, a1["id"])
    _ler(client, 3, pedreiro, "2026-12-02", 10, a2["id"])  # dia seguinte em outra frente
    _ler(client, 4, enc, "2026-12-02", 10, a1["id"])
    _ler(client, 5, enc, "2026-12-02", 14, a2["id"])  # trocou de frente no mesmo dia: vale a mais recente
    assert _ler(client, 6, cs["SERVENTE TESTE TRES"]["id"], "2026-12-02", 10, 999999)["aceitas"] == 1  # frente que não existe

    hoje = {x["colaborador_id"]: x for x in client.get("/api/presenca/hoje?data=2026-12-02").json()}
    assert hoje[pedreiro]["area_id"] == a2["id"] and hoje[enc]["area_id"] == a2["id"]
    assert hoje[cs["SERVENTE TESTE TRES"]["id"]]["area_id"] is None

    dia = client.get("/api/presenca/dia?data=2026-12-02").json()
    assert [f["codigo"] for f in dia["frentes"]] == ["004.06"] and dia["frentes"][0]["presentes"] == 2
    assert {p["nome"]: p["equipe"] for p in dia["frentes"][0]["pessoas"]} == {"ENCARREGADO TESTE UM": "EQUIPE.1_FORMA",
                                                                              "PEDREIRO TESTE DOIS": "EQUIPE.1_FORMA"}
    assert dia["sem_frente"] == 1 and dia["mudaram_de_frente"] == 2
    ped = next(p for e in dia["equipes"] for p in e["pessoas"] if p["id"] == pedreiro)
    assert ped["frente"]["codigo"] == "004.06" and ped["veio_de"] == {**ped["veio_de"], "codigo": "004.05", "data": "2026-12-01"}

    r = client.get("/api/presenca/movimentos-frente?de=2026-12-01&ate=2026-12-02").json()
    assert {(m["nome"], m["de"]["codigo"], m["para"]["codigo"]) for m in r["movimentos"]} == {
        ("PEDREIRO TESTE DOIS", "004.05", "004.06"), ("ENCARREGADO TESTE UM", "004.05", "004.06")}
    assert r["movimentos"][0]["equipe"] == "EQUIPE.1_FORMA" and r["memoria"]["valor"] == "2 movimentação(ões)"
    assert client.get("/api/presenca/movimentos-frente?de=2026-12-03&ate=2026-12-01").status_code == 422


def test_chamada_de_campo_com_frentes(client):
    from io import BytesIO

    from openpyxl import load_workbook

    cs, (a1, a2) = _cenario(client)
    pedreiro, enc = cs["PEDREIRO TESTE DOIS"]["id"], cs["ENCARREGADO TESTE UM"]["id"]
    _ler(client, 11, pedreiro, "2026-12-01", 10, a1["id"])
    _ler(client, 12, pedreiro, "2026-12-02", 10, a2["id"])
    _ler(client, 13, enc, "2026-12-02", 10, None)  # presente sem frente
    r = client.get("/api/presenca/chamada.xlsx?data=2026-12-02")
    assert r.status_code == 200, r.text
    wb = load_workbook(BytesIO(r.content))
    assert "FRENTES DE SERVIÇO" in wb.sheetnames
    ws = wb["CHAMADA DE CAMPO"]
    textos = " ".join(str(c.value) for row in ws.iter_rows() for c in row if c.value)
    assert "Frentes em 02/12: 004.06 (1)" in textos and "FRENTE 02/12" in textos
    assert "PEDREIRO TESTE DOIS: mudou de frente — 004.05 · Galpão de resíduos (em 01/12) → 004.06 · Subestação" in textos
    linha = next(i for i in range(1, ws.max_row + 1) if ws.cell(i, 4).value == "PEDREIRO TESTE DOIS")
    assert ws.cell(linha, 7).value == "004.06"
    eg = {row[1].value: row for row in wb["EFETIVO GERAL"].iter_rows(min_row=2)}
    assert eg["PEDREIRO TESTE DOIS"][12].value == "004.06 · Subestação" and "004.05" in eg["PEDREIRO TESTE DOIS"][13].value
    assert eg["ENCARREGADO TESTE UM"][12].value is None
    fs = " ".join(str(c.value) for row in wb["FRENTES DE SERVIÇO"].iter_rows() for c in row if c.value)
    assert "004.06 · Subestação — 1 presente(s)" in fs and "SEM FRENTE — 1 presente(s)" in fs and "004.05 · Galpão de resíduos → 004.06" in fs
