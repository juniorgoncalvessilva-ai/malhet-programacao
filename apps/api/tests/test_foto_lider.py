"""Foto do líder no organograma gerencial (spec 157): só com a autorização registrada, sensível (não vai à nuvem),
uma por pessoa, troca e sai a qualquer momento; tudo por obra."""
import io

from PIL import Image


def _jpeg(cor=(200, 30, 30)) -> bytes:
    b = io.BytesIO()
    Image.new("RGB", (60, 60), cor).save(b, "JPEG")
    return b.getvalue()


def _pessoa(client, nome="LIDER TESTE FOTO"):
    r = client.post("/api/efetivo/colaboradores", json={"nome": nome, "matricula": "777001", "funcao": "ENGENHEIRO", "situacao": "MOBILIZADO"})
    assert r.status_code in (200, 201), r.text
    return next(c for c in client.get("/api/efetivo/colaboradores").json() if c["nome"] == nome)["id"]


def test_foto_do_lider_exige_autorizacao_e_e_sensivel(client):
    pid = _pessoa(client)
    sem = client.post(f"/api/efetivo/fotos-lideres/{pid}", files={"arquivo": ("f.jpg", _jpeg(), "image/jpeg")})
    assert sem.status_code == 422 and "autoriza" in sem.text
    pdf = client.post(f"/api/efetivo/fotos-lideres/{pid}", data={"autorizado": "true"}, files={"arquivo": ("f.pdf", b"%PDF", "application/pdf")})
    assert pdf.status_code == 422

    r = client.post(f"/api/efetivo/fotos-lideres/{pid}", data={"autorizado": "true"}, files={"arquivo": ("f.jpg", _jpeg(), "image/jpeg")})
    assert r.status_code == 201, r.text
    v1 = r.json()["versao"]
    lista = client.get("/api/efetivo/fotos-lideres").json()
    assert [x["colaborador_id"] for x in lista] == [pid] and lista[0]["autorizado_por"]
    img = client.get(f"/api/efetivo/fotos-lideres/{pid}?mini=true")
    assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg"

    from app.core.db import SessionLocal
    from app.modules.arquivos.infra.models import ArquivoModel
    from app.modules.efetivo.infra.models import FotoLiderModel

    with SessionLocal() as s:
        f = s.query(FotoLiderModel).one()
        a = s.get(ArquivoModel, f.arquivo_id)
        assert a.sensivel and a.situacao == "sem_nuvem" and "autorizou" in f.autorizacao

    # trocar a foto: continua uma só, versão nova, o arquivo antigo sai
    r2 = client.post(f"/api/efetivo/fotos-lideres/{pid}", data={"autorizado": "true"}, files={"arquivo": ("g.jpg", _jpeg((0, 90, 200)), "image/jpeg")})
    assert r2.status_code == 201 and r2.json()["versao"] != v1
    with SessionLocal() as s:
        assert s.query(FotoLiderModel).count() == 1 and s.get(ArquivoModel, v1) is None

    assert client.delete(f"/api/efetivo/fotos-lideres/{pid}").status_code == 204
    assert client.get("/api/efetivo/fotos-lideres").json() == []
    assert client.get(f"/api/efetivo/fotos-lideres/{pid}").status_code == 404


def test_foto_do_lider_e_por_obra(client):
    pid = _pessoa(client)
    assert client.post(f"/api/efetivo/fotos-lideres/{pid}", data={"autorizado": "true"},
                       files={"arquivo": ("f.jpg", _jpeg(), "image/jpeg")}).status_code == 201
    outra = client.post("/api/admin/obras", json={"codigo": "311", "nome": "Obra 311"}).json()["id"]
    h = {"X-Obra-Id": str(outra)}
    assert client.get("/api/efetivo/fotos-lideres", headers=h).json() == []
    assert client.get(f"/api/efetivo/fotos-lideres/{pid}", headers=h).status_code == 404
    assert client.post(f"/api/efetivo/fotos-lideres/{pid}", headers=h, data={"autorizado": "true"},
                       files={"arquivo": ("f.jpg", _jpeg(), "image/jpeg")}).status_code == 404
