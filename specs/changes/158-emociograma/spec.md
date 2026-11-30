# Spec 158 — Emociograma do efetivo

## Por quê
O SSMA quer saber, todo dia, como o efetivo está ("Como você está hoje?") e agir cedo com quem não está bem — e mostrar à
obra o indicador. Deve ser simples (um toque e assinar), para todo o efetivo sem exceção, e usar o que já existe: login do
portal (matrícula + 123456), termo LGPD, rosto cadastrado e assinatura com evidência (como o etilômetro).

## O que muda
### Colaborador — `/emociograma/<empresa>/<obra>` (também `/emociograma/<empresa>` e `/emociograma`)
- Mesmo portal do encarregado/apontador, perfil `colaborador` (`POST /portal/entrar {perfil: "colaborador"}`): entra **todo o
  efetivo ativo** (não desmobilizado/desistência); a senha é a mesma do portal (1º acesso 123456 e cria a dele). A sessão
  `colaborador` não abre as telas do encarregado nem do apontador (`_sessao`).
- Antes do primeiro registro: o termo LGPD da obra (`ColetaTermo`, enviado na hora por `POST /portal/emociograma/lgpd`, que
  chama `lgpd.registrar_aceite` sempre com o próprio colaborador) e o cadastro do rosto (`LeitorFacial` com a câmera da frente,
  `POST /portal/emociograma/rosto` → `presenca.vincular`, com a mesma regra de consentimento).
- "Olá, Nome! Como você está hoje?": Ótimo/Bom (verde), Regular (amarelo), Ruim (vermelho); o rosto (`Rosto`, SVG) muda de
  cor, de boca e de sobrancelhas, com um "pulo" na troca. Começa sem escolha (cinza) — a resposta não vem sugerida.
- Enviar = assinar: pelo rosto (comparado com o dele, `Assinar meios=['rosto']`); quem não autorizou a biometria assina na
  tela, sem prejuízo (o termo da obra garante). `POST /portal/emociograma/registrar` grava o registro e a evidência
  (`lgpd.registrar_evidencia`, origem `emociograma`; foto só com aceite; o estado **não** vai para a evidência).
- Um por pessoa por dia (o primeiro vale); depois mostra "Você já registrou hoje". App instalável pela rota.

### SSMA — `/app/emociograma` (grupo Segurança, módulo SSMA)
- Endereço para mandar ao efetivo (copiar / WhatsApp), números do dia com memória, lista com assinatura (hora, nome, função,
  equipe, estado, rosto/na tela + código da evidência, desenho), "Não responderam" (com "senha 123456") e o indicador.
- `GET /emociograma/lista[.xlsx]` só para segurança e administração (`ssma`); Excel com logos, cor do estado, assinatura
  desenhada na célula e a aba dos que não responderam.
- Notificações (papéis segurança e admin): cada **Ruim** na hora; resumo quando as respostas do dia passam de 25/50/75/100%
  do efetivo (`marco_atingido`, `texto_resumo`).

### Indicador — para todos os liberados
- `GET /emociograma/indicador` (ler): hoje (cada estado, participação, memória `emo:hoje`), últimos 14 dias empilhados, por
  setor e por equipe — grupos com menos de 3 respostas juntam em "Outros" (`agrupar`, `MIN_GRUPO`).
- Cartão "Emociograma" em `/m/indicadores` → `/m/indicadores/emociograma` (`PainelIndicador`, o mesmo do computador).

### Privacidade
Política de privacidade e Data safety atualizadas (estado do dia; nomes só para o SSMA; base: saúde e segurança do trabalho,
riscos psicossociais da NR-1).

## Ajuste (cadastro do rosto)
- Ele já entrou pela matrícula: o rosto lido pela câmera da frente é cadastrado **sozinho**, sem botão de confirmar (que ficava
  abaixo da câmera, fora da tela), com os textos dele ("Lendo o seu rosto…", "Cadastrando…") em vez dos da presença ("Rosto não
  cadastrado", contagem de rostos da obra) — `LeitorFacial proprio rotuloDesconhecido`.
- Assinando pelo rosto e nada reconhecido em 8 s: "Não reconheceu o seu rosto? Cadastre de novo" → cadastra por cima e volta a
  assinar.

## Fora
Lembrete diário (push/WhatsApp), pergunta aberta ("quer falar com alguém?"), tendência por pessoa para o SSMA.
