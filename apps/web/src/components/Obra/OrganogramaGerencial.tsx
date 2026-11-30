'use client';

import { useRef } from 'react';
import { ExportarOrganograma } from '@/components/Obra/ExportarOrganograma';
import type { NoOrganograma } from '@/lib/api/types';

/**
 * Organograma gerencial (spec 155): só a liderança, para apresentar — o responsável pela obra no topo, cada setor com o dono
 * (nome, setor e função), abaixo os responsáveis e supervisores, e as equipes resumidas em caixas (disciplina ou "Equipes") com
 * quantas pessoas. Os números são os mesmos do organograma completo (pessoas distintas do ramo, líderes incluídos). Sem foto:
 * o Malhet não guarda foto dos colaboradores (LGPD) — o círculo leva as iniciais.
 */
const SOLTOS = new Set(['Sem setor', 'Sem equipe', 'Em mobilização']);
const AZUL = '#0B2A5B';
const LARANJA = '#E0762F';
const LARGURA = 236;

const iniciais = (nome: string | null | undefined) => {
  const p = (nome ?? '').replace(/^\s*\d+\s*::\s*/, '').trim().split(/\s+/).filter(Boolean);
  return p.length ? (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() : '—';
};

function Lider({ nome, linha1, linha2, cor, grande = false }: { nome: string | null; linha1?: string | null; linha2?: string | null; cor: string; grande?: boolean }) {
  const d = grande ? 76 : 60;
  return (
    <div className="flex flex-col items-center" style={{ width: LARGURA - 16 }}>
      <span className="grid place-items-center rounded-full bg-white font-semibold text-[#0B2A5B] shadow-sm"
        style={{ width: d, height: d, border: `3px solid ${cor}`, fontSize: grande ? 24 : 19 }} aria-hidden="true">{iniciais(nome)}</span>
      <span className="-mt-1 w-full rounded-[4px] px-2 py-1 text-center text-[11.5px] font-bold uppercase leading-[14px] text-white" style={{ background: AZUL }}>
        {(nome ?? '—').replace(/^\s*\d+\s*::\s*/, '')}
        {linha1 && <span className="block font-semibold normal-case">{linha1}</span>}
        {linha2 && <span className="block font-medium normal-case opacity-90">{linha2}</span>}
      </span>
    </div>
  );
}

function Caixa({ titulo, qtd, cor = LARANJA }: { titulo: string; qtd: number; cor?: string }) {
  return (
    <div className="w-[168px] rounded-[4px] px-2 py-2 text-center text-[11.5px] font-bold uppercase leading-[14px] text-white" style={{ background: cor }}>
      {titulo}<span className="block text-[11px] font-semibold normal-case">{qtd} pessoa{qtd === 1 ? '' : 's'}</span>
    </div>
  );
}

/** Responsáveis/supervisores abaixo do setor e as caixas das equipes (por disciplina; equipes soltas numa caixa só). */
function ramo(setor: NoOrganograma) {
  const lideres: NoOrganograma[] = [];
  const caixas = new Map<string, number>();
  let soltas = 0;
  let qtdSoltas = 0;
  const andar = (n: NoOrganograma) => {
    for (const f of n.filhos) {
      if (f.tipo === 'responsavel' || f.tipo === 'supervisor') { lideres.push(f); andar(f); }
      else if (f.tipo === 'disciplina') caixas.set(f.titulo, (caixas.get(f.titulo) ?? 0) + f.qtd);
      else if (f.tipo === 'equipe') { soltas += 1; qtdSoltas += f.qtd; }
      else andar(f);
    }
  };
  andar(setor);
  const lista = [...caixas.entries()].filter(([, q]) => q > 0).map(([t, q]) => ({ titulo: t, qtd: q }));
  if (soltas) lista.push({ titulo: `Equipe${soltas > 1 ? 's' : ''} (${soltas})`, qtd: qtdSoltas });
  return { lideres, caixas: lista };
}

export function OrganogramaGerencial({ raiz, funcaoDe, titulo }: { raiz: NoOrganograma; funcaoDe: (nome: string | null) => string | null; titulo: string }) {
  const area = useRef<HTMLDivElement>(null);
  const setores = raiz.filhos.filter((f) => f.tipo === 'setor' && !SOLTOS.has(f.titulo));
  const soltos = raiz.filhos.filter((f) => f.tipo === 'setor' && SOLTOS.has(f.titulo) && f.qtd > 0);
  const n = setores.length;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end">
        <ExportarOrganograma className="inline-flex h-8 items-center gap-1.5 rounded-full border border-m-stroke bg-m-surface-raised px-3 text-[12.5px] font-medium text-m-text-primary hover:bg-m-surface-hover"
          alvo={() => area.current} preparar={() => () => undefined} tituloPadrao={titulo} pessoas={raiz.qtd} />
      </div>
      <div className="overflow-auto rounded-m-md border border-m-stroke-subtle bg-white p-6" role="img" aria-label="Organograma gerencial da obra">
        <div ref={area} className="mx-auto flex w-max flex-col items-center bg-white px-4 pb-6 pt-2 text-[#0B2A5B]">
          <Lider nome={raiz.responsavel} linha1={raiz.titulo} linha2={`${raiz.qtd} pessoas · ${funcaoDe(raiz.responsavel) ?? 'Responsável pela obra'}`} cor="#C81E1E" grande />
          {n > 0 && <span className="h-6 w-0.5 bg-[#C81E1E]" aria-hidden="true" />}
          <div className="relative flex items-start">
            {n > 1 && <span className="absolute top-0 h-0.5 bg-[#C81E1E]" style={{ left: LARGURA / 2, right: LARGURA / 2 }} aria-hidden="true" />}
            {setores.map((st) => {
              const cor = st.cor ?? '#1F4E8C';
              const { lideres, caixas } = ramo(st);
              return (
                <div key={st.id} className="flex flex-col items-center" style={{ width: LARGURA }}>
                  <span className="h-5 w-0.5 bg-[#C81E1E]" aria-hidden="true" />
                  <Lider nome={st.responsavel ?? st.titulo} linha1={st.titulo} linha2={`${funcaoDe(st.responsavel) ?? 'Responsável do setor'} · ${st.qtd} pessoas`} cor={cor} />
                  {(lideres.length > 0 || caixas.length > 0) && <span className="h-4 w-0.5" style={{ background: cor }} aria-hidden="true" />}
                  {lideres.length > 0 && (
                    <div className="flex w-full flex-wrap justify-center gap-x-2 gap-y-3 border-t-2 pt-3" style={{ borderColor: cor }}>
                      {lideres.map((l) => (
                        <div key={l.id} className="flex flex-col items-center" style={{ width: (LARGURA - 32) / 2 }}>
                          <span className="grid h-12 w-12 place-items-center rounded-full bg-white text-[15px] font-semibold shadow-sm" style={{ border: `3px solid ${cor}` }} aria-hidden="true">{iniciais(l.titulo)}</span>
                          <span className="mt-0.5 text-center text-[10.5px] font-bold uppercase leading-[13px]">{l.titulo}</span>
                          <span className="text-center text-[10px] leading-[12px] text-[#4B5563]">{l.detalhe}{l.tipo === 'supervisor' ? ' · supervisor' : ''} · {l.qtd} pessoas</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {caixas.length > 0 && (
                    <div className="mt-3 flex flex-col items-center gap-2">
                      {caixas.map((c) => <Caixa key={c.titulo} titulo={c.titulo} qtd={c.qtd} />)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {soltos.length > 0 && (
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {soltos.map((s) => <Caixa key={s.id} titulo={s.titulo} qtd={s.qtd} cor="#6B7280" />)}
            </div>
          )}
        </div>
      </div>
      <p className="text-[12px] text-m-text-muted">Cada número conta as pessoas distintas do ramo, com quem lidera. Sem foto: o Malhet não guarda foto dos colaboradores; o círculo leva as iniciais.</p>
    </div>
  );
}
