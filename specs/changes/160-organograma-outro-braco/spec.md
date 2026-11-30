# Spec 160 — Organograma: "outro braço" (ligação pela lateral do card)

## Por quê
Algumas equipes e líderes respondem ao Responsável (ou ao setor, à disciplina) mas pertencem a outro braço da obra. Na
árvore comum eles ficam iguais aos demais filhos. A obra quer destacar esses casos — só os escolhidos.

## O que muda
- Marcação por obra em `organograma_config.bracos` (`{"equipe:12": "direita", "supervisor:NOME": "esquerda"}`): equipe pela id,
  líder/disciplina/frente pelo nome (`domain/organograma.py::chave_braco`, `validar_braco`). `PUT /efetivo/organograma/braco
  {chave, lado}` (planejar; `lado` null = ligação normal); `GET /efetivo/organograma` devolve `bracos`.
- Tela (vista Por setor/Por frente, `OrganogramaArvore`): no modo "Editar equipes", cada equipe, supervisor, responsável,
  disciplina e frente tem a seleção **Ligação: normal (por baixo) | ← outro braço (esquerda) | outro braço (direita) →**.
- Desenho: o card do pai fica no centro de uma linha `1fr | card | 1fr`; o item marcado vai para a lateral escolhida, ligado
  por uma linha tracejada (mais grossa e escura que a comum) que sai do meio da lateral do card, com o rótulo "outro braço" e
  seta no topo do card dele. O ramo abaixo dele segue normal; os demais filhos continuam por baixo. Sai igual na exportação.

## Fora
Escolher o ponto exato (alto/meio/baixo) da lateral; braço na visão Gerencial.
