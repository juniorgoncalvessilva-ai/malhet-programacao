# Spec 155 — Equipes agrupadas por setor/disciplina, alocação pelo dropdown, soma com os líderes e organograma gerencial

## Pedido
1. Em Equipes, agrupar pelos setores e disciplinas da obra (setor, disciplina, setor + disciplina) e alocar as equipes pelo dropdown.
2. No organograma o Responsável não entra na soma das pessoas.
3. Uma segunda visão do organograma, gerencial (modelo da obra: líderes em círculos com nome, área e função; equipes em caixas).

## O que muda
- **Equipes** (`/app/equipes`): "Agrupar por" — sem agrupar | setor | disciplina | setor + disciplina (lembrado no navegador); cada
  grupo com cor, nº de equipes e pessoas e caixa para selecionar o grupo. Em cada equipe, dropdown "setor / disciplina" (optgroup por
  setor; "sem setor"); com equipes selecionadas, "Alocar N selecionada(s) em…". `PUT /equipes/alocacao/setor {equipes, setor_id,
  subsetor_id}` (planejar; a disciplina manda no setor, `_setor_e_disciplina`).
- **Soma do organograma** (`efetivo/domain/organograma.py::_contar`): cada caixa conta as **pessoas distintas do ramo** — as das
  equipes e quem lidera (responsável, supervisor, dono do setor, responsável da disciplina e da obra) —, cada pessoa uma vez (o líder
  que também está numa equipe não conta duas vezes; nome normalizado).
- **Organograma gerencial** (`components/Obra/OrganogramaGerencial.tsx`, opção "Gerencial" ao lado de "Por setor" e "Por frente"):
  responsável pela obra no topo; um ramo por setor com o dono (iniciais no círculo na cor do setor, nome, setor, função do efetivo e
  pessoas); responsáveis e supervisores abaixo; equipes resumidas em caixas por disciplina (as soltas numa caixa "Equipes (n)"); Sem
  setor / Sem equipe / Em mobilização em caixas cinza. Exportar impressão (A0–A3, PDF/JPG) como no organograma. Sem foto: o Malhet
  não guarda foto dos colaboradores (LGPD) — o círculo leva as iniciais.

## Testes
`tests/test_efetivo.py::test_organograma_conta_os_lideres_uma_vez`, `::test_alocar_equipes_no_setor_pelo_dropdown` (e a comparação
disciplina × área ajustada: a disciplina conta o responsável dela); e2e agrupando e alocando em Equipes e abrindo a visão gerencial.
