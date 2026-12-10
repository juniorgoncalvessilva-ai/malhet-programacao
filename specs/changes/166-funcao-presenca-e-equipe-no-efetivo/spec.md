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

## 4. "Em processo" numa equipe não é desmobilizado
Caso real: uma pessoa com STATUS do DP diferente de "V" (situação **Em processo** desde a entrada) estava numa equipe e
aparecia em "Desmobilizados ainda em equipe". "Voltou ao arquivo" no histórico é só "veio na planilha de novo" — a situação
continuou a da coluna STATUS. O aviso contava como desmobilizado tudo o que não era mobilizado/afastado.
- `Situacao.saiu` = desmobilizado ou desistência. Só esses entram em "Desmobilizados ainda em equipe" (e no "Tirar os N").
- Em mobilização (em processo, aguardando crachá, previsto) numa equipe = aviso à parte "Em mobilização já em equipe", com o
  STATUS da planilha do DP e o nome abrindo a ficha (`resumo.em_mobilizacao_em_equipe`); na lista, "em mobilização na equipe".
- Organograma: membro em mobilização aparece na equipe (antes sumia como se tivesse saído).

## 5. Recusa da API em confirmação aparece na tela
`useConfirmar` engolia o erro do `executar` (o 422 de `PUT /efetivo/equipe` — sem crachá, é o encarregado… — só ficava no
console). Agora a mensagem da API vai num aviso (5xx continua com o aviso do relato).

## 6. Terceiros sem crachá entram na equipe (crachá automático)
Caso real: 27 motoristas da Automade (matrícula da empresa 1441, 1497…, sem crachá do Simova) não entravam na
EQUIPE.047_TRANSPORTE_ÔNIBUS — 422 "sem crachá/matrícula", e o jeito era "definir crachá" um a um.
- `POST /efetivo/colaboradores/crachas/automatico {colaboradores}`: quem não tem crachá recebe o **crachá Vale** da planilha ou,
  sem ele, a **matrícula** da empresa — só se o número (normalizado) não for crachá, matrícula ou crachá Vale de outra pessoa da
  obra. Devolve `definidos` (com a origem), `conflitos` (de quem é o número), `sem_numero` e `sem_cracha_ids`.
- Efetivo › Mover com gente sem crachá: a confirmação explica e vira "Definir crachás e mover"; quem ficou sem número não entra,
  continua selecionado e o aviso diz por quê (`lib/efetivo/crachas.ts`).
- Card da nova equipe: "Usar crachá Vale ou matrícula" e "Tirar da seleção" para os sem crachá.

## 7. Crachá provisório até o crachá da contratante (Vale)
Caso real: subcontratada sem matrícula nem crachá Vale (Tilapinha Refeições) — nem o crachá automático resolve.
- `PROV00001`, `PROV00002`… por obra (`domain/efetivo.py::PREFIXO_PROVISORIO`, `cracha_provisorio`, `proximo_provisorio`):
  `POST /efetivo/colaboradores/crachas/automatico {provisorio: true}` tenta crachá Vale → matrícula e dá o provisório ao resto
  (`provisorios` na resposta; movimento `CRACHA`). Ninguém digita PROV (422).
- Entra em equipe, presença e organograma; **não vai ao Simova** (Excel `GET /equipes/simova.xlsx` pula membro e encarregado PROV).
- Troca: `application/cracha.py::trocar_cracha` leva as equipes da obra (membro e `encarregado_cracha`) ao número novo — ao digitar
  ("crachá da contratante" na linha) e na importação (`efetivar_provisorio`: crachá da linha ou crachá Vale, se livre;
  `crachas_efetivados` no resumo, movimento `CRACHA`).
- Tela: lista mostra "crachá PROV… · provisório", busca por crachá, aviso com a contagem (`resumo.crachas_provisorios`, "ver
  quem"); Mover e o card da nova equipe dão crachá a todos (Vale, matrícula ou provisório) ou deixam digitar um a um.
