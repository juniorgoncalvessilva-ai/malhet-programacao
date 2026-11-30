"""Importa todos os modelos para o metadata (Alembic e testes)."""
from app.core.db import Base  # noqa: F401
from app.modules.cadastros.infra import models as _cadastros  # noqa: F401
from app.modules.referencias.infra import models as _referencias  # noqa: F401
from app.modules.equipes.infra import models as _equipes  # noqa: F401
from app.modules.programacao.infra import models as _programacao  # noqa: F401
from app.modules.obras.infra import models as _obras  # noqa: F401
from app.modules.frentes.infra import models as _frentes  # noqa: F401
from app.modules.catalogo.infra import models as _catalogo  # noqa: F401
from app.modules.planejamento.infra import models as _planejamento  # noqa: F401
from app.modules.ssma.infra import models as _ssma  # noqa: F401
from app.modules.efetivo.infra import models as _efetivo  # noqa: F401
from app.modules.wbs.infra import models as _wbs  # noqa: F401
from app.modules.indicadores.infra import models as _indicadores  # noqa: F401
from app.modules.restricoes.infra import models as _restricoes  # noqa: F401
from app.modules.campo.infra import models as _campo  # noqa: F401
from app.modules.documentos.infra import models as _documentos  # noqa: F401
from app.modules.planos.infra import models as _planos  # noqa: F401
from app.modules.presenca.infra import models as _presenca  # noqa: F401
from app.modules.acoes.infra import models as _acoes  # noqa: F401
from app.modules.auditorias.infra import models as _auditorias  # noqa: F401
from app.modules.preventivos.infra import models as _preventivos  # noqa: F401
from app.modules.lgpd.infra import models as _lgpd  # noqa: F401
from app.modules.perfil.infra import models as _perfil  # noqa: F401
from app.modules.notificacoes.infra import models as _notificacoes  # noqa: F401
from app.modules.criterios.infra import models as _criterios  # noqa: F401
from app.modules.arquivos.infra import models as _arquivos  # noqa: F401
from app.modules.treinamentos.infra import models as _treinamentos  # noqa: F401
from app.modules.mobilizacao.infra import models as _mobilizacao  # noqa: F401
from app.modules.erros.infra import models as _erros  # noqa: F401
from app.modules.aderencia.infra import models as _aderencia  # noqa: F401
from app.modules.lideres.infra import models as _lideres  # noqa: F401  (spec 111)
from app.modules.exclusoes.infra import models as _exclusoes  # noqa: F401  (spec 112)
from app.modules.partes.infra import models as _partes  # noqa: F401  (spec 139)
from app.modules.equipamentos.infra import models as _equipamentos  # noqa: F401  (spec 147)
from app.modules.programacao_cliente.infra import models as _programacao_cliente  # noqa: F401  (spec 146)
from app.modules.emociograma.infra import models as _emociograma  # noqa: F401  (spec 158)
