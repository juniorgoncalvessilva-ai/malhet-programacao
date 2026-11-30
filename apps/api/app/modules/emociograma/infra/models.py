"""Emociograma (spec 158): um registro por pessoa por dia, ligado à evidência da assinatura (LGPD)."""
from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class EmociogramaModel(Base):
    __tablename__ = "emociograma_registro"
    __table_args__ = (UniqueConstraint("obra_id", "colaborador_id", "data", name="uq_emociograma_dia"),
                      UniqueConstraint("obra_id", "id_local", name="uq_emociograma_id_local"))
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    obra_id: Mapped[int] = mapped_column(ForeignKey("obra.id", ondelete="CASCADE"), index=True)
    id_local: Mapped[str] = mapped_column(String(64))
    colaborador_id: Mapped[int] = mapped_column(ForeignKey("colaborador.id", ondelete="CASCADE"), index=True)
    data: Mapped[date] = mapped_column(Date, index=True)
    estado: Mapped[str] = mapped_column(String(10))  # bom | regular | ruim
    hora: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # retrato do dia (a equipe e o setor mudam; a lista e o indicador mostram onde a pessoa estava)
    nome: Mapped[str] = mapped_column(String(150))
    matricula: Mapped[str | None] = mapped_column(String(30))
    funcao: Mapped[str | None] = mapped_column(String(120))
    equipe: Mapped[str | None] = mapped_column(String(120))
    setor: Mapped[str | None] = mapped_column(String(120))
    evidencia_id: Mapped[int | None] = mapped_column(ForeignKey("assinatura_evidencia.id", ondelete="SET NULL"))
    meio: Mapped[str] = mapped_column(String(10))
    recebido_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
