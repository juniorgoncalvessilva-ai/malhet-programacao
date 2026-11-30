"""Emociograma (spec 158): todo o efetivo entra com matrícula + 123456 (cria a senha), aceita o termo LGPD da obra,
cadastra o rosto e registra como está hoje assinando pelo rosto — um por dia. O SSMA recebe o "Ruim" na hora e os resumos;
a lista com assinatura é do SSMA; o indicador, de todos, só com números (grupos pequenos não se abrem)."""
import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.modules.emociograma.domain.emociograma import agrupar, marco_atingido
from app.modules.lideres.application.portal import TENTATIVAS
from tests.test_efetivo import efetivo

FACE = [0.01 * (i % 7) for i in range(128)]


@pytest.fixture(autouse=True)
def _zerar():
    TENTATIVAS.zerar()


def _entrar(w: TestClient, mat: str) -> dict:
    r = w.post("/api/portal/entrar", json={"matricula": mat, "senha": "123456", "perfil": "colaborador"})
    assert r.status_code == 200, r.text
    assert r.json()["perfil"] == "colaborador" and r.json()["trocar_senha"]
    t = w.post("/api/portal/senha", headers={"X-Portal-Token": r.json()["token"]}, json={"nova": "emoc2026", "repetida": "emoc2026"})
    assert t.status_code == 200, t.text
    return {"X-Portal-Token": t.json()["token"]}


def _validar(w, h, biometria=True, i=1):
    eu = w.get("/api/portal/emociograma/eu", headers=h).json()
    assert eu["falta"] == ["termo"] and eu["registro"] is None
    esc = {f["chave"]: biometria if f["chave"] == "biometria" else False for f in eu["termo"]["finalidades"]}
    r = w.post("/api/portal/emociograma/lgpd", headers=h, json={
        "id_local": f"emo-lgpd-{i:04d}", "colaborador_id": 999999, "versao": eu["termo"]["versao"], "escolhas": esc,
        "assinatura": {"meio": "desenho", "hora": "2026-11-30T07:00:00-03:00", "desenho": "data:image/png;base64,AAAA"},
        "hora": "2026-11-30T07:00:00-03:00"})
    assert r.status_code == 201, r.text
    assert r.json()["colaborador_id"] == eu["pessoa"]["id"]  # sempre ele mesmo, nunca o id que veio do aparelho
    if biometria:
        assert w.get("/api/portal/emociograma/eu", headers=h).json()["falta"] == ["rosto"]
        assert w.post("/api/portal/emociograma/rosto", headers=h, json={"face": FACE, "consentimento": False}).status_code == 422
        r = w.post("/api/portal/emociograma/rosto", headers=h, json={"face": FACE, "consentimento": True})
        assert r.status_code == 200, r.text
        # já entrou pela matrícula: o rosto que não é mais reconhecido é cadastrado de novo, por cima do antigo
        novo = [x + 0.001 for x in FACE]
        r = w.post("/api/portal/emociograma/rosto", headers=h, json={"face": novo, "consentimento": True})
        assert r.status_code == 200 and r.json()["pessoa"]["face"][0] == pytest.approx(novo[0]), r.text
    eu = w.get("/api/portal/emociograma/eu", headers=h).json()
    assert eu["falta"] == [] and eu["assinatura"] == ("facial" if biometria else "desenho")
    return eu


def _registrar(w, h, estado, meio="facial", i=1):
    ass = {"meio": meio, "hora": "2026-11-30T07:10:00-03:00", "distancia": 0.31 if meio == "facial" else None,
           "desenho": "data:image/png;base64,AAAA" if meio == "desenho" else None}
    return w.post("/api/portal/emociograma/registrar", headers=h,
                  data={"dados": json.dumps({"id_local": f"emo-reg-{i:04d}", "estado": estado, "assinatura": ass})})


def test_emociograma_de_ponta_a_ponta(client):
    client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))})
    assert client.get("/api/lideres").json()["lideres"] is not None
    w = TestClient(app)
    # demitido não entra; o pedreiro (não é líder) entra: o emociograma é de todo o efetivo ativo
    assert "efetivo ativo" in w.post("/api/portal/entrar", json={"matricula": "115012", "senha": "123456", "perfil": "colaborador"}).json()["detail"]
    h = _entrar(w, "115013")
    # a sessão do emociograma não abre as telas do encarregado
    assert w.get("/api/portal/equipes", headers=h).status_code == 422
    assert _registrar(w, h, "bom").status_code == 422  # sem termo e rosto, não registra
    _validar(w, h)
    assert _registrar(w, h, "bom", meio="desenho").status_code == 422  # quem autorizou o rosto assina pelo rosto
    r = _registrar(w, h, "ruim")
    assert r.status_code == 201, r.text
    assert r.json()["estado"] == "ruim" and not r.json()["repetido"]
    assert _registrar(w, h, "bom", i=2).json()["repetido"]  # um por dia: o primeiro vale
    assert w.get("/api/portal/emociograma/eu", headers=h).json()["registro"]["estado"] == "ruim"

    # quem recusou a biometria assina na tela, sem prejuízo
    h2 = _entrar(TestClient(app), "115014")
    _validar(w, h2, biometria=False, i=2)
    assert _registrar(w, h2, "regular", meio="desenho", i=3).status_code == 201

    lista = client.get("/api/emociograma/lista").json()
    assert lista["respostas"] == 2 and lista["contagem"] == {"bom": 0, "regular": 1, "ruim": 1}
    it = {x["nome"]: x for x in lista["itens"]}
    pedreiro = next(x for x in it.values() if x["estado"] == "ruim")
    assert pedreiro["meio"] == "facial" and pedreiro["evidencia"]["hash"]
    assert len(lista["faltam"]) == lista["efetivo"] - 2 and "emo:dia" in lista["memorias"]
    # a evidência entra no relatório de assinaturas sem o estado (o relatório é visto por mais gente)
    ev = client.get("/api/lgpd/evidencias", params={"origem": "emociograma"}).json()
    assert len(ev) == 2 and all("Ruim" not in (e["documento"] or "") and "Emociograma" in e["documento"] for e in ev)
    x = client.get("/api/emociograma/lista.xlsx")
    assert x.status_code == 200 and x.content[:2] == b"PK"

    ind = client.get("/api/emociograma/indicador").json()
    assert ind["hoje"]["respostas"] == 2 and ind["hoje"]["ruim"] == 1
    # grupo com menos de 3 respostas não se abre (ninguém é identificado pela conta)
    assert all(g["grupo"].startswith("Outros") for g in ind["por_equipe"])

    from app.core.db import SessionLocal
    from app.modules.notificacoes.infra.models import NotificacaoModel

    with SessionLocal() as s:
        titulos = [n.titulo for n in s.query(NotificacaoModel).filter(NotificacaoModel.tipo == "emociograma")]
    assert any("está Ruim hoje" in t for t in titulos) and any("do efetivo respondeu" in t for t in titulos)


def test_so_o_ssma_ve_os_nomes(client, monkeypatch):
    """O estado de cada pessoa pelo nome é do SSMA (e da administração); o planejamento vê o indicador (números)."""
    import asyncio

    from app.core.config import get_settings
    from app.modules.obras.application.acessos import garantir_superadmin
    from app.modules.obras.infra.contas_authkit import ContasAuthKit
    from tests.test_auth import _login

    obra = client.headers["X-Obra-Id"]
    monkeypatch.setattr(get_settings(), "auth_disabled", False)
    asyncio.run(garantir_superadmin(ContasAuthKit(app.state.auth), "super@emo.com", "SuperSenha123"))
    sa = {**_login(client, "super@emo.com", "SuperSenha123"), "X-Obra-Id": obra}
    for email, papel in (("plan@emo.com", "planejador"), ("ssma@emo.com", "seguranca")):
        r = client.post(f"/api/obras/{obra}/acessos", headers=sa, json={"email": email, "papel": papel, "senha_inicial": "SenhaForte123"})
        assert r.status_code == 201, r.text
    plan = {**_login(client, "plan@emo.com", "SenhaForte123"), "X-Obra-Id": obra}
    seg = {**_login(client, "ssma@emo.com", "SenhaForte123"), "X-Obra-Id": obra}
    assert client.get("/api/emociograma/lista", headers=plan).status_code == 403
    assert client.get("/api/emociograma/lista.xlsx", headers=plan).status_code == 403
    assert client.get("/api/emociograma/indicador", headers=plan).status_code == 200
    assert client.get("/api/emociograma/lista", headers=seg).status_code == 200
    assert client.get("/api/emociograma/lista", headers=sa).status_code == 200


def test_regras_do_dominio():
    assert marco_atingido(0, 1, 4) == 25 and marco_atingido(1, 2, 4) == 50 and marco_atingido(2, 2, 4) is None
    assert marco_atingido(9, 10, 10) == 100 and marco_atingido(0, 1, 0) is None
    g = agrupar([("A", "bom"), ("A", "ruim"), ("A", "bom"), ("B", "ruim")])
    assert g[0] == {"grupo": "A", "bom": 2, "regular": 0, "ruim": 1, "total": 3} and g[1]["grupo"].startswith("Outros")
