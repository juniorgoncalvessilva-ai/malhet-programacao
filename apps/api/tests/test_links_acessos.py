"""Spec 162: Links e acessos — os três links de matrícula num lugar e o controle de todos os acessos (não só líderes):
busca no efetivo, por qual link entrou por último, redefinir a senha e bloquear também quem usa o emociograma."""
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.modules.lideres.application.portal import TENTATIVAS
from tests.test_efetivo import efetivo


@pytest.fixture(autouse=True)
def _zerar():
    TENTATIVAS.zerar()


def _entrar(w, mat, senha="123456", perfil="colaborador"):
    return w.post("/api/portal/entrar", json={"matricula": mat, "senha": senha, "perfil": perfil})


def test_links_e_todos_os_acessos(client):
    client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))})
    client.post("/api/equipes", json={"nome": "EQUIPE.1_FORMA", "encarregado_cracha": "115011", "encarregado_nome": "ENCARREGADO TESTE UM"})
    g = client.get("/api/lideres").json()
    assert g["endereco_emociograma"].startswith("/emociograma/") and g["endereco_emociograma_empresa"].count("/") == 2

    w = TestClient(app)
    r = _entrar(w, "115013")  # pedreiro entra pelo emociograma
    assert r.status_code == 200, r.text
    w.post("/api/portal/senha", headers={"X-Portal-Token": r.json()["token"]}, json={"nova": "pedreiro26", "repetida": "pedreiro26"})

    lista = {x["nome"]: x for x in client.get("/api/lideres/acessos").json()}
    enc, ped = lista["ENCARREGADO TESTE UM"], lista["PEDREIRO TESTE DOIS"]
    assert enc["rotas"] == ["encarregado", "emociograma"] and enc["situacao"] == "nunca_entrou"
    assert ped["rotas"] == ["emociograma"] and ped["situacao"] == "ativo" and ped["ultima_rota"] == "emociograma"
    assert "SERVENTE TESTE TRES" not in lista  # nunca entrou e não é líder: só aparece na busca

    # busca no efetivo inteiro, por nome ou matrícula (com zero/ponto)
    busca = {x["nome"]: x for x in client.get("/api/lideres/acessos", params={"q": "0115.014"}).json()}
    assert list(busca) == ["SERVENTE TESTE TRES"] and busca["SERVENTE TESTE TRES"]["situacao"] == "nunca_entrou"
    dem = client.get("/api/lideres/acessos", params={"q": "demitido"}).json()
    assert dem and dem[0]["rotas"] == []  # desmobilizado não entra em link nenhum

    # redefinir: volta a 123456 e a senha dele não vale mais
    assert client.post(f"/api/lideres/{ped['colaborador_id']}/redefinir").status_code == 200
    assert _entrar(TestClient(app), "115013", "pedreiro26").status_code == 422
    assert _entrar(TestClient(app), "115013").json()["trocar_senha"] is True
    # bloquear vale para o emociograma também
    client.put(f"/api/lideres/{ped['colaborador_id']}", json={"ativo": False})
    assert "bloqueado" in _entrar(TestClient(app), "115013").json()["detail"]
    assert {x["nome"]: x for x in client.get("/api/lideres/acessos").json()}["PEDREIRO TESTE DOIS"]["situacao"] == "bloqueado"
