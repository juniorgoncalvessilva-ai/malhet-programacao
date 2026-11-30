# Spec 161 — Tirar desmobilizados da equipe: de verdade e com o aviso certo

## Problema
"Tirar da equipe" mostrava "Equipes atualizadas" mas o aviso "Desmobilizados ainda em equipe" continuava. Desde a spec 151 a
coluna Equipe acha a pessoa pelo número normalizado (crachá ou matrícula: "0115012" = "115012"); o "tirar" e o aviso ainda
comparavam o crachá escrito igual — quem estava na equipe pelo número com zero/ponto ou só pela matrícula não saía, e a tela
dizia sucesso mesmo assim.

## O que muda
- `PUT /efetivo/equipe` com `equipe_id: null` tira pela mesma regra da coluna (`_numeros` = crachá e matrícula normalizados),
  registra cada saída no histórico (`Alocador.saiu`) e, depois de gravar, **confere** e devolve `tirados`, `ja_sem_equipe`,
  `ainda_em_equipe` e `encarregando` (encarregado só sai trocando o encarregado da equipe).
- Tela: o aviso diz o que aconteceu (quantos e quem saiu; quem já estava sem equipe; erro se alguém continuou; encarregado) —
  nunca "sucesso" quando ninguém saiu.
- `GET /efetivo/resumo`: "desmobilizados em equipe" e "ativos sem equipe" pela mesma regra; `desmobilizados_em_equipe_ids` e
  botão **"Tirar os N da equipe"** no próprio aviso; aviso à parte para desmobilizados que ainda são encarregados.
- Excluir colaborador e criar equipe pelo efetivo também tiram pela regra normalizada.
