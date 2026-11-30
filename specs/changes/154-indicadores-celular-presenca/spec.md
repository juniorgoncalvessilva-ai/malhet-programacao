# Spec 154 — Indicadores da obra no celular (gerência): presença do dia

## Pedido
"Para versão mobile vamos criar, para gerência e interessados poder acompanhar os indicadores da obra; o primeiro a ser incluso
será a visualização da presença do dia."

## O que muda
- Tela `/m/indicadores` ("Indicadores da obra", em `MENU_MOBILE` e em `perfil/domain/menu.py::TELAS`), aberta a todos os perfis
  (inclusive leitura); no perfil **leitor** vira o botão central da barra. Um cartão por indicador com o número de hoje — o primeiro é
  **Presença do dia** (some se a obra não contratou a apropriação de presença).
- `/m/indicadores/presenca`: dias (hoje e 6 anteriores); presentes nas equipes, total e % com a memória (`Calculado`: equipe a
  equipe e a conta da obra); faltas (justificadas), empréstimos, HH disponível e presentes sem equipe; busca, filtros (todas / com
  ausentes / completas); equipes por setor com barra de progresso — tocando, as pessoas com a situação (presente com hora e meio,
  emprestado à equipe, falta com motivo, sem apontamento); presentes sem equipe.
- `GET /presenca/dia` passa a trazer `falta` e `emprestimo` por pessoa, `faltas`/`cedidos` por equipe e `faltas`,
  `faltas_justificadas`, `emprestimos` no total (spec 152). Tipos em `src/lib/presenca/dia.ts`.

## Próximos
Os demais indicadores (PPC, aderência, produção, restrições) entram como novos cartões nesta mesma tela.

## Testes
`tests/test_apontador.py::test_falta_e_emprestimo_entre_equipes` (faltas e empréstimos na presença do dia); e2e no iPhone 13.
