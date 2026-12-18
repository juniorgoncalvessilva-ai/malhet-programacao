'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, RotateCcw, Save } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Calculado, type MemoriaCalculo } from '@/components/Obra/Calculado';
import { Carregando } from '@/components/Obra/Esqueleto';
import { Botao, Cabecalho, Chip, Erro, Indicador, Painel, Pilula, Tabela, td, tdNum } from '@/components/Obra/ui';
import { useApi } from '@/hooks/programacao/useApi';
import { useObra } from '@/lib/obra/ObraProvider';

/**
 * HH apontado por pessoa × atividade (spec 167 — paridade com o Simova). No fechamento do dia o encarregado/apontador
 * distribui as horas de cada presente da equipe entre as atividades do dia; a sugestão divide a jornada por igual.
 * Com o realizado, sai o HH/un real de cada atividade ao lado do HH/un da CPU.
 */
interface EquipeDia { id: number; nome: string; encarregado: string | null; atividades: number; hh_apontado: number; apontado: boolean }
interface Linha { id: number; codigo: string; descricao: string; unidade: string | null; area: string; previsto: number | null; realizado: number | null; hh_un: number | null }
interface Pessoa { id: number; nome: string; funcao: string | null; papel: string; presente: boolean; recebido: boolean }
interface Item { colaborador_id: number; linha_id: number; horas: number }
interface Dia {
  data: string; equipe: { id: number; nome: string; encarregado: string | null; jornada: number };
  programacao: { id: number; titulo: string } | null; linhas: Linha[]; pessoas: Pessoa[]; itens: Item[]; salvo: boolean;
  extra_max: number; aviso: string | null; hh_apontado: number; hh_disponivel: number; memoria: MemoriaCalculo;
}
interface Indice { programacao: { id: number; titulo: string }; atividades: { id: number; codigo: string; descricao: string; unidade: string | null; equipe: string | null; dias: number; hh_apontado: number; realizado: number; hh_un_real: number | null; hh_un_cpu: number | null; fator: number | null; memoria: MemoriaCalculo }[] }

const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const somarDias = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const dataBR = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
const n = (v: number | null | undefined, casas = 2) => (v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: casas }));
const chave = (c: number, l: number) => `${c}:${l}`;

function sugerir(pessoas: Pessoa[], linhas: Linha[], jornada: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (!linhas.length || !jornada) return out;
  const parte = Math.round((jornada / linhas.length) * 100) / 100;
  for (const p of pessoas.filter((x) => x.presente)) {
    linhas.forEach((l, i) => { out[chave(p.id, l.id)] = i < linhas.length - 1 ? parte : Math.round((jornada - parte * (linhas.length - 1)) * 100) / 100; });
  }
  return out;
}

function memoriaSoma(titulo: string, partes: { nome: string; horas: number }[], fonte: string): MemoriaCalculo {
  const total = partes.reduce((a, b) => a + b.horas, 0);
  return {
    chave: 'soma', titulo, valor: `${n(total)} h`, formula: 'Σ horas digitadas no apontamento',
    passos: partes.filter((p) => p.horas).map((p) => ({ descricao: p.nome, conta: 'horas apontadas', resultado: `${n(p.horas)} h`, destaque: false })),
    fontes: [{ dado: 'Horas', valor: `${n(total)} h`, origem: 'Apontamento de HH (esta tela)', local: fonte }], notas: [],
  };
}

export function HhApontado({ compacto = false }: { compacto?: boolean }) {
  const api = useApi();
  const { pode } = useObra();
  const podeApontar = pode('encarregado');
  const [data, setData] = useState(hojeIso());
  const [equipeId, setEquipeId] = useState<number | null>(null);
  const equipes = useQuery({ queryKey: ['hh-equipes', data], queryFn: () => api.get<{ programacao: { id: number; titulo: string } | null; equipes: EquipeDia[] }>(`/campo/hh-apontado/equipes?data=${data}`) });
  const lista = equipes.data?.equipes ?? [];
  useEffect(() => { if (lista.length && !lista.some((e) => e.id === equipeId)) setEquipeId(lista[0].id); }, [lista, equipeId]);

  const dia = useQuery({ queryKey: ['hh-dia', equipeId, data], enabled: !!equipeId, queryFn: () => api.get<Dia>(`/campo/hh-apontado?equipe_id=${equipeId}&data=${data}`) });
  const [horas, setHoras] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!dia.data) return;
    setHoras(Object.fromEntries(dia.data.itens.map((x) => [chave(x.colaborador_id, x.linha_id), x.horas])));
  }, [dia.data]);

  const progId = equipes.data?.programacao?.id;
  const indice = useQuery({ queryKey: ['hh-indice', progId], enabled: !!progId, queryFn: () => api.get<Indice>(`/campo/hh-apontado/indice?programacao_id=${progId}`) });

  const d = dia.data;
  const presentes = useMemo(() => (d?.pessoas ?? []).filter((p) => p.presente), [d]);
  const limite = (d?.equipe.jornada ?? 0) + (d?.extra_max ?? 0);
  const totalPessoa = (pid: number) => (d?.linhas ?? []).reduce((a, l) => a + (horas[chave(pid, l.id)] || 0), 0);
  const totalLinha = (lid: number) => presentes.reduce((a, p) => a + (horas[chave(p.id, lid)] || 0), 0);
  const acima = presentes.filter((p) => totalPessoa(p.id) > limite + 1e-9);
  const total = presentes.reduce((a, p) => a + totalPessoa(p.id), 0);

  const salvar = useMutation({
    mutationFn: () => api.put<Dia>('/campo/hh-apontado', {
      equipe_id: equipeId, data,
      itens: presentes.flatMap((p) => (d?.linhas ?? []).map((l) => ({ colaborador_id: p.id, linha_id: l.id, horas: horas[chave(p.id, l.id)] || 0 }))),
    }),
    onSuccess: () => toast.success('HH do dia apontado'),
  });

  const pendentes = lista.filter((e) => !e.apontado).length;
  return (
    <div className="flex flex-col gap-4">
      <Cabecalho eyebrow="Executar · HH apontado" cor="var(--m-proc-executar)"
        titulo={equipes.isLoading ? 'Carregando o dia…' : lista.length ? `${dataBR(data)}: ${lista.length - pendentes} de ${lista.length} equipe(s) com HH apontado` : `${dataBR(data)}: nenhuma equipe com atividade programada`}
        acoes={(
          <div className="flex items-center gap-1.5">
            <Botao variante="secundario" className="h-9 px-2.5" aria-label="Dia anterior" onClick={() => setData(somarDias(data, -1))}><ChevronLeft size={16} /></Botao>
            <input type="date" className="h-9 rounded-full border border-m-stroke bg-m-surface px-3 text-[13px]" value={data} max={hojeIso()} onChange={(e) => e.target.value && setData(e.target.value)} />
            <Botao variante="secundario" className="h-9 px-2.5" aria-label="Próximo dia" disabled={data >= hojeIso()} onClick={() => setData(somarDias(data, 1))}><ChevronRight size={16} /></Botao>
          </div>
        )} />

      {equipes.isLoading ? <Carregando /> : !lista.length ? (
        <Painel titulo="Quem apontar?"><p className="text-[13px] text-m-text-muted">{equipes.data?.programacao ? 'Nenhuma equipe tem atividade com previsto ou realizado neste dia.' : 'Não há programação emitida cobrindo este dia.'}</p></Painel>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Equipes do dia">
            {lista.map((e) => (
              <Chip key={e.id} ativo={e.id === equipeId} onClick={() => setEquipeId(e.id)}>
                {e.nome}{e.apontado ? ` · ${n(e.hh_apontado)} h` : ' · pendente'}
              </Chip>
            ))}
          </div>

          {dia.isLoading || !d ? <Carregando /> : (
            <>
              {!compacto && (
                <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
                  <Indicador rotulo="HH apontado" valor={<Calculado chave="hh_apontado" memoria={() => d.memoria}>{n(total)} h</Calculado>} detalhe={d.salvo ? 'gravado' : 'sugestão, ainda não gravado'} tom={d.salvo ? 'sucesso' : 'atencao'} />
                  <Indicador rotulo="HH disponível" valor={`${n(d.hh_disponivel)} h`} detalhe={`${presentes.length} presente(s) × ${n(d.equipe.jornada)} h`} />
                  <Indicador rotulo="Atividades" valor={d.linhas.length} detalhe="com previsto ou realizado no dia" />
                  <Indicador rotulo="Acima do limite" valor={acima.length} detalhe={`jornada + ${n(d.extra_max)} h de extra`} tom={acima.length ? 'perigo' : undefined} />
                </div>
              )}
              {d.aviso && <Pilula tom="atencao">{d.aviso}</Pilula>}

              <Painel titulo="Em que cada um trabalhou hoje?"
                subtitulo={`${d.equipe.nome}${d.equipe.encarregado ? ` · Enc. ${d.equipe.encarregado}` : ''} · jornada ${n(d.equipe.jornada)} h`}
                acoes={podeApontar && d.linhas.length > 0 && presentes.length > 0 ? (
                  <div className="flex gap-2">
                    <Botao variante="secundario" onClick={() => setHoras(sugerir(d.pessoas, d.linhas, d.equipe.jornada))}><RotateCcw size={15} /> Dividir por igual</Botao>
                    <Botao disabled={salvar.isPending || acima.length > 0} onClick={() => salvar.mutate()}><Save size={15} /> Gravar</Botao>
                  </div>
                ) : undefined}>
                <div className="flex flex-col gap-3">
                  <ul className="flex flex-col gap-1 text-[12.5px] text-m-text-secondary">
                    {d.linhas.map((l) => (
                      <li key={l.id} className="flex flex-wrap items-baseline justify-between gap-2">
                        <span><b className="font-semibold text-m-text-primary">{l.codigo}</b> {l.descricao} <span className="text-m-text-muted">· {l.area}</span></span>
                        <Calculado chave="soma" memoria={() => memoriaSoma(`HH na atividade ${l.codigo}`, presentes.map((p) => ({ nome: p.nome, horas: horas[chave(p.id, l.id)] || 0 })), l.descricao)}>
                          {n(totalLinha(l.id))} h
                        </Calculado>
                      </li>
                    ))}
                  </ul>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {d.pessoas.map((p) => {
                      const t = totalPessoa(p.id);
                      const passou = p.presente && t > limite + 1e-9;
                      return (
                        <div key={p.id} className={`flex flex-col gap-2 rounded-[14px] border p-3 ${passou ? 'border-m-danger' : 'border-m-stroke-subtle'} ${p.presente ? '' : 'opacity-60'}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-semibold text-m-text-primary">{p.nome}</div>
                              <div className="text-[11.5px] text-m-text-muted">{p.funcao ?? '—'}{p.papel === 'encarregado' ? ' · encarregado' : ''}{p.recebido ? ' · emprestado' : ''}</div>
                            </div>
                            {p.presente ? (
                              <Calculado chave="soma" className={passou ? 'text-m-danger' : ''}
                                memoria={() => memoriaSoma(`Horas de ${p.nome} no dia`, d.linhas.map((l) => ({ nome: `${l.codigo} ${l.descricao}`, horas: horas[chave(p.id, l.id)] || 0 })), d.equipe.nome)}>
                                {n(t)} h
                              </Calculado>
                            ) : <Pilula tom="neutro">ausente</Pilula>}
                          </div>
                          {p.presente && d.linhas.map((l) => (
                            <label key={l.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                              <span className="min-w-0 truncate text-m-text-secondary">{l.codigo} {l.descricao}</span>
                              <input type="number" inputMode="decimal" min={0} max={24} step={0.25} disabled={!podeApontar}
                                aria-label={`Horas de ${p.nome} em ${l.codigo}`}
                                className="h-9 w-20 shrink-0 rounded-[10px] border border-m-stroke bg-m-surface px-2 text-right tabular-nums"
                                value={horas[chave(p.id, l.id)] ?? ''}
                                onChange={(e) => setHoras({ ...horas, [chave(p.id, l.id)]: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)) })} />
                            </label>
                          ))}
                          {passou && <span className="text-[11.5px] text-m-danger">passa de {n(limite)} h (jornada + extra)</span>}
                        </div>
                      );
                    })}
                  </div>
                  <Erro erro={salvar.error} />
                </div>
              </Painel>
            </>
          )}

          {!compacto && indice.data && indice.data.atividades.length > 0 && (
            <Painel titulo="Quanto HH cada atividade gastou por unidade?" subtitulo={`${indice.data.programacao.titulo} · HH apontado ÷ realizado, ao lado da CPU`}>
              <Tabela cabecalho={['Atividade', 'Equipe', 'HH apontado', 'Realizado', 'HH/un real', 'HH/un CPU', 'Real × CPU']} direita={[2, 3, 4, 5, 6]}>
                {indice.data.atividades.map((a) => (
                  <tr key={a.id}>
                    <td className={td}><b className="font-semibold text-m-text-primary">{a.codigo}</b> {a.descricao}</td>
                    <td className={td}>{a.equipe ?? '—'}</td>
                    <td className={tdNum}>{n(a.hh_apontado)} h</td>
                    <td className={tdNum}>{n(a.realizado)} {a.unidade ?? ''}</td>
                    <td className={tdNum}><Calculado chave="indice_real" memoria={() => a.memoria}>{n(a.hh_un_real, 4)}</Calculado></td>
                    <td className={tdNum}>{n(a.hh_un_cpu, 4)}</td>
                    <td className={tdNum}>{a.fator == null ? '—' : <Pilula tom={a.fator > 1.1 ? 'perigo' : a.fator < 0.9 ? 'sucesso' : 'neutro'}>{n(a.fator)}</Pilula>}</td>
                  </tr>
                ))}
              </Tabela>
            </Painel>
          )}
        </>
      )}
    </div>
  );
}
