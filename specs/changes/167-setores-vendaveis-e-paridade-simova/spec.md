# Spec 167 — Setores vendáveis (pacotes) e paridade com o Simova

## Pedidos
> "Segregue ofertas com valores por setor, assim podemos dividir o app em pacotes de acordo com a necessidade do cliente."

> "Considere incorporar a funcionalidade do simova e não depender dele somos uma solução que tem o que o simova oferta."

> "Abro a spec que separa o núcleo em setores vendáveis e lista a paridade com o Simova?" — "Abrir a spec"

Contexto: planejamento estratégico (deck "Malhet — plano estratégico", slide Pacotes). Hoje o núcleo (programação,
cronograma, WBS, campo, equipes, efetivo, cadastros e administração) **não desliga** (spec 125), então não dá para vender
Planejamento, Campo ou Pessoas separados. E o PRD ainda diz "Fora: apontamento de campo (é do Simova)" — isso muda: o
Malhet passa a ser o sistema de apontamento; a FT do Simova vira **exportação opcional** para a contratante que ainda exige.

## 1. Setores vendáveis

### 1.1 Regra
- **Setor** = pacote comercial. Uma obra contrata uma lista de setores (`obra.setores`); `None` = todos (obras de hoje
  não mudam). Setor não contratado some do computador, do celular, do editor de menus e dos portais (mesmo mecanismo de
  `telas_desligadas`, spec 125). **Os dados ficam**; contratar de novo devolve tudo.
- Os **módulos** da spec 125 continuam, agora **dentro** de um setor (opcionais do setor). Tela some se o setor não está
  contratado **ou** se o módulo está em `modulos_desligados`.
- **Base** (sempre ligada, não se vende): obra, acessos e usuários, menus por perfil, marca, partes e responsáveis,
  armazenamento, exclusões, notificações, perfil, relato de erros, importações, frentes, **lista do efetivo e equipes**
  (cadastro — todo setor referencia colaborador e equipe), setores/disciplinas e de-para de função (a capacidade do
  Planejamento depende deles) e **LGPD** (termo e evidências: exigência legal de qualquer biometria/foto, não opcional).
  Telas: `/app/acessos`, `/app/menu-celular`, `/app/marca`, `/app/partes`, `/app/armazenamento`, `/app/exclusoes`,
  `/app/importacoes`, `/app/frentes`, `/app/efetivo`, `/app/equipes`, `/app/efetivo/setores`, `/app/efetivo/funcoes`,
  `/app/lgpd`; celular `/m`, `/m/notificacoes`, `/m/perfil`, `/m/lgpd`.
- Preço **não entra no código**: fica na proposta comercial. O código só conhece chave, nome, descrição, telas e
  dependências.

### 1.2 Setores e telas
| Setor (chave) | Telas web | Celular / portal | Módulos opcionais dentro |
| --- | --- | --- | --- |
| **Planejamento** (`planejamento`) | `/app/cronograma`, `/app/wbs`, `/app/catalogo`, `/app/programacoes`, `/app/pto`, `/app/lookahead`, `/app/indicadores` (PPC), `/app/plano`, `/app/restricoes`, `/app/vigente`* | `/m/vigente`, `/m/restricoes` | `plano` (90 dias + 6WLA) |
| **Campo e produção** (`campo`) | `/app/desvios`, `/app/resumo-dia`, `/app/fotos`, `/app/equipamentos`, `/app/presenca`, `/app/efetivo/identificacao`, `/app/lideres` | `/m/lancar`, `/m/fotos`, `/m/ocorrencias`, `/m/resumo`, `/m/pendencias`, `/m/presenca`, `/m/indicadores`; portais `/encarregado`, `/apontador` | `presenca` (crachá/rosto) |
| **Pessoas** (`pessoas`) | `/app/efetivo/organograma`, `/app/efetivo/mobilizacao`, `/app/ssma/cadastros` (ASO e treinamentos) | — | `mobilizacao` (vagas e funil) |
| **Engenharia** (`engenharia`) | `/app/documentos`, `/app/takeoff` | `/m/documentos`, aba Projetos do `/encarregado` | `documentos` |
| **SSMA** (`ssma`) | `/app/ssma`, `/app/preventivos`, `/app/emociograma`, `/app/auditorias`, `/app/acoes` | `/m/preventivos`, `/m/auditorias`, `/m/acoes`, portal `/emociograma` | `ssma`, `auditorias` |
| **Medição** (`medicao`) | `/app/criterios`, `/app/aderencia` | — | `aderencia` |

\* `/app/programacoes/cliente` (spec 146) segue `/app/programacoes`. `/app/vigente` e `/m/vigente` continuam **sempre abertas** (spec 033) quando Planejamento **ou** Campo está contratado.
Tela que estiver em `TELAS_WEB`/`MENU_MOBILE` e não aparecer acima nem na base = bug (teste).

### 1.3 Dependências
- `campo` exige `planejamento` (o lançamento é contra a programação vigente) → pacote **Essencial** = Planejamento + Campo.
- `medicao` exige `planejamento` (critério e aderência leem a programação e a PQ).
- `engenharia`, `ssma` e `pessoas` vendem sozinhos (com a base).
- Contratar sem a dependência = `DomainError` com a mensagem "Campo e produção precisa de Planejamento".
- Descontratar um setor de que outro depende: recusa e diz qual.

### 1.4 Quem configura
- Super admin, em Obras e usuários (onde já liga/desliga módulos): seis caixas de setor, cada uma com os seus módulos
  opcionais abaixo; atalhos "Essencial" e "Obra completa".
- `GET /admin/setores` (catálogo: chave, nome, descrição, telas, dependências, módulos) e `PUT /admin/obras/{id}/setores`.
- `MinhaObra` passa a trazer `setores` e `telas_desligadas` já soma setor + módulo. O front não muda a lógica de
  `podeVer`/`podeVerMobile`; o editor de menus esconde as telas do setor não contratado.
- Portais: `/portal/entrar` recusa o perfil `lider|apontador` em obra sem `campo` e `colaborador` (emociograma) sem `ssma`,
  com mensagem clara ("esta obra não usa o portal do encarregado").
- Igual à spec 125: **não é trava de API**, é contrato. Os dados continuam acessíveis pela API para não quebrar
  integrações; só a navegação some.

### Tarefas — setores
- [x] `obras/domain/setores.py`: `Setor` (frozen: chave, nome, descrição, web, celular, portais, modulos, depende_de),
      `SETORES`, `BASE`, `validar_setores` (dependências), `telas_desligadas(setores, modulos_desligados)`.
  > 2026-12-18 — `SETORES`, `BASE_WEB`/`BASE_CELULAR`, `PACOTES` (essencial, completa), `contratados` (None = todos),
  `validar_setores` (devolve None quando são todos), `telas_desligadas` (setor fora + módulo desligado de setor contratado),
  `setor_do_portal`. **Desvio:** `/app/vigente` e `/m/vigente` ficaram no Planejamento (Campo depende dele, então a regra
  "Planejamento ou Campo" é a mesma coisa).
- [x] `obras/domain/modulos.py`: cada `Modulo` ganha `setor`; LGPD sai do módulo `ssma` (vai para a base);
      ASO e treinamentos (`/app/ssma/cadastros`) passam a Pessoas.
  > 2026-12-18 — `Modulo.setor`; `/app/lgpd` e `/m/lgpd` são base. **Desvio:** `/app/ssma/cadastros` ficou no SSMA — a mesma
  tela tem as listas de SSMA da programação (técnico, RAC, PTS…) junto com ASO/treinamentos; separar as abas fica para
  quando alguém comprar Pessoas sem SSMA. Pessoas = organograma + mobilização e vagas.
  `/app/efetivo/setores` e `/app/efetivo/funcoes` são base (a capacidade do Planejamento usa o de-para).
- [x] Migração: `obra.setores` (JSONB, nullable; `None` = todos). Skill `db-migracao`.
  > 2026-12-18 — `0078_obra_setores`.
- [x] Rotas `GET /admin/setores`, `PUT /admin/obras/{id}/setores`; `MinhaObra.setores`.
  > 2026-12-18 — `GET /admin/setores` (setores, pacotes, base). **Desvio:** em vez de rota própria, `setores` entra no
  `PUT /admin/obras/{id}` (como `modulos_desligados`; ausente = não muda). `ObraOut.setores` sempre traz a lista
  contratada; `/admin/modulos` traz o `setor` de cada módulo.
- [x] Portais recusam perfil sem o setor (`lideres/application/…::entrar`, `emociograma/application/portal.py`).
  > 2026-12-18 — `lideres/application/portal.py::_so_obras_com_o_portal` (encarregado/apontador = Campo, colaborador do
  emociograma = SSMA, todos pelo `/portal/entrar`): "esta obra não usa o endereço do encarregado (o setor Campo e produção
  não está contratado)". Encarregado fora do efetivo não vira cadastro pendente em obra sem Campo. Modo pela conta
  (`lideres/application/modo.py`, spec 163) mostra o motivo "esta obra não contratou o setor …".
- [x] Tela Obras e usuários: setores + módulos + atalhos de pacote (`ui-malhet`), confirmação ao descontratar
      (`useConfirmar`: "as telas somem, os dados ficam").
  > 2026-12-18 — `components/Obra/SetoresObra.tsx` (chips Essencial | Obra completa, setor com os opcionais embaixo;
  ligar puxa a dependência, desligar leva quem depende — `alternarSetor`), "Pacote: …" na lista (`rotuloSetores`),
  `useConfirmar` ao descontratar em `AdminObras`.
- [x] Atualizar CLAUDE.md (bloco "Menu pelo ciclo da obra (spec 125)") e `docs/PRD.md` (escopo).
  > 2026-12-18 — CLAUDE.md com a regra dos setores; PRD com o escopo de setores (a parte do Simova fica para a parte 2).

Evidência da parte 1 (2026-12-18): `tests/test_setores_obra.py` (7 testes: toda tela web/celular com um dono,
módulo dentro do setor, dependências, telas desligadas, super admin contrata, portal só com o setor) e
`test_modulos_obra.py` ajustado (LGPD não desliga com o SSMA). pytest 292 passed / 10 skipped; `tsc --noEmit` limpo;
`npm run build` ok; `alembic upgrade head` → `downgrade -1` → `upgrade head` ok num banco vazio.

## 2. Paridade com o Simova

Objetivo: a obra **desliga o Simova** sem perder nada que a contratada ou a contratante usam. O que o Simova faz foi
levantado pelo contrato de planilhas (`integracao_simova/domain/layout.py`, `docs/dominio.md`) e pelo uso conhecido nas
obras; o que não está confirmado com as 2 obras pagantes está marcado **[A VALIDAR]**.

### 2.1 Quadro de paridade
| # | O Simova faz | No Malhet hoje | Situação | Lacuna → tarefa |
| --- | --- | --- | --- | --- |
| 1 | Cadastros FRENTE, OPER_GRUPO, OPER, TAREFA, EFETIVO_FUNCAO | Frentes (CWA/local), catálogo (grupo = itens da PQ), WBS (CWA/CWP/IWP), de-para de função | **Tem** | — |
| 2 | FT (encarregado × OPER × frente × semana, PE/HH por dia) | Programação por capacidade, emissão, FT exportada no layout | **Tem** | FT vira opcional (2.3) |
| 3 | Apontamento diário de produção por encarregado/OPER | `/m/lancar` (realizado por linha e dia, acumulado conferido), portal do encarregado | **Tem** | — |
| 4 | Apontamento de HH por pessoa × atividade no dia (timesheet) | Presença do dia (quem veio, equipe, empréstimo); HH realizado = qtd × HH/un da CPU | **Parcial** | **HH apontado**: distribuir as horas do dia de cada presente entre as linhas da equipe (2.2-a) |
| 5 | Horas improdutivas / paralisação com motivo [A VALIDAR] | Desvios com causa (Pareto), ocorrência com várias causas | **Parcial** | Horas paradas por pessoa/equipe com causa, ligadas ao desvio (2.2-b) |
| 6 | Efetivo do dia por equipe (presença) | Presença por crachá/NFC/rosto/lista, apontador, faltas e empréstimos, chamada em Excel | **Tem (melhor)** | — |
| 7 | Equipamentos: situação e horas do dia | `equipamento_apontamento` (operando/disposição/parado/manutenção, horas, equipe, operador) | **Tem** | — |
| 8 | Equipamentos: horímetro/odômetro e abastecimento [A VALIDAR] | — | **Falta** | Leitura inicial/final de horímetro e odômetro; abastecimento (litros) (2.2-c) |
| 9 | Equipamento apontado na atividade [A VALIDAR] | Equipamento por equipe | **Parcial** | Horas do equipamento por linha da programação (2.2-c) |
| 10 | Funciona offline no celular | Fila offline genérica, presença offline, fotos carimbadas offline | **Tem** | Lançar realizado entra na fila offline se ainda não estiver (conferir) |
| 11 | Aprovação do apontamento pelo supervisor/apropriador [A VALIDAR] | Lançamento gravado direto; programação concluída exige causa | **Falta** | Fechamento do dia: apontado → conferido → aprovado, com quem e quando (2.2-d) |
| 12 | Relatórios para a contratante (produção, HH, efetivo) [A VALIDAR quais] | Excel S32 da programação, Pareto, Plano de ação, 6WLA, chamada, book de fotos, resumo do dia | **Parcial** | Levantar com as 2 obras os relatórios exigidos e montar os que faltarem (2.2-e) |
| 13 | RDO (relatório diário de obra) [A VALIDAR] | Resumo do dia (WhatsApp), efetivo diário do RDO importado | **Parcial** | RDO em PDF/Excel no modelo da obra a partir do que já existe (2.2-e) |
| 14 | Exportar apontamento para folha/ERP [A VALIDAR] | — | **Falta** | Só se alguma obra usar; senão fica fora |
| 15 | Histórico importado do Simova | Importar FT e cadastros | **Parcial** | Importar apontamentos antigos (produção e HH) para não perder a série (2.2-f) |

### 2.2 Lacunas (tarefas)
- [x] **(a) HH apontado por pessoa × atividade** (`campo/` + `presenca/`): no fechamento do dia o encarregado/apontador
      distribui as horas de cada presente entre as linhas da equipe (padrão: dividido igual pelas linhas lançadas;
      ajuste por pessoa). Tabela `hh_apontado` (obra_id, data, colaborador_id, linha_id, horas, origem). Domínio:
      soma ≤ jornada + extra configurável; sem presença não aponta. KPI: HH apontado × HH da CPU (índice real) com
      memória (`Calculado`). É o que dá índice real por função — hoje só existe HH "teórico".
  > 2026-12-18 — `campo/domain/hh_apontado.py` (`Apontamento`, `sugerir`, `conferir`, `indice_real` com memória;
  `EXTRA_MAX_H` = 2 h, o limite da hora extra diária — fixo por ora, vira configuração quando uma obra pedir),
  `campo/application/hh_apontado.py` (dia da equipe = presentes do dia com empréstimos — cedido sai, recebido entra —
  × linhas da programação emitida da equipe com previsto ou realizado no dia; grava substituindo o dia da equipe; soma
  o que a pessoa já tem em outra equipe no mesmo dia; `origem` sugestao|ajuste), tabela `hh_apontado` (0079),
  rotas `GET /campo/hh-apontado/equipes|/campo/hh-apontado|/campo/hh-apontado/indice` e `PUT /campo/hh-apontado`
  (encarregado para cima). Tela `/app/hh-apontado` (Executar; cartão por pessoa, "Dividir por igual", totais com
  `Calculado`, quadro "HH/un real × CPU") e `/m/hh-apontado` (compacto), as duas no setor Campo.
  **Desvio:** a sugestão divide pelas linhas do dia, não só pelas "lançadas" (a equipe pode apontar horas antes de
  lançar a quantidade). **Pendente:** aba no portal do apontador/encarregado (rotas `/portal/*` com o token) e índice
  real por função (precisa do de-para função → recurso da CPU por pessoa).
- [ ] **(a2) HH apontado no portal** do apontador/encarregado (aba no `/apontador` e `/encarregado`, rotas `/portal/*`) e
      índice real por função.
  > 2026-12-18 — evidência da (a): `tests/test_hh_apontado.py` (5 testes); pytest 297 passed / 10 skipped; tsc limpo;
  build ok; `alembic upgrade → downgrade -1 → upgrade` ok num banco vazio.
- [ ] **(b) Horas paradas** com causa (mesma lista de causas do desvio), por equipe ou pessoa, ligadas à linha;
      entram no Pareto como horas, não só ocorrências.
- [ ] **(c) Equipamentos**: horímetro/odômetro inicial e final no apontamento do dia (horas = diferença, com memória),
      abastecimento (litros, quem, onde) e horas por linha da programação. [A VALIDAR com as obras antes de codar]
- [ ] **(d) Fechamento do dia**: estados apontado → conferido → aprovado por dia × equipe; aprovado só muda com motivo
      (mesma ideia da revisão emitida). Notifica o apropriador.
- [ ] **(e) Relatórios da contratante**: lista dos exigidos pelas 2 obras (anexar modelos em `data/local/`, fora do git)
      e um item por relatório que faltar; RDO no modelo da obra.
- [ ] **(f) Importar histórico do Simova** (produção e HH apontados) com prévia, idempotente pela chave do Simova.
- [ ] **Levantamento [A VALIDAR]**: com as 2 obras pagantes, marcar em cada linha do quadro "usa / não usa" antes de
      codar (c), (d), (e) e 14. Registrar aqui a resposta e a data.

### 2.3 Simova vira opcional
- [ ] `integracao_simova` continua: exportar FT/OPERs para a contratante que ainda exige o Simova. Por obra,
      `obra.exporta_simova` (padrão = sim para as obras de hoje); desligado, as telas/abas de FT e "OPERs pendentes"
      somem e o texto deixa de dizer "Simova" (menu `palavras`, Importações, Programações).
- [ ] Textos: "programação" e "apontamento" em vez de "FT do Simova" onde não é a exportação.
- [ ] `docs/PRD.md`: tirar "Fora: apontamento de campo (é do Simova)"; escopo passa a "programar, apontar e provar".
      `docs/dominio.md`: hierarquia FRENTE → OPER_GRUPO → OPER → FT continua como linguagem; o FT é a linha da
      programação, exportável.
- [ ] Caso de prova: 1 obra com o Simova desligado por 4 semanas seguidas, sem planilha paralela (meta do OKR).

## Fora
- Cobrança, nota fiscal e preço no sistema.
- Trava de API por setor (fica como contrato, igual à spec 125).
- Integração com folha/ERP enquanto nenhuma obra pedir (linha 14).

## Testes
- `test_setores_obra.py`: toda url de `TELAS_WEB` e de `MENU_MOBILE` está em exatamente um setor ou na base;
  `validar_setores` recusa `campo` sem `planejamento` e `medicao` sem `planejamento`; `None` = nada desligado;
  setor não contratado + módulo desligado somam em `telas_desligadas`; LGPD nunca desliga.
- `test_modulos_obra.py` continua verde (máx. 6 telas por grupo) e ganha: todo módulo tem setor.
- Portal: `entrar` com perfil `apontador` em obra sem `campo` → recusa com a mensagem; `colaborador` sem `ssma` → recusa.
- `test_hh_apontado.py` (lacuna a): distribuição padrão, soma ≤ jornada, sem presença não aponta, memória do índice real.
- Isolamento por obra (`tests/test_auth.py`) para `hh_apontado` e as rotas novas.
- Front: `tsc --noEmit` e build; Obras e usuários com setores a 390 px.
