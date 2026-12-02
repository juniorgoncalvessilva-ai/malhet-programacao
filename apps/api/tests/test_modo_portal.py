"""Spec 163: quem usa o app com a conta do Malhet abre o modo apontador/encarregado sem matrícula e senha — pelo crachá da
conta na obra (Acessos e usuários). A sessão é da pessoa do crachá; bloqueio em Links e acessos vale; Planejamento e
administração abrem o modo apontador mesmo sem a função."""
from fastapi.testclient import TestClient

from app.main import app
from tests.test_efetivo import efetivo


def _ligar_cracha(obra_id: int, cracha: str | None, papel: str = "admin") -> None:
    from sqlalchemy import select

    from app.core.db import SessionLocal
    from app.modules.obras.infra.models import AcessoObraModel

    with SessionLocal() as s:
        a = s.scalar(select(AcessoObraModel).where(AcessoObraModel.obra_id == obra_id, AcessoObraModel.usuario_id == "dev"))
        if a is None:
            a = AcessoObraModel(obra_id=obra_id, usuario_id="dev", email="dev@local", papel=papel, concedido_por="teste")
            s.add(a)
        a.cracha, a.papel = cracha, papel
        s.commit()


def test_modo_pela_conta(client):
    obra = int(client.headers["X-Obra-Id"])
    client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))})
    cs = {c["nome"]: c for c in client.get("/api/efetivo/colaboradores").json()}
    client.post("/api/efetivo/equipes", json={"nome": "EQUIPE.1_FORMA", "encarregado_id": cs["ENCARREGADO TESTE UM"]["id"],
                                              "colaboradores": [cs["PEDREIRO TESTE DOIS"]["id"]]})

    # conta sem crachá: não abre, e diz como resolver
    m = client.get("/api/lideres/modos").json()
    assert m["pessoa"] is None and not m["modos"]["apontador"]["pode"] and "Acessos e usuários" in m["modos"]["apontador"]["motivo"]
    assert client.post("/api/lideres/modo", json={"perfil": "apontador"}).status_code == 422

    # crachá que não está no efetivo
    _ligar_cracha(obra, "999999")
    assert "não foi encontrado" in client.get("/api/lideres/modos").json()["modos"]["lider"]["motivo"]

    # o encarregado (com zero à esquerda, como vem do Simova): abre os dois modos (é gestão: admin)
    _ligar_cracha(obra, "0115011")
    m = client.get("/api/lideres/modos").json()
    assert m["pessoa"]["nome"] == "ENCARREGADO TESTE UM" and m["modos"]["apontador"]["pode"] and m["modos"]["lider"]["pode"]
    r = client.post("/api/lideres/modo", json={"perfil": "apontador"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["perfil"] == "apontador" and not d["trocar_senha"] and d["rota"]["endereco"].startswith("/encarregado/malhet/")

    w = TestClient(app)  # o celular, só com o token do portal
    h = {"X-Portal-Token": d["token"]}
    eq = w.get("/api/portal/apontador/equipes", headers=h)
    assert eq.status_code == 200 and eq.json()["nome"] == "ENCARREGADO TESTE UM"
    hl = {"X-Portal-Token": client.post("/api/lideres/modo", json={"perfil": "lider"}).json()["token"]}
    assert [e["nome"] for e in w.get("/api/portal/equipes", headers=hl).json()["equipes"]] == ["EQUIPE.1_FORMA"]
    assert w.get("/api/portal/apontador/equipes", headers=hl).status_code == 422  # token do encarregado não abre o apontador

    # a senha do portal continua a inicial (o login pela matrícula segue valendo)
    assert w.post("/api/portal/entrar", json={"matricula": "115011", "senha": "123456"}).status_code == 200
    acs = client.get("/api/lideres/acessos").json()
    linha = next(x for x in (acs["itens"] if isinstance(acs, dict) else acs) if x["nome"] == "ENCARREGADO TESTE UM")
    assert linha["ultima_rota"] in ("encarregado", "apontador")

    # bloqueado em Links e acessos: nem a conta abre, e a sessão aberta cai
    from app.core.db import SessionLocal
    from app.modules.lideres.infra.models import LiderAcessoModel

    with SessionLocal() as s:
        a = s.query(LiderAcessoModel).filter_by(colaborador_id=cs["ENCARREGADO TESTE UM"]["id"]).one()
        a.ativo, a.versao = False, a.versao + 1
        s.commit()
    assert "bloqueado" in client.get("/api/lideres/modos").json()["modos"]["apontador"]["motivo"]
    assert w.get("/api/portal/apontador/equipes", headers=h).status_code == 422


def test_sem_gestao_so_o_que_a_pessoa_e(client):
    """Encarregado (papel) não vira apontador pela conta; o pedreiro sem equipe não vira encarregado."""
    from app.core.db import SessionLocal
    from app.modules.lideres.application import modo

    obra = int(client.headers["X-Obra-Id"])
    client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))})
    cs = {c["nome"]: c for c in client.get("/api/efetivo/colaboradores").json()}
    client.post("/api/efetivo/equipes", json={"nome": "EQUIPE.1_FORMA", "encarregado_id": cs["ENCARREGADO TESTE UM"]["id"],
                                              "colaboradores": []})
    _ligar_cracha(obra, "115011", "encarregado")
    with SessionLocal() as s:
        m = modo.modos(s, obra, "dev", "encarregado")["modos"]
        assert m["lider"]["pode"] and not m["apontador"]["pode"] and "não está como apontador" in m["apontador"]["motivo"]
    _ligar_cracha(obra, cs["PEDREIRO TESTE DOIS"]["cracha"] or cs["PEDREIRO TESTE DOIS"]["matricula"], "encarregado")
    with SessionLocal() as s:
        assert not modo.modos(s, obra, "dev", "encarregado")["modos"]["lider"]["pode"]
