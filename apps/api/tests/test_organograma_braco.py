"""Spec 160: equipes e líderes marcados como "outro braço" saem da lateral do card do pai (marcação por obra)."""
from app.modules.efetivo.domain.organograma import chave_braco


def test_marcar_braco_por_equipe_e_lider(client):
    assert client.get("/api/efetivo/organograma").json()["bracos"] == {}
    r = client.put("/api/efetivo/organograma/braco", json={"chave": "equipe:12", "lado": "direita"})
    assert r.status_code == 200 and r.json()["bracos"] == {"equipe:12": "direita"}
    client.put("/api/efetivo/organograma/braco", json={"chave": "supervisor:NASSARA  RAFAELA", "lado": "esquerda"})
    assert client.get("/api/efetivo/organograma").json()["bracos"] == {"equipe:12": "direita", "supervisor:NASSARA RAFAELA": "esquerda"}
    assert client.put("/api/efetivo/organograma/braco", json={"chave": "equipe:12", "lado": "cima"}).status_code == 422
    assert client.put("/api/efetivo/organograma/braco", json={"chave": "funcao:PEDREIRO", "lado": "direita"}).status_code == 422
    # sem lado = volta à ligação normal
    assert client.put("/api/efetivo/organograma/braco", json={"chave": "equipe:12", "lado": None}).json()["bracos"] == {"supervisor:NASSARA RAFAELA": "esquerda"}
    # por obra
    outra = client.post("/api/admin/obras", json={"codigo": "312", "nome": "Obra 312"}).json()["id"]
    assert client.get("/api/efetivo/organograma", headers={"X-Obra-Id": str(outra)}).json()["bracos"] == {}


def test_chave_do_braco():
    assert chave_braco("equipe", "EQUIPE.31", 31) == "equipe:31"
    assert chave_braco("supervisor", " Nassara  Rafaela ") == "supervisor:NASSARA RAFAELA"
