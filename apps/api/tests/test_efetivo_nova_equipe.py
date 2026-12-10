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


def test_cracha_automatico_para_terceiros(client):
    """Spec 166: terceiro sem crachá recebe o crachá Vale (ou a matrícula) para entrar na equipe; número de outra pessoa
    não é usado."""
    cs = _pessoas(client)
    terc = cs["MOTORISTA TERCEIRO"]  # Locmaster, matrícula 14, VALE 995758794
    cand = cs["CANDIDATO TESTE"]  # sem matrícula; o Vale da planilha de teste é o mesmo de outras pessoas
    r = client.post("/api/efetivo/colaboradores/crachas/automatico",
                    json={"colaboradores": [terc, cand, cs["PEDREIRO TESTE DOIS"]]}).json()
    assert [(x["nome"], x["origem"]) for x in r["definidos"]] == [("MOTORISTA TERCEIRO", "crachá Vale")]
    assert r["definidos"][0]["cracha"] == "995758794" and r["sem_cracha_ids"] == [cand]
    eq = client.post("/api/equipes", json={"nome": "EQ T"}).json()["id"]
    assert client.put("/api/efetivo/equipe", json={"colaboradores": [terc], "equipe_id": eq}).status_code == 200


def test_cracha_automatico_nao_usa_numero_de_outra_pessoa(client):
    cs = _pessoas(client)
    from app.core.db import SessionLocal
    from app.modules.efetivo.infra.models import ColaboradorModel

    with SessionLocal() as s:  # sem Vale e com a matrícula igual à de alguém do efetivo próprio
        m = s.get(ColaboradorModel, cs["MOTORISTA TERCEIRO"])
        m.cracha_vale, m.matricula = None, "115013"
        s.commit()
    r = client.post("/api/efetivo/colaboradores/crachas/automatico", json={"colaboradores": [cs["MOTORISTA TERCEIRO"]]}).json()
    assert r["definidos"] == [] and r["conflitos"][0]["de"] == "PEDREIRO TESTE DOIS"
    assert r["sem_cracha_ids"] == [cs["MOTORISTA TERCEIRO"]]


def test_cracha_provisorio_ate_o_da_contratante(client):
    """Spec 166: sem número nenhum (subcontratada sem matrícula), PROV… provisório — entra na equipe, não vai ao Simova e é
    trocado (na equipe também) quando o crachá da Vale chega."""
    from io import BytesIO

    from openpyxl import load_workbook

    cs = _pessoas(client)
    from app.core.db import SessionLocal
    from app.modules.efetivo.infra.models import ColaboradorModel

    cand = cs["CANDIDATO TESTE"]
    with SessionLocal() as s:  # sem matrícula e sem crachá Vale
        m = s.get(ColaboradorModel, cand)
        m.cracha_vale = None
        s.commit()
    r = client.post("/api/efetivo/colaboradores/crachas/automatico", json={"colaboradores": [cand], "provisorio": True}).json()
    assert r["provisorios"] == [{"id": cand, "nome": "CANDIDATO TESTE", "cracha": "PROV00001"}] and r["sem_cracha_ids"] == []
    pessoas = {c["id"]: c for c in client.get("/api/efetivo/colaboradores").json()}
    assert pessoas[cand]["cracha_provisorio"] is True
    assert client.get("/api/efetivo/resumo").json()["crachas_provisorios"] == 1

    enc = cs["ENCARREGADO TESTE UM"]
    eq = client.post("/api/efetivo/equipes", json={"nome": "EQ PROV", "encarregado_id": enc, "colaboradores": [cand]})
    assert eq.status_code == 201, eq.text
    ws = load_workbook(BytesIO(client.get("/api/equipes/simova.xlsx").content)).active
    linha = next(row for row in ws.iter_rows(min_row=2, values_only=True) if row[2] == "EQ PROV")
    assert "PROV" not in (linha[4] or "")  # o provisório não vai ao Simova

    # o crachá da Vale chega: a equipe passa ao número novo e o histórico registra
    assert client.put(f"/api/efetivo/colaboradores/{cand}/cracha", json={"cracha": "PROV00009"}).status_code == 422
    assert client.put(f"/api/efetivo/colaboradores/{cand}/cracha", json={"cracha": "777001"}).status_code == 200
    equipe = next(e for e in client.get("/api/equipes").json() if e["nome"] == "EQ PROV")
    assert [m["cracha"] for m in equipe["membros"]] == ["777001"]
    assert next(c for c in client.get("/api/efetivo/colaboradores").json() if c["id"] == cand)["equipe"] == "EQ PROV"


def test_importacao_troca_o_provisorio_pelo_cracha_vale(client):
    from tests.test_efetivo import efetivo

    cs = _pessoas(client)
    terc = cs["MOTORISTA TERCEIRO"]  # Locmaster, VALE 995758794 na planilha
    from app.core.db import SessionLocal
    from app.modules.efetivo.infra.models import ColaboradorModel

    with SessionLocal() as s:  # o Vale ainda não tinha vindo: ganhou o provisório
        m = s.get(ColaboradorModel, terc)
        m.cracha_vale, m.cracha = None, "PROV00003"
        s.commit()
    eq = client.post("/api/equipes", json={"nome": "EQ IMP"}).json()["id"]
    assert client.put("/api/efetivo/equipe", json={"colaboradores": [terc], "equipe_id": eq}).status_code == 200
    r = client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))}).json()
    assert r["crachas_efetivados"] == 1
    p = next(c for c in client.get("/api/efetivo/colaboradores").json() if c["id"] == terc)
    assert (p["cracha"], p["cracha_provisorio"], p["equipe"]) == ("995758794", False, "EQ IMP")
