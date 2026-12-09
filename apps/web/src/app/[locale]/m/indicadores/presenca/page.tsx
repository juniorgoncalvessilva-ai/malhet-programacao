'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { TopoM, cartaoM } from '@/components/Mobile/ui';
import { Calculado, type MemoriaCalculo } from '@/components/Obra/Calculado';
import { Esqueleto } from '@/components/Obra/Esqueleto';
import { useApi } from '@/hooks/programacao/useApi';
import { type DiaObra, type EquipeDiaObra, type PessoaDiaObra, isoDia, pct } from '@/lib/presenca/dia';

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const MEIO: Record<string, string> = { nfc: 'crachá', codigo: 'código', qr: 'QR', facial: 'rosto', manual: 'apontado', planilha: 'planilha do efetivo' };
const SEM_SETOR = 'Sem setor';

function memoria(d: DiaObra): MemoriaCalculo {
  const eqs = d.equipes.filter((e) => e.total);
  return {
    chave: 'presenca-dia', titulo: 'Presença nas equipes', valor: `${pct(d.presentes_nas_equipes, d.nas_equipes).toLocaleString('pt-BR')}%`,
    formula: 'presença = pessoas das equipes com leitura válida no dia ÷ pessoas das equipes × 100',
    passos: [...eqs.map((e) => ({ descricao: e.nome, conta: `${e.presentes} de ${e.total}${e.faltas ? ` · ${e.faltas} falta(s)` : ''}`, resultado: `${pct(e.presentes, e.total).toLocaleString('pt-BR')}%`, destaque: false })),
      { descricao: 'Obra', conta: `${d.presentes_nas_equipes} ÷ ${d.nas_equipes} × 100`, resultado: `${pct(d.presentes_nas_equipes, d.nas_equipes).toLocaleString('pt-BR')}%`, destaque: true }],
    fontes: [{ dado: 'Leituras de presença', valor: String(d.presentes), origem: 'Apropriação de presença (crachá, rosto, código, apontador)', local: d.data },
      { dado: 'Pessoas nas equipes', valor: String(d.nas_equipes), origem: 'Equipes ativas', local: null }],
    notas: ['Pessoa em duas equipes conta uma vez.', 'Falta e empréstimo são apontados pelo apontador no campo.'],
  };
}

function situacao(p: PessoaDiaObra): { texto: string; cor: string } {
  if (p.presente && p.emprestimo) return { texto: `Presente · emprestado à ${p.emprestimo.para_equipe}`, cor: 'text-m-accent' };
  if (p.presente) return { texto: `Presente ${p.hora && p.meio !== 'planilha' ? hora(p.hora) : ''} · ${MEIO[p.meio ?? ''] ?? p.meio ?? ''}`, cor: 'text-m-success' };
  if (p.falta) return { texto: `Falta · ${p.falta.rotulo}${p.falta.observacao ? ` — ${p.falta.observacao}` : ''}`, cor: 'text-m-warning' };
  return { texto: 'Sem apontamento', cor: 'text-m-text-muted' };
}

/**
 * Presença do dia no celular da gerência (spec 154): o número da obra com a conta, faltas, empréstimos e HH disponível, e as
 * equipes por setor — cada uma abre as pessoas com a situação (presente com hora e meio, falta com motivo, emprestado).
 */
export default function PresencaDoDiaGerencia() {
  const api = useApi();
  const dias = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - i);
    return { iso: isoDia(d), rotulo: i === 0 ? 'Hoje' : i === 1 ? 'Ontem' : d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit' }) };
  }), []);
  const [dia, setDia] = useState(dias[0].iso);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<'todas' | 'ausentes' | 'completas'>('todas');
  const [aberta, setAberta] = useState<number | null>(null);
  const q = useQuery({ queryKey: ['presenca', 'dia', dia], queryFn: () => api.get<DiaObra>(`/presenca/dia?data=${dia}`) });
  const d = q.data;
  const t = semAcento(busca.trim());
  const setores = useMemo(() => {
    const m = new Map<string, EquipeDiaObra[]>();
    for (const e of (d?.equipes ?? []).filter((x) => x.total)) {
      if (filtro === 'ausentes' && e.presentes >= e.total) continue;
      if (filtro === 'completas' && e.presentes < e.total) continue;
      if (t && ![e.nome, e.encarregado ?? '', e.setor?.nome ?? '', ...e.pessoas.map((p) => `${p.nome} ${p.matricula ?? ''}`)].some((x) => semAcento(x).includes(t))) continue;
      const k = e.setor?.nome ?? SEM_SETOR;
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return [...m.entries()].sort(([a], [b]) => (a === SEM_SETOR ? 1 : b === SEM_SETOR ? -1 : a.localeCompare(b, 'pt-BR')));
  }, [d, filtro, t]);
  const taxa = d ? pct(d.presentes_nas_equipes, d.nas_equipes) : 0;

  return (
    <>
      <TopoM titulo="Presença do dia" voltar="/m/indicadores" sub={d ? new Date(`${d.data}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }) : undefined} />
      <div role="tablist" aria-label="Dia" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {dias.map((x) => (
          <button key={x.iso} type="button" role="tab" aria-selected={x.iso === dia} onClick={() => setDia(x.iso)}
            className={`h-10 shrink-0 rounded-full px-4 text-[13.5px] font-semibold ${x.iso === dia ? 'bg-m-accent-strong text-m-on-accent' : 'border border-m-stroke text-m-text-secondary'}`}>{x.rotulo}</button>
        ))}
      </div>
      {!d ? (q.isError ? <p className={`${cartaoM} text-[14px] text-m-text-muted`}>Não deu para carregar agora.</p> : <Esqueleto className="h-48 w-full" />) : (
        <>
          <section className={cartaoM}>
            <span className="text-[12px] font-semibold uppercase tracking-[0.5px] text-m-text-muted">Presentes nas equipes</span>
            <div className="flex items-baseline gap-2">
              <span className="text-[44px] font-semibold leading-[48px] tabular-nums">{d.presentes_nas_equipes}</span>
              <span className="text-[16px] text-m-text-muted">de {d.nas_equipes}</span>
              <Calculado chave="presenca-dia" memoria={() => memoria(d)} className="ml-auto text-[22px] font-semibold text-m-accent">{`${taxa.toLocaleString('pt-BR')}%`}</Calculado>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-m-surface-active" aria-hidden="true">
              <div className="h-full rounded-full bg-m-success" style={{ width: `${Math.min(100, taxa)}%` }} />
            </div>
          </section>
          <div className="grid grid-cols-2 gap-2.5">
            {([['Faltas', `${d.faltas ?? 0}`, `${d.faltas_justificadas ?? 0} justificada(s)`, (d.faltas ?? 0) > 0],
              ['Empréstimos', `${d.emprestimos ?? 0}`, 'pessoas em outra equipe', false],
              ['HH disponível', d.hh_disponivel.toLocaleString('pt-BR'), 'presentes × jornada', false],
              ['Sem equipe', `${d.sem_equipe.length}`, 'presentes fora das equipes', d.sem_equipe.length > 0]] as const).map(([r, v, s, aviso]) => (
              <div key={r} className="flex flex-col gap-0.5 rounded-[16px] border border-m-stroke-subtle bg-m-surface-raised p-3.5">
                <span className="text-[12px] font-semibold text-m-text-muted">{r}</span>
                <span className={`text-[24px] font-semibold leading-7 tabular-nums ${aviso ? 'text-m-warning' : ''}`}>{v}</span>
                <span className="text-[11.5px] text-m-text-muted">{s}</span>
              </div>
            ))}
          </div>
          <label className="flex items-center gap-2 rounded-[14px] border border-m-stroke bg-m-surface-field px-3">
            <Search size={18} className="text-m-text-muted" aria-hidden="true" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Equipe, encarregado, setor ou pessoa" aria-label="Buscar equipe ou pessoa"
              className="h-12 min-w-0 flex-1 border-0 bg-transparent p-0 text-[16px] outline-none focus:ring-0" />
            {busca && <button type="button" aria-label="Limpar a busca" onClick={() => setBusca('')}><X size={18} /></button>}
          </label>
          <div className="flex gap-2">
            {([['todas', 'Todas'], ['ausentes', 'Com ausentes'], ['completas', 'Completas']] as const).map(([k, r]) => (
              <button key={k} type="button" aria-pressed={filtro === k} onClick={() => setFiltro(k)}
                className={`h-9 rounded-full px-3.5 text-[13px] font-semibold ${filtro === k ? 'bg-m-accent-subtle text-m-accent' : 'border border-m-stroke text-m-text-secondary'}`}>{r}</button>
            ))}
          </div>
          {setores.map(([setor, eqs]) => (
            <section key={setor} className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 text-[13px] font-semibold text-m-text-secondary">
                {eqs[0].setor?.cor && <span className="h-2.5 w-2.5 rounded-full" style={{ background: eqs[0].setor.cor }} aria-hidden="true" />}
                {setor} · {eqs.reduce((s, e) => s + e.presentes, 0)} de {eqs.reduce((s, e) => s + e.total, 0)}
              </h2>
              {eqs.map((e) => {
                const aberto = aberta === e.equipe_id || (!!t && e.pessoas.some((p) => semAcento(`${p.nome} ${p.matricula ?? ''}`).includes(t)));
                const p100 = pct(e.presentes, e.total);
                const pessoas = t && !semAcento(`${e.nome} ${e.encarregado ?? ''}`).includes(t) ? e.pessoas.filter((p) => semAcento(`${p.nome} ${p.matricula ?? ''}`).includes(t)) : e.pessoas;
                return (
                  <div key={e.equipe_id} className="rounded-[16px] border border-m-stroke-subtle bg-m-surface-raised">
                    <button type="button" onClick={() => setAberta(aberta === e.equipe_id ? null : e.equipe_id)} aria-expanded={aberto} className="flex w-full flex-col gap-2 px-4 py-3 text-left">
                      <span className="flex items-center gap-3">
                        <span className="min-w-0 flex-1"><b className="block truncate text-[15px]">{e.nome}</b>
                          <span className="block truncate text-[12.5px] text-m-text-muted">Enc. {(e.encarregado ?? '—').split('::').pop()?.trim()}{e.faltas ? ` · ${e.faltas} falta(s)` : ''}{e.cedidos ? ` · ${e.cedidos} emprestado(s)` : ''}</span></span>
                        <span className={`text-[15px] font-semibold tabular-nums ${e.presentes >= e.total ? 'text-m-success' : 'text-m-text-primary'}`}>{e.presentes}/{e.total}</span>
                        <ChevronDown size={18} className={`text-m-text-muted transition-transform ${aberto ? 'rotate-180' : ''}`} aria-hidden="true" />
                      </span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-m-surface-active" aria-hidden="true">
                        <span className={`block h-full rounded-full ${p100 >= 100 ? 'bg-m-success' : p100 >= 80 ? 'bg-m-accent' : 'bg-m-warning'}`} style={{ width: `${Math.min(100, p100)}%` }} />
                      </span>
                    </button>
                    {aberto && (
                      <ul className="flex flex-col border-t border-m-stroke-subtle">
                        {pessoas.map((p) => {
                          const s = situacao(p);
                          return (
                            <li key={p.id} className="border-b border-m-stroke-subtle px-4 py-2.5 last:border-b-0">
                              <span className="block text-[14.5px] font-medium leading-5">{p.nome}{p.papel === 'encarregado' && <span className="ml-1.5 text-[11px] font-semibold uppercase text-m-accent">enc.</span>}</span>
                              <span className="block text-[12px] text-m-text-muted">{[p.matricula, p.funcao].filter(Boolean).join(' · ')}</span>
                              <span className={`block text-[12.5px] font-semibold ${s.cor}`}>{s.texto}</span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </section>
          ))}
          {!setores.length && <p className={`${cartaoM} text-[14px] text-m-text-muted`}>{t ? `Nada encontrado com “${busca}”.` : 'Nenhuma equipe neste filtro.'}</p>}
          {d.sem_equipe.length > 0 && !t && filtro === 'todas' && (
            <section className={cartaoM}>
              <b className="text-[15px]">Presentes sem equipe ({d.sem_equipe.length})</b>
              <ul className="flex flex-col">
                {d.sem_equipe.map((p) => <li key={p.id} className="border-b border-m-stroke-subtle py-2 text-[14px] last:border-b-0">{p.nome}<span className="block text-[12px] text-m-text-muted">{[p.matricula, p.funcao].filter(Boolean).join(' · ')}</span></li>)}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}
