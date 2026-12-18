// Espelho dos schemas da API (apps/api). Mantenha em sincronia com os routers.
export type TipoReferencia = 'CRONOGRAMA' | 'PQ' | 'CPU' | 'INDICES' | 'SIMOVA';

export interface Frente { codigo: string; descricao: string; ativo: boolean }
export interface OperGrupo {
  id: number; codigo: string; descricao: string; unidade_medida: string | null;
  materiais: string[]; ativo: boolean; codigo_duplicado: boolean;
}
export interface Oper {
  id: number; codigo: string; descricao: string; grupo_codigo: string; materiais: string[];
  unidade_medida: string | null; hh_prev: number | null; ativo: boolean; tarefa_codigo: string | null;
  origem: 'simova' | 'app'; pendente_envio_simova: boolean;
}
export interface Versao {
  id: number; tipo: TipoReferencia; rotulo: string; data_base: string | null; arquivo_origem: string | null;
  vigente: boolean; qtd_itens: number; carregado_por: string; carregado_em: string;
}
export interface Atividade {
  id_crono: string; atividade: string; area: string | null; status: string | null; inicio: string | null;
  fim: string | null; unid: string | null; qtd_takeoff: number | null; item_pq: string | null; composicao: string | null;
}
export interface ItemPq {
  item: string; descricao: string; unid: string | null; quantidade: number | null; pu: number | null;
  composicao: string | null; recurso_governa: string | null; coef_governa: number | null;
}
export interface IndiceEspecifico {
  codigo: string; funcao_governa: string; unid: string | null; indice_un_dia: number;
  ajudante: string | null; ajudantes_por_oficial: number | null; fonte: string | null;
}
export interface VinculoIn {
  id_crono?: string | null; item_pq?: string | null; composicao?: string | null; indice_codigo?: string | null;
  simova_grupo_codigo: string; simova_oper_codigo: string; simova_tarefa_codigo?: string | null;
  frente_codigo?: string | null; ativo?: boolean;
}
export interface Vinculo extends VinculoIn { id: number; atualizado_por: string; atualizado_em: string }
export interface VinculoResolvido {
  vinculo_id: number; id_crono: string | null; atividade: string | null; item_pq: string | null;
  descricao_pq: string | null; composicao: string | null; unid: string | null; qtd: number | null;
  recurso_governa: string | null; indice_orcado_un_dia: number | null; indice_especifico: string | null;
  hh_por_unidade: number | null; pendencias: string[];
}
export interface ComposicaoEquipe { recurso: string; tipo: 'MOD' | 'EQU'; quantidade: number }
export interface PessoaEfetivoEquipe {
  matricula: string | null; nome: string; funcao: string | null; funcao_cpu: string | null;
  situacao: SituacaoEfetivo; empresa: string; no_ultimo_arquivo: boolean;
}
export interface MembroEquipe { cracha: string; nome: string; funcao: string | null; efetivo?: PessoaEfetivoEquipe | null }
export interface Equipe {
  id: number; nome: string; frente_codigo: string | null; setor_id?: number | null; subsetor_id?: number | null; encarregado_cracha: string | null;
  encarregado_nome: string | null; jornada_horas: number; observacao: string | null; ativo: boolean;
  turno: string | null; codigo_simova: string | null; responsavel: string | null; equipamentos: string | null;
  supervisor_id?: number | null; supervisor_efetivo?: { id: number; nome: string; matricula: string | null; funcao: string | null; situacao: string } | null;
  responsavel_id?: number | null; responsavel_efetivo?: { id: number; nome: string; matricula: string | null; funcao: string | null; situacao: string } | null;
  composicao: ComposicaoEquipe[]; membros: MembroEquipe[]; composicao_efetiva: ComposicaoEquipe[]; hh_disponivel_dia: number;
  encarregado_efetivo?: PessoaEfetivoEquipe | null; fora_do_efetivo?: number;
}
export interface DiaPlano { data: string; pe: number | null; hh: number | null }
export interface ItemProgramacao {
  id: number; encarregado_cracha: string; encarregado_nome: string; grupo_codigo: string; grupo_descricao: string;
  oper_codigo: string; oper_descricao: string; frente_codigo: string; tarefa_codigo: string | null;
  observacao: string | null; data_inicio: string; data_fim: string; origem: 'cronograma' | 'pq' | 'padrao';
  status: 'rascunho' | 'aprovado' | 'exportado'; indice_hh_por_unidade: number | null; vinculo_id: number | null;
  id_crono: string | null; item_pq: string | null; composicao: string | null; versoes: Record<string, number>;
  dias: DiaPlano[];
}
export interface ItemIn {
  encarregado_cracha: string; encarregado_nome: string; grupo_codigo: string; oper_codigo: string;
  frente_codigo: string; data_inicio: string; data_fim: string; dias: DiaPlano[];
  observacao?: string | null; vinculo_id?: number | null; permitir_excesso?: boolean;
}
export interface Ocupacao { data: string; hh_disponivel: number; hh_programado: number; saldo: number; excedido: boolean }
export interface CriarItemOut { item: ItemProgramacao; hh_disponivel_dia: number; ocupacao: Ocupacao[]; avisos: string[] }

// ---- obras e acessos
export type PapelObra = 'admin' | 'planejador' | 'encarregado' | 'leitor' | 'seguranca';
export interface Obra {
  id: number; codigo: string; nome: string; contrato: string | null; cliente: string | null; ativa: boolean; criado_em: string;
  modulos_desligados?: string[];
  /** Setores contratados (spec 167); todos quando a obra não restringe. */
  setores?: string[];
}
export interface MinhaObra extends Obra {
  papel: PapelObra; paginas?: string[] | null; paginas_mobile?: string[] | null; cor?: string | null;
  /** Telas dos módulos que a obra não contratou (spec 125): somem do menu do computador e do celular. */
  telas_desligadas?: string[];
}
export interface ModuloObra { chave: string; nome: string; descricao: string; telas: string[]; setor: string }
export interface SetorObra { chave: string; nome: string; descricao: string; telas: string[]; modulos: string[]; depende_de: string[]; portais: string[] }
export interface CatalogoSetores { setores: SetorObra[]; pacotes: Record<string, string[]>; base: string[] }
export interface MarcaObra { cor: string | null; nome_contratada: string | null; nome_contratante: string | null; contratada: boolean; contratante: boolean; versao: number }
export interface ObraAdmin extends Obra { usuarios: number }
export interface Acesso {
  id: number; obra_id: number; usuario_id: string; email: string; papel: PapelObra; cracha: string | null;
  paginas?: string[] | null; paginas_mobile?: string[] | null; concedido_por: string; concedido_em: string;
}
export interface ContaAdmin {
  id: string; email: string; roles: string[]; status: string; verificado: boolean; mfa_enabled: boolean;
  created_at: string; obras: { obra: string; papel: PapelObra }[];
}

// ---- programação simplificada (spec 008)
export interface Area { id: number; local_id: number; cwa: string; codigo: string; descricao: string; ativo_codigo: string | null; tag: string | null; no_takeoff?: boolean; ordem: number; ativo: boolean }
export interface Local { id: number; codigo: string; descricao: string; ordem: number; ativo: boolean; areas: Area[] }
export interface ItemCatalogo { id: number; tipo_id: number; numero: number; codigo: string; complemento: string; descricao: string; item_pq: string | null; ativo: boolean }
/** Tipo = item da PQ vinculado ao grupo (descrição e unidade vêm da PQ vigente). */
export interface TipoCatalogo { unidade_simova?: string | null;
  id: number; grupo_id: number; numero: number; codigo: string; item_pq: string | null; descricao: string; descricao_pq: string | null;
  nome_simplificado: string | null; unidade: string | null;
  quantidade_pq: number | null; pu: number | null; na_pq_vigente: boolean; ativo: boolean; itens: ItemCatalogo[];
}
export interface LinhaPq {
  item: string; nivel: number; folha: boolean; descricao: string; unid: string | null; codigo_atividade: string | null;
  criterio: string | null; quantidade: number | null; pu: number | null; total: number | null;
  tipo: { id: number; codigo: string; grupo: string; grupo_id: number } | null; nome_simplificado: string | null;
}
export interface GrupoCatalogo { id: number; numero: number; codigo: string; descricao: string; unidade?: string | null; ativo: boolean; tipos: TipoCatalogo[] }
export interface UnidadeMedida { codigo: string; descricao: string }
export type StatusProgramacao = 'rascunho' | 'emitida' | 'concluida';
export interface ProgramacaoResumo { id: number; tipo: 'SEMANAL' | 'MENSAL'; titulo: string; inicio: string; fim: string; status: StatusProgramacao; revisao: number; linhas: number }
export interface LinhaVisao {
  id: number; n: number; area_id: number; tipo_id: number; item_simova_id: number | null;
  wbs_no_id?: number | null; wbs_codigo?: string | null; wbs_caminho?: string | null;
  /** Spec 046: CWP da linha (nível entre a área e as linhas) e os dois textos da atividade. */
  cwp?: { id: number | null; codigo: string | null; texto: string } | null; descricao_reduzida?: string; descricao_completa?: string;
  /** Spec 054: sequência (nº, ordem manual, ligações TI/II/TT/IT, janela do previsto e alertas da conferência). */
  seq?: number; ordem?: number; predecessoras?: { de: number; tipo: TipoLigacao; lag: number }[]; janela?: [string, string] | null; alertas_sequencia?: string[];
  grupo: { codigo: string; descricao: string }; codigo_simova: string; descricao: string; complemento: string | null;
  unidade: string | null; item_pq: string | null; descricao_pq: string | null; pu: number | null;
  /** Spec 079: linha de uma etapa do IWP — pu = PU do item × peso; sem avanço = só esforço (pu 0). */
  pu_item?: number | null; etapa?: { nome: string; percentual: number | null; sem_avanco: boolean } | null;
  qtd_takeoff: number | null; qtd_projeto: number | null; id_crono: string | null; atividade_crono: string | null;
  equipe_id: number | null; equipe: string | null; encarregado: string | null; cracha: string | null; observacao: string | null;
  previsto: (number | null)[]; realizado: (number | null)[]; total_previsto: number; total_realizado: number;
  calc: CalculoLinha;
  qtd_periodo: number | null; natureza: 'P' | 'O' | 'E'; responsavel: string | null; turno: string | null;
  jornada: number | null; equipe_codigo: string | null; status_crono: string | null;
  realizado_anterior: number | null; restante: number | null; ssma: Ssma;
  /** Spec 116: realizado acumulado × total do projeto e × programado do período. */
  conferencia?: ConferenciaRealizado | null;
  /** Como o previsto foi feito: botão "Pela capacidade", filling do encarregado, ou capacidade ajustada à mão. */
  modo_previsto?: ModoPrevisto;
}
export type ModoPrevisto = 'capacidade' | 'manual' | 'ajustado';
/** Técnico é um só; RAC, PTS, ART, ATA e PTO aceitam vários itens (emissões antigas podem trazer texto). */
export interface Ssma { tecnico: string | null; rac: ItensSsma; pts: ItensSsma; art: ItensSsma; pto: ItensSsma; ata: ItensSsma }
export type ItensSsma = string[] | string | null;
export const comoLista = (v: ItensSsma | undefined): string[] => (v == null ? [] : Array.isArray(v) ? v : [v]).filter(Boolean);
export interface AtividadeArvore {
  id_crono: string; atividade: string; caminho: string[]; inicio: string | null; fim: string | null;
  duracao_h: number | null; status: string | null; pct: number | null; programada_em: { id: number; titulo: string }[];
  /** Estrutura do Primavera: código e chave de ordem da WBS por nível; posição da atividade no P6. */
  wbs_codigos: string[] | null; wbs_ordem: string[] | null; ordem_p6: number | null;
}
/** Produção da linha a partir da CPU da obra (HH/un, recurso que governa, índice, capacidade da equipe). */
export interface CalculoLinha {
  composicao: string | null; descricao_composicao?: string | null; hh_un: number | null; recurso_governa: string | null;
  coef_governa?: number | null; indice_un_dia: number | null; jornada: number; capacidade_un_dia: number | null;
  capacidade_equipe?: number | null; capacidade_governa?: number | null; base_capacidade?: 'equipe' | 'governa';
  gargalo: string | null; apoio_externo: string[]; custo_unitario: number | null;
  hh_previsto: (number | null)[]; oficiais: (number | null)[]; acima_capacidade: boolean[];
  total_hh_previsto: number; total_hh_realizado: number; alertas: string[];
  /** Capacidade de cada dia (capacidade × horas do dia ÷ 9 h) e o previsto que o botão "Pela capacidade" daria. */
  fator_dia?: number[]; horas_dia?: number[]; capacidade_dia?: (number | null)[];
  capacidade_equipe_dia?: (number | null)[]; capacidade_governa_dia?: (number | null)[];
  previsto_sugerido?: (number | null)[]; total_sugerido?: number; total_capacidade?: number;
  limite_sugestao?: number | null; origem_limite?: string;
}
export interface RecursoCpuItem { recurso: string; tipo: 'MOD' | 'EQU'; coef: number; un_dia_por_pessoa: number | null }
export interface CpuDoItem {
  item: string; descricao: string | null; unid: string | null; pu: number | null; composicao: string | null;
  descricao_composicao: string | null; custo_unitario: number | null; hh_un: number | null; recurso_governa: string | null;
  coef_governa: number | null; jornada: number; indice_un_dia: number | null; recursos: RecursoCpuItem[];
}
export interface ProgramacaoVisao {
  id: number; tipo: 'SEMANAL' | 'MENSAL'; titulo: string; inicio: string; fim: string; status: StatusProgramacao; revisao: number;
  base_capacidade?: 'equipe' | 'governa';
  conclusoes?: { numero: number; concluida_por: string; concluida_em: string | null; revisada_por: string | null; motivo_revisao: string | null; revisada_em: string | null }[];
  dias: { data: string; dia: string }[]; linhas: number;
  hh_previsto_dia?: number[]; total_hh_previsto?: number; total_hh_realizado?: number;
  locais: { id: number; codigo: string; descricao: string; areas: { id: number; codigo: string; cwa: string; descricao: string; tag: string | null; linhas: LinhaVisao[] }[] }[];
  emitida_em?: string; emitida_por?: string;
}
export interface ItemPqBusca { item: string; descricao: string; unid: string | null; quantidade: number | null; cpu: string | null; qtd_tag: number | null }
export interface AtividadeBusca { id_crono: string; atividade: string; inicio: string | null; fim: string | null; status: string | null; wbs: string | null }

/** Cadastros que alimentam as listas suspensas de SSMA (segurança) e o PTO (planejamento). */
export type TipoCadastroSsma = 'TECNICO' | 'RAC' | 'PTS' | 'ART' | 'ATA' | 'PTO';
export interface AnexoSsma { id: number; nome: string; content_type: string; tamanho: number; enviado_por: string; enviado_em: string }
export interface CadastroSsma {
  id: number; tipo: TipoCadastroSsma; codigo: string; descricao: string | null; validade: string | null; ativo: boolean; em_uso: number;
  aceita_anexo: boolean; anexos: AnexoSsma[];
}

/** Efetivo da obra (chave = matrícula) e mobilização. */
export type SituacaoEfetivo = 'MOBILIZADO' | 'AGUARDANDO_CRACHA' | 'EM_PROCESSO' | 'PREVISTO' | 'AFASTADO' | 'DESMOBILIZADO' | 'DESISTENCIA';
export interface Colaborador {
  id: number; chave: string; empresa: string; matricula: string | null; cracha: string | null; nome: string;
  funcao: string | null; funcao_composicao: string | null; dp: string | null; tipo_mo: string | null;
  status_original: string | null; situacao: SituacaoEfetivo; situacao_rotulo: string; mobilizacao_prevista: string | null;
  admissao: string | null; demissao: string | null; cracha_vale: string | null; cracha_provisorio?: boolean; rac2: boolean | null; paebm: boolean | null;
  no_ultimo_arquivo: boolean; equipe_id: number | null; equipe: string | null; encarregado_de: string | null;
}
export interface ResumoEfetivo {
  total: number; ativos: number; em_mobilizacao: number; sem_equipe: number; fora_do_ultimo_arquivo: number;
  por_situacao: Partial<Record<SituacaoEfetivo, number>>; por_empresa: Record<string, number>;
  desmobilizados_em_equipe: string[]; desmobilizados_em_equipe_total?: number; desmobilizados_em_equipe_ids?: number[];
  /** spec 166: em processo/aguardando crachá/previsto já numa equipe (não é desmobilizado) */
  em_mobilizacao_em_equipe?: { id: number; nome: string; situacao: string; status_planilha: string | null }[]; em_mobilizacao_em_equipe_total?: number;
  crachas_provisorios?: number;
  desmobilizados_encarregando?: string[]; funcoes_sem_depara: number;
  ultima_importacao: { arquivo: string; em: string; resumo: Record<string, unknown> } | null;
}
export interface FuncaoDePara { funcao_chave: string; funcao: string; total: number; ativos: number; recurso: string | null; ignorar: boolean; definido: boolean; criada_na_obra?: boolean; sugestao: string | null }
export interface NoOrganograma {
  id: string; tipo: 'obra' | 'setor' | 'responsavel' | 'supervisor' | 'disciplina' | 'frente' | 'area' | 'equipe' | 'funcao'; titulo: string; detalhe: string; qtd: number;
  cor: string | null; responsavel: string | null; ref?: number | null;
  pessoas: { matricula: string; nome: string; funcao: string; situacao: string; turno: string; equipe_id?: number | null; papel?: 'membro' | 'encarregado' | null }[]; filhos: NoOrganograma[];
}
export type NivelCor = 'obra' | 'setor' | 'responsavel' | 'supervisor' | 'disciplina' | 'frente' | 'area' | 'equipe' | 'funcao';
export type CoresOrganograma = Record<NivelCor, string>;
export interface PessoaRef { id: number; nome: string; matricula: string | null; funcao: string | null; situacao: SituacaoEfetivo }
export interface DisciplinaObra { id: number; setor_id: number; nome: string; cor: string | null; ordem: number; responsavel: PessoaRef | null; equipes: { id: number; nome: string }[] }
export interface SetorObra { id: number; nome: string; cor: string | null; ordem: number; responsavel: PessoaRef | null; equipes: { id: number; nome: string }[]; disciplinas: DisciplinaObra[] }
export interface SetoresObra {
  setores: SetorObra[]; equipes: { id: number; nome: string; setor_id: number | null; subsetor_id: number | null; ativo: boolean }[];
  responsavel_geral: PessoaRef | null; cores: CoresOrganograma; cores_padrao: CoresOrganograma;
}
export interface MovimentoEfetivo { id: number; colaborador_id: number; nome: string; tipo: string; de: string | null; para: string | null; em: string }
export type TipoNoWbs = 'area' | 'cwp' | 'grupo' | 'iwp' | 'etapa';
export interface NoWbs {
  id: number; pai_id: number | null; tipo: TipoNoWbs; seq: number; codigo: string; caminho: string; titulo: string; detalhe: string;
  ativo: boolean; observacao: string | null; linhas: number; area_id: number | null; elemento: string | null; complemento: string | null;
  grupo_id: number | null; tipo_id: number | null; item_pq: string | null;
  unid?: string | null; quantidade?: number | null; qtd_takeoff?: number | null; quantidade_efetiva?: number | null;
  origem_qtd?: 'digitada' | 'take-off' | null; na_pq_vigente?: boolean; filhos: NoWbs[];
  origem?: 'manual' | 'p6'; fora_cronograma?: boolean; id_crono?: string | null; atividade_p6?: string | null;
  codigo_p6?: string | null;
  /** Spec 079: etapa do IWP — peso no valor do item; sem avanço = só esforço (HH). */
  percentual?: number | null; sem_avanco?: boolean; etapa_id?: number | null;
}
/** Resumo do .xer devolvido com a WBS de execução acrescentada. Spec 040. */
export interface ExportacaoP6 {
  projeto: string; areas_no_p6: number; areas_novas: string[]; cwps_novos: string[]; atividades_novas: string[]; iwps_sem_descricao: number;
}
export interface SincronizacaoWbs {
  atividades: number; fora_do_ramo_de_construcao: number; sem_area: string[]; sem_item_pq: number; sem_grupo: string[];
  atividades_sem_grupo: number; itens_sem_grupo: number; areas_novas: number; cwps_novos: number; grupos_novos: number;
  iwps_novos: number; iwps_atualizados: number; fora_do_cronograma: number; aviso?: string;
}

/** Desvio do Pareto semanal (motivo de item não cumprido) e causas da obra. Spec 027. */
export interface CausaDesvio { id: number; numero: number; descricao: string; ativo: boolean }
export interface Desvio {
  id: number; data: string; semana: number; programacao_id: number | null; linha_id: number | null;
  causa_id: number; causa: string | null; referencia: string | null; descricao: string; frente: string | null;
  area_id: number | null; acao: string | null; responsavel: string | null; gerencia: string | null;
  status: 1 | 2 | 3; status_nome: string | null; atividade_impactada: string | null; qtd_nao_cumprida: number | null;
  origem: 'app' | 'importado'; fotos?: number[];
}
export interface ItemNaoCumprido {
  linha_id: number; n: number; codigo_simova: string; descricao: string; area: string;
  previsto: number; realizado: number; falta: number; desvios: Desvio[];
}
export interface DesviosProgramacao { status: string; itens: ItemNaoCumprido[]; sem_causa: number; outros: Desvio[] }
export interface PainelIndicadores {
  kpis: { ppc: number | null; aderencia: number | null; carga: number | null; erro_programacao: number | null;
    erro_previsao: number | null; realizado_capacidade: number | null; eficiencia_hh: number | null;
    atividades: number; concluidas: number; classes_carga: { sobre: number; ok: number; sub: number }; desvios: number };
  por_modo: { modo: string; rotulo: string; atividades: number; aderencia: number | null; carga: number | null; erro_previsao: number | null; ppc: number | null }[];
  por_encarregado: { encarregado: string; atividades: number; ppc: number | null; aderencia: number | null; carga: number | null; erro_programacao: number | null; chave: number }[];
  semanas: { semana: number; ppc: number | null; aderencia: number | null; carga: number | null; atividades: number }[];
  pareto: { causa: string; ocorrencias: number; pct: number; pct_acumulado: number }[];
  fora_da_capacidade: { programacao_id: number; titulo: string; n_linha: number; codigo_simova: string | null; descricao: string;
    encarregado: string | null; unidade: string | null; previsto: number; capacidade: number; carga: number | null; classe: 'sobre' | 'sub'; modo: string }[];
  opcoes: { encarregados: string[]; equipes: { id: number; nome: string }[]; grupos: string[]; itens: string[]; areas: { id: number; nome: string }[] };
  memorias: Record<string, import('@/components/Obra/Calculado').MemoriaCalculo>;
}

/** Look-ahead das equipes (spec 029): blocos equipe × atividade × área no tempo. */
export interface BlocoLookahead {
  id: number; equipe_id: number | null; area_id: number; linha_id: number | null; programacao_id: number | null; programacao: string;
  plano_item_id?: number | null;
  status: string; codigo_simova: string | null; descricao: string; grupo: string | null; item_pq: string | null; unidade: string | null;
  inicio: string; fim: string; total_previsto: number; total_realizado: number | null;
  dias: { data: string; previsto: number; realizado: number | null }[]; faixa_equipe: number; faixa_area: number;
  restricoes?: { pendentes: number; vencidas: number; ids?: number[] };
}
export interface Lookahead {
  de: string; ate: string; origem?: 'programacao' | 'plano'; dias: { data: string; dia: string; semana: number }[];
  equipes: { id: number | null; nome: string; encarregado: string | null; cor: string; origem_cor: string; turno: string | null; faixas: number }[];
  areas: { id: number; codigo: string; descricao: string; local: string | null; faixas: number }[];
  blocos: BlocoLookahead[]; programacoes: { id: number; titulo: string; status: string }[];
}

/** Restrição / ação do look-ahead — aba Ações do Plano de Ação 6WLA (spec 030). */
export interface AcaoRestricao {
  id: number; numero: number; atividade: string | null; impeditivo: boolean | null; acao: string; semana: number | null;
  area_texto: string | null; area_id: number | null; referencia: string | null; reuniao: string; responsavel: string | null;
  gerencia: string | null; prazo_inicio: string | null; prazo_termino: string | null; reprogramado: string | null;
  reprogramacoes: number; conclusao: string | null; status1: 'Pendente' | 'Concluído' | 'Cancelado'; farol: 1 | 2 | 3 | 4 | null;
  status2: 'Atrasado' | 'Reprogramado' | 'No Prazo' | 'Concluído' | 'Cancelado'; seis_m: string | null; observacoes: string | null;
  linha_id: number | null; equipe_id: number | null; origem: 'app' | 'importado'; fotos?: number[];
}
export interface Ishikawa {
  total: number; pendentes: number; impeditivas: number; no_prazo: number | null; status: Record<string, number>;
  espinhas: { codigo: string | null; nome: string; pendentes: number; atrasadas: number; itens: { id: number; numero: number; acao: string; status2: string }[] }[];
  gerencia: [string, number][]; area: [string, number][]; responsavel: [string, number][]; semana: [number, number][];
  /** Gráficos do PAINEL AÇÃO (mesma conta do Excel): cada valor com a chave da memória (lista das ações). */
  graficos: Record<'status' | 'responsavel' | 'semana' | 'areas' | 'seis_m' | 'gerencia', GrupoGrafico[]>;
  memorias: Record<string, import('@/components/Obra/Calculado').MemoriaCalculo>;
}
export interface GrupoGrafico { rotulo: string; valores: Record<string, { n: number; chave: string }> }

/** Campo (mobile): o dia do encarregado. Spec 035. */
export interface LinhaCampo {
  id: number; n: number; codigo_simova: string; descricao: string; grupo: string; unidade: string | null; area: string;
  local?: string; cwp?: string | null; equipe: string | null; encarregado: string | null;
}
export interface DiaCampo {
  data: string; hoje: string; dia_semana?: string; anterior?: string; seguinte?: string; so_minha_equipe: boolean;
  programacao: { id: number; titulo: string; status: string; tipo: string; editavel: boolean; inicio: string; fim: string } | null;
  linhas: (LinhaCampo & { previsto: number | null; realizado: number | null; capacidade: number | null; previsto_periodo: number; fotos: number[];
    realizado_periodo: number; conferencia?: ConferenciaRealizado | null; desvios: { id: number; causa: string | null; descricao: string }[] })[];
  pendentes: (LinhaCampo & { data: string; dia: string; previsto: number })[];
}

/** Plano de 90 dias, 6 semanas e pull planning. Spec 043. */
export type SituacaoPlano = 'analisar' | 'restricao' | 'liberado' | 'programado';
export interface RecursoP6 { codigo: string | null; nome: string; tipo: 'mao_de_obra' | 'equipamento' | 'material' | 'outro'; qtd: number | null; restante: number | null; unid: string | null }
export interface AtividadePeriodo { id_crono: string; atividade: string; inicio: string; fim: string; status: string | null; area_id: number | null; area: string | null; caminho: string; wbs_no_id: number | null; recursos: RecursoP6[]; no_plano: boolean }
export interface RestricaoPlano { id: number; numero: number; acao: string; responsavel: string | null; prazo: string | null; status1: string; impeditivo: boolean | null; seis_m: string | null; farol: string }
export interface ItemPlano {
  id: number; numero: number; codigo: string; descricao: string; area_id: number | null; area: string | null; local: string | null;
  wbs_no_id: number | null; tipo_id: number | null; id_crono: string | null; equipe_id: number | null; equipe: string | null;
  inicio: string; fim: string; quantidade: number | null; responsavel: string | null; marco: boolean; marco_id: number | null;
  recursos: RecursoP6[]; status_crono: string | null; analisado: boolean; analisado_em: string | null; observacao: string | null; restricoes: RestricaoPlano[]; pendentes: number;
  impeditivas: number; programacoes: { id: number; titulo: string; tipo: string }[]; situacao: SituacaoPlano;
  /** Spec 081: no padrão da programação (Local → Área → CWP), com WBS, item da PQ e etapa. */
  wbs_codigo?: string | null; cwp?: { id: number | null; codigo: string | null; texto: string } | null; item_pq?: string | null; unidade?: string | null;
  etapa?: { nome: string; sem_avanco: boolean; percentual: number | null } | null;
}
export interface PlanoResposta { semanas: { inicio: string; fim: string }[]; itens: ItemPlano[]; resumo: Record<SituacaoPlano, number> }
export interface PreviaMigracao {
  programacao: { id: number; titulo: string; tipo: string; status: string; inicio: string; fim: string };
  itens: (ItemPlano & { unid: string | null; qtd_sugerida: number | null; dias_no_periodo: number; ja_na_programacao: boolean; migravel: boolean })[];
  memorias: Record<string, import('@/components/Obra/Calculado').MemoriaCalculo>;
}

export type TipoLigacao = 'TI' | 'II' | 'TT' | 'IT';

// ---- spec 087: ficha do colaborador e mobilização --------------------------------------------------------
type MemoriaCalculo = import('@/components/Obra/Calculado').MemoriaCalculo;
export interface FichaColaborador extends Colaborador {
  apelido: string | null; email_corporativo: string | null; centro_custo: string | null;
  tipo_contrato: string | null; turno: string | null; horas_dia: number | null; alojamento: string | null; folga_campo: string | null;
  fim_experiencia: string | null; brigadista: boolean; periculosidade: boolean; insalubridade: boolean;
  cnh_categoria: string | null; cnh_validade: string | null; observacoes: string | null;
  origem: string; cadastro_pendente: boolean; criado_em: string; atualizado_em: string;
}
export type EtapaMobilizacao = 'SOLICITACAO' | 'SELECAO' | 'EXAMES' | 'ASO' | 'CONTRATACAO' | 'TREINAMENTO' | 'DOCUMENTACAO_CLIENTE' | 'APROVACAO' | 'CRACHA';
export type StatusMobilizacao = 'EM_ANDAMENTO' | 'AGUARDANDO_CRACHA' | 'MOBILIZADO' | 'DESISTENCIA';
export interface AptidaoResumo { aso_libera: boolean; aso: Validade; pendentes: string[]; funcao_tem_exigencia: boolean; impedimentos: string[] }
export interface ProcessoMobilizacao {
  id: number; colaborador_id: number | null; nome: string; funcao: string | null; empresa: string; requisicao: string | null;
  necessario_em: string | null; treinamento_antes: boolean; status: StatusMobilizacao; status_rotulo: string;
  etapa_atual: EtapaMobilizacao; etapa_rotulo: string; motivo_desistencia: string | null; observacao: string | null;
  criado_por: string; criado_em: string;
  passagens: { etapa: EtapaMobilizacao; rotulo: string; entrou_em: string; saiu_em: string | null; dias: number; concluido_por: string | null; observacao: string | null }[];
  esforco: Partial<Record<EtapaMobilizacao, number>>; dias_total: number; gargalo: EtapaMobilizacao | null; atrasos: string[];
  dias_etapa_atual: number | null; atrasado_para_obra: boolean; aptidao: AptidaoResumo | null;
  vaga_id: number | null; vaga_codigo: string | null;
  treino: { dias: number | null; previsto_dias: number | null; horas: number | null; previsto_horas: number | null };
}
export interface EtapasMobilizacao {
  etapas: { etapa: EtapaMobilizacao; rotulo: string }[];
  metas: { meta: string; rotulo: string; dias: number; etapas: EtapaMobilizacao[] }[];
}
export interface MetricasMobilizacao {
  cards: Record<string, MemoriaCalculo>; processos: number; funcoes_disponiveis: string[];
  etapas: { etapa: EtapaMobilizacao; rotulo: string; agora: number; alcancaram: number; media_dias: number | null; participacao: string; memoria: MemoriaCalculo }[];
  metas: { meta: string; rotulo: string; dias_meta: number | null; media_dias: number | null; medidos: number; acima: number }[];
  funcoes: { funcao: string; processos: number; mobilizados: number; desistencias: number; lead_medio: number | null; gargalo: string | null }[];
  treinamento: { funcao: string; processos: number; media_dias: number; previsto_dias: number | null; media_horas: number; previsto_horas: number | null; desvio_dias: number | null; acima: number }[];
}

// ---- spec 088: ASOs e treinamentos ----------------------------------------------------------------------
export type Validade = 'VALIDO' | 'VENCENDO' | 'VENCIDO' | 'FALTANDO';
export interface Treinamento { id: number; nome: string; norma: string | null; validade_meses: number; carga_horaria: number | null; impeditivo: boolean; todos: boolean; ativo: boolean; funcoes: number; registros: number }
export interface ExigenciaFuncao { funcao_chave: string; funcao: string; pessoas: number; treinamentos: number[] }
export interface AsoReg {
  id: number; colaborador_id: number; nome: string | null; tipo: string; tipo_rotulo: string; data_exame: string; valido_ate: string;
  resultado: 'APTO' | 'APTO_COM_RESTRICAO' | 'INAPTO'; resultado_rotulo: string; clinica: string | null; observacao: string | null;
  situacao: Validade; dias_para_vencer: number;
}
export interface RegistroTreinamento { id: number; colaborador_id: number; nome: string | null; treinamento_id: number; treinamento: string | null; realizado_em: string; valido_ate: string | null; entidade: string | null; observacao: string | null; situacao: Validade }
export interface CelulaMatriz { situacao: Validade; valido_ate: string | null; realizado_em: string | null; impeditivo: boolean }
export interface MatrizTreinamentos {
  treinamentos: { id: number; nome: string; impeditivo: boolean; todos: boolean }[];
  pessoas: { id: number; nome: string; funcao: string | null; empresa: string; situacao: SituacaoEfetivo; aso: Validade; aso_valido_ate: string | null; impedida: boolean; impedimentos: string[]; celulas: Record<string, CelulaMatriz> }[];
}
export interface PessoaSeguranca {
  colaborador_id: number; nome: string; funcao: string | null; aso: Validade; aso_libera: boolean; impedida: boolean; impedimentos: string[];
  pendentes: string[]; funcao_tem_exigencia: boolean; exigidos: { id: number; nome: string; impeditivo: boolean; todos: boolean }[];
  celulas: Record<string, CelulaMatriz>; asos: AsoReg[]; registros: RegistroTreinamento[];
}
export interface IndicadoresTreinamentos {
  memorias: Record<string, MemoriaCalculo>; pessoas: number; janela: number;
  vencimentos: { colaborador_id: number; nome: string; item: string; valido_ate: string; dias: number }[];
  por_treinamento: ({ id: number; nome: string; impeditivo: boolean; exigidos: number } & Record<Validade, number>)[];
}

// ---- spec 089: funções de contratação, vagas e treinamento previsto em contrato -------------------------
export interface FuncaoContratacao { funcao_chave: string; funcao: string; recurso: string | null; pessoas: number; criada_na_obra: boolean }
export type SituacaoVaga = 'ABERTA' | 'EM_ATENDIMENTO' | 'PREENCHIDA' | 'CANCELADA';
export interface VagaContratacao {
  id: number; codigo: string; funcao: string; funcao_chave: string; empresa: string; quantidade: number; necessario_em: string | null;
  destino: string | null; solicitante: string | null; justificativa: string | null; aberta_por: string; aberta_em: string;
  cancelada_em: string | null; motivo_cancelamento: string | null; situacao: SituacaoVaga; situacao_rotulo: string;
  mobilizados: number; em_processo: number; desistencias: number; saldo: number; dias_aberta: number; atrasada: boolean;
  processos: { id: number; nome: string; status: StatusMobilizacao; etapa_atual: EtapaMobilizacao }[];
}
export interface VagasResposta { vagas: VagaContratacao[]; memorias: Record<string, MemoriaCalculo> }
export interface TreinamentoPrevisto { funcao_chave: string; funcao: string; pessoas: number; em_mobilizacao: boolean; dias: number | null; horas: number | null; clausula: string | null; horas_sugeridas: number | null }

/** Spec 116: conferência do realizado acumulado (feito antes + período) com o projeto e o programado do período. */
export interface ConferenciaRealizado {
  situacao: 'sem_projeto' | 'em_andamento' | 'concluiu' | 'acima_do_projeto';
  acumulado: number; feito_antes: number; realizado_periodo: number;
  qtd_projeto: number | null; saldo_projeto: number | null; programado_periodo: number | null;
  acima_do_programado: boolean; percentual_projeto: number | null; mensagem?: string;
}

/** Spec 116: linha de outra programação vista antes de importar. */
export interface LinhaImportacao {
  id: number; local: string; area: string; codigo_simova: string; descricao: string; cwp: string | null; unidade: string | null;
  equipe: string | null; encarregado: string | null; qtd_projeto: number | null; programado_periodo: number | null;
  realizado_periodo: number; restante: number | null; saldo_periodo: number | null; situacao: 'entra' | 'ja_esta' | 'concluida';
}
