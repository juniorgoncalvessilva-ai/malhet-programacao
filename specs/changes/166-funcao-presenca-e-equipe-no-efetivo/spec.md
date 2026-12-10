# Spec 166 — Função na Presença do dia e equipe criada na tela do Efetivo

## Pedidos
1. "Em presença do dia e equipe coloque um filtro separado por função para saber as funções por equipe e apontamentos feitos."
2. "Em efetivo, ao selecionar uma ou mais pessoas, seja possível criar uma equipe já na tela do efetivo, assim não precisa o
   usuário ir e vir entre as telas."

## 1. Presença do dia › Equipes — Função
- Filtro **Função** (`MultiSelecao`, com a contagem de cada função; "Sem função" para quem não tem) — vale nas duas vistas.
  A equipe filtrada recalcula efetivo, presentes, HH disponível (presentes × jornada) e o "por função" só com as funções escolhidas.
- Chip **Por função**: troca os cartões das equipes pela tabela "Quais funções cada equipe tem e o que foi apontado?" —
  função → equipes, com Efetivo · Presentes (memória) · Faltas (justificadas) · Emprestados · Sem apontamento.
  Cada equipe abre os nomes com o apontamento: presente (hora · meio, ou "planilha do efetivo"), falta (motivo),
  emprestado ("em <equipe>"), sem apontamento.
- Os **Presentes sem equipe** seguem o filtro de função e a busca (nome ou função): a lista e o indicador mostram
  "N de total" enquanto há filtro; as funções de quem está sem equipe também entram nas opções do filtro.
- Só front: os dados já vêm em `GET /presenca/dia` (spec 152: `falta`, `emprestimo`).

## 3. Relato de erros — 504 nas consultas de fundo durante o deploy
No deploy, o sino (`GET /notificacoes/contagem`) e o aviso de erros do super admin (`GET /erros/resumo`) pegaram 504 no mesmo
segundo e viraram relato. São consultas leves e automáticas: 504 nelas é o proxy sem a API, como o 502/503 da spec 106.
`CONSULTAS_DE_FUNDO` (`/mudancas`, `/notificacoes/contagem`, `/erros/resumo`) — no app (`lib/erros/relatar.ts::foraDoAr`, mesma
tolerância de 90 s) e no servidor (`Relato.transitorio`). 504 em qualquer outra rota continua relato (rota lenta).

## 2. Efetivo — criar equipe com os selecionados
- Com gente selecionada, uma barra presa embaixo da lista: N selecionada(s) · Criar equipe · Mover para… · Mover ·
  Tirar da equipe · Limpar seleção (o botão do topo continua).
- "Criar equipe" abre um card por cima da tela (`components/Efetivo/NovaEquipeEfetivo.tsx`, Esc/fundo fecha):
  nome no padrão da obra (`/equipes/config`, disciplina → `EQUIPE.{n}_{disciplina}`) ou digitado, turno, jornada;
  **quem lidera** — encarregado (sugerido entre os selecionados com função de liderança; busca no efetivo todo,
  avisa se já encarrega outra equipe), engenheiro/responsável e supervisor (`BuscaEfetivo`); setor e disciplina
  (a disciplina leva o setor e sugere o texto do nome); lista de quem entra ("sai de X", "sem crachá").
- API: `POST /efetivo/equipes` aceita `responsavel_id`, `supervisor_id`, `setor_id`, `subsetor_id`
  (`_lugar_no_organograma`: disciplina leva o setor dela; disciplina de outro setor = 422; inexistente = 404).
  O responsável escolhido vira o texto `responsavel` (o Responsável da programação). As pessoas continuam pelo `Alocador`.
- Ao criar: limpa a seleção, recarrega efetivo, equipes, setores e a configuração do nome.

## Testes
`tests/test_efetivo_nova_equipe.py` (dados fictícios).
