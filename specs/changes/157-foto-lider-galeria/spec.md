# Spec 157 — Foto do líder no organograma gerencial, tela cheia e foto de campo pela galeria

## Por quê
1. A visão gerencial (specs 155/156) usava só iniciais; a gerência quer a foto da liderança, como no modelo, e ver o
   organograma em tela cheia (apresentação, TV da sala).
2. No campo, nem sempre dá para fotografar na hora; a pessoa quer escolher da galeria. Mas a foto da obra é prova (book,
   pleito): só vale com data e hora rastreáveis.

## O que muda
### Foto do líder (`efetivo/`)
- `efetivo_foto_lider` (obra, colaborador, arquivo, `autorizacao`, `autorizado_por`, `autorizado_em`), uma por pessoa.
- `domain/foto_lider.py`: só com `autorizado` (declaração de que a pessoa autorizou o uso no organograma — LGPD art. 7º, I),
  JPEG/PNG/WebP até 3 MB. `application/foto_lider.py`: guardar (troca apaga o arquivo antigo), listar, abrir, apagar.
- Arquivo pelo acervo (`avatar-lider`, pasta `90-pessoas`), **sensível**: fica no servidor, nunca vai à nuvem.
- Rotas: `GET /efetivo/fotos-lideres` (ler), `GET /efetivo/fotos-lideres/{id}?mini=` (ler), `POST` com `autorizado` +
  arquivo e `DELETE` (planejar).
- Tela (`components/Obra/FotoLider.tsx`): `AvatarLider` mostra a foto (opção "Fotos", lembrada no aparelho) ou as
  iniciais; quem planeja toca no círculo → cartão para escolher/tirar a foto (reduzida a 640 px no navegador, sem os dados
  do arquivo), marcar a autorização (o botão só libera marcada), trocar ou tirar (com confirmação). Pessoa achada no efetivo
  pelo nome (`pessoaDe`).
- Política de privacidade e Data safety atualizadas.

### Tela cheia
- Botão "Tela cheia" no gerencial: a página entra em tela cheia do navegador e a visão cobre a página (no iPhone, só cobre).
  Memória de cálculo, confirmar, exportar e o cartão da foto abrem por cima. Esc ou "Sair da tela cheia".

### Foto de campo pela galeria
- `TirarFotos` (todas as telas do celular) e "Fotos da atividade" do `/encarregado`: botão "Galeria" ao lado da câmera
  (várias de uma vez).
- `lib/fotos/exif.ts::dataDaFoto` lê do próprio arquivo a data/hora da câmera — DateTimeOriginal/Digitized, com o fuso
  (OffsetTimeOriginal) quando houver — antes de reduzir. Data de modificação e data do arquivo no aparelho **não** valem.
- Sem esse registro: aviso "Esta foto não pode ser registrada… (sem rastreabilidade)" e a foto não entra. Data no futuro
  também não entra.
- Com o registro: o carimbo usa essa data e hora (não a de agora) e leva a linha fixa "GALERIA · data e hora do registro da
  foto" (não editável pelo "Aa"); a miniatura mostra "GAL". Marcar na foto (Excalidraw) mantém a origem.

## Fora
Guardar a origem/data da câmera em coluna própria da foto (hoje está no carimbo), ler EXIF de PNG.
