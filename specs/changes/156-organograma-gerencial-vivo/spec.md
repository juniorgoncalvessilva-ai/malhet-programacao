# Spec 156 — Organograma gerencial vivo (árvore, colunas, mapa do efetivo)

## Por quê
A visão gerencial da spec 155 copiava a foto do modelo, mas não representava bem a obra: as linhas não ligavam os ramos, os
responsáveis ficavam espremidos, as equipes viravam caixas laranja soltas e só havia a contagem de pessoas. A gerência quer
ver, de relance, quem lidera o quê, o tamanho de cada ramo e como está o dia.

## O que muda
- Modelo em `web/src/lib/efetivo/gerencial.ts` (`montarGerencial`): obra → dono do setor → responsáveis/supervisores; equipes
  resumidas em grupos (disciplina; "Equipes" quando estão direto no líder). Números = os do organograma (spec 155).
- **Organograma vivo**: cada cartão mostra pessoas, equipes e a **presença de hoje** do ramo (soma das equipes em
  `GET /presenca/dia`, cada equipe uma vez; `presencaDe`, memória `memoriaPresenca`). Faixas: ≥ 90% verde, 75–89% âmbar,
  < 75% vermelho, sem leitura cinza. Some se a presença não for contratada (`telas_desligadas`) ou se desligada na tela.
- Três arranjos (`OrganogramaGerencial.tsx`, lembrados no aparelho):
  - **Árvore**: linhas de ligação em cotovelo (CSS), cartão de líder padronizado (iniciais na cor do setor, nome, função,
    setor), recolher por ramo (+N), "Expandir" / "Só setores".
  - **Colunas por setor**: cabeçalho na cor do setor com o dono e os números, liderança em lista (recuo por nível) e
    disciplinas com barra proporcional às pessoas; abre as equipes com o encarregado.
  - **Mapa do efetivo**: setor → disciplina → equipe, cada bloco do tamanho das pessoas; cor do setor ou da presença de hoje
    (mapa de calor por equipe).
- Detalhe: só a liderança · liderança e disciplinas · com as equipes abertas. Zoom; exportação A0–A3 sem os botões
  (`og-exportando`).
- Faixa de indicadores com memória: efetivo, liderança, equipes/encarregados, presença hoje e "fora da estrutura" (sem
  equipe + em mobilização). Na visão gerencial a faixa da página não se repete.
- Sem foto (LGPD): iniciais.

## Correção (lista de equipes)
- A lista das equipes dentro do card da disciplina herdava o CSS da árvore (`.og-arvore ul/li`): virava mini-árvore com
  ligações e cortava os nomes. As ligações agora valem só para os ramos (`ul.og-ul`, `li.og-li`) e a lista é feita de linhas
  (`ListaEquipes`): nome legível em até duas linhas (`nomeCurtoEquipe`: "EQUIPE.031_GESTÃO" → "031 · GESTÃO", o nome inteiro no
  título), encarregado, pessoas e a presença de hoje (presentes/total na cor da faixa). Vale na Árvore e nas Colunas.

## Fora
Fotos dos líderes (exigiria finalidade nova no termo LGPD), histórico da presença por ramo, mapa por frente.
