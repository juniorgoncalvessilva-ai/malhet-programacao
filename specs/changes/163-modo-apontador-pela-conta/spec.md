# Spec 163 — Modo apontador / encarregado pela conta do Malhet

## Problema
Quem usa o app do celular com a conta do Malhet (Acessos e usuários) não via as telas do apontador nem do encarregado: elas
só abriam pelo link com matrícula e senha (specs 111, 147).

## Decisão
- A conta se liga à pessoa do efetivo pelo **crachá/matrícula da conta na obra** (`acesso_obra.cracha`, comparado como na
  spec 151/118: zero à esquerda, ponto, ".0").
- `GET /lideres/modos` (`Depends(ler)`): para cada modo (`apontador`, `lider`) diz se a conta abre e, se não, o porquê
  (sem crachá, crachá fora do efetivo, desmobilizado, bloqueado em Links e acessos, não é apontador/líder).
- `POST /lideres/modo {perfil}`: devolve a sessão do portal (mesmo formato de `POST /portal/entrar`) **em nome da pessoa do
  crachá**, sem pedir a senha do portal e sem "criar senha" (a conta já se autenticou; a senha do portal continua valendo
  para o login pela matrícula). Cria o `lider_acesso` se faltar e grava `ultima_rota`.
- Regras: as mesmas do login pela matrícula (`pode_apontar`, líder de equipe/cadastrado/função de liderança, bloqueio).
  Planejador e administrador abrem os dois modos mesmo sem a função (acompanhar e apoiar), sempre como a própria pessoa —
  nunca como outra.
- Celular: "Abrir como" no Início (só os modos que a conta abre) e "Outros modos" no Mais (admin, planejador e encarregado
  também veem o motivo dos que não abrem). O app guarda a sessão no perfil certo do aparelho (`usarPerfil`,
  `guardarToken/Obra/Rota`) e abre `/apontador/<empresa>/<obra>` ou `/encarregado/<empresa>/<obra>`.
- Portal: sessão aberta pelo app ganha "Voltar ao app Malhet" no Mais (`guardarOrigemApp`/`veioDoApp`); entrar pela
  matrícula ou sair apaga a marca.
- Acessos e usuários: o campo passa a se chamar "Crachá ou matrícula no efetivo".

## Arquivos
`lideres/application/modo.py`, `lideres/api/router.py` (`/lideres/modos`, `/lideres/modo`), `tests/test_modo_portal.py`;
`components/Mobile/ModosPortal.tsx`, `BarraCampo.tsx`, `m/page.tsx`, `PortalLider/{PortalLider,PainelPortal}.tsx`,
`lib/portal/api.ts`, `components/Obra/Acessos.tsx`.

## Verificação
pytest (2 testes novos; 276 passaram), tsc e build; e2e num iPhone: Início → "Modo apontador" abre `/apontador/malhet/<obra>`
sem matrícula; "Voltar ao app Malhet" volta ao `/m`; "Modo encarregado" abre `/encarregado/malhet/<obra>`.
