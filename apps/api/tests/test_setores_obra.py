"""Spec 167: setores vendáveis — cada tela é de um setor ou da base, dependências, telas desligadas e portais."""
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.modules.lideres.application.portal import TENTATIVAS
from app.modules.obras.domain import modulos as mods
from app.modules.obras.domain import setores as sets
from app.modules.perfil.domain.menu_web import TELAS_WEB
from app.shared.errors import DomainError
from tests.test_efetivo import efetivo

MOBILE_TS = Path(__file__).resolve().parents[2] / "web" / "src" / "components" / "Mobile" / "menu.ts"


def _dono(url: str) -> list[str]:
    donos = [s.chave for s in sets.SETORES.values() if url in (*s.web, *s.celular)]
    return donos + (["base"] if url in (*sets.BASE_WEB, *sets.BASE_CELULAR) else [])


def test_toda_tela_web_tem_um_dono():
    for url in TELAS_WEB:
        assert len(_dono(url)) == 1, f"{url}: {_dono(url) or 'sem setor nem base'}"
    for s in sets.SETORES.values():
        assert set(s.web) <= set(TELAS_WEB), s.chave


@pytest.mark.skipif(not MOBILE_TS.exists(), reason="sem o front ao lado (imagem só da API)")
def test_toda_tela_do_celular_tem_um_dono():
    mobile = set(re.findall(r"url: '(/m[^']*)'", MOBILE_TS.read_text(encoding="utf-8")))
    for url in mobile:
        assert len(_dono(url)) == 1, f"{url}: {_dono(url) or 'sem setor nem base'}"
    for s in sets.SETORES.values():
        assert set(s.celular) <= mobile, s.chave


def test_todo_modulo_mora_num_setor():
    for m in mods.MODULOS.values():
        assert m.setor in sets.SETORES, m.chave
        setor = sets.SETORES[m.setor]
        assert set(m.web) <= set(setor.web) and set(m.celular) <= set(setor.celular), m.chave
    assert sets.SETORES["ssma"].modulos == ("auditorias", "ssma")


def test_dependencias():
    assert sets.validar_setores(["campo", "planejamento", "campo"]) == ["planejamento", "campo"]
    assert sets.validar_setores(list(sets.SETORES)) is None  # todos = None (sem restrição)
    assert sets.validar_setores(["engenharia"]) == ["engenharia"]
    assert sets.validar_setores([]) == []
    with pytest.raises(DomainError, match="Campo e produção precisa de Planejamento"):
        sets.validar_setores(["campo"])
    with pytest.raises(DomainError, match="Medição precisa de Planejamento"):
        sets.validar_setores(["medicao", "ssma"])
    with pytest.raises(DomainError, match="desconhecido"):
        sets.validar_setores(["financeiro"])


def test_telas_desligadas():
    assert sets.telas_desligadas(None, None) == []
    fora = set(sets.telas_desligadas(list(sets.PACOTES["essencial"]), None))
    assert {"/app/documentos", "/m/documentos", "/app/ssma", "/app/efetivo/organograma", "/app/aderencia"} <= fora
    assert not {"/app/vigente", "/m/vigente", "/m/lancar", "/app/presenca"} & fora
    # módulo desligado dentro de setor contratado também some; os dois não se repetem
    fora = sets.telas_desligadas(["planejamento", "campo"], ["presenca", "documentos"])
    assert "/app/presenca" in fora and "/m/presenca" in fora and len(fora) == len(set(fora))
    # a base nunca desliga, nem com nada contratado
    tudo_fora = set(sets.telas_desligadas([], list(mods.MODULOS)))
    assert not tudo_fora & {*sets.BASE_WEB, *sets.BASE_CELULAR}
    assert "/app/lgpd" not in tudo_fora and "/m/lgpd" not in tudo_fora


def test_super_admin_contrata_setores(client):
    obra = client.get("/api/obras/minhas").json()[0]
    assert obra["setores"] == list(sets.SETORES) and obra["telas_desligadas"] == []
    cat = client.get("/api/admin/setores").json()
    assert [x["chave"] for x in cat["setores"]] == list(sets.SETORES) and cat["pacotes"]["essencial"] == ["planejamento", "campo"]
    assert next(x for x in cat["setores"] if x["chave"] == "campo")["depende_de"] == ["planejamento"]
    corpo = {k: obra[k] for k in ("codigo", "nome", "contrato", "cliente", "ativa")}
    url = f"/api/admin/obras/{obra['id']}"
    r = client.put(url, json={**corpo, "setores": ["campo", "planejamento"]})
    assert r.status_code == 200 and r.json()["setores"] == ["planejamento", "campo"]
    o = next(x for x in client.get("/api/obras/minhas").json() if x["id"] == obra["id"])
    assert {"/app/documentos", "/app/ssma", "/m/auditorias"} <= set(o["telas_desligadas"]) and "/app/vigente" not in o["telas_desligadas"]
    assert client.put(url, json=corpo).json()["setores"] == ["planejamento", "campo"]  # sem a lista não muda
    r = client.put(url, json={**corpo, "setores": ["campo"]})
    assert r.status_code == 422 and "precisa de Planejamento" in r.text
    assert client.put(url, json={**corpo, "setores": list(sets.SETORES)}).json()["setores"] == list(sets.SETORES)
    assert next(x for x in client.get("/api/obras/minhas").json() if x["id"] == obra["id"])["telas_desligadas"] == []


def test_portal_so_com_o_setor(client):
    TENTATIVAS.zerar()
    client.post("/api/efetivo/importar", files={"arquivo": ("EFETIVO.xlsx", efetivo(1))})
    cs = {c["nome"]: c for c in client.get("/api/efetivo/colaboradores").json()}
    client.post("/api/efetivo/equipes", json={"nome": "EQUIPE.1_FORMA", "encarregado_id": cs["ENCARREGADO TESTE UM"]["id"],
                                              "colaboradores": [cs["PEDREIRO TESTE DOIS"]["id"]]})
    obra = client.get("/api/obras/minhas").json()[0]
    corpo = {k: obra[k] for k in ("codigo", "nome", "contrato", "cliente", "ativa")}
    url = f"/api/admin/obras/{obra['id']}"
    w = TestClient(app)
    entrar = lambda perfil: w.post("/api/portal/entrar", json={"matricula": "115011", "senha": "123456", "perfil": perfil})  # noqa: E731

    assert client.put(url, json={**corpo, "setores": ["engenharia", "pessoas"]}).status_code == 200
    r = entrar("lider")
    assert r.status_code == 422 and "não usa o endereço do encarregado" in r.json()["detail"]
    assert "Campo e produção" in r.json()["detail"]
    r = entrar("colaborador")
    assert r.status_code == 422 and "não usa o emociograma" in r.json()["detail"]

    assert client.put(url, json={**corpo, "setores": ["planejamento", "campo", "ssma"]}).status_code == 200
    assert entrar("lider").status_code == 200
    assert entrar("colaborador").status_code == 200
    client.put(url, json={**corpo, "setores": list(sets.SETORES)})
