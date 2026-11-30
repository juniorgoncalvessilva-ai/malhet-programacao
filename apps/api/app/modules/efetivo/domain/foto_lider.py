"""Foto do líder no organograma gerencial (spec 157).

O Malhet não guarda foto dos colaboradores por padrão (LGPD). Para a liderança aparecer com foto no organograma, quem envia
declara que a pessoa autorizou o uso da imagem dela para essa finalidade; a declaração fica registrada com quem e quando, e a
foto sai a qualquer momento (pedido da pessoa = apagar). Só imagem comum (JPEG/PNG/WebP) e pequena.
"""
from dataclasses import dataclass

from app.shared.errors import DomainError

AUTORIZACAO = ("A pessoa autorizou o uso da foto dela no organograma da obra, só para identificar a liderança. "
               "Ela pode pedir para tirar a foto a qualquer momento.")
TIPOS = {"image/jpeg", "image/png", "image/webp"}
LIMITE = 3 * 1024 * 1024


@dataclass(frozen=True)
class FotoLider:
    colaborador_id: int
    mime: str
    tamanho: int
    autorizado: bool

    def __post_init__(self) -> None:
        if not self.autorizado:
            raise DomainError("sem a autorização da pessoa a foto não entra no organograma (LGPD)", "autorizado")
        if self.mime not in TIPOS:
            raise DomainError("envie a foto em JPEG, PNG ou WebP", "arquivo")
        if self.tamanho <= 0:
            raise DomainError("arquivo vazio", "arquivo")
        if self.tamanho > LIMITE:
            raise DomainError("foto grande demais (até 3 MB)", "arquivo")
