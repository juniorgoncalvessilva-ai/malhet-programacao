'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronRight, ScanFace, Smile } from 'lucide-react';
import { TopoM } from '@/components/Mobile/ui';
import { Esqueleto } from '@/components/Obra/Esqueleto';
import { useApi } from '@/hooks/programacao/useApi';
import { Link } from '@/i18n/navigation';
import { useObra } from '@/lib/obra/ObraProvider';
import { type DiaObra, isoDia, pct } from '@/lib/presenca/dia';
import { COR_EMO, type IndicadorEmo, ORDEM_EMO, ROTULO_EMO, pctEmo } from '@/lib/emociograma';

/**
 * Indicadores da obra no celular (spec 154): para a gerência e os interessados acompanharem a obra de qualquer lugar. Cada
 * indicador é um cartão com o número de hoje que abre o detalhe; o primeiro é a presença do dia.
 */
export default function IndicadoresObra() {
  const api = useApi();
  const { obra } = useObra();
  const presencaLigada = !obra?.telas_desligadas?.includes('/app/presenca');
  const hoje = isoDia(new Date());
  const q = useQuery({ queryKey: ['presenca', 'dia', hoje], enabled: presencaLigada, queryFn: () => api.get<DiaObra>(`/presenca/dia?data=${hoje}`) });
  const d = q.data;
  // spec 158: o emociograma da obra (só números), do módulo de SSMA
  const emoLigado = !obra?.telas_desligadas?.includes('/app/emociograma');
  const emo = useQuery({ queryKey: ['emociograma', 'indicador', hoje], enabled: emoLigado, queryFn: () => api.get<IndicadorEmo>(`/emociograma/indicador?ate=${hoje}`) });
  const e = emo.data?.hoje;
  return (
    <>
      <TopoM titulo="Indicadores da obra" sub={obra?.nome} />
      {presencaLigada ? (
        <Link href="/m/indicadores/presenca" className="flex items-center gap-4 rounded-[20px] border border-m-stroke-subtle bg-m-surface-raised p-[18px]">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-m-accent-subtle text-m-accent"><ScanFace size={24} aria-hidden="true" /></span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-[16px] font-semibold">Presença do dia</span>
            {d ? (
              <>
                <span className="text-[28px] font-semibold leading-8 tabular-nums">{d.presentes_nas_equipes}<span className="text-[15px] font-medium text-m-text-muted"> de {d.nas_equipes} · {pct(d.presentes_nas_equipes, d.nas_equipes).toLocaleString('pt-BR')}%</span></span>
                <span className="text-[13px] text-m-text-secondary">{d.faltas ?? 0} falta(s) · {d.emprestimos ?? 0} empréstimo(s) · {d.hh_disponivel.toLocaleString('pt-BR')} HH</span>
              </>
            ) : q.isError ? <span className="text-[13px] text-m-text-muted">Não deu para carregar agora.</span> : <Esqueleto className="h-14 w-40" />}
          </span>
          <ChevronRight size={20} className="text-m-text-muted" aria-hidden="true" />
        </Link>
      ) : <p className="rounded-[20px] border border-m-stroke-subtle bg-m-surface-raised p-5 text-[14px] text-m-text-secondary">A apropriação de presença não está contratada nesta obra.</p>}
      {emoLigado && (
        <Link href="/m/indicadores/emociograma" className="flex items-center gap-4 rounded-[20px] border border-m-stroke-subtle bg-m-surface-raised p-[18px]">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-m-accent-subtle text-m-accent"><Smile size={24} aria-hidden="true" /></span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-[16px] font-semibold">Emociograma</span>
            {e && emo.data ? (
              <>
                <span className="text-[28px] font-semibold leading-8 tabular-nums">{e.respostas}<span className="text-[15px] font-medium text-m-text-muted"> de {emo.data.efetivo} · {pctEmo(e.respostas, emo.data.efetivo).toLocaleString('pt-BR')}%</span></span>
                <span className="flex h-2 overflow-hidden rounded-full bg-m-surface-hover" aria-hidden="true">
                  {ORDEM_EMO.map((k) => <span key={k} style={{ width: `${pctEmo(e[k], e.respostas)}%`, background: COR_EMO[k] }} />)}
                </span>
                <span className="text-[13px] text-m-text-secondary">{ORDEM_EMO.map((k) => `${e[k]} ${ROTULO_EMO[k].toLowerCase()}`).join(' · ')}</span>
              </>
            ) : emo.isError ? <span className="text-[13px] text-m-text-muted">Não deu para carregar agora.</span> : <Esqueleto className="h-14 w-40" />}
          </span>
          <ChevronRight size={20} className="text-m-text-muted" aria-hidden="true" />
        </Link>
      )}
    </>
  );
}
