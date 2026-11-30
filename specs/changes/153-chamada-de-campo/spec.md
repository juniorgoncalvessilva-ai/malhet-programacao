# Spec 153 — Chamada de campo em Excel (resultado do apontamento da presença)

## Pedido
"Na presença do dia, gerar a exportação como resultado do apontamento da presença do dia em Excel" — no modelo da planilha
"CHAMADA DE CAMPO" da obra (enviada pelo usuário; não vai para o git).

## O modelo da obra
- Aba "CHAMADA DE CAMPO": um bloco por equipe — CHAMADA DE CAMPO / APONTADOR, Engenheiro Responsável, Mês, OBRA, semana de
  segunda a sábado (data e dia), colunas Nº · IDENTIFICADOR · MATRICULA · NOME · FUNÇÃO · ADMISSÃO e M/T por dia com códigos
  (P, F, …), VISTO, INFORMAÇÕES ADICIONAIS e RESUMO DA CHAMADA.
- Aba "EFETIVO GERAL": a lista corrida (chapa, nome, função, admissão, área/encarregado, status).

## O que o Malhet gera (`GET /presenca/chamada.xlsx?data=`, botão "Chamada de campo (Excel)" em Presença do dia)
- **CHAMADA DE CAMPO** (`presenca/application/chamada.py`, regras em `presenca/domain/chamada.py`): logos e título com a semana; por
  equipe ativa (encarregado + membros, número normalizado — spec 151): engenheiro responsável = Responsável da equipe, encarregado,
  apontadores que registraram na semana, IDENTIFICADOR = NFC/código do crachá, admissão do efetivo. Semana de segunda a sábado
  (domingo só se o dia escolhido for domingo), preenchida **até o dia escolhido**, M e T com o mesmo código:
  P presente (leitura válida: crachá, rosto, código ou apontado) · F falta · E presente emprestado a outra equipe (na que recebeu
  aparece como "— emprestado" com P) · "-" antes da admissão · vazio sem apontamento. VISTO por dia; INFORMAÇÕES ADICIONAIS com
  cada falta (motivo e observação) e empréstimo (para/de onde e justificativa); RESUMO DA CHAMADA por dia (presentes, faltas,
  emprestados, sem apontamento). Uma equipe por página na impressão (A4 paisagem, cabe na largura).
- **EFETIVO GERAL** do dia: chapa, nome, função, admissão, equipe, encarregado, status, presença do dia (código colorido), hora,
  meio, motivo/observação ou justificativa, emprestado para; filtro e painel congelado.
- **LEGENDA** dos códigos.

## Testes
`tests/test_apontador.py::test_falta_e_emprestimo_entre_equipes` baixa a chamada e confere P/E/F, a nota do empréstimo e o
efetivo geral; e2e baixando pela tela; amostra renderizada no LibreOffice para conferir o visual.
