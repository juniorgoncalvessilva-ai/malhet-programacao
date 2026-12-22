# Spec 168 — Frente de serviço na leitura de presença

## Pedidos
1. "Coloque a opção de selecionar uma frente de serviço antes do apontamento, assim ao ler os crachás as pessoas serão
   atreladas àquela frente de serviço; o jeito mais fácil é um dropdown — ao selecionar muda tudo."
2. "Registre a movimentação de frentes de serviço: a pessoa estava numa frente no dia anterior e no dia seguinte em outra."
3. "Coloque essa forma de visualização na presença do dia."

## Termos
Frente de serviço = **área da frente** (`area_frente`, o CWA da lista da obra, dentro do Local). É a mesma frente da
programação, da WBS e das fotos. "Sem frente" continua valendo (leitura sem frente = como hoje).

## 1. Leitura com frente (celular `/m/presenca` e "Ler presença" do apontador — o mesmo `PainelLeitura`)
- `GET /presenca/base` traz `frentes` (áreas ativas da obra com o Local): `{id, codigo, descricao, local}`.
- Dropdown **Frente de serviço** no topo do painel (agrupado por Local, "Sem frente" primeiro). A escolha fica no aparelho
  por obra **só no dia** (`malhet.presenca.frente.<obra>` com a data); no dia seguinte volta a "Sem frente".
- Ao escolher, "muda tudo": a última leitura e a lista do painel passam a ser **desta frente** ("N lidos nesta frente"),
  e cada leitura nova sai com `area_id`. Funciona sem internet (a frente vai junto na fila).
- Pessoa já presente hoje lida de novo **noutra frente**: grava a leitura (troca de frente no dia) e avisa
  "mudou de frente: A → B". Na mesma frente (ou sem frente escolhida) continua "já registrado".
- `presenca_leitura.area_id` (FK `area_frente`, `SET NULL`; migração 0080). `POST /presenca/leituras` aceita `area_id`;
  frente que não é da obra (ou apagada) vira "sem frente" — a presença nunca é recusada por causa da frente.
- `GET /presenca/hoje` traz `area_id` = frente do dia da pessoa.

## 2. Frente do dia e movimentação (`presenca/domain/frentes.py`)
- **Frente do dia** da pessoa = a frente da leitura **mais recente** do dia que tem frente (válida ou não: a duplicada de
  outro celular também conta, porque é ela que diz onde a pessoa foi parar). Sem leitura com frente = sem frente.
- **Movimentação de frente** = a pessoa tem frente num dia de presença e, no **dia de presença anterior com frente**
  (até 30 dias antes), tinha outra. Registro derivado das leituras (não há cópia a manter em dia): `de_data`, `de` (frente),
  `para_data`, `para`, `dias` entre os dois. Dia sem frente não quebra a sequência; volta à mesma frente não é movimento.
- `GET /presenca/movimentos-frente?de&ate` (padrão: 7 dias até hoje; no máximo 92) com memória de cálculo.

## 3. Presença do dia › Equipes — vista "Por frente"
- `GET /presenca/dia` traz em cada pessoa a `frente` do dia e, no topo, `frentes` (frente → presentes com equipe e função,
  em ordem de Local/área) e `sem_frente` (quantos presentes sem frente).
- Chip **Por frente** (ao lado de "Por função"): Local → frente com os presentes (nome, função, equipe, hora), quem chegou
  de outra frente hoje marcado "veio de X"; "Presentes sem frente" no fim. Segue a busca e o filtro de função.
- Painel **"Quem mudou de frente?"**: as movimentações dos 7 dias até o dia escolhido (dia, pessoa, de → para, equipe),
  com a contagem com memória.

## Fora (por agora)
- Marcação manual do apontador "Por equipe" continua sem frente (é o "Ler presença" que leva a frente).
- Chamada de campo em Excel continua por equipe.

## Testes
`tests/test_presenca_frente.py` (dados fictícios): domínio (frente do dia, movimentos com dia sem frente e volta), leitura com
frente pelo `/presenca/leituras`, troca no mesmo dia, frente de outra obra vira sem frente, `/presenca/dia` e
`/presenca/movimentos-frente`.

## Tarefas
- [x] Domínio + migração + API (base, leituras, hoje, dia, movimentos-frente) + testes — `test_presenca_frente.py` 3 ok;
  pytest 300 ok, 10 pulados; migração 0080 sobe/desce/sobe
- [x] Celular: dropdown, leitura com frente, troca de frente, lista "desta frente" — tsc e build ok
- [x] Presença do dia: vista Por frente + Quem mudou de frente — tsc e build ok (sem conferência visual no navegador)
- [x] CLAUDE.md
