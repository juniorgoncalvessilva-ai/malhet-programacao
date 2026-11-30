import type { MemoriaCalculo } from '@/components/Obra/Calculado';

/** Emociograma (spec 158): o que a obra vê (indicador, só números) e o que o SSMA vê (lista com assinatura). */
export type EstadoEmo = 'bom' | 'regular' | 'ruim';
export const ORDEM_EMO: EstadoEmo[] = ['bom', 'regular', 'ruim'];
export const COR_EMO: Record<EstadoEmo, string> = { bom: '#22A447', regular: '#F2B705', ruim: '#D93025' };
export const ROTULO_EMO: Record<EstadoEmo, string> = { bom: 'Ótimo/Bom', regular: 'Regular', ruim: 'Ruim' };
type Contagem = Record<EstadoEmo, number>;
export interface IndicadorEmo {
  de: string; ate: string; efetivo: number; hoje: Contagem & { respostas: number }; periodo: Contagem & { respostas: number };
  serie: (Contagem & { data: string; respostas: number; participacao: number; pct_bom: number; pct_regular: number; pct_ruim: number })[];
  por_setor: (Contagem & { grupo: string; total: number })[]; por_equipe: (Contagem & { grupo: string; total: number })[];
  memorias: Record<string, MemoriaCalculo>;
}
export interface ItemListaEmo {
  id: number; colaborador_id: number; nome: string; matricula: string | null; funcao: string | null; equipe: string | null; setor: string | null;
  estado: EstadoEmo; rotulo: string; hora: string; meio: string; meio_rotulo: string;
  evidencia: { id: number; hash: string; tem_foto: boolean; desenho: string | null; distancia: number | null; observacao: string | null } | null;
}
export interface ListaEmo {
  data: string; efetivo: number; contagem: Contagem; respostas: number; itens: ItemListaEmo[];
  faltam: { id: number; nome: string; matricula: string | null; funcao: string | null }[]; memorias: Record<string, MemoriaCalculo>;
}
export const pctEmo = (a: number, b: number) => (b ? Math.round((a * 1000) / b) / 10 : 0);
