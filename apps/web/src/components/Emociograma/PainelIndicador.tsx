'use client';

import { Calculado } from '@/components/Obra/Calculado';
import { COR_EMO, type IndicadorEmo, ORDEM_EMO, ROTULO_EMO, pctEmo } from '@/lib/emociograma';

/**
 * Indicador do emociograma (spec 158), igual no computador e no celular: o dia (cada estado e a participação), os últimos
 * dias em barras empilhadas e o dia por setor e por equipe. Só números — grupos com menos de 3 respostas juntam em "Outros".
 */
export function PainelIndicador({ d, compacto = false }: { d: IndicadorEmo; compacto?: boolean }) {
  const h = d.hoje;
  const mem = () => d.memorias['emo:hoje'];
  const dia = d.ate.split('-').reverse().slice(0, 2).join('/');
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[13px] font-semibold uppercase tracking-[0.4px] text-m-text-muted">Hoje · {dia}</span>
          <Calculado chave="emo:hoje" memoria={mem} className="text-[13px] text-m-text-secondary">
            {h.respostas} de {d.efetivo} responderam ({pctEmo(h.respostas, d.efetivo).toLocaleString('pt-BR')}%)
          </Calculado>
        </div>
        <div className={`grid gap-2 ${compacto ? 'grid-cols-3' : 'grid-cols-3 md:max-w-[640px]'}`}>
          {ORDEM_EMO.map((k) => (
            <div key={k} className="flex flex-col gap-1 rounded-[14px] border border-m-stroke-subtle bg-m-surface-raised p-3" style={{ borderTop: `4px solid ${COR_EMO[k]}` }}>
              <span className="text-[12px] font-semibold text-m-text-secondary">{ROTULO_EMO[k]}</span>
              <Calculado chave={`emo:hoje:${k}`} memoria={mem} className="text-[26px] font-semibold leading-8 tabular-nums">{h[k]}</Calculado>
              <span className="text-[12px] tabular-nums text-m-text-muted">{pctEmo(h[k], h.respostas).toLocaleString('pt-BR')}% das respostas</span>
            </div>
          ))}
        </div>
        {h.respostas > 0 && (
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-m-surface-hover" aria-hidden="true">
            {ORDEM_EMO.map((k) => <span key={k} style={{ width: `${pctEmo(h[k], h.respostas)}%`, background: COR_EMO[k] }} />)}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold uppercase tracking-[0.4px] text-m-text-muted">Últimos {d.serie.length} dias</span>
        <div className="flex h-[150px] items-end gap-1" role="img" aria-label="Respostas por dia, por estado">
          {d.serie.map((x) => {
            const max = Math.max(1, ...d.serie.map((y) => y.respostas));
            return (
              <div key={x.data} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                title={`${x.data.split('-').reverse().join('/')}: ${x.respostas} respostas · ${ORDEM_EMO.map((k) => `${ROTULO_EMO[k]} ${x[k]}`).join(' · ')} · participação ${x.participacao.toLocaleString('pt-BR')}%`}>
                <div className="flex w-full flex-col-reverse overflow-hidden rounded-[4px]" style={{ height: `${(x.respostas / max) * 100}%` }}>
                  {ORDEM_EMO.map((k) => <span key={k} style={{ height: `${pctEmo(x[k], x.respostas)}%`, background: COR_EMO[k] }} />)}
                </div>
                <span className="text-[9.5px] tabular-nums text-m-text-muted">{x.data.slice(8)}</span>
              </div>
            );
          })}
        </div>
        <span className="flex flex-wrap gap-3 text-[11.5px] text-m-text-secondary">
          {ORDEM_EMO.map((k) => <span key={k} className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: COR_EMO[k] }} />{ROTULO_EMO[k]}</span>)}
          <span className="text-m-text-muted">· altura = respostas do dia</span>
        </span>
      </section>

      {([['Por setor', d.por_setor], ['Por equipe', d.por_equipe]] as const).map(([t, grupos]) => grupos.length > 0 && (
        <section key={t} className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold uppercase tracking-[0.4px] text-m-text-muted">{t} · hoje</span>
          {grupos.map((g) => (
            <div key={g.grupo} className="flex flex-col gap-1">
              <span className="flex items-baseline gap-2 text-[13px]">
                <span className="min-w-0 flex-1 truncate font-medium" title={g.grupo}>{g.grupo}</span>
                <span className="tabular-nums text-m-text-muted">{g.total} resp.</span>
                {g.ruim > 0 && <span className="text-[12px] font-semibold tabular-nums" style={{ color: COR_EMO.ruim }}>{g.ruim} ruim</span>}
              </span>
              <span className="flex h-2.5 overflow-hidden rounded-full bg-m-surface-hover" aria-hidden="true">
                {ORDEM_EMO.map((k) => <span key={k} style={{ width: `${pctEmo(g[k], g.total)}%`, background: COR_EMO[k] }} />)}
              </span>
            </div>
          ))}
        </section>
      ))}
      <p className="text-[12px] text-m-text-muted">Só números: grupos com menos de 3 respostas juntam em &ldquo;Outros&rdquo;, para ninguém ser identificado. As respostas pelo nome são do SSMA.</p>
    </div>
  );
}
