'use client';

import { useQuery } from '@tanstack/react-query';
import { PainelIndicador } from '@/components/Emociograma/PainelIndicador';
import { TopoM, cartaoM } from '@/components/Mobile/ui';
import { Esqueleto } from '@/components/Obra/Esqueleto';
import { useApi } from '@/hooks/programacao/useApi';
import type { IndicadorEmo } from '@/lib/emociograma';
import { isoDia } from '@/lib/presenca/dia';

/** Emociograma da obra no celular (spec 158): o mesmo indicador do computador, só números. */
export default function EmociogramaIndicadorPage() {
  const api = useApi();
  const hoje = isoDia(new Date());
  const q = useQuery({ queryKey: ['emociograma', 'indicador', hoje], queryFn: () => api.get<IndicadorEmo>(`/emociograma/indicador?ate=${hoje}`) });
  return (
    <>
      <TopoM titulo="Emociograma" voltar="/m/indicadores" sub="Como o efetivo está hoje" />
      <section className={cartaoM}>{q.data ? <PainelIndicador d={q.data} compacto /> : q.isError ? <span className="text-[14px] text-m-text-muted">Não deu para carregar agora.</span> : <Esqueleto className="h-60 w-full" />}</section>
    </>
  );
}
