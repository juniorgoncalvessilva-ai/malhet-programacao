"""Spec 166: criar a equipe na própria tela do efetivo, já com engenheiro, supervisor, setor e disciplina.
Dados fictícios."""
from tests.test_efetivo import efetivo


def _pessoas(client):
    client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))})
    return {c["nome"]: c["id"] for c in client.get("/api/efetivo/colaboradores").json()}


def test_cria_equipe_com_lideranca_setor_e_disciplina(client):
    cs = _pessoas(client)
    sid = client.post("/api/efetivo/setores", json={"nome": "Civil"}).json()["id"]
    did = client.post(f"/api/efetivo/setores/{sid}/disciplinas", json={"nome": "Formas"}).json()["id"]
    r = client.post("/api/efetivo/equipes", json={
        "nome": "EQUIPE.1_FORMA", "encarregado_id": cs["ENCARREGADO TESTE UM"],
        "colaboradores": [cs["SERVENTE TESTE TRES"]], "turno": "Diurno",
        "responsavel_id": cs["PREVISTO TESTE"], "supervisor_id": cs["PEDREIRO TESTE DOIS"], "subsetor_id": did})
    assert r.status_code == 201, r.text
    eq = next(e for e in client.get("/api/equipes").json() if e["id"] == r.json()["id"])
    # a disciplina traz o setor dela; o engenheiro vira o Responsável da programação
    assert (eq["setor_id"], eq["subsetor_id"]) == (sid, did)
    assert eq["responsavel_id"] == cs["PREVISTO TESTE"] and eq["responsavel"] == "PREVISTO TESTE"
    assert eq["supervisor_id"] == cs["PEDREIRO TESTE DOIS"]
    membros = {c["nome"]: c for c in client.get("/api/efetivo/colaboradores").json()}
    assert membros["SERVENTE TESTE TRES"]["equipe_id"] == eq["id"]


def test_disciplina_de_outro_setor_e_setor_inexistente_recusam(client):
    cs = _pessoas(client)
    civil = client.post("/api/efetivo/setores", json={"nome": "Civil"}).json()["id"]
    eletr = client.post("/api/efetivo/setores", json={"nome": "Elétrica"}).json()["id"]
    did = client.post(f"/api/efetivo/setores/{civil}/disciplinas", json={"nome": "Formas"}).json()["id"]
    base = {"nome": "EQ X", "encarregado_id": cs["ENCARREGADO TESTE UM"], "colaboradores": []}
    assert client.post("/api/efetivo/equipes", json={**base, "setor_id": eletr, "subsetor_id": did}).status_code == 422
    assert client.post("/api/efetivo/equipes", json={**base, "setor_id": 99999}).status_code == 404
    assert client.post("/api/efetivo/equipes", json={**base, "responsavel_id": 99999}).status_code == 404
    # só o setor, sem disciplina
    r = client.post("/api/efetivo/equipes", json={**base, "setor_id": eletr})
    assert r.status_code == 201, r.text
    eq = next(e for e in client.get("/api/equipes").json() if e["id"] == r.json()["id"])
    assert (eq["setor_id"], eq["subsetor_id"]) == (eletr, None)
