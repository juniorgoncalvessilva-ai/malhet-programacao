import type { MemoriaCalculo } from '@/components/Obra/Calculado';
import type { NoOrganograma } from '@/lib/api/types';
import type { DiaObra } from '@/lib/presenca/dia';

/**
 * Modelo do organograma gerencial (spec 156): a árvore do organograma por setor reduzida à liderança. Obra → dono do setor →
 * responsáveis/supervisores; as equipes ficam resumidas em grupos (a disciplina, ou "Equipes" quando estão direto no líder).
 * Os números de pessoas são os do organograma (pessoas distintas do ramo, líderes incluídos); a presença de hoje soma as
 * equipes do ramo em GET /presenca/dia.
 */
export const SOLTOS = ['Sem setor', 'Sem equipe', 'Em mobilização'] as const;
export const COR_PADRAO = '#1F4E8C';

export interface EquipeRef { id: number | null; nome: string; encarregado: string | null; qtd: number }
export interface GrupoG { chave: string; titulo: string; cor: string | null; responsavel: string | null; equipes: EquipeRef[]; pessoas: number }
export interface RamoG {
  id: string; tipo: 'obra' | 'setor' | 'responsavel' | 'supervisor'; nome: string | null; papel: string | null; setor: string | null;
  cor: string; pessoas: number; filhos: RamoG[]; grupos: GrupoG[]; equipes: EquipeRef[]; vazio?: boolean;
}
export interface Presente { presentes: number; total: number; faltas: number; equipes: { nome: string; presentes: number; total: number }[] }

export const semCracha = (nome: string | null | undefined) => (nome ?? '').replace(/^\s*\d+\s*::\s*/, '').trim();
export const iniciais = (nome: string | null | undefined) => {
  const p = semCracha(nome).split(/\s+/).filter((x) => x && !/^(d[aeo]s?|e)$/i.test(x));
  return p.length ? (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() : '—';
};
const encarregado = (detalhe: string) => { const t = detalhe.replace(/^Enc\.:\s*/, '').trim(); return t && t !== '—' ? t : null; };

function equipesDe(n: NoOrganograma, fora: EquipeRef[] = []): EquipeRef[] {
  for (const f of n.filhos) {
    if (f.tipo === 'equipe') fora.push({ id: f.ref ?? null, nome: f.titulo, encarregado: encarregado(f.detalhe), qtd: f.qtd });
    else if (f.tipo !== 'funcao') equipesDe(f, fora);
  }
  return fora;
}

function ramo(n: NoOrganograma, setor: string | null, cor: string, funcaoDe: (nome: string | null) => string | null): RamoG {
  const tipo = n.tipo === 'setor' ? 'setor' : n.tipo === 'supervisor' ? 'supervisor' : 'responsavel';
  const filhos: RamoG[] = [];
  const grupos = new Map<string, GrupoG>();
  const soltas: EquipeRef[] = [];
  const andar = (no: NoOrganograma) => {
    for (const f of no.filhos) {
      if (f.tipo === 'responsavel' || f.tipo === 'supervisor') filhos.push(ramo(f, setor, cor, funcaoDe));
      else if (f.tipo === 'disciplina') {
        const g = grupos.get(f.titulo) ?? { chave: `${n.id}|${f.titulo}`, titulo: f.titulo, cor: f.cor, responsavel: f.responsavel, equipes: [], pessoas: 0 };
        g.equipes.push(...equipesDe(f));
        g.pessoas += f.qtd;
        grupos.set(f.titulo, g);
      } else if (f.tipo === 'equipe') soltas.push(...equipesDe({ ...n, filhos: [f] }));
      else if (f.tipo !== 'funcao') andar(f);
    }
  };
  andar(n);
  const lista = [...grupos.values()].filter((g) => g.pessoas > 0 || g.equipes.length > 0);
  if (soltas.length) lista.push({ chave: `${n.id}|*`, titulo: tipo === 'setor' ? 'Equipes do setor' : 'Equipes', cor: null, responsavel: null, equipes: soltas, pessoas: soltas.reduce((s, e) => s + e.qtd, 0) });
  const nome = tipo === 'setor' ? n.responsavel : n.titulo;
  return {
    id: n.id, tipo, nome, setor, cor, pessoas: n.qtd, filhos, grupos: lista, equipes: equipesDe(n),
    papel: tipo === 'setor' ? funcaoDe(n.responsavel) ?? 'Dono do setor' : n.detalhe || (tipo === 'supervisor' ? 'Supervisor' : 'Responsável'),
  };
}

export interface Gerencial { raiz: RamoG; soltos: { titulo: string; qtd: number; equipes: number }[]; lideres: RamoG[] }

export function montarGerencial(org: NoOrganograma, funcaoDe: (nome: string | null) => string | null): Gerencial {
  const setores = org.filhos.filter((f) => f.tipo === 'setor' && (f.titulo === 'Sem setor' || !(SOLTOS as readonly string[]).includes(f.titulo)));
  const filhos = setores.filter((s) => s.titulo !== 'Sem setor' || s.qtd > 0).map((s) => {
    const r = ramo(s, s.titulo, s.titulo === 'Sem setor' ? '#6B7280' : s.cor ?? COR_PADRAO, funcaoDe);
    return s.titulo === 'Sem setor' ? { ...r, nome: null, papel: 'Equipes sem setor', vazio: true } : r;
  });
  const raiz: RamoG = {
    id: org.id, tipo: 'obra', nome: org.responsavel, papel: funcaoDe(org.responsavel) ?? 'Responsável pela obra', setor: org.titulo,
    cor: '#0B2A5B', pessoas: org.qtd, filhos, grupos: [], equipes: filhos.flatMap((f) => f.equipes),
  };
  const soltos = org.filhos.filter((f) => f.tipo === 'setor' && f.titulo !== 'Sem setor' && (SOLTOS as readonly string[]).includes(f.titulo) && f.qtd > 0)
    .map((f) => ({ titulo: f.titulo, qtd: f.qtd, equipes: equipesDe(f).length }));
  const lideres: RamoG[] = [];
  const juntar = (r: RamoG) => { if (r.nome) lideres.push(r); r.filhos.forEach(juntar); };
  juntar(raiz);
  return { raiz, soltos, lideres };
}

/** Presença de hoje de um conjunto de equipes (cada equipe uma vez). */
export function presencaDe(equipes: EquipeRef[], dia: DiaObra | undefined): Presente | null {
  if (!dia) return null;
  const por = new Map(dia.equipes.map((e) => [e.equipe_id, e]));
  const vistas = new Set<number>();
  const r: Presente = { presentes: 0, total: 0, faltas: 0, equipes: [] };
  for (const e of equipes) {
    if (e.id == null || vistas.has(e.id)) continue;
    vistas.add(e.id);
    const d = por.get(e.id);
    if (!d) continue;
    r.presentes += d.presentes; r.total += d.total; r.faltas += d.faltas ?? 0;
    r.equipes.push({ nome: e.nome, presentes: d.presentes, total: d.total });
  }
  return r.total ? r : null;
}

export const pctDe = (p: Presente | null) => (p && p.total ? Math.round((p.presentes / p.total) * 100) : null);
/** Faixa da presença: verde ≥ 90%, âmbar ≥ 75%, vermelho abaixo; cinza sem leitura. */
export const corPresenca = (pct: number | null) => (pct == null ? '#9CA3AF' : pct >= 90 ? '#15803D' : pct >= 75 ? '#B45309' : '#B91C1C');

export function memoriaPresenca(chave: string, titulo: string, p: Presente, data: string): MemoriaCalculo {
  const pct = pctDe(p) ?? 0;
  return {
    chave, titulo, valor: `${p.presentes} de ${p.total} (${pct}%)`,
    formula: 'presentes ÷ pessoas das equipes do ramo × 100 (cada equipe uma vez)',
    passos: p.equipes.slice(0, 40).map((e) => ({ descricao: e.nome, conta: `${e.presentes} de ${e.total}`, resultado: `${e.total ? Math.round((e.presentes / e.total) * 100) : 0}%`, destaque: false }))
      .concat(p.equipes.length > 40 ? [{ descricao: `… e mais ${p.equipes.length - 40} equipes`, conta: '', resultado: '', destaque: false }] : [])
      .concat([{ descricao: 'Total do ramo', conta: `${p.presentes} ÷ ${p.total} × 100`, resultado: `${pct}%`, destaque: true }]),
    fontes: [{ dado: 'Presença do dia', valor: data, origem: 'Apropriação de presença (leituras de crachá, rosto, lista e apontamento manual)', local: 'GET /presenca/dia — presentes e total por equipe' }],
    notas: p.faltas ? [`${p.faltas} falta(s) registrada(s) nessas equipes.`] : [],
  };
}

export function memoriaContagem(chave: string, titulo: string, valor: string, formula: string, itens: { descricao: string; conta: string; resultado: string }[], origem: string): MemoriaCalculo {
  return {
    chave, titulo, valor, formula,
    passos: itens.slice(0, 40).map((i) => ({ ...i, destaque: false }))
      .concat(itens.length > 40 ? [{ descricao: `… e mais ${itens.length - 40}`, conta: '', resultado: '', destaque: false }] : [])
      .concat([{ descricao: 'Total', conta: '', resultado: valor, destaque: true }]),
    fontes: [{ dado: 'Organograma por setor', valor: titulo, origem, local: 'GET /efetivo/organograma (setores, responsáveis, disciplinas e equipes)' }],
    notas: [],
  };
}
