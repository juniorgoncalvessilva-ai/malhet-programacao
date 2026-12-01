'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, HardHat, Maximize2, Minimize2, Minus, Plus, Users } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Calculado } from '@/components/Obra/Calculado';
import { ExportarOrganograma } from '@/components/Obra/ExportarOrganograma';
import { AvatarLider, CartaoFotoLider, ProvedorFotos, useFotosLideres } from '@/components/Obra/FotoLider';
import { Chip, Indicador } from '@/components/Obra/ui';
import { useApi } from '@/hooks/programacao/useApi';
import type { NoOrganograma } from '@/lib/api/types';
import {
  corPresenca, type EquipeRef, type GrupoG, memoriaContagem, memoriaPresenca, montarGerencial, pctDe, type Presente,
  presencaDe, type RamoG, semCracha,
} from '@/lib/efetivo/gerencial';
import { useObra } from '@/lib/obra/ObraProvider';
import { type DiaObra, isoDia } from '@/lib/presenca/dia';

/**
 * Organograma gerencial (specs 155 e 156): a liderança da obra para apresentar e acompanhar. Três arranjos — Árvore (linhas de
 * ligação de verdade, setores recolhíveis), Colunas por setor (compacto, bom para imprimir) e Mapa do efetivo (área ∝ pessoas,
 * colorido pelo setor ou pela presença de hoje). Cada cartão traz pessoas, equipes e a presença de hoje do ramo; as equipes
 * ficam resumidas por disciplina e abrem com o encarregado. Sem foto: o Malhet não guarda foto dos colaboradores (LGPD).
 */
type Arranjo = 'arvore' | 'colunas' | 'mapa';
type Detalhe = 'lideres' | 'grupos' | 'equipes';
const AZUL = '#0B2A5B';
const LINHA = '#94A3B8';

const ler = <T extends string>(k: string, ok: readonly T[], padrao: T): T => {
  try { const v = localStorage.getItem(k) as T | null; return v && ok.includes(v) ? v : padrao; } catch { return padrao; }
};
const gravar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };
const plural = (n: number, s: string, p = `${s}s`) => `${n} ${n === 1 ? s : p}`;
const tinta = (cor: string, pct: number) => `color-mix(in srgb, ${cor} ${pct}%, white)`;

/** Junta os grupos (disciplinas) de todo o ramo pelo nome; equipes direto no líder viram "Sem disciplina". */
function gruposDoRamo(r: RamoG): GrupoG[] {
  const m = new Map<string, GrupoG>();
  const andar = (x: RamoG) => {
    for (const g of x.grupos) {
      const t = g.cor == null && g.responsavel == null && /^Equipes/.test(g.titulo) ? 'Sem disciplina' : g.titulo;
      const atual = m.get(t) ?? { chave: `${r.id}|${t}`, titulo: t, cor: g.cor, responsavel: g.responsavel, equipes: [], pessoas: 0 };
      atual.equipes.push(...g.equipes);
      atual.pessoas += g.pessoas;
      m.set(t, atual);
    }
    x.filhos.forEach(andar);
  };
  andar(r);
  return [...m.values()].sort((a, b) => b.pessoas - a.pessoas);
}

const Avatar = AvatarLider;

function BarraPresenca({ p, data, chave, titulo, claro = false }: { p: Presente | null; data: string; chave: string; titulo: string; claro?: boolean }) {
  if (!p) return <span className={`text-[10.5px] ${claro ? 'text-white/70' : 'text-[#6B7280]'}`}>sem leitura hoje</span>;
  const pct = pctDe(p) ?? 0;
  const cor = corPresenca(pct);
  return (
    <span className="flex w-full items-center gap-2">
      <span className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: claro ? 'rgba(255,255,255,.25)' : '#E5E7EB' }}>
        <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: claro ? '#fff' : cor }} />
      </span>
      <Calculado chave={chave} memoria={() => memoriaPresenca(chave, titulo, p, data)} className={`whitespace-nowrap text-[10.5px] font-semibold tabular-nums ${claro ? 'text-white' : ''}`}>
        <span style={claro ? undefined : { color: cor }}>{p.presentes}/{p.total} · {pct}%</span>
      </Calculado>
    </span>
  );
}

/** "EQUIPE.031_GESTÃO SEGURANÇA" → "031 · GESTÃO SEGURANÇA" (o nome inteiro fica no título). */
export function nomeCurtoEquipe(nome: string) {
  const m = /^EQUIPE[\s._-]*(\d+)[\s._-]*(.*)$/i.exec(nome.trim());
  if (!m) return nome.replace(/_/g, ' ');
  return m[2] ? `${m[1]} · ${m[2].replace(/_/g, ' ')}` : `Equipe ${m[1]}`;
}

/** As equipes de um grupo, uma por linha: nome legível, encarregado, pessoas e a presença de hoje (spec 156). */
function ListaEquipes({ equipes, dia, cor }: { equipes: EquipeRef[]; dia: DiaObra | undefined; cor: string }) {
  return (
    <div className="flex flex-col gap-1 border-t border-[#E5E7EB] p-1.5">
      {equipes.map((e, i) => {
        const p = presencaDe([e], dia);
        const pct = pctDe(p);
        return (
          <div key={`${e.id ?? e.nome}-${i}`} className="flex items-stretch gap-1.5 rounded-[8px] border border-[#EEF2F6] bg-[#FAFBFC] py-1.5 pl-1.5 pr-2 text-left">
            <span className="w-[3px] shrink-0 rounded-full" style={{ background: cor }} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-[11px] font-semibold leading-[13px] text-[#0B2A5B] [overflow-wrap:anywhere]" title={e.nome}>{nomeCurtoEquipe(e.nome)}</span>
              <span className="mt-0.5 flex items-center gap-1 text-[10px] leading-[12px] text-[#6B7280]" title={e.encarregado ?? ''}>
                <HardHat size={10} className="shrink-0" aria-hidden="true" /><span className="truncate">{semCracha(e.encarregado) || 'sem encarregado'}</span>
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end justify-between gap-0.5">
              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums text-[#374151]" title={`${e.qtd} pessoas`}><Users size={11} aria-hidden="true" />{e.qtd}</span>
              {p && pct != null && (
                <span className="rounded-full px-1.5 text-[9.5px] font-semibold leading-[14px] tabular-nums" title={`${p.presentes} de ${p.total} presentes hoje`}
                  style={{ color: corPresenca(pct), background: tinta(corPresenca(pct), 14) }}>{p.presentes}/{p.total}</span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function CartaoGrupo({ g, cor, dia, data, aberto, onAlternar, largura = 212 }: {
  g: GrupoG; cor: string; dia: DiaObra | undefined; data: string; aberto: boolean; onAlternar: () => void; largura?: number;
}) {
  const p = presencaDe(g.equipes, dia);
  const c = g.cor ?? cor;
  return (
    <div className="overflow-hidden rounded-[10px] border border-[#E5E7EB] bg-white text-left" style={{ width: largura, borderLeft: `4px solid ${c}` }}>
      <button type="button" onClick={onAlternar} aria-expanded={aberto} className="flex w-full items-start gap-2 px-2.5 py-1.5 text-left hover:bg-[#F8FAFC]">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[11.5px] font-bold uppercase leading-4 text-[#0B2A5B]" title={g.titulo}>{g.titulo}</span>
          <span className="block truncate text-[10.5px] leading-[13px] text-[#4B5563]">
            {plural(g.equipes.length, 'equipe')} · {plural(g.pessoas, 'pessoa')}{g.responsavel ? ` · Resp. ${semCracha(g.responsavel)}` : ''}
          </span>
        </span>
        <span className="og-acao mt-0.5 text-[#64748B]">{aberto ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</span>
      </button>
      {dia && <span className="block px-2.5 pb-1.5"><BarraPresenca p={p} data={data} chave={`g:${g.chave}`} titulo={`Presença de hoje · ${g.titulo}`} /></span>}
      {aberto && g.equipes.length > 0 && <ListaEquipes equipes={g.equipes} dia={dia} cor={c} />}
    </div>
  );
}

function CartaoLider({ r, dia, data, recolhido, onRecolher }: { r: RamoG; dia: DiaObra | undefined; data: string; recolhido: boolean; onRecolher?: () => void }) {
  const obra = r.tipo === 'obra';
  const p = presencaDe(r.equipes, dia);
  const abaixo = r.filhos.length;
  return (
    <div className={`relative rounded-[12px] text-left ${obra ? 'w-[268px] text-white' : 'w-[212px] border bg-white'} ${r.vazio ? 'border-dashed' : ''} ${r.tipo === 'setor' && r.pessoas === 0 ? 'opacity-60' : ''}`}
      style={obra ? { background: AZUL } : { borderColor: '#E5E7EB', borderTop: `4px solid ${r.cor}` }}>
      <div className="flex gap-2.5 p-2.5">
        <Avatar nome={r.vazio ? '?' : r.nome} cor={r.cor} tam={obra ? 48 : 40} claro={obra} />
        <div className="min-w-0 flex-1">
          <div className={`line-clamp-2 text-[12.5px] font-bold uppercase leading-4 ${obra ? '' : 'text-[#0B2A5B]'}`} title={semCracha(r.nome)}>{r.vazio ? 'Sem setor' : semCracha(r.nome) || 'Sem responsável'}</div>
          <div className={`truncate text-[11px] leading-4 ${obra ? 'text-white/80' : 'text-[#4B5563]'}`} title={r.papel ?? ''}>{r.papel}{r.tipo === 'supervisor' ? ' · supervisor' : ''}</div>
          {r.setor && !r.vazio && (
            <span className="mt-0.5 inline-block max-w-full truncate rounded-full px-1.5 text-[10px] font-semibold leading-4"
              style={obra ? { background: 'rgba(255,255,255,.16)' } : { background: tinta(r.cor, 14), color: r.cor }}>{r.setor}</span>
          )}
        </div>
      </div>
      <div className={`flex flex-col gap-1 border-t px-2.5 py-1.5 ${obra ? 'border-white/20' : 'border-[#F1F5F9]'}`}>
        <span className={`flex items-center gap-3 text-[11px] tabular-nums ${obra ? 'text-white' : 'text-[#374151]'}`}>
          <span className="inline-flex items-center gap-1"><Users size={12} aria-hidden="true" />{plural(r.pessoas, 'pessoa')}</span>
          <span className="inline-flex items-center gap-1"><HardHat size={12} aria-hidden="true" />{plural(r.equipes.length, 'equipe')}</span>
        </span>
        {dia && <BarraPresenca p={p} data={data} chave={`r:${r.id}`} titulo={`Presença de hoje · ${semCracha(r.nome) || r.setor}`} claro={obra} />}
      </div>
      {abaixo > 0 && onRecolher && (
        <button type="button" onClick={onRecolher} aria-expanded={!recolhido}
          className="og-acao absolute -bottom-2.5 left-1/2 z-10 inline-flex h-5 -translate-x-1/2 items-center gap-0.5 rounded-full border border-[#CBD5E1] bg-white px-1.5 text-[10px] font-semibold text-[#334155] hover:bg-[#F1F5F9]">
          {recolhido ? <><Plus size={10} />{abaixo}</> : <Minus size={10} />}
        </button>
      )}
    </div>
  );
}

const CSS_ARVORE = `
.og-arvore ul.og-ul{display:flex;justify-content:center;padding:22px 0 0;position:relative;margin:0;list-style:none}
.og-arvore li.og-li{list-style:none;position:relative;padding:22px 8px 0;display:flex;flex-direction:column;align-items:center}
.og-arvore li.og-li::before,.og-arvore li.og-li::after{content:'';position:absolute;top:0;right:50%;width:50%;height:22px;border-top:2px solid ${LINHA}}
.og-arvore li.og-li::after{right:auto;left:50%;border-left:2px solid ${LINHA}}
.og-arvore li.og-li:only-child::before,.og-arvore li.og-li:only-child::after{display:none}
.og-arvore li.og-li:only-child{padding-top:0}
.og-arvore li.og-li:first-child::before,.og-arvore li.og-li:last-child::after{border:0 none}
.og-arvore li.og-li:last-child::before{border-right:2px solid ${LINHA};border-radius:0 8px 0 0}
.og-arvore li.og-li:first-child::after{border-radius:8px 0 0 0}
.og-arvore ul.og-ul ul.og-ul::before{content:'';position:absolute;top:0;left:50%;border-left:2px solid ${LINHA};height:22px}
.og-arvore > ul.og-ul{padding-top:0}
.og-exportando .og-acao{display:none !important}
`;

export function OrganogramaGerencial({ raiz, funcaoDe, pessoaDe, titulo }: {
  raiz: NoOrganograma; funcaoDe: (nome: string | null) => string | null; pessoaDe: (nome: string | null) => number | null; titulo: string;
}) {
  const api = useApi();
  const { obra, pode } = useObra();
  const area = useRef<HTMLDivElement>(null);
  const tela = useRef<HTMLDivElement>(null);
  const [cheia, setCheia] = useState(false);
  const fotos = useFotosLideres();
  const [comFotos, setComFotos] = useState(() => ler('malhet.gerencial.fotos', ['sim', 'nao'] as const, 'sim') === 'sim');
  const [fotoDe, setFotoDe] = useState<string | null>(null);
  const versao = useMemo(() => new Map((fotos.data ?? []).map((f) => [f.colaborador_id, f.versao])), [fotos.data]);
  const podeFoto = pode('planejador');
  useEffect(() => {
    const saiu = () => { if (!document.fullscreenElement) setCheia(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement) setCheia(false); };
    document.addEventListener('fullscreenchange', saiu); window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('fullscreenchange', saiu); window.removeEventListener('keydown', esc); };
  }, []);
  const alternarCheia = async () => {
    if (cheia) { setCheia(false); if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined); return; }
    setCheia(true); // a visão cobre a página; no iPhone (sem tela cheia do navegador) fica só isso
    // a página inteira em tela cheia (não só o organograma): memória, confirmar e o cartão da foto abrem por cima
    await document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  const [arranjo, setArranjo] = useState<Arranjo>(() => ler('malhet.gerencial.arranjo', ['arvore', 'colunas', 'mapa'] as const, 'arvore'));
  const [detalhe, setDetalhe] = useState<Detalhe>(() => ler('malhet.gerencial.detalhe', ['lideres', 'grupos', 'equipes'] as const, 'grupos'));
  const [corMapa, setCorMapa] = useState<'setor' | 'presenca'>(() => ler('malhet.gerencial.cor', ['setor', 'presenca'] as const, 'setor'));
  const [comPresenca, setComPresenca] = useState(() => ler('malhet.gerencial.presenca', ['sim', 'nao'] as const, 'sim') === 'sim');
  const [recolhidos, setRecolhidos] = useState<Set<string>>(new Set());
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState(1);

  const g = useMemo(() => montarGerencial(raiz, funcaoDe), [raiz]); // eslint-disable-line react-hooks/exhaustive-deps
  const presencaLigada = !obra?.telas_desligadas?.includes('/app/presenca');
  const hoje = isoDia(new Date());
  const q = useQuery({ queryKey: ['presenca', 'dia', hoje], enabled: presencaLigada, queryFn: () => api.get<DiaObra>(`/presenca/dia?data=${hoje}`) });
  const dia = presencaLigada && comPresenca ? q.data : undefined;
  const dataBr = hoje.split('-').reverse().join('/');

  const alternar = (set: Set<string>, fn: (s: Set<string>) => void, id: string) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); fn(n); };
  const grupoAberto = (k: string) => detalhe === 'equipes' ? !abertos.has(k) : abertos.has(k);
  const trocarDetalhe = (d: Detalhe) => { setDetalhe(d); setAbertos(new Set()); gravar('malhet.gerencial.detalhe', d); };

  const setores = g.raiz.filhos;
  const encarregados = new Set(g.raiz.equipes.map((e) => semCracha(e.encarregado)).filter(Boolean));
  const pObra = presencaDe(g.raiz.equipes, q.data);
  const fora = g.soltos.reduce((s, x) => s + x.qtd, 0);

  function noArvore(r: RamoG): ReactNode {
    const recolhido = recolhidos.has(r.id);
    const grupos = detalhe === 'lideres' ? [] : r.grupos;
    return (
      <li key={r.id} className="og-li">
        <CartaoLider r={r} dia={dia} data={dataBr} recolhido={recolhido} onRecolher={() => alternar(recolhidos, setRecolhidos, r.id)} />
        {!recolhido && grupos.length > 0 && (
          <div className="flex flex-col items-center">
            {grupos.map((gr) => (
              <div key={gr.chave} className="flex flex-col items-center">
                <span className="h-3.5 w-0.5" style={{ background: LINHA }} aria-hidden="true" />
                <CartaoGrupo g={gr} cor={r.cor} dia={dia} data={dataBr} aberto={grupoAberto(gr.chave)} onAlternar={() => alternar(abertos, setAbertos, gr.chave)} />
              </div>
            ))}
          </div>
        )}
        {!recolhido && r.filhos.length > 0 && <ul className="og-ul">{r.filhos.map(noArvore)}</ul>}
      </li>
    );
  }

  function colunaSetor(s: RamoG): ReactNode {
    const grupos = gruposDoRamo(s);
    const max = Math.max(1, ...setores.flatMap((x) => gruposDoRamo(x).map((y) => y.pessoas)));
    const lideres: { r: RamoG; nivel: number }[] = [];
    const andar = (x: RamoG, nivel: number) => x.filhos.forEach((f) => { lideres.push({ r: f, nivel }); andar(f, nivel + 1); });
    andar(s, 0);
    const p = presencaDe(s.equipes, dia);
    return (
      <section key={s.id} className={`flex w-[272px] flex-col overflow-hidden rounded-[14px] border bg-white ${s.vazio ? 'border-dashed border-[#9CA3AF]' : 'border-[#E5E7EB]'}`}>
        <header className="flex flex-col gap-2 px-3 py-2.5 text-white" style={{ background: s.cor }}>
          <span className="text-[12px] font-bold uppercase tracking-[0.4px]">{s.vazio ? 'Sem setor' : s.setor}</span>
          {!s.vazio && (
            <span className="flex items-center gap-2">
              <Avatar nome={s.nome} cor={s.cor} tam={34} claro />
              <span className="min-w-0">
                <span className="block truncate text-[12px] font-bold uppercase leading-4">{semCracha(s.nome) || 'Sem dono'}</span>
                <span className="block truncate text-[10.5px] leading-[13px] text-white/80">{s.papel}</span>
              </span>
            </span>
          )}
          <span className="flex items-center gap-3 text-[11px] tabular-nums">
            <span className="inline-flex items-center gap-1"><Users size={12} />{plural(s.pessoas, 'pessoa')}</span>
            <span className="inline-flex items-center gap-1"><HardHat size={12} />{plural(s.equipes.length, 'equipe')}</span>
          </span>
          {dia && <BarraPresenca p={p} data={dataBr} chave={`c:${s.id}`} titulo={`Presença de hoje · ${s.setor}`} claro />}
        </header>
        {lideres.length > 0 && (
          <div className="flex flex-col gap-1.5 border-b border-[#F1F5F9] px-3 py-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.48px] text-[#6B7280]">Liderança</span>
            {lideres.map(({ r, nivel }) => {
              const pr = pctDe(presencaDe(r.equipes, dia));
              return (
                <span key={r.id} className="flex items-center gap-2" style={{ paddingLeft: nivel * 14 }}>
                  <Avatar nome={r.nome} cor={s.cor} tam={26} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-bold uppercase leading-[14px] text-[#0B2A5B]">{semCracha(r.nome)}</span>
                    <span className="block truncate text-[10px] leading-3 text-[#6B7280]">{r.papel}{r.tipo === 'supervisor' ? ' · supervisor' : ''}</span>
                  </span>
                  <span className="text-[10.5px] tabular-nums text-[#374151]">{r.pessoas}</span>
                  {pr != null && <span className="h-2 w-2 rounded-full" style={{ background: corPresenca(pr) }} title={`${pr}% hoje`} />}
                </span>
              );
            })}
          </div>
        )}
        {detalhe !== 'lideres' && grupos.length > 0 && (
          <div className="flex flex-col gap-2 px-3 py-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.48px] text-[#6B7280]">Disciplinas</span>
            {grupos.map((gr) => {
              const pr = pctDe(presencaDe(gr.equipes, dia));
              const aberto = grupoAberto(gr.chave);
              return (
                <div key={gr.chave} className="flex flex-col">
                  <button type="button" onClick={() => alternar(abertos, setAbertos, gr.chave)} aria-expanded={aberto} className="flex flex-col gap-0.5 text-left">
                    <span className="flex items-baseline gap-2 text-[11px] leading-[14px]">
                      <span className="min-w-0 flex-1 truncate font-semibold uppercase text-[#0B2A5B]" title={gr.titulo}>{gr.titulo}</span>
                      <span className="tabular-nums text-[#374151]">{gr.pessoas}</span>
                      {pr != null && <span className="w-9 text-right text-[10.5px] font-semibold tabular-nums" style={{ color: corPresenca(pr) }}>{pr}%</span>}
                    </span>
                    <span className="h-2 rounded-full bg-[#F1F5F9]"><span className="block h-full rounded-full" style={{ width: `${Math.max(3, (gr.pessoas / max) * 100)}%`, background: gr.cor ?? s.cor }} /></span>
                    <span className="text-[10px] text-[#6B7280]">{plural(gr.equipes.length, 'equipe')}{gr.responsavel ? ` · Resp. ${semCracha(gr.responsavel)}` : ''}</span>
                  </button>
                  {aberto && <div className="mt-1 rounded-[8px] border border-[#E5E7EB]"><ListaEquipes equipes={gr.equipes} dia={dia} cor={gr.cor ?? s.cor} /></div>}
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  function mapa(): ReactNode {
    const blocos = setores.map((s) => ({ s, grupos: gruposDoRamo(s).filter((x) => x.pessoas > 0) })).filter((b) => b.grupos.length > 0);
    const corEquipe = (e: EquipeRef, base: string, i: number) => {
      const pe = pctDe(presencaDe([e], dia));
      return corMapa === 'presenca' ? { fundo: tinta(corPresenca(pe), pe == null ? 14 : 24), borda: corPresenca(pe), pe } : { fundo: tinta(base, 30 - (i % 3) * 7), borda: base, pe };
    };
    return (
      <div className="flex h-[560px] w-[1120px] gap-1.5">
        {blocos.map(({ s, grupos }) => {
          const total = grupos.reduce((t, x) => t + x.pessoas, 0);
          const pr = pctDe(presencaDe(s.equipes, dia));
          return (
            <div key={s.id} className="flex min-w-[120px] flex-col gap-1" style={{ flex: `${total} 1 0` }}>
              <div className="flex items-baseline gap-1.5 rounded-[6px] px-2 py-1 text-white" style={{ background: s.cor }}>
                <span className="min-w-0 flex-1 truncate text-[11px] font-bold uppercase" title={s.setor ?? ''}>{s.vazio ? 'Sem setor' : s.setor}</span>
                <span className="text-[11px] font-semibold tabular-nums">{s.pessoas}</span>
                {pr != null && <span className="text-[10px] tabular-nums text-white/85">{pr}%</span>}
              </div>
              {grupos.map((gr) => {
                const pg = pctDe(presencaDe(gr.equipes, dia));
                const base = gr.cor ?? s.cor;
                const equipes = [...gr.equipes].filter((e) => e.qtd > 0).sort((a, b) => b.qtd - a.qtd);
                return (
                  <div key={gr.chave} className="flex min-h-[46px] flex-col gap-0.5 overflow-hidden rounded-[6px] border border-[#E5E7EB] bg-[#F8FAFC] p-1" style={{ flex: `${gr.pessoas} 1 0` }}>
                    <span className="flex items-baseline gap-1.5 px-1 text-[10.5px] leading-[13px]">
                      <span className="min-w-0 flex-1 truncate font-bold uppercase" style={{ color: base }} title={gr.titulo}>{gr.titulo}</span>
                      <span className="font-semibold tabular-nums text-[#0B2A5B]">{gr.pessoas}</span>
                      {pg != null && <span className="font-semibold tabular-nums" style={{ color: corPresenca(pg) }}>{pg}%</span>}
                    </span>
                    <div className="flex min-h-0 flex-1 flex-wrap content-stretch gap-0.5">
                      {equipes.map((e, i) => {
                        const c = corEquipe(e, base, i);
                        return (
                          <div key={`${e.id ?? e.nome}-${i}`} title={`${e.nome} — Enc. ${semCracha(e.encarregado) || '—'} — ${e.qtd} pessoas${c.pe != null ? `, ${c.pe}% hoje` : ''}`}
                            className="flex min-w-[64px] flex-col justify-between overflow-hidden rounded-[4px] px-1.5 py-1" style={{ flex: `${e.qtd} 1 ${e.qtd * 9}px`, background: c.fundo, borderLeft: `3px solid ${c.borda}` }}>
                            <span className="truncate text-[10px] font-semibold leading-3 text-[#0B2A5B]">{e.nome}</span>
                            <span className="truncate text-[9.5px] leading-3 text-[#4B5563]">{semCracha(e.encarregado) || '—'}</span>
                            <span className="flex items-baseline gap-1 text-[10px] tabular-nums">
                              <span className="text-[13px] font-semibold text-[#0B2A5B]">{e.qtd}</span>
                              {c.pe != null && <span className="ml-auto font-semibold" style={{ color: corPresenca(c.pe) }}>{c.pe}%</span>}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    );
  }

  const botao = 'og-acao inline-flex h-8 items-center gap-1.5 rounded-full border border-m-stroke bg-m-surface-raised px-3 text-[12.5px] font-medium text-m-text-primary hover:bg-m-surface-hover';
  const seletor = 'h-8 rounded-full border border-m-stroke bg-m-surface-raised px-3 text-[12.5px] text-m-text-primary';
  const indicadores: ReactNode = (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      <Indicador rotulo="Efetivo" detalhe={`em ${plural(setores.length, 'setor', 'setores')}`} valor={
        <Calculado chave="g:efetivo" memoria={() => memoriaContagem('g:efetivo', 'Efetivo da obra', `${raiz.qtd} pessoas`, 'pessoas distintas do organograma (em equipe, sem equipe e em mobilização)',
          raiz.filhos.map((f) => ({ descricao: f.titulo, conta: f.responsavel ? `Resp. ${semCracha(f.responsavel)}` : '', resultado: String(f.qtd) })), 'Efetivo e equipes da obra')}>{raiz.qtd}</Calculado>} />
      <Indicador rotulo="Liderança" detalhe="dono, responsáveis e supervisores" valor={
        <Calculado chave="g:lideres" memoria={() => memoriaContagem('g:lideres', 'Liderança da obra', `${g.lideres.length} pessoas`, 'responsável pela obra + donos dos setores + responsáveis + supervisores',
          g.lideres.map((l) => ({ descricao: semCracha(l.nome), conta: `${l.papel ?? ''}${l.setor && l.tipo !== 'obra' ? ` · ${l.setor}` : ''}`, resultado: `${l.pessoas} no ramo` })), 'Setores e equipes da obra')}>{g.lideres.length}</Calculado>} />
      <Indicador rotulo="Equipes" detalhe={plural(encarregados.size, 'encarregado')} valor={
        <Calculado chave="g:equipes" memoria={() => memoriaContagem('g:equipes', 'Equipes da obra', `${g.raiz.equipes.length} equipes`, 'equipes ativas com pessoas, em todos os setores',
          g.raiz.equipes.map((e) => ({ descricao: e.nome, conta: `Enc. ${semCracha(e.encarregado) || '—'}`, resultado: `${e.qtd} pessoas` })), 'Equipes da obra')}>{g.raiz.equipes.length}</Calculado>} />
      <Indicador rotulo="Presença hoje" tom={pObra ? (pctDe(pObra)! >= 90 ? 'sucesso' : pctDe(pObra)! >= 75 ? 'atencao' : 'perigo') : undefined}
        detalhe={!presencaLigada ? 'presença não contratada' : pObra ? `${pObra.presentes} de ${pObra.total} nas equipes` : q.isLoading ? 'carregando…' : 'nenhuma leitura hoje'}
        valor={pObra ? <Calculado chave="g:presenca" memoria={() => memoriaPresenca('g:presenca', 'Presença de hoje na obra', pObra, dataBr)}>{pctDe(pObra)}%</Calculado> : '—'} />
      <Indicador rotulo="Fora da estrutura" tom={fora ? 'atencao' : undefined} detalhe={g.soltos.map((s) => `${s.titulo.toLowerCase()} ${s.qtd}`).join(' · ') || 'todos em equipe'} valor={
        <Calculado chave="g:fora" memoria={() => memoriaContagem('g:fora', 'Pessoas fora das equipes', `${fora} pessoas`, 'mobilizadas sem equipe + em mobilização (crachá, exame ou previsto)',
          g.soltos.map((s) => ({ descricao: s.titulo, conta: '', resultado: String(s.qtd) })), 'Efetivo da obra')}>{fora}</Calculado>} />
    </div>
  );

  return (
    <ProvedorFotos value={{ mostrar: comFotos, idDe: pessoaDe, versao, editar: podeFoto ? setFotoDe : null }}>
    <div ref={tela} className={cheia ? 'fixed inset-0 z-[70] flex flex-col gap-3 overflow-auto bg-m-surface-base p-4' : 'flex flex-col gap-3'}>
      <style>{CSS_ARVORE}</style>
      {indicadores}
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex flex-wrap gap-1.5" role="group" aria-label="Arranjo">
          {([['arvore', 'Árvore'], ['colunas', 'Colunas por setor'], ['mapa', 'Mapa do efetivo']] as const).map(([v, r]) => (
            <Chip key={v} ativo={arranjo === v} onClick={() => { setArranjo(v); gravar('malhet.gerencial.arranjo', v); }}>{r}</Chip>
          ))}
        </span>
        {arranjo !== 'mapa' && (
          <select aria-label="Detalhe" className={seletor} value={detalhe} onChange={(e) => trocarDetalhe(e.target.value as Detalhe)}>
            <option value="lideres">Só a liderança</option>
            <option value="grupos">Liderança e disciplinas</option>
            <option value="equipes">Com as equipes abertas</option>
          </select>
        )}
        {arranjo === 'mapa' && (
          <select aria-label="Cor do mapa" className={seletor} value={corMapa} onChange={(e) => { const v = e.target.value as 'setor' | 'presenca'; setCorMapa(v); gravar('malhet.gerencial.cor', v); }}>
            <option value="setor">Cor do setor</option>
            {presencaLigada && <option value="presenca">Cor da presença de hoje</option>}
          </select>
        )}
        {presencaLigada && (
          <label className="inline-flex h-8 items-center gap-1.5 text-[12.5px] text-m-text-secondary">
            <input type="checkbox" checked={comPresenca} onChange={(e) => { setComPresenca(e.target.checked); gravar('malhet.gerencial.presenca', e.target.checked ? 'sim' : 'nao'); }} />
            Presença de hoje
          </label>
        )}
        <label className="inline-flex h-8 items-center gap-1.5 text-[12.5px] text-m-text-secondary" title="Fotos dos líderes que autorizaram; os outros ficam com as iniciais">
          <input type="checkbox" checked={comFotos} onChange={(e) => { setComFotos(e.target.checked); gravar('malhet.gerencial.fotos', e.target.checked ? 'sim' : 'nao'); }} />
          Fotos{fotos.data?.length ? ` (${fotos.data.length})` : ''}
        </label>
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          {arranjo === 'arvore' && (
            <>
              <button type="button" className={botao} onClick={() => setRecolhidos(new Set())}>Expandir</button>
              <button type="button" className={botao} onClick={() => setRecolhidos(new Set(setores.map((s) => s.id)))}>Só setores</button>
            </>
          )}
          <span className="inline-flex items-center rounded-full border border-m-stroke bg-m-surface-raised">
            <button type="button" aria-label="Diminuir" className="grid h-8 w-8 place-items-center" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))}><Minus size={14} /></button>
            <button type="button" className="min-w-[46px] text-[12px] tabular-nums" onClick={() => setZoom(1)} title="100%">{Math.round(zoom * 100)}%</button>
            <button type="button" aria-label="Aumentar" className="grid h-8 w-8 place-items-center" onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))}><Plus size={14} /></button>
          </span>
          <button type="button" className={botao} onClick={() => void alternarCheia()} aria-pressed={cheia}>
            {cheia ? <><Minimize2 size={14} /> Sair da tela cheia</> : <><Maximize2 size={14} /> Tela cheia</>}
          </button>
          <ExportarOrganograma className={botao} alvo={() => area.current} tituloPadrao={titulo} pessoas={raiz.qtd}
            preparar={() => { const el = area.current; el?.classList.add('og-exportando'); return () => el?.classList.remove('og-exportando'); }} />
        </span>
      </div>
      <div className={`overflow-auto rounded-m-md border border-m-stroke-subtle bg-white ${cheia ? 'min-h-0 flex-1' : ''}`} role="img" aria-label="Organograma gerencial da obra">
        <div style={{ zoom }}>
          <div ref={area} className="mx-auto w-max bg-white px-6 pb-8 pt-5 text-[#0B2A5B]">
            {arranjo === 'arvore' && <div className="og-arvore"><ul className="og-ul">{noArvore(g.raiz)}</ul></div>}
            {arranjo === 'colunas' && (
              <div className="flex flex-col items-center gap-4">
                <CartaoLider r={g.raiz} dia={dia} data={dataBr} recolhido={false} />
                <div className="flex max-w-[1180px] flex-wrap items-start justify-center gap-3">{setores.map(colunaSetor)}</div>
              </div>
            )}
            {arranjo === 'mapa' && (
              <div className="flex flex-col gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-[0.4px] text-[#0B2A5B]">{raiz.titulo} · {plural(raiz.qtd, 'pessoa')} · cada bloco é uma equipe, do tamanho das pessoas dela</span>
                {mapa()}
              </div>
            )}
            {dia && (
              <p className="mt-4 flex flex-wrap items-center gap-3 text-[10.5px] text-[#4B5563]">
                <span>Presença de {dataBr}:</span>
                {([['#15803D', '≥ 90%'], ['#B45309', '75–89%'], ['#B91C1C', '< 75%'], ['#9CA3AF', 'sem leitura']] as const).map(([c, t]) => (
                  <span key={t} className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{t}</span>
                ))}
              </p>
            )}
          </div>
        </div>
      </div>
      {!cheia && (
        <p className="text-[12px] text-m-text-muted">
          Cada número conta as pessoas distintas do ramo, com quem lidera; a presença soma as equipes do ramo. Foto só de quem autorizou
          (fica registrado quem declarou e quando; sai a qualquer momento){podeFoto ? ' — toque no círculo para pôr ou trocar' : ''}; sem foto, o círculo leva as iniciais.
        </p>
      )}
      {fotoDe && pessoaDe(fotoDe) != null && (
        <CartaoFotoLider nome={fotoDe} id={pessoaDe(fotoDe)!} info={fotos.data?.find((f) => f.colaborador_id === pessoaDe(fotoDe))} onFechar={() => setFotoDe(null)} />
      )}
    </div>
    </ProvedorFotos>
  );
}
