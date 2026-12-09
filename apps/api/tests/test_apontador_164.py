"""Spec 164: apontador — presença manual não passa por cima da leitura do crachá, quem mais falta no período, equipes com
setor/disciplina/engenheiro e a troca dos líderes (engenheiro/responsável, supervisor, encarregado) pelo apontador."""
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.modules.lideres.application.portal import TENTATIVAS
from app.modules.presenca.domain.ausencias import Pessoa, ranking
from app.shared.errors import DomainError
from app.shared.tempo import hoje_local
from tests.test_efetivo import efetivo


@pytest.fixture(autouse=True)
def _zerar():
    TENTATIVAS.zerar()


def _entrar(w: TestClient, mat: str) -> dict:
    r = w.post("/api/portal/entrar", json={"matricula": mat, "senha": "123456", "perfil": "apontador"})
    assert r.status_code == 200, r.text
    t = w.post("/api/portal/senha", headers={"X-Portal-Token": r.json()["token"]}, json={"nova": "aponta26", "repetida": "aponta26"}).json()
    return {"X-Portal-Token": t["token"]}


def _montar(client) -> tuple[dict, dict, int]:
    client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))})
    client.post("/api/efetivo/colaboradores", json={"nome": "APONTADOR TESTE", "matricula": "115900", "funcao": "APONTADOR", "situacao": "MOBILIZADO"})
    cs = {c["nome"]: c for c in client.get("/api/efetivo/colaboradores").json()}
    st = client.post("/api/efetivo/setores", json={"nome": "CIVIL"})
    eid = client.post("/api/efetivo/equipes", json={"nome": "EQUIPE.1_FORMA", "encarregado_id": cs["ENCARREGADO TESTE UM"]["id"],
                                                    "colaboradores": [cs["PEDREIRO TESTE DOIS"]["id"]]}).json()
    eq = next(e for e in client.get("/api/equipes").json() if e["nome"] == "EQUIPE.1_FORMA")
    if st.status_code in (200, 201):
        client.put("/api/equipes/alocacao/setor", json={"equipes": [eq["id"]], "setor_id": st.json()["id"]})
    assert eid is not None
    return cs, _entrar(TestClient(app), "115900"), eq["id"]


def test_manual_nao_passa_por_cima_do_cracha(client):
    from app.core.db import SessionLocal
    from app.modules.presenca.infra.models import LeituraPresencaModel

    cs, h, eq = _montar(client)
    w = TestClient(app)
    pedreiro = cs["PEDREIRO TESTE DOIS"]["id"]
    dia = hoje_local()
    with SessionLocal() as s:  # leitura do crachá NFC (por qualquer celular)
        s.add(LeituraPresencaModel(obra_id=int(client.headers["X-Obra-Id"]), id_local="nfc-1", colaborador_id=pedreiro, data=dia,
                                   hora=datetime.now(timezone.utc), meio="nfc", equipe_id=eq, registrado_por="enc 115011"))
        s.commit()
    r = w.post("/api/portal/apontador/presenca", headers=h, json={"colaborador_id": pedreiro, "presente": True}).json()
    assert r["ja_registrada"] and r["presenca"]["meio"] == "nfc"
    with SessionLocal() as s:
        assert s.query(LeituraPresencaModel).filter_by(colaborador_id=pedreiro).count() == 1  # não criou a manual
    # e a lida não sai pelo apontador
    assert w.post("/api/portal/apontador/presenca", headers=h, json={"colaborador_id": pedreiro, "presente": False}).status_code == 422


def test_equipes_com_setor_e_troca_de_lideres(client):
    cs, h, eq = _montar(client)
    w = TestClient(app)
    e = next(x for x in w.get("/api/portal/apontador/equipes", headers=h).json()["equipes"] if x["id"] == eq)
    assert {"setor", "disciplina", "responsavel", "supervisor", "encarregado_cracha"} <= set(e) and e["setor"] == "CIVIL"

    url = f"/api/portal/apontador/equipes/{eq}/lideranca"
    assert w.post(url, headers=h, json={"papel": "responsavel", "cracha": "115011"}).json()["agora"] == "ENCARREGADO TESTE UM"
    assert w.post(url, headers=h, json={"papel": "supervisor", "cracha": "115900"}).json()["agora"] == "APONTADOR TESTE"
    e = next(x for x in w.get("/api/portal/apontador/equipes", headers=h).json()["equipes"] if x["id"] == eq)
    assert e["responsavel"] == "ENCARREGADO TESTE UM" and e["supervisor"] == "APONTADOR TESTE"
    assert w.post(url, headers=h, json={"papel": "supervisor", "cracha": None}).json()["agora"] is None
    # encarregado: o pedreiro assume, sai de membro; o anterior deixa a equipe
    assert w.post(url, headers=h, json={"papel": "encarregado", "cracha": None}).status_code == 422
    r = w.post(url, headers=h, json={"papel": "encarregado", "cracha": "115013"}).json()
    assert r["antes"] == "ENCARREGADO TESTE UM" and r["agora"] == "PEDREIRO TESTE DOIS"
    e = next(x for x in w.get("/api/portal/apontador/equipes", headers=h).json()["equipes"] if x["id"] == eq)
    assert [(p["nome"], p["papel"]) for p in e["pessoas"]] == [("PEDREIRO TESTE DOIS", "encarregado")]
    assert w.post(url, headers=h, json={"papel": "encarregado", "cracha": "115013"}).status_code == 422  # já é
    assert w.post(url, headers=h, json={"papel": "chefe", "cracha": "115013"}).status_code == 422
    assert w.post(url, headers=h, json={"papel": "encarregado", "cracha": "115012"}).status_code == 422  # demitido


def test_quem_mais_falta(client):
    from app.core.db import SessionLocal
    from app.modules.efetivo.infra.models import ColaboradorModel
    from app.modules.presenca.application import manual

    cs, h, eq = _montar(client)
    w = TestClient(app)
    obra = int(client.headers["X-Obra-Id"])
    hoje = hoje_local()
    enc, ped = cs["ENCARREGADO TESTE UM"]["id"], cs["PEDREIRO TESTE DOIS"]["id"]
    with SessionLocal() as s:
        for x in s.query(ColaboradorModel).filter_by(obra_id=obra):
            x.admissao = None
        for k in range(3):
            manual.marcar(s, obra, enc, hoje - timedelta(days=k), eq, "apontador teste")
        manual.marcar(s, obra, ped, hoje, eq, "apontador teste")
        s.commit()
    w.post("/api/portal/apontador/falta", headers=h, json={"data": (hoje - timedelta(days=1)).isoformat(), "colaborador_id": ped,
                                                            "motivo": "atestado"})
    d = w.get(f"/api/portal/apontador/ausencias?de={(hoje - timedelta(days=6)).isoformat()}&ate={hoje.isoformat()}", headers=h).json()
    assert len(d["dias_trabalhados"]) == 3
    pedr = next(x for x in d["linhas"] if x["nome"] == "PEDREIRO TESTE DOIS")
    assert (pedr["esperados"], pedr["presentes"], pedr["ausencias"], pedr["justificadas"], pedr["sem_registro"]) == (3, 1, 2, 1, 1)
    assert all(x["nome"] != "ENCARREGADO TESTE UM" for x in d["linhas"])  # veio todos os dias
    assert d["memoria"]["valor"].endswith("%") and pedr["memoria"]["valor"] == "2 de 3 dia(s)"
    # filtro por equipe e o mesmo indicador na conta do Malhet
    d2 = w.get(f"/api/portal/apontador/ausencias?equipe_id={eq}", headers=h).json()
    assert {x["equipe"] for x in d2["linhas"]} <= {"EQUIPE.1_FORMA"}
    assert client.get("/api/presenca/ausencias").status_code == 200


def test_ranking_puro():
    d0 = date(2026, 12, 1)
    dias = [d0 + timedelta(days=k) for k in range(5)]
    pessoas = [Pessoa(1, "ANA"), Pessoa(2, "BIA", admissao=dias[3]), Pessoa(3, "CAIO")]
    presentes = {(1, d) for d in dias} | {(2, dias[4])} | {(3, dias[0])}
    faltas = {(3, dias[1]): "nao_compareceu", (3, dias[2]): "ferias"}
    r = ranking(pessoas, presentes, faltas, dias[0], dias[-1])
    assert [x["nome"] for x in r["linhas"]] == ["CAIO", "BIA"]
    caio, bia = r["linhas"]
    assert (caio["ausencias"], caio["nao_justificadas"], caio["justificadas"], caio["sem_registro"]) == (4, 1, 1, 2)
    assert (bia["esperados"], bia["ausencias"]) == (2, 1)  # antes da admissão não conta
    assert r["esperados"] == 5 + 2 + 5 and r["presentes"] == 5 + 1 + 1 and r["sem_ausencia"] == 1
    with pytest.raises(DomainError):
        ranking(pessoas, presentes, faltas, dias[-1], dias[0])
