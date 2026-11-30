# Spec 159 — QR code dos endereços de acesso pela matrícula

## Por quê
Os endereços do encarregado, do apontador e do emociograma são mandados por WhatsApp; na obra, um cartaz com QR code no
refeitório, na portaria ou na integração chega a quem não está no grupo.

## O que muda
- `components/Obra/QrAcesso.tsx`: botão "QR code" ao lado de "Copiar mensagem" em Acesso dos líderes (encarregado e apontador)
  e no Emociograma. Abre o cartaz (A4, 1240×1754): faixa na cor da obra com a logo da contratada (Marca da obra), título,
  empresa · obra, a chamada, o QR (biblioteca `qrcode` já usada nas etiquetas de crachá, correção M) e o passo a passo
  (matrícula; primeiro acesso 123456) com o endereço por extenso.
- "Baixar PNG" (`qr-<perfil>-<obra>.png`) e "Imprimir A4" (iframe com a imagem, `@page A4`, sem margem). Tudo no navegador.
- Conferido: o QR do cartaz decodifica (ZXing) no endereço da rota da obra.
