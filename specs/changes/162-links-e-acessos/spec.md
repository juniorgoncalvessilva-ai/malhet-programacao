# Spec 162 — Links e acessos (antes "Acesso dos líderes")

## Por quê
O emociograma (spec 158) trouxe um terceiro link de acesso pela matrícula, mas ele não aparecia em Acesso dos líderes e não
havia onde redefinir a senha de quem não é líder (só na aba "Não responderam" da tela do SSMA). A obra quer um lugar só para os
links externos e para controlar todos os acessos.

## O que muda
- Tela `/app/lideres` vira **Links e acessos** (menu Pessoas e equipes; busca Ctrl+K acha por "acesso dos líderes", "senha",
  "emociograma", "qr code").
- **Por onde cada um entra?**: os três links lado a lado (`CartaoLink`) — Encarregados e líderes, Apontador, Emociograma — cada um
  com quem entra, o endereço, "Copiar mensagem", QR code (spec 159), WhatsApp e o endereço da empresa. `GET /lideres` devolve
  também `endereco_emociograma` e `endereco_emociograma_empresa` (`domain/rota.py`).
- **Quem tem acesso?** (`GET /lideres/acessos?q=`, `gestao.acessos`): líderes e apontadores (mesmo sem nunca ter entrado) e
  toda pessoa que já entrou por algum link; `q` busca no efetivo inteiro por nome ou matrícula (normalizada). Cada pessoa com os
  links que pode usar (encarregado/apontador/emociograma; desmobilizado: nenhum), o que lidera, a senha (nunca entrou / 123456 /
  própria / bloqueado) e o último acesso **e por qual link** (`lider_acesso.ultima_rota`, gravado no login). Filtros por link e
  situação. Ações para qualquer pessoa: voltar a senha para 123456 e bloquear/liberar (valem nos três links — a senha é uma só);
  tirar do cadastro de líder/apontador; editar as equipes do líder cadastrado.
- Mantidos na mesma tela: funções que entram como apontador, cadastro de apontador, pedidos de equipe, "Quem mais lidera equipe?".
