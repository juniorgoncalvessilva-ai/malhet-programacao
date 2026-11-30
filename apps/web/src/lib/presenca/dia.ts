/** Presença do dia (GET /presenca/dia): a mesma resposta para o computador e o celular da gerência (spec 154). */
export interface FaltaDiaObra { motivo: string; rotulo: string; justificada: boolean; observacao: string | null; por: string }
export interface EmprestimoDiaObra { de_equipe: string | null; para_equipe: string; para_equipe_id: number; justificativa: string }
export interface PessoaDiaObra {
  id: number; nome: string; matricula: string | null; funcao: string | null; papel: string; presente: boolean; hora: string | null; meio: string | null;
  falta?: FaltaDiaObra | null; emprestimo?: EmprestimoDiaObra | null;
}
export interface SetorDia { id: number; nome: string; cor: string | null }
export interface EquipeDiaObra {
  equipe_id: number; nome: string; encarregado: string | null; jornada: number; total: number; presentes: number; hh_disponivel: number;
  faltas?: number; cedidos?: number; setor: SetorDia | null; pessoas: PessoaDiaObra[];
}
export interface DiaObra {
  data: string; presentes: number; nas_equipes: number; presentes_nas_equipes: number; hh_disponivel: number; equipes: EquipeDiaObra[];
  sem_equipe: PessoaDiaObra[]; faltas?: number; faltas_justificadas?: number; emprestimos?: number;
}

export const isoDia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
