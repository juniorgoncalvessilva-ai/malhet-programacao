"""Spec 167 (parte 2-a): HH apontado por pessoa × atividade — sugestão pela jornada, limites, presença e índice real."""
from datetime import datetime, timezone

import pytest

from app.modules.campo.domain.hh_apontado import Apontamento, conferir, indice_real, sugerir
from app.shared.errors import DomainError
from tests.test_efetivo import efetivo
from tests.test_excluir_revisao import LISTA
from tests.test_pq_contrato import pq_contrato

DIA = "2026-11-09"


def test_sugestao_divide_a_jornada():
    s = sugerir((1, 2), (10, 20, 30), 9.0)
    assert [a.horas for a in s if a.colaborador_id == 1] == [3.0, 3.0, 3.0]
    s = sugerir((1,), (10, 20, 30), 8.0)
    assert [a.horas for a in s] == [2.67, 2.67, 2.66] and round(sum(a.horas for a in s), 2) == 8.0
    assert sugerir((), (10,), 9) == () and sugerir((1,), (), 9) == () and sugerir((1,), (10,), 0) == ()


def test_conferir():
    ok = (Apontamento(1, 10, 6), Apontamento(1, 20, 4), Apontamento(2, 10, 9))
    assert conferir(ok, {1, 2}, {10, 20}, 9.0) == {1: 10.0, 2: 9.0}  # 1 h de extra cabe
    with pytest.raises(DomainError, match="passa de 11 h"):
        conferir((Apontamento(1, 10, 8), Apontamento(1, 20, 4)), {1}, {10, 20}, 9.0, nomes={1: "JOSÉ"})
    with pytest.raises(DomainError, match="passa de"):  # o que já tem em outra equipe no dia conta
        conferir((Apontamento(1, 10, 8),), {1}, {10}, 9.0, outras_horas={1: 4})
    with pytest.raises(DomainError, match="não está presente"):
        conferir((Apontamento(3, 10, 2),), {1}, {10}, 9.0)
    assert conferir((Apontamento(3, 10, 0),), {1}, {10}, 9.0) == {3: 0}  # zero de quem faltou não é erro
    with pytest.raises(DomainError, match="não é da equipe"):
        conferir((Apontamento(1, 99, 2),), {1}, {10}, 9.0)
    with pytest.raises(DomainError, match="duas vezes"):
        conferir((Apontamento(1, 10, 2), Apontamento(1, 10, 2)), {1}, {10}, 9.0)
    with pytest.raises(DomainError, match="negativas"):
        Apontamento(1, 10, -1)


def test_indice_real_com_memoria():
    r = indice_real("1.8.3.1.2", "Concreto", "m³", 18, 4, 3.0)
    assert r["hh_un_real"] == 4.5 and r["fator"] == 1.5
    assert r["memoria"]["valor"] == "4,5 h/m³" and any("18 h ÷ 4 m³" in p["conta"] for p in r["memoria"]["passos"])
    r = indice_real("X", "Y", None, 5, 0, None)
    assert r["hh_un_real"] is None and r["fator"] is None and r["memoria"]["notas"]


def _cenario(client) -> dict:
    client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))})
    cs = {c["nome"]: c for c in client.get("/api/efetivo/colaboradores").json()}
    eq = client.post("/api/efetivo/equipes", json={"nome": "EQUIPE.1_FORMA", "encarregado_id": cs["ENCARREGADO TESTE UM"]["id"],
                                                   "colaboradores": [cs["PEDREIRO TESTE DOIS"]["id"], cs["SERVENTE TESTE TRES"]["id"]]})
    assert eq.status_code in (200, 201), eq.text
    eid = next(e["id"] for e in client.get("/api/equipes").json() if e["nome"] == "EQUIPE.1_FORMA")
    client.post("/api/importar/takeoff", data={"rotulo": "PQ"}, files={"arquivo": ("pq.xlsx", pq_contrato())})
    client.post("/api/frentes/importar", json={"texto": LISTA})
    g = client.post("/api/catalogo/grupos", json={"descricao": "Concreto"}).json()
    client.post(f"/api/catalogo/grupos/{g['id']}/itens-pq", json={"itens": ["1.8.3.1.2"]})
    t = client.get("/api/catalogo").json()[0]["tipos"][0]
    area = client.get("/api/frentes").json()[0]["areas"][0]
    p = client.post("/api/programacoes", json={"tipo": "SEMANAL", "referencia": "2026-11-10"}).json()
    linhas = []
    for comp in ("Fundo canaleta", "Parede canaleta"):
        r = client.post(f"/api/programacoes/{p['id']}/linhas", json={"area_id": area["id"], "tipo_id": t["id"], "complemento": comp,
                                                                      "equipe_id": eid})
        assert r.status_code == 201, r.text
        linhas.append(r.json()["id"])
        client.put(f"/api/programacoes/{p['id']}/linhas/{r.json()['id']}/valores",
                   json={"campo": "previsto", "valores": [{"data": DIA, "valor": 3}]})
    assert client.post(f"/api/programacoes/{p['id']}/emitir").status_code == 200
    hora = datetime(2026, 11, 9, 10, tzinfo=timezone.utc).isoformat()
    for n, nome in enumerate(("ENCARREGADO TESTE UM", "PEDREIRO TESTE DOIS")):  # o servente faltou
        r = client.post("/api/presenca/leituras", json={"leituras": [{"id_local": f"cel1-leitura-hh{n:04d}", "colaborador_id": cs[nome]["id"],
                                                                      "data": DIA, "hora": hora, "meio": "nfc"}]}).json()
        assert r["aceitas"] == 1, r
    return {"pid": p["id"], "eid": eid, "linhas": linhas, "cs": cs}


def test_fechamento_do_dia(client):
    c = _cenario(client)
    enc, ped, serv = (c["cs"][n]["id"] for n in ("ENCARREGADO TESTE UM", "PEDREIRO TESTE DOIS", "SERVENTE TESTE TRES"))
    eqs = client.get("/api/campo/hh-apontado/equipes", params={"data": DIA}).json()
    assert [(e["nome"], e["atividades"], e["apontado"]) for e in eqs["equipes"]] == [("EQUIPE.1_FORMA", 2, False)]

    d = client.get("/api/campo/hh-apontado", params={"equipe_id": c["eid"], "data": DIA}).json()
    assert not d["salvo"] and d["aviso"] is None and {x["id"] for x in d["linhas"]} == set(c["linhas"])
    assert {p["id"]: p["presente"] for p in d["pessoas"]} == {enc: True, ped: True, serv: False}
    # sugestão: 9 h de cada presente divididas nas 2 atividades; quem faltou não aparece
    assert sorted((x["colaborador_id"], x["horas"]) for x in d["itens"]) == [(enc, 4.5), (enc, 4.5), (ped, 4.5), (ped, 4.5)]
    assert d["hh_apontado"] == 18 and d["hh_disponivel"] == 18 and d["memoria"]["valor"].startswith("18 h")

    l1, l2 = c["linhas"]
    corpo = {"equipe_id": c["eid"], "data": DIA, "itens": [
        {"colaborador_id": enc, "linha_id": l1, "horas": 9}, {"colaborador_id": enc, "linha_id": l2, "horas": 0},
        {"colaborador_id": ped, "linha_id": l1, "horas": 3}, {"colaborador_id": ped, "linha_id": l2, "horas": 7}]}
    r = client.put("/api/campo/hh-apontado", json=corpo)
    assert r.status_code == 200, r.text
    assert r.json()["salvo"] and r.json()["hh_apontado"] == 19 and len(r.json()["itens"]) == 3  # zero não grava
    assert client.get("/api/campo/hh-apontado/equipes", params={"data": DIA}).json()["equipes"][0]["apontado"]

    # quem faltou não recebe horas; passar da jornada + 2 h não passa; pessoa de fora da equipe também não
    ruim = {**corpo, "itens": [{"colaborador_id": serv, "linha_id": l1, "horas": 2}]}
    assert "não está presente" in client.put("/api/campo/hh-apontado", json=ruim).json()["detail"]
    ruim = {**corpo, "itens": [{"colaborador_id": ped, "linha_id": l1, "horas": 8}, {"colaborador_id": ped, "linha_id": l2, "horas": 4}]}
    assert "passa de 11 h" in client.put("/api/campo/hh-apontado", json=ruim).json()["detail"]
    assert client.put("/api/campo/hh-apontado", json={**corpo, "data": "2099-01-01"}).status_code == 422

    # índice real: realizado de 4 na linha 1 → 12 h ÷ 4 = 3 h/un
    client.post(f"/api/programacoes/{c['pid']}/reabrir")
    client.put(f"/api/programacoes/{c['pid']}/linhas/{l1}/valores", json={"campo": "realizado", "valores": [{"data": DIA, "valor": 4}]})
    client.post(f"/api/programacoes/{c['pid']}/emitir")
    ind = client.get("/api/campo/hh-apontado/indice", params={"programacao_id": c["pid"]}).json()
    a1 = next(x for x in ind["atividades"] if x["id"] == l1)
    assert a1["hh_apontado"] == 12 and a1["realizado"] == 4 and a1["hh_un_real"] == 3 and a1["memoria"]["chave"] == "indice_real"
    a2 = next(x for x in ind["atividades"] if x["id"] == l2)
    assert a2["hh_apontado"] == 7 and a2["hh_un_real"] is None


def test_dia_sem_programacao_e_equipe_de_outra_obra(client):
    c = _cenario(client)
    d = client.get("/api/campo/hh-apontado", params={"equipe_id": c["eid"], "data": "2026-10-01"}).json()
    assert d["linhas"] == [] and "programação emitida" in d["aviso"]
    r = client.put("/api/campo/hh-apontado", json={"equipe_id": c["eid"], "data": "2026-10-01", "itens": []})
    assert r.status_code == 422
    assert client.get("/api/campo/hh-apontado", params={"equipe_id": 999999, "data": DIA}).status_code == 404
