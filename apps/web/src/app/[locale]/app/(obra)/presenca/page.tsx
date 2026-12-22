'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, ChevronRight, FileSpreadsheet, MapPin, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useMemo, useState } from 'react';
import { Abas } from '@/components/Obra/Abas';
import { Calculado, type MemoriaCalculo } from '@/components/Obra/Calculado';
import { FaltasEmprestimos } from '@/components/Obra/FaltasEmprestimos';
import { IndicadoresPresenca } from '@/components/Obra/PresencaIndicadores';
import { Botao, Cabecalho, Campo, Chip, Indicador, Painel } from '@/components/Obra/ui';
import { useApi } from '@/hooks/programacao/useApi';
import { Link } from '@/i18n/navigation';
import { Carregando } from '@/components/Obra/Esqueleto';
import { MultiSelecao } from '@/components/Obra/MultiSelecao';
import type { EmprestimoDiaObra, FaltaDiaObra } from '@/lib/presenca/dia';

interface PessoaDia { id: number; nome: string; matricula: string | null; funcao: string | null; papel: string; presente: boolean; hora: string | null; meio: string | null; leituras?: number; falta?: FaltaDiaObra | null; emprestimo?: EmprestimoDiaObra | null;
  frente?: FrenteResumo | null; veio_de?: (FrenteResumo & { data: string }) | null }
interface FrenteResumo { id: number; codigo: string; descricao: string }
interface FrenteDia extends FrenteResumo { local: string; presentes: number; pessoas: (PessoaDia & { equipe: string | null; equipe_id?: number | null })[] }
interface Setor { id: number; nome: string; cor: string | null }
interface EquipeDia {
  equipe_id: number; nome: string; encarregado: string | null; jornada: number; total: number; presentes: number; hh_disponivel: number;
  setor: Setor | null; por_funcao: { funcao: string; presentes: number; total: number }[]; pessoas: PessoaDia[];
}
interface Dia {
  data: string; programacao: { id: number; titulo: string } | null; presentes: number; nas_equipes: number; presentes_nas_equipes: number;
  hh_disponivel: number; equipes: EquipeDia[]; sem_equipe: PessoaDia[];
  frentes?: FrenteDia[]; sem_frente?: number; mudaram_de_frente?: number;
}

const n = (x: number | null | undefined, c = 2) => (x == null ? '—' : x.toLocaleString('pt-BR', { maximumFractionDigits: c }));
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const MEIO: Record<string, string> = { nfc: 'NFC', qr: 'QR', codigo: 'código', facial: 'rosto', manual: 'manual', planilha: 'planilha do efetivo' };
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
const semCracha = (s: string | null) => (s ?? '').replace(/^\s*\d+\s*::\s*/, '');
const SEM_SETOR = 'Sem setor';
const SEM_FUNCAO = 'Sem função';
const funcaoDe = (p: PessoaDia) => (p.funcao ?? '').trim() || SEM_FUNCAO;

/** Spec 166: o cartão da equipe só com as pessoas das funções escolhidas (contagens e HH refeitos com elas). */
function soDasFuncoes(e: EquipeDia, funcoes: Set<string>): EquipeDia {
  if (!funcoes.size) return e;
  const pessoas = e.pessoas.filter((p) => funcoes.has(funcaoDe(p)));
  const presentes = pessoas.filter((p) => p.presente).length;
  const por = new Map<string, { funcao: string; presentes: number; total: number }>();
  for (const p of pessoas) {
    const f = funcaoDe(p); const x = por.get(f) ?? { funcao: f, presentes: 0, total: 0 };
    x.total += 1; if (p.presente) x.presentes += 1; por.set(f, x);
  }
  return { ...e, pessoas, total: pessoas.length, presentes, hh_disponivel: presentes * e.jornada, por_funcao: [...por.values()] };
}

const memHH = (e: EquipeDia): MemoriaCalculo => ({
  chave: 'hh', titulo: `HH disponível · ${e.nome}`, valor: `${n(e.hh_disponivel)} h`, formula: 'presentes × jornada da equipe',
  passos: [{ descricao: 'Presentes no dia', conta: `${e.presentes} pessoa(s) com leitura de presença`, resultado: String(e.presentes), destaque: false },
    { descricao: 'HH disponível', conta: `${e.presentes} × ${n(e.jornada)} h`, resultado: `${n(e.hh_disponivel)} h`, destaque: true }],
  fontes: [{ dado: 'Presença', valor: String(e.presentes), origem: 'Leituras de crachá/rosto/lista no app de campo', local: 'Apropriação' },
    { dado: 'Jornada', valor: `${n(e.jornada)} h`, origem: 'Cadastro da equipe', local: e.nome }],
  notas: ['Presente = pelo menos uma leitura da pessoa no dia.'],
});
const memGrupo = (nome: string, eqs: EquipeDia[], d: Dia | null): MemoriaCalculo => {
  const pres = eqs.reduce((a, e) => a + e.presentes, 0); const tot = eqs.reduce((a, e) => a + e.total, 0);
  const hh = eqs.reduce((a, e) => a + e.hh_disponivel, 0);
  return {
    chave: 'grupo', titulo: d ? 'Presentes nas equipes' : `Presentes · ${nome}`, valor: `${pres} de ${tot}`, formula: 'Σ presentes das equipes ÷ Σ efetivo das equipes',
    passos: [...eqs.map((e) => ({ descricao: e.nome, conta: `${e.presentes} de ${e.total} · ${n(e.hh_disponivel)} HH`, resultado: `${e.presentes}/${e.total}`, destaque: false })),
      { descricao: 'Total', conta: `${pres} de ${tot} · ${n(hh)} HH`, resultado: tot ? `${n((pres / tot) * 100, 1)}%` : '—', destaque: true }],
    fontes: [{ dado: 'Presença', valor: String(pres), origem: 'Apropriação (app de campo)', local: '1ª leitura de cada pessoa no dia' },
      { dado: 'Efetivo', valor: String(tot), origem: 'Cadastro de Equipes', local: 'encarregado + membros ativos' }],
    notas: d ? ['Pessoa que está em duas equipes conta uma vez no total da obra.'] : [],
  };
};

/** Presença do dia (specs 063 e 071): equipes agrupadas por setor em cartões compactos e a aba de indicadores. */
export default function PresencaDiaPage() {
  const [aba, setAba] = useState<'equipes' | 'indicadores' | 'faltas'>('equipes');
  return (
    <>
      <Cabecalho eyebrow="Efetivo · apropriação" cor="var(--m-proc-executar)" titulo="Presença do dia"
        acoes={<Link href="/app/efetivo/identificacao" className="text-[13px] font-semibold text-m-accent underline">Crachá e rosto</Link>} />
      <Abas rotulo="Presença" ativa={aba} onTrocar={setAba} abas={[{ chave: 'equipes', titulo: 'Equipes' }, { chave: 'indicadores', titulo: 'Indicadores' }, { chave: 'faltas', titulo: 'Faltas e empréstimos' }]} />
      {aba === 'equipes' ? <Equipes /> : aba === 'indicadores' ? <IndicadoresPresenca /> : <FaltasEmprestimos />}
    </>
  );
}

function Equipes() {
  const api = useApi();
  const [data, setData] = useState(hoje());
  const [busca, setBusca] = useState('');
  const [baixando, setBaixando] = useState(false);
  const [filtro, setFiltro] = useState<'todas' | 'faltas' | 'completas'>('todas');
  const [aberta, setAberta] = useState<Set<number>>(new Set());
  const [funcoes, setFuncoes] = useState<string[]>([]);
  const [vista, setVista] = useState<'equipes' | 'funcao' | 'frente'>('equipes');
  const fSel = useMemo(() => new Set(funcoes), [funcoes]);
  const q = useQuery({ queryKey: ['presenca', 'dia', data], queryFn: () => api.get<Dia>(`/presenca/dia?data=${data}`) });
  const d = q.data;
  const alternar = (id: number) => setAberta((s) => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x; });

  const grupos = useMemo(() => {
    const t = busca.trim().toLowerCase();
    const eqs = (d?.equipes ?? []).map((e) => soDasFuncoes(e, fSel)).filter((e) => e.total)
      .filter((e) => filtro === 'todas' || (filtro === 'faltas' ? e.presentes < e.total : e.presentes === e.total))
      .filter((e) => !t || [e.nome, e.encarregado, e.setor?.nome, ...e.pessoas.map((p) => p.nome)].some((x) => (x ?? '').toLowerCase().includes(t)));
    const m = new Map<string, { setor: Setor | null; equipes: EquipeDia[] }>();
    for (const e of eqs) {
      const k = e.setor?.nome ?? SEM_SETOR;
      if (!m.has(k)) m.set(k, { setor: e.setor, equipes: [] });
      m.get(k)!.equipes.push(e);
    }
    return [...m.entries()].sort(([a], [b]) => (a === SEM_SETOR ? 1 : b === SEM_SETOR ? -1 : a.localeCompare(b, 'pt-BR')));
  }, [d, busca, filtro, fSel]);
  // presentes sem equipe seguem a função e a busca (nome ou função) — o filtro vale para a tela toda
  const semEquipe = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return (d?.sem_equipe ?? []).filter((p) => (!fSel.size || fSel.has(funcaoDe(p)))
      && (!t || [p.nome, p.funcao].some((x) => (x ?? '').toLowerCase().includes(t))));
  }, [d, busca, fSel]);
  const filtrando = fSel.size > 0 || !!busca.trim();
  // funções do dia (nas equipes e presentes sem equipe) com quantas pessoas cada uma tem — opções do filtro
  const opcoesFuncao = useMemo(() => {
    const c = new Map<string, number>();
    for (const p of [...(d?.equipes ?? []).flatMap((e) => e.pessoas), ...(d?.sem_equipe ?? [])]) c.set(funcaoDe(p), (c.get(funcaoDe(p)) ?? 0) + 1);
    return [...c.entries()].sort(([a], [b]) => (a === SEM_FUNCAO ? 1 : b === SEM_FUNCAO ? -1 : a.localeCompare(b, 'pt-BR')))
      .map(([f, q]) => ({ valor: f, rotulo: `${f} (${q})` }));
  }, [d]);
  const todasAbertas = grupos.length > 0 && grupos.every(([, g]) => g.equipes.every((e) => aberta.has(e.equipe_id)));

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <Campo rotulo="Dia" type="date" value={data} onChange={(e) => setData(e.target.value)} />
        <Botao variante="secundario" disabled={baixando} title="Chamada de campo no modelo da obra: por equipe, a semana até este dia (P/F/E), informações adicionais, resumo e o efetivo geral do dia"
          onClick={async () => {
            setBaixando(true);
            try { await api.download(`/presenca/chamada.xlsx?data=${data}`, `CHAMADA_DE_CAMPO_${data}.xlsx`); }
            catch (e) { toast.error((e as Error).message); } finally { setBaixando(false); }
          }}><FileSpreadsheet size={16} /> {baixando ? 'Gerando…' : 'Chamada de campo (Excel)'}</Botao>
        <label className="relative flex min-w-[220px] flex-1 flex-col gap-1.5 md:max-w-[320px]">
          <span className="text-[13px] font-medium text-m-text-secondary">Buscar equipe ou pessoa</span>
          <Search size={15} className="pointer-events-none absolute bottom-3 left-3 text-m-text-muted" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, encarregado, setor…"
            className="h-10 rounded-m-md border border-m-stroke bg-m-surface-field pl-9 pr-3 text-[14px] outline-none focus:border-m-accent" />
        </label>
        <div className="flex flex-wrap gap-1.5 pb-1">
          <Chip ativo={filtro === 'todas'} onClick={() => setFiltro('todas')}>Todas</Chip>
          <Chip ativo={filtro === 'faltas'} onClick={() => setFiltro('faltas')}>Com ausentes</Chip>
          <Chip ativo={filtro === 'completas'} onClick={() => setFiltro('completas')}>Completas</Chip>
          <Chip ativo={vista === 'funcao'} onClick={() => setVista(vista === 'funcao' ? 'equipes' : 'funcao')}>Por função</Chip>
          <Chip ativo={vista === 'frente'} onClick={() => setVista(vista === 'frente' ? 'equipes' : 'frente')}>Por frente</Chip>
          <Chip onClick={() => setAberta(todasAbertas ? new Set() : new Set(grupos.flatMap(([, g]) => g.equipes.map((e) => e.equipe_id))))}>
            {todasAbertas ? 'Recolher nomes' : 'Mostrar nomes'}</Chip>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-m-text-secondary">Função</span>
          <MultiSelecao rotulo="função" valor={funcoes} opcoes={opcoesFuncao} onChange={setFuncoes} comNa={false} largura="w-[260px]" />
          {funcoes.length > 0 && <button type="button" onClick={() => setFuncoes([])} className="self-start text-[12px] font-semibold text-m-accent">Todas as funções</button>}
        </div>
      </div>
      {d && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Indicador rotulo="Presentes" valor={d.presentes} detalhe="pessoas com leitura no dia" />
          <Indicador rotulo="Nas equipes" valor={<Calculado chave="grupo" memoria={() => memGrupo('obra', d.equipes.filter((e) => e.total), d)}>{`${d.presentes_nas_equipes} de ${d.nas_equipes}`}</Calculado>}
            detalhe={d.nas_equipes ? `${n((d.presentes_nas_equipes / d.nas_equipes) * 100, 1)}% do efetivo` : undefined} />
          <Indicador rotulo="HH disponível" valor={`${n(d.hh_disponivel)} h`} detalhe="presentes × jornada" />
          <Indicador rotulo="Presentes sem equipe" valor={filtrando ? `${semEquipe.length} de ${d.sem_equipe.length}` : d.sem_equipe.length}
            detalhe={filtrando ? 'com o filtro' : undefined} tom={semEquipe.length ? 'atencao' : undefined} />
        </div>
      )}
      {q.isLoading && <Carregando />}
      {d && !d.presentes && <Painel titulo="Ninguém registrado"><p className="text-[13px] text-m-text-muted">Nenhuma leitura de presença neste dia. As leituras entram pelo app de campo (botão Presença) e sobem quando o celular tem internet.</p></Painel>}
      {d && !grupos.length && d.presentes > 0 && <p className="text-[13px] text-m-text-muted">Nenhuma equipe com esse filtro.</p>}

      {vista === 'funcao' && d && <PorFuncao grupos={grupos} />}
      {vista === 'frente' && d && <PorFrente d={d} data={data} busca={busca} funcoes={fSel} />}

      {vista === 'equipes' && grupos.map(([nome, g]) => {
        const pres = g.equipes.reduce((a, e) => a + e.presentes, 0); const tot = g.equipes.reduce((a, e) => a + e.total, 0);
        const hh = g.equipes.reduce((a, e) => a + e.hh_disponivel, 0);
        const cor = g.setor?.cor ?? 'var(--m-stroke)';
        return (
          <section key={nome} aria-label={`Setor ${nome}`} className="flex flex-col gap-2.5">
            <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-m-stroke-subtle pb-1.5">
              <span className="h-3 w-3 rounded-full" style={{ background: cor }} aria-hidden />
              <h2 className="text-[15px] font-semibold text-m-text-primary">{nome}</h2>
              <span className="text-[13px] text-m-text-muted">{g.equipes.length} equipe(s) ·{' '}
                <Calculado chave="grupo" memoria={() => memGrupo(nome, g.equipes, null)}>{`${pres} de ${tot} presentes`}</Calculado> · {n(hh)} HH</span>
            </header>
            <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
              {g.equipes.map((e) => <CartaoEquipe key={e.equipe_id} e={e} cor={cor} aberta={aberta.has(e.equipe_id)} onAlternar={() => alternar(e.equipe_id)} />)}
            </div>
          </section>
        );
      })}

      {vista !== 'frente' && d && semEquipe.length > 0 && (
        <section aria-label="Presentes sem equipe" className="flex flex-col gap-2">
          <header className="flex items-center gap-3 border-b border-m-stroke-subtle pb-1.5">
            <h2 className="text-[15px] font-semibold text-m-warning">Presentes sem equipe</h2>
            <span className="text-[13px] text-m-text-muted">{semEquipe.length}{filtrando ? ` de ${d.sem_equipe.length}` : ''} pessoa(s) — coloque numa equipe pelo organograma</span>
          </header>
          <ul className="grid gap-x-6 gap-y-0.5 text-[13px] md:grid-cols-2 xl:grid-cols-3">
            {semEquipe.map((p) => <li key={p.id} className="truncate">{p.nome} <span className="text-m-text-muted">· {p.funcao ?? '—'} · {hora(p.hora)}</span></li>)}
          </ul>
        </section>
      )}
    </>
  );
}

function CartaoEquipe({ e, cor, aberta, onAlternar }: { e: EquipeDia; cor: string; aberta: boolean; onAlternar: () => void }) {
  const pct = e.total ? e.presentes / e.total : 0;
  const tom = e.presentes === e.total ? 'text-m-success' : e.presentes ? 'text-m-warning' : 'text-m-danger';
  const barra = e.presentes === e.total ? 'var(--m-success)' : e.presentes ? 'var(--m-warning)' : 'var(--m-danger)';
  const ausentes = e.pessoas.filter((p) => !p.presente);
  return (
    <article className="flex flex-col gap-2 rounded-m-carimbo border border-m-stroke-subtle border-l-4 bg-m-surface-raised px-3.5 py-3" style={{ borderLeftColor: cor }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-[14px] font-semibold text-m-text-primary" title={e.nome}>{e.nome}</h3>
          {e.encarregado && <p className="truncate text-[12px] text-m-text-muted">Enc. {semCracha(e.encarregado)}</p>}
        </div>
        <div className="shrink-0 text-right">
          <span className={`text-[18px] font-semibold tabular-nums leading-6 ${tom}`}>{e.presentes}<span className="text-[13px] font-normal text-m-text-muted">/{e.total}</span></span>
          <span className="block text-[12px] text-m-text-muted"><Calculado chave="hh" memoria={() => memHH(e)}>{`${n(e.hh_disponivel)} HH`}</Calculado></span>
        </div>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-m-row" role="progressbar" aria-valuemin={0} aria-valuemax={e.total} aria-valuenow={e.presentes} aria-label={`${e.presentes} de ${e.total} presentes`}>
        <div className="h-full rounded-full" style={{ width: `${pct * 100}%`, background: barra }} />
      </div>
      <div className="flex flex-wrap gap-1">
        {e.por_funcao.map((f) => (
          <span key={f.funcao} className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ${f.presentes === f.total ? 'bg-m-success-subtle text-m-success' : 'bg-m-warning-subtle text-m-warning'}`}>{f.presentes}/{f.total} {f.funcao}</span>
        ))}
      </div>
      {!aberta && ausentes.length > 0 && ausentes.length <= 3 && (
        <p className="truncate text-[12px] text-m-danger" title={ausentes.map((p) => p.nome).join(', ')}>Ausente: {ausentes.map((p) => p.nome.split(' ')[0]).join(', ')}</p>
      )}
      <button type="button" onClick={onAlternar} aria-expanded={aberta} className="flex items-center gap-1 self-start text-[12.5px] font-semibold text-m-accent">
        {aberta ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{aberta ? 'Esconder nomes' : `Ver ${e.total} nome(s)`}
      </button>
      {aberta && (
        <ul className="flex flex-col text-[12.5px]">
          {e.pessoas.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 border-t border-m-stroke-subtle py-1">
              <span className="min-w-0 truncate"><b className={p.presente ? 'font-semibold text-m-text-primary' : 'font-normal text-m-text-muted'}>{p.nome}</b>{' '}
                <span className="text-[11.5px] text-m-text-muted">{[p.funcao, p.papel === 'encarregado' && 'enc.'].filter(Boolean).join(' · ')}</span></span>
              <span className={`shrink-0 text-[11.5px] font-semibold ${p.presente ? 'text-m-success' : 'text-m-danger'}`}
                title={(p.leituras ?? 1) > 1 ? `${p.leituras} leituras — vale a 1ª` : undefined}>
                {p.presente ? `${p.meio === 'planilha' ? '' : `${hora(p.hora)} · `}${MEIO[p.meio ?? ''] ?? p.meio}${(p.leituras ?? 1) > 1 ? ` ×${p.leituras}` : ''}` : 'ausente'}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

// ---- spec 166: funções por equipe e os apontamentos do dia -------------------------------------------------------
type Apontamento = 'presente' | 'emprestado' | 'falta' | 'sem';
const apontamentoDe = (p: PessoaDia): Apontamento => (p.presente ? (p.emprestimo ? 'emprestado' : 'presente') : p.falta ? 'falta' : 'sem');
interface LinhaFuncao { equipe: EquipeDia; pessoas: PessoaDia[]; presentes: number; emprestados: number; faltas: number; justificadas: number; sem: number }

function contar(equipe: EquipeDia, pessoas: PessoaDia[]): LinhaFuncao {
  const a = pessoas.map(apontamentoDe);
  return { equipe, pessoas, presentes: a.filter((x) => x === 'presente' || x === 'emprestado').length, emprestados: a.filter((x) => x === 'emprestado').length,
    faltas: a.filter((x) => x === 'falta').length, justificadas: pessoas.filter((p) => !p.presente && p.falta?.justificada).length, sem: a.filter((x) => x === 'sem').length };
}

const memFuncao = (funcao: string, linhas: LinhaFuncao[]): MemoriaCalculo => {
  const t = linhas.reduce((x, l) => ({ tot: x.tot + l.pessoas.length, pres: x.pres + l.presentes, f: x.f + l.faltas, sem: x.sem + l.sem }), { tot: 0, pres: 0, f: 0, sem: 0 });
  return {
    chave: 'funcao', titulo: `${funcao} · apontamentos do dia`, valor: `${t.pres} de ${t.tot}`, formula: 'presentes + faltas + sem apontamento = efetivo da função',
    passos: [...linhas.map((l) => ({ descricao: l.equipe.nome, conta: `${l.presentes} presente(s) · ${l.faltas} falta(s) · ${l.sem} sem apontamento`, resultado: `${l.presentes}/${l.pessoas.length}`, destaque: false })),
      { descricao: 'Total da função', conta: `${t.pres} + ${t.f} + ${t.sem} = ${t.tot}`, resultado: t.tot ? `${n((t.pres / t.tot) * 100, 1)}%` : '—', destaque: true }],
    fontes: [{ dado: 'Presença', valor: String(t.pres), origem: 'Leituras do dia (crachá, rosto, lista, planilha do efetivo)', local: '1ª leitura válida de cada pessoa' },
      { dado: 'Faltas', valor: String(t.f), origem: 'Faltas apontadas (apontador ou planilha do efetivo diário)', local: 'motivo de cada falta' },
      { dado: 'Função', valor: funcao, origem: 'Efetivo (função do DP)', local: 'membros e encarregado das equipes' }],
    notas: ['Emprestado = presente trabalhando em outra equipe; continua contando na equipe dele.', 'Sem apontamento = nem leitura de presença nem falta lançada no dia.'],
  };
};

const ROTULO_AP: Record<Apontamento, string> = { presente: 'presente', emprestado: 'emprestado', falta: 'falta', sem: 'sem apontamento' };
const COR_AP: Record<Apontamento, string> = { presente: 'text-m-success', emprestado: 'text-m-accent', falta: 'text-m-warning', sem: 'text-m-danger' };

/** Tabela Função → equipes: efetivo, presentes, faltas (com motivo), emprestados e quem ficou sem apontamento. */
function PorFuncao({ grupos }: { grupos: [string, { setor: Setor | null; equipes: EquipeDia[] }][] }) {
  const [aberta, setAberta] = useState<string | null>(null);
  const funcoes = useMemo(() => {
    const m = new Map<string, LinhaFuncao[]>();
    for (const [, g] of grupos) for (const e of g.equipes) {
      const porF = new Map<string, PessoaDia[]>();
      for (const p of e.pessoas) { const f = funcaoDe(p); porF.set(f, [...(porF.get(f) ?? []), p]); }
      for (const [f, ps] of porF) m.set(f, [...(m.get(f) ?? []), contar(e, ps)]);
    }
    return [...m.entries()].sort(([a], [b]) => (a === SEM_FUNCAO ? 1 : b === SEM_FUNCAO ? -1 : a.localeCompare(b, 'pt-BR')));
  }, [grupos]);
  if (!funcoes.length) return <p className="text-[13px] text-m-text-muted">Nenhuma pessoa com esse filtro.</p>;
  const th = 'px-2.5 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-m-text-muted';
  const tdN = 'px-2.5 py-1.5 text-right tabular-nums';
  return (
    <Painel titulo="Quais funções cada equipe tem e o que foi apontado?">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-[13px]">
          <thead><tr className="border-b border-m-stroke-subtle">
            <th className={th}>Função / equipe</th><th className={`${th} text-right`}>Efetivo</th><th className={`${th} text-right`}>Presentes</th>
            <th className={`${th} text-right`}>Faltas</th><th className={`${th} text-right`}>Emprestados</th><th className={`${th} text-right`}>Sem apontamento</th>
          </tr></thead>
          <tbody>
            {funcoes.map(([f, linhas]) => {
              const tot = linhas.reduce((a, l) => a + l.pessoas.length, 0); const pres = linhas.reduce((a, l) => a + l.presentes, 0);
              const fal = linhas.reduce((a, l) => a + l.faltas, 0); const emp = linhas.reduce((a, l) => a + l.emprestados, 0);
              const sem = linhas.reduce((a, l) => a + l.sem, 0);
              return [
                <tr key={f} className="border-t border-m-stroke-subtle bg-m-row">
                  <td className="px-2.5 py-2 font-semibold text-m-text-primary">{f} <span className="font-normal text-m-text-muted">· {linhas.length} equipe(s)</span></td>
                  <td className={`${tdN} font-semibold`}>{tot}</td>
                  <td className={`${tdN} font-semibold text-m-success`}><Calculado chave="funcao" memoria={() => memFuncao(f, linhas)}>{String(pres)}</Calculado></td>
                  <td className={`${tdN} font-semibold ${fal ? 'text-m-warning' : ''}`}>{fal}</td>
                  <td className={`${tdN} font-semibold`}>{emp}</td>
                  <td className={`${tdN} font-semibold ${sem ? 'text-m-danger' : ''}`}>{sem}</td>
                </tr>,
                ...linhas.map((l) => {
                  const k = `${f}|${l.equipe.equipe_id}`;
                  const motivos = [...new Set(l.pessoas.filter((p) => !p.presente && p.falta).map((p) => p.falta!.rotulo))];
                  return [
                    <tr key={k} className="border-t border-m-stroke-subtle">
                      <td className="px-2.5 py-1.5 pl-6">
                        <button type="button" onClick={() => setAberta(aberta === k ? null : k)} aria-expanded={aberta === k}
                          className="flex items-center gap-1 text-left text-m-text-secondary hover:text-m-accent">
                          {aberta === k ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{l.equipe.nome}
                          {l.equipe.encarregado && <span className="text-[11.5px] text-m-text-muted">· Enc. {semCracha(l.equipe.encarregado)}</span>}
                        </button>
                      </td>
                      <td className={tdN}>{l.pessoas.length}</td>
                      <td className={`${tdN} text-m-success`}>{l.presentes}</td>
                      <td className={`${tdN} ${l.faltas ? 'text-m-warning' : 'text-m-text-muted'}`} title={motivos.join(', ') || undefined}>
                        {l.faltas}{l.faltas > 0 && <span className="block text-[11px]">{l.justificadas} justificada(s)</span>}</td>
                      <td className={`${tdN} text-m-text-muted`}>{l.emprestados}</td>
                      <td className={`${tdN} ${l.sem ? 'text-m-danger' : 'text-m-text-muted'}`}>{l.sem}</td>
                    </tr>,
                    aberta === k && (
                      <tr key={`${k}-nomes`}><td colSpan={6} className="px-2.5 pb-2 pl-10">
                        <ul className="grid gap-x-6 text-[12.5px] md:grid-cols-2">
                          {l.pessoas.map((p) => {
                            const a = apontamentoDe(p);
                            const det = a === 'falta' ? `${p.falta!.rotulo}${p.falta!.observacao ? ` — ${p.falta!.observacao}` : ''}`
                              : a === 'emprestado' ? `em ${p.emprestimo!.para_equipe}` : a === 'presente' ? (p.meio === 'planilha' ? MEIO.planilha : `${hora(p.hora)} · ${MEIO[p.meio ?? ''] ?? p.meio ?? ''}`) : '';
                            return (
                              <li key={p.id} className="flex justify-between gap-2 border-t border-m-stroke-subtle py-1">
                                <span className="truncate">{p.nome}</span>
                                <span className={`shrink-0 text-[11.5px] font-semibold ${COR_AP[a]}`}>{ROTULO_AP[a]}{det && <span className="font-normal text-m-text-muted"> · {det}</span>}</span>
                              </li>
                            );
                          })}
                        </ul>
                      </td></tr>
                    ),
                  ];
                }),
              ];
            })}
          </tbody>
        </table>
      </div>
    </Painel>
  );
}

// ---- spec 168: frente de serviço do dia e quem mudou de frente ---------------------------------------------------

interface MovimentoFrente {
  colaborador_id: number; nome: string; funcao: string | null; equipe: string | null;
  de_data: string; de: FrenteResumo | null; para_data: string; para: FrenteResumo | null; dias: number;
}
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const rotFrente = (f: FrenteResumo | null | undefined) => (f ? `${f.codigo} · ${f.descricao}` : '—');

function PorFrente({ d, data, busca, funcoes }: { d: Dia; data: string; busca: string; funcoes: Set<string> }) {
  const api = useApi();
  const de = useMemo(() => { const x = new Date(`${data}T12:00:00`); x.setDate(x.getDate() - 6); return x.toISOString().slice(0, 10); }, [data]);
  const mq = useQuery({ queryKey: ['presenca', 'movimentos-frente', de, data], queryFn: () => api.get<{ movimentos: MovimentoFrente[]; memoria: MemoriaCalculo }>(`/presenca/movimentos-frente?de=${de}&ate=${data}`) });
  const t = busca.trim().toLowerCase();
  const passa = (p: PessoaDia & { equipe?: string | null }) => (!funcoes.size || funcoes.has(funcaoDe(p)))
    && (!t || [p.nome, p.funcao, p.equipe].some((x) => (x ?? '').toLowerCase().includes(t)));
  const locais = useMemo(() => {
    const m = new Map<string, (FrenteDia & { vistos: FrenteDia['pessoas'] })[]>();
    for (const f of d.frentes ?? []) {
      const vistos = f.pessoas.filter(passa);
      if (!vistos.length && (t || funcoes.size)) continue;
      m.set(f.local, [...(m.get(f.local) ?? []), { ...f, vistos }]);
    }
    return [...m.entries()];
  }, [d, t, funcoes]); // eslint-disable-line react-hooks/exhaustive-deps
  // presentes sem frente: das equipes e sem equipe (a pessoa aparece uma vez)
  const semFrente = useMemo(() => {
    const vistos = new Map<number, PessoaDia & { equipe: string | null }>();
    for (const e of d.equipes) for (const p of e.pessoas) if (p.presente && !p.frente && !vistos.has(p.id)) vistos.set(p.id, { ...p, equipe: e.nome });
    for (const p of d.sem_equipe) if (!p.frente && !vistos.has(p.id)) vistos.set(p.id, { ...p, equipe: null });
    return [...vistos.values()].filter(passa).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [d, t, funcoes]); // eslint-disable-line react-hooks/exhaustive-deps
  // spec 168: dentro da frente, um cartão por equipe (como na vista "Todas"), só com os presentes
  const equipesDia = useMemo(() => new Map(d.equipes.map((e) => [e.equipe_id, e])), [d]);
  const porEquipe = (ps: FrenteDia['pessoas']): GrupoFrente[] => {
    const m = new Map<string, GrupoFrente>();
    for (const p of ps) {
      const e = p.equipe_id != null ? equipesDia.get(p.equipe_id) : undefined;
      const chave = e ? String(e.equipe_id) : 'sem';
      if (!m.has(chave)) m.set(chave, { chave, nome: e?.nome ?? p.equipe ?? 'Sem equipe', encarregado: e?.encarregado ?? null, jornada: e?.jornada ?? 0, cor: e?.setor?.cor ?? null, pessoas: [] });
      m.get(chave)!.pessoas.push(p);
    }
    return [...m.values()].sort((x, y) => (x.chave === 'sem' ? 1 : y.chave === 'sem' ? -1 : x.nome.localeCompare(y.nome, 'pt-BR')));
  };
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const alternarAberto = (k: string) => setAbertos((s) => { const x = new Set(s); if (x.has(k)) x.delete(k); else x.add(k); return x; });
  const movs = (mq.data?.movimentos ?? []).filter((m) => !t || [m.nome, m.funcao, m.equipe].some((x) => (x ?? '').toLowerCase().includes(t)));
  const comFrente = (d.frentes ?? []).reduce((a, f) => a + f.presentes, 0);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Indicador rotulo="Frentes com gente" valor={(d.frentes ?? []).length} detalhe="frentes de serviço lidas no dia" />
        <Indicador rotulo="Presentes com frente" valor={`${comFrente} de ${d.presentes}`} detalhe="frente escolhida no celular ao ler" />
        <Indicador rotulo="Sem frente" valor={d.sem_frente ?? 0} detalhe="lidos sem frente escolhida" tom={d.sem_frente ? 'atencao' : undefined} />
        <Indicador rotulo="Chegaram de outra frente" valor={d.mudaram_de_frente ?? 0} detalhe="hoje × último dia com frente" />
      </div>
      {!(d.frentes ?? []).length && (
        <Painel titulo="Ninguém com frente neste dia">
          <p className="text-[13px] text-m-text-muted">No celular, em Presença, escolha a <b>Frente de serviço</b> antes de ler os crachás: cada leitura fica ligada a ela e aparece aqui.</p>
        </Painel>
      )}
      {locais.map(([local, fs]) => (
        <section key={local} aria-label={`Local ${local}`} className="flex flex-col gap-2.5">
          <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-m-stroke-subtle pb-1.5">
            <MapPin size={15} className="text-m-accent" aria-hidden />
            <h2 className="text-[15px] font-semibold text-m-text-primary">{local}</h2>
            <span className="text-[13px] text-m-text-muted">{fs.length} frente(s) · {fs.reduce((a, f) => a + f.presentes, 0)} presente(s)</span>
          </header>
          {fs.map((f) => (
            <div key={f.id} className="flex flex-col gap-2">
              <h3 className="flex flex-wrap items-baseline gap-x-2 text-[14px] font-semibold text-m-text-primary">
                <span className="rounded-full bg-m-accent-subtle px-2 py-0.5 text-m-accent">{f.codigo}</span>{f.descricao}
                <span className="text-[12.5px] font-normal text-m-text-muted">{f.vistos.length}{f.vistos.length !== f.presentes ? ` de ${f.presentes}` : ''} presente(s) · {porEquipe(f.vistos).length} equipe(s)</span>
              </h3>
              <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                {porEquipe(f.vistos).map((g) => (
                  <CartaoPresentesFrente key={g.chave} g={g} frente={f.codigo} aberta={abertos.has(`${f.id}:${g.chave}`)}
                    onAlternar={() => alternarAberto(`${f.id}:${g.chave}`)} />
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
      {semFrente.length > 0 && (
        <section aria-label="Presentes sem frente" className="flex flex-col gap-2">
          <header className="flex items-center gap-3 border-b border-m-stroke-subtle pb-1.5">
            <h2 className="text-[15px] font-semibold text-m-warning">Presentes sem frente</h2>
            <span className="text-[13px] text-m-text-muted">{semFrente.length} pessoa(s) lidas sem frente de serviço escolhida</span>
          </header>
          <ul className="grid gap-x-6 gap-y-0.5 text-[13px] md:grid-cols-2 xl:grid-cols-3">
            {semFrente.map((p) => <li key={p.id} className="truncate">{p.nome} <span className="text-m-text-muted">· {p.equipe ?? 'sem equipe'} · {hora(p.hora)}</span></li>)}
          </ul>
        </section>
      )}
      <Painel titulo="Quem mudou de frente?" subtitulo={`De ${dm(de)} a ${dm(data)}: a frente do dia comparada com o último dia em que a pessoa teve frente`}
        acoes={mq.data && <Calculado chave="movimentos_frente" memoria={() => mq.data!.memoria}>{`${movs.length} movimentação(ões)`}</Calculado>}>
        {mq.isLoading ? <Carregando /> : !movs.length ? <p className="text-[13px] text-m-text-muted">Ninguém mudou de frente no período.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead><tr className="text-left text-[11px] uppercase tracking-[0.4px] text-m-text-muted">
                <th className="py-1.5 pr-3 font-semibold">Dia</th><th className="py-1.5 pr-3 font-semibold">Pessoa</th>
                <th className="py-1.5 pr-3 font-semibold">De</th><th className="py-1.5 pr-3 font-semibold">Para</th><th className="py-1.5 font-semibold">Equipe</th></tr></thead>
              <tbody>
                {movs.map((m) => (
                  <tr key={`${m.colaborador_id}-${m.para_data}`} className="border-t border-m-stroke-subtle">
                    <td className="py-1.5 pr-3 tabular-nums">{dm(m.para_data)}</td>
                    <td className="py-1.5 pr-3"><b className="font-semibold">{m.nome}</b> <span className="text-[11.5px] text-m-text-muted">{m.funcao ?? ''}</span></td>
                    <td className="py-1.5 pr-3 text-m-text-secondary">{rotFrente(m.de)} <span className="text-[11.5px] text-m-text-muted">({dm(m.de_data)})</span></td>
                    <td className="py-1.5 pr-3"><span className="inline-flex items-center gap-1"><ArrowRight size={13} className="text-m-accent" aria-hidden />{rotFrente(m.para)}</span></td>
                    <td className="py-1.5 text-m-text-secondary">{m.equipe ?? 'sem equipe'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Painel>
    </>
  );
}

interface GrupoFrente { chave: string; nome: string; encarregado: string | null; jornada: number; cor: string | null; pessoas: FrenteDia['pessoas'] }

const memHHFrente = (g: GrupoFrente, frente: string): MemoriaCalculo => ({
  chave: 'hh', titulo: `HH disponível · ${g.nome} em ${frente}`, valor: `${n(g.pessoas.length * g.jornada)} h`, formula: 'presentes na frente × jornada da equipe',
  passos: [{ descricao: 'Presentes da equipe nesta frente', conta: `${g.pessoas.length} pessoa(s) com a frente ${frente} no dia`, resultado: String(g.pessoas.length), destaque: false },
    { descricao: 'HH disponível', conta: `${g.pessoas.length} × ${n(g.jornada)} h`, resultado: `${n(g.pessoas.length * g.jornada)} h`, destaque: true }],
  fontes: [{ dado: 'Frente do dia', valor: frente, origem: 'Frente escolhida no celular ao ler o crachá', local: 'leitura mais recente do dia com frente' },
    { dado: 'Jornada', valor: `${n(g.jornada)} h`, origem: 'Cadastro da equipe', local: g.nome }],
  notas: g.chave === 'sem' ? ['Sem equipe: sem jornada cadastrada, o HH fica zero.'] : [],
});

/** Cartão da equipe dentro da frente (spec 168): o mesmo quadro da vista "Todas", só com quem estava presente nesta frente. */
function CartaoPresentesFrente({ g, frente, aberta, onAlternar }: { g: GrupoFrente; frente: string; aberta: boolean; onAlternar: () => void }) {
  const funcoes = new Map<string, number>();
  for (const p of g.pessoas) funcoes.set(funcaoDe(p), (funcoes.get(funcaoDe(p)) ?? 0) + 1);
  const vieram = g.pessoas.filter((p) => p.veio_de);
  return (
    <article className="flex flex-col gap-2 rounded-m-carimbo border border-m-stroke-subtle border-l-4 bg-m-surface-raised px-3.5 py-3" style={{ borderLeftColor: g.cor ?? 'var(--m-stroke)' }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className={`truncate text-[14px] font-semibold ${g.chave === 'sem' ? 'text-m-warning' : 'text-m-text-primary'}`} title={g.nome}>{g.nome}</h4>
          {g.encarregado && <p className="truncate text-[12px] text-m-text-muted">Enc. {semCracha(g.encarregado)}</p>}
        </div>
        <div className="shrink-0 text-right">
          <span className="text-[18px] font-semibold tabular-nums leading-6 text-m-success">{g.pessoas.length}<span className="text-[13px] font-normal text-m-text-muted"> presente(s)</span></span>
          <span className="block text-[12px] text-m-text-muted"><Calculado chave="hh" memoria={() => memHHFrente(g, frente)}>{`${n(g.pessoas.length * g.jornada)} HH`}</Calculado></span>
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        {[...funcoes.entries()].sort(([a], [b]) => a.localeCompare(b, 'pt-BR')).map(([f, q]) => (
          <span key={f} className="rounded-full bg-m-success-subtle px-2 py-0.5 text-[11.5px] font-medium text-m-success">{q} {f}</span>
        ))}
      </div>
      {!aberta && vieram.length > 0 && (
        <p className="truncate text-[12px] text-m-warning" title={vieram.map((p) => `${p.nome} (veio de ${p.veio_de?.codigo})`).join(', ')}>
          Veio de outra frente: {vieram.map((p) => p.nome.split(' ')[0]).join(', ')}</p>
      )}
      <button type="button" onClick={onAlternar} aria-expanded={aberta} className="flex items-center gap-1 self-start text-[12.5px] font-semibold text-m-accent">
        {aberta ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{aberta ? 'Esconder nomes' : `Ver ${g.pessoas.length} nome(s)`}
      </button>
      {aberta && (
        <ul className="flex flex-col text-[12.5px]">
          {g.pessoas.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 border-t border-m-stroke-subtle py-1">
              <span className="min-w-0 truncate"><b className="font-semibold text-m-text-primary">{p.nome}</b>{' '}
                <span className="text-[11.5px] text-m-text-muted">{p.funcao ?? ''}</span>
                {p.veio_de && <span className="ml-1 rounded-full bg-m-warning-subtle px-1.5 text-[11px] font-semibold text-m-warning" title={`Último dia com frente: ${dm(p.veio_de.data)}`}>veio de {p.veio_de.codigo}</span>}</span>
              <span className="shrink-0 text-[11.5px] font-semibold text-m-success">{p.meio === 'planilha' ? 'planilha' : `${hora(p.hora)} · ${MEIO[p.meio ?? ''] ?? p.meio ?? ''}`}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
