"""Spec 161: "Tirar da equipe" acha a pessoa como a coluna Equipe mostra (crachá ou matrícula, normalizados) e diz quem saiu,
quem já estava sem equipe e quem continua (encarregado). O aviso de desmobilizados em equipe usa a mesma regra."""
from tests.test_efetivo import efetivo


def test_tirar_desmobilizado_pelo_numero_normalizado(client):
    client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))})
    cs = {c["nome"]: c for c in client.get("/api/efetivo/colaboradores").json()}
    dem = cs["DEMITIDO TESTE"]  # matrícula 115012, desmobilizado
    # na equipe com o número escrito de outro jeito ("0115012"): a coluna Equipe já mostrava, o "tirar" não achava
    r = client.post("/api/equipes", json={"nome": "EQUIPE ZERO", "membros": [{"cracha": "0115012", "nome": "DEMITIDO TESTE"},
                                                                        {"cracha": "115013", "nome": "PEDREIRO TESTE DOIS"}]})
    assert r.status_code == 201, r.text
    assert next(c for c in client.get("/api/efetivo/colaboradores").json() if c["nome"] == "DEMITIDO TESTE")["equipe"] == "EQUIPE ZERO"
    res = client.get("/api/efetivo/resumo").json()
    assert "DEMITIDO TESTE" in res["desmobilizados_em_equipe"] and res["desmobilizados_em_equipe_total"] == 1

    servente = cs["SERVENTE TESTE TRES"]  # sem equipe
    r = client.put("/api/efetivo/equipe", json={"colaboradores": [dem["id"], servente["id"]], "equipe_id": None})
    assert r.status_code == 200, r.text
    assert r.json()["tirados"] == ["DEMITIDO TESTE"] and r.json()["ja_sem_equipe"] == ["SERVENTE TESTE TRES"]
    assert r.json()["ainda_em_equipe"] == [] and r.json()["movidos"] == 1
    assert next(c for c in client.get("/api/efetivo/colaboradores").json() if c["nome"] == "DEMITIDO TESTE")["equipe"] is None
    assert client.get("/api/efetivo/resumo").json()["desmobilizados_em_equipe"] == []
    eq = next(e for e in client.get("/api/equipes").json() if e["nome"] == "EQUIPE ZERO")
    assert [m["nome"] for m in eq["membros"]] == ["PEDREIRO TESTE DOIS"]  # só ele saiu


def test_encarregado_desmobilizado_aparece_no_aviso(client):
    client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))})
    client.post("/api/equipes", json={"nome": "EQUIPE DO DEMITIDO", "encarregado_cracha": "115012", "encarregado_nome": "DEMITIDO TESTE"})
    res = client.get("/api/efetivo/resumo").json()
    assert any(x.startswith("DEMITIDO TESTE") and "EQUIPE DO DEMITIDO" in x for x in res["desmobilizados_encarregando"]), res
