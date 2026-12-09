# Spec 164 — Apontador: presentes/ausentes, quem mais falta, crachá × manual, equipes agrupadas e líderes

## Pedido
1. Filtro Presentes/Ausentes na Presença do apontador.
2. Indicador para o apontador: quem mais falta num período.
3. Lido o crachá (NFC), o app ainda deixava marcar presença manual.
4. Equipes do apontador vistas por setor, disciplina ou engenheiro.
5. Trocar os líderes da equipe pelo apontador (Engenheiro/Responsável, Supervisor, Encarregado).

## Regras
- **Ausente** = sem presença no dia e não emprestado a outra equipe. Filtro Todos | Ausentes | Presentes com contagem;
  grupos vazios somem enquanto filtra.
- **Crachá × manual (causa)**: a leitura do crachá fica na fila do aparelho (IndexedDB) até subir; a lista "Por equipe"
  mostrava só o servidor, recarregava antes do envio e não se atualizava com leituras de outros celulares — o botão manual
  continuava liberado. Correção: ao voltar para "Por equipe" a fila é enviada antes de recarregar; leituras da fila ainda não
  enviadas entram na lista ("aguardando envio"); a lista se atualiza a cada 30 s; e o servidor não grava manual por cima de
  uma presença existente (`ja_registrada`).
- **Quem mais falta** (`presenca/domain/ausencias.py::ranking`, `GET /presenca/ausencias`, `GET /portal/apontador/ausencias`):
  período até 120 dias (padrão 30); **dia trabalhado** = dia em que a obra teve alguma presença ou falta registrada; para
  cada pessoa ativa conta os dias trabalhados entre admissão e demissão; **ausência** = dia trabalhado sem presença;
  justificada/não justificada pelo motivo da falta; **sem registro** = ausência sem falta lançada. Ordenado por ausências,
  com memória por pessoa e por obra.
- **Agrupar** Equipe | Setor | Disciplina | Engenheiro (engenheiro = Responsável da equipe, `equipe.responsavel_id`);
  "Sem …" por último; escolha lembrada no aparelho.
- **Líderes** (`POST /portal/apontador/equipes/{id}/lideranca {papel, cracha}`): pessoa do efetivo ativo; engenheiro e
  supervisor podem ser tirados; encarregado é obrigatório — o novo sai das equipes em que era membro (`Alocador`) e o antigo
  deixa a equipe. Planejamento é avisado.

## Testes
`tests/test_apontador_164.py`.
