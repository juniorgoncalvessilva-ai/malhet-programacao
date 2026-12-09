# Spec 165 — Efetivo diário (RDO) como modelo de importação do efetivo

## Pedido
Aceitar a planilha "Efetivo diário da obra" (RDO) como mais um modelo de importação do efetivo, sem descartar o padrão
anterior (EFETIVO GERAL do DP). Nela, a SITUAÇÃO de cada pessoa: PRESENTE = mobilizado e presente na obra; NOITE = turno da noite.

## Modelo
Título "EFETIVO DIÁRIO DA OBRA <código> - …", "DATA DO RDO: dd/mm/aaaa" e o cabeçalho
TIPO MO | CT - VALE | MATRÍCULA | Nomes | FUNÇÃO | EQUIVALÊNCIA RDO | SITUAÇÃO | MOTIVO / FALTA | LOCAL (OBRA).
1ª aba = efetivo próprio (matrícula = chave = crachá); aba com coluna EMPRESA = subcontratadas (empresa da linha, VALE =
crachá Vale); aba sem esse cabeçalho (quadro-resumo RDA × RH) é ignorada. O modelo é reconhecido pelo título ou pela coluna
SITUAÇÃO (o do DP tem STATUS) — `efetivo/domain/efetivo_diario.py::e_efetivo_diario`; o do DP segue em `interpretar_planilha`.

## Regras
- Estar na lista = **mobilizado**; AFASTADO = afastado. Quem tem LOCAL de outra obra (código diferente do título) não entra.
- Só atualiza o que veio: DP, admissão, demissão, RAC, PAEBM do DP ficam (`_aplicar(parcial=True)`).
- Subcontratada sem matrícula casa pelo nome com a pessoa que o DP já trouxe (mesma empresa; senão nome único entre terceiros).
- Dia do RDO (`presenca/application/planilha.py::aplicar`):
  - PRESENTE, NOITE, ABONO (crachá), HOME OFFICE → presença do dia, meio `planilha` às 23:59 (crachá/rosto do dia continua a
    leitura válida — a mais cedo vale); a falta do dia sai;
  - FALTA (motivo: atestado, férias, folga, treinamento ou "outro" com o texto), FÉRIAS, TREINAMENTO, AFASTADO → falta com o
    motivo (`presenca_falta`, por "planilha do efetivo"); crachá lido no dia prevalece; falta lançada pelo apontador fica.
  - Reimportar o mesmo dia não duplica (id_local `planilha-<data>-<id>`).
- Turno: NOITE → `colaborador.turno = Noturno`; PRESENTE → Diurno; turno escrito na ficha (Administrativo, Turno A…) fica.
- Presença da planilha não é prova: o apontador pode corrigir (falta/desmarcar); a hora não entra no gráfico de chegada.
- Resultado na tela de importação: presenças, faltas, situações, turnos, outra obra, não entendidas.

## Testes
`tests/test_efetivo_diario.py` (dados fictícios).
