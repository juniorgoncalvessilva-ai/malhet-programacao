'use client';

import { useQuery } from '@tanstack/react-query';
import { Users, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { BuscaEfetivo } from '@/components/Obra/BuscaEfetivo';
import { Botao, Campo, Erro, Selecao } from '@/components/Obra/ui';
import { useSetores } from '@/hooks/programacao/planejamento';
import { useApi } from '@/hooks/programacao/useApi';
import type { Colaborador } from '@/lib/api/types';
import { darCrachas, resumoCrachas } from '@/lib/efetivo/crachas';
import { type ConfigNomeEquipe, limparDisciplina, nomeEquipe } from '@/lib/equipes/nome';

const LIDER = /ENCARREG|L[IÍ]DER|SUPERVIS|MESTRE|FEITOR/i;
const TURNOS = ['Diurno', 'Noturno', 'Administrativo', 'Turno A', 'Turno B', 'Turno C'];

/** Spec 166: criar a equipe na própria tela do Efetivo com as pessoas selecionadas — encarregado (qualquer pessoa do
 *  efetivo; sugere quem da seleção tem função de liderança), engenheiro/responsável, supervisor, setor e disciplina. */
export function NovaEquipeEfetivo({ selecionados: escolhidos, efetivo, onFechar, onCriada }: {
  selecionados: Colaborador[]; efetivo: Colaborador[]; onFechar: () => void; onCriada: (nome: string) => void;
}) {
  const api = useApi();
  const config = useQuery({ queryKey: ['equipes-config'], queryFn: () => api.get<ConfigNomeEquipe>('/equipes/config') });
  const setores = useSetores();
  // quem fica sem crachá pode sair da seleção aqui mesmo (spec 166)
  const [fora, setFora] = useState<Set<number>>(new Set());
  const selecionados = useMemo(() => escolhidos.filter((c) => !fora.has(c.id)), [escolhidos, fora]);
  const [dandoCrachas, setDandoCrachas] = useState(false);
  const sugerido = useMemo(() => selecionados.find((c) => LIDER.test(c.funcao ?? '') && !c.encarregado_de) ?? null, [selecionados]);
  const [enc, setEnc] = useState<Colaborador | null>(sugerido);
  const [resp, setResp] = useState<Colaborador | null>(null);
  const [sup, setSup] = useState<Colaborador | null>(null);
  const [manual, setManual] = useState(false);
  const [nome, setNome] = useState('');
  const [disciplinaNome, setDisciplinaNome] = useState('');
  const [setorId, setSetorId] = useState('');
  const [subsetorId, setSubsetorId] = useState('');
  const [turno, setTurno] = useState('Diurno');
  const [jornada, setJornada] = useState('9');
  const [erro, setErro] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape' && !enviando) onFechar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onFechar, enviando]);

  const padrao = !manual && !!config.data;
  const precisaDisciplina = padrao && !!config.data?.modelo_nome.includes('{disciplina}');
  const setor = setores.data?.setores.find((s) => String(s.id) === setorId) ?? null;
  const disciplinas = setor?.disciplinas ?? setores.data?.setores.flatMap((s) => s.disciplinas) ?? [];
  // a disciplina do organograma sugere o texto do nome padrão (EQUIPE.{n}_{disciplina})
  const escolherDisciplina = (id: string) => {
    setSubsetorId(id);
    const d = disciplinas.find((x) => String(x.id) === id);
    if (d) { setSetorId(String(d.setor_id)); if (!disciplinaNome.trim()) setDisciplinaNome(limparDisciplina(d.nome)); }
  };
  // o encarregado também precisa de crachá (pode não estar na seleção)
  const encAtual = enc ? efetivo.find((c) => c.id === enc.id) ?? enc : null; // crachá salvo aqui volta pela lista
  const semCracha = [...selecionados, ...(encAtual && !selecionados.some((c) => c.id === encAtual.id) ? [encAtual] : [])].filter((c) => !c.cracha);
  const membros = selecionados.filter((c) => c.id !== enc?.id);
  const jaEncarrega = enc?.encarregado_de ?? null;
  const pronto = !!enc && !jaEncarrega && !semCracha.length && (padrao ? (!precisaDisciplina || !!disciplinaNome.trim()) : nome.trim().length >= 2);

  const crachasAutomaticos = async (provisorio = false) => {
    setDandoCrachas(true);
    try {
      const x = resumoCrachas(await darCrachas(api.post, semCracha.map((c) => c.id), provisorio));
      if (x.ok) toast.success(x.ok);
      if (x.pendente) toast.warning(x.pendente, { duration: 15000 });
    } catch (e) { toast.error((e as Error).message); } finally { setDandoCrachas(false); }
  };

  const criar = async () => {
    if (!enc) return;
    setEnviando(true); setErro(null);
    try {
      const e = await api.post<{ nome: string; codigo_simova: string }>('/efetivo/equipes', {
        nome: padrao ? '' : nome.trim(), disciplina_padrao: padrao ? limparDisciplina(disciplinaNome) : null,
        encarregado_id: enc.id, colaboradores: selecionados.map((c) => c.id), turno, jornada_horas: Number(jornada) || 9,
        responsavel_id: resp?.id ?? null, supervisor_id: sup?.id ?? null,
        setor_id: setorId ? Number(setorId) : null, subsetor_id: subsetorId ? Number(subsetorId) : null,
      });
      toast.success(`Equipe ${e.nome} criada (código Simova ${e.codigo_simova}) com ${membros.length + 1} pessoa(s)`);
      onCriada(e.nome);
    } catch (x) { setErro(x); } finally { setEnviando(false); }
  };

  const pessoa = (c: Colaborador | null, limpar: () => void, papel: string) => c && (
    <div className="flex items-center justify-between gap-2 rounded-m-md border border-m-accent/40 bg-m-accent-subtle px-3 py-2 text-[13px]">
      <span className="min-w-0"><b className="block truncate text-m-text-primary">{c.nome}</b>
        <span className="block truncate text-[11.5px] text-m-text-muted">{[c.matricula && `mat. ${c.matricula}`, c.funcao, c.encarregado_de && `encarrega ${c.encarregado_de}`].filter(Boolean).join(' · ')}</span></span>
      <button type="button" aria-label={`Trocar ${papel}`} onClick={limpar} className="shrink-0 text-m-text-muted hover:text-m-danger"><X size={15} /></button>
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Nova equipe com os selecionados"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !enviando) onFechar(); }}>
      <div className="flex max-h-[92vh] w-full max-w-[760px] flex-col overflow-hidden rounded-[20px] border border-m-stroke-subtle bg-m-surface-raised">
        <header className="flex items-start justify-between gap-3 border-b border-m-stroke-subtle px-5 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.4px] text-m-text-muted">Efetivo · nova equipe</p>
            <h2 className="text-[17px] font-semibold text-m-text-primary">Equipe com {selecionados.length} pessoa(s) selecionada(s)</h2>
          </div>
          <button type="button" aria-label="Fechar" onClick={onFechar} className="text-m-text-muted hover:text-m-text-primary"><X size={18} /></button>
        </header>
        <div className="flex flex-col gap-4 overflow-auto px-5 py-4">
          <section className="grid gap-3 md:grid-cols-2">
            {padrao && config.data ? (
              <div>
                <Campo rotulo="Disciplina (nome da equipe)" required={precisaDisciplina} list="disciplinas-nova-equipe" placeholder="FORMA, CONCRETO…"
                  value={disciplinaNome} onChange={(e) => setDisciplinaNome(e.target.value)} />
                <datalist id="disciplinas-nova-equipe">{config.data.disciplinas.map((d) => <option key={d} value={d} />)}</datalist>
                <p className="mt-1 text-[12px] text-m-text-secondary">Nome: <b className="text-m-text-primary">{nomeEquipe(config.data.modelo_nome, config.data.proximo_numero, disciplinaNome || '…', config.data.digitos)}</b>
                  <button type="button" className="ml-1.5 font-semibold text-m-accent underline" onClick={() => setManual(true)}>digitar</button></p>
              </div>
            ) : (
              <Campo rotulo="Nome da equipe" required placeholder="EQUIPE.22_CONCRETO" value={nome} onChange={(e) => setNome(e.target.value)} />
            )}
            <div className="grid grid-cols-2 gap-3">
              <Selecao rotulo="Turno" value={turno} onChange={(e) => setTurno(e.target.value)}>{TURNOS.map((t) => <option key={t}>{t}</option>)}</Selecao>
              <Campo rotulo="Jornada (h/dia)" type="number" step="0.25" value={jornada} onChange={(e) => setJornada(e.target.value)} />
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-m-text-primary">Quem lidera?</h3>
            <div className="grid gap-3 md:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                {enc ? pessoa(enc, () => setEnc(null), 'encarregado')
                  : <BuscaEfetivo rotulo="Encarregado *" pessoas={[...selecionados, ...efetivo.filter((c) => !selecionados.some((x) => x.id === c.id))]}
                      prioridade={LIDER} ondeEsta={(c) => (selecionados.some((x) => x.id === c.id) ? 'selecionado' : c.encarregado_de ? `encarrega ${c.encarregado_de}` : c.equipe)} onEscolher={setEnc} />}
                {enc && <span className="text-[11px] font-semibold uppercase tracking-[0.4px] text-m-text-muted">Encarregado</span>}
                {jaEncarrega && <span className="text-[12px] font-semibold text-m-danger">{enc?.nome} já encarrega {jaEncarrega}: escolha outra pessoa ou troque lá.</span>}
              </div>
              <div className="flex flex-col gap-1.5">
                {resp ? pessoa(resp, () => setResp(null), 'engenheiro') : <BuscaEfetivo rotulo="Engenheiro / responsável" pessoas={efetivo} prioridade={/ENGENH|COORDEN|GERENT|RESPONS/i} onEscolher={setResp} />}
                {resp && <span className="text-[11px] font-semibold uppercase tracking-[0.4px] text-m-text-muted">Engenheiro / responsável</span>}
              </div>
              <div className="flex flex-col gap-1.5">
                {sup ? pessoa(sup, () => setSup(null), 'supervisor') : <BuscaEfetivo rotulo="Supervisor" pessoas={efetivo} prioridade={/SUPERVIS|MESTRE/i} onEscolher={setSup} />}
                {sup && <span className="text-[11px] font-semibold uppercase tracking-[0.4px] text-m-text-muted">Supervisor</span>}
              </div>
            </div>
            <p className="text-[12px] text-m-text-muted">O encarregado pode ser qualquer pessoa do efetivo (não precisa estar na seleção). Engenheiro e supervisor podem ficar para depois.</p>
          </section>

          <section className="grid gap-3 md:grid-cols-2">
            <Selecao rotulo="Setor" value={setorId} onChange={(e) => { setSetorId(e.target.value); setSubsetorId(''); }}>
              <option value="">Sem setor</option>
              {setores.data?.setores.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </Selecao>
            <Selecao rotulo="Disciplina do organograma" value={subsetorId} onChange={(e) => escolherDisciplina(e.target.value)} disabled={!disciplinas.length}>
              <option value="">{disciplinas.length ? 'Sem disciplina' : 'Nenhuma disciplina cadastrada'}</option>
              {disciplinas.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
            </Selecao>
          </section>

          <section className="flex flex-col gap-1.5">
            <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-m-text-primary"><Users size={15} className="text-m-accent" />Pessoas ({membros.length + (enc ? 1 : 0)})</h3>
            <ul className="grid max-h-[180px] gap-x-6 overflow-auto text-[12.5px] md:grid-cols-2">
              {enc && <li className="flex justify-between gap-2 border-t border-m-stroke-subtle py-1"><b className="truncate">{enc.nome}</b><span className="shrink-0 text-[11.5px] font-semibold text-m-accent">encarregado</span></li>}
              {membros.map((c) => (
                <li key={c.id} className="flex justify-between gap-2 border-t border-m-stroke-subtle py-1">
                  <span className="truncate">{c.nome}</span>
                  <span className={`shrink-0 text-[11.5px] ${c.cracha ? 'text-m-text-muted' : 'font-semibold text-m-warning'}`}>{c.cracha ? (c.equipe ? `sai de ${c.equipe}` : c.funcao ?? '') : 'sem crachá'}</span>
                </li>
              ))}
            </ul>
            {semCracha.length > 0 && (
              <CrachasPendentes pessoas={semCracha} dando={dandoCrachas} onAutomatico={crachasAutomaticos}
                onTirar={(ids) => setFora((f) => new Set([...f, ...ids.filter((id) => id !== enc?.id)]))} />
            )}
            {membros.some((c) => c.equipe) && <p className="text-[12px] text-m-text-muted">Quem está em outra equipe muda para esta (cada pessoa fica numa equipe só).</p>}
          </section>
          <Erro erro={erro} />
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-m-stroke-subtle px-5 py-3">
          <Botao variante="secundario" onClick={onFechar} disabled={enviando}>Cancelar</Botao>
          <Botao onClick={criar} disabled={!pronto || enviando}>{enviando ? 'Criando…' : `Criar equipe com ${membros.length + (enc ? 1 : 0)} pessoa(s)`}</Botao>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** Spec 166: quem está sem crachá do Simova ganha o crachá ali mesmo — automático (Vale/matrícula) ou digitado pessoa a pessoa
 * (Tilapinha, por exemplo, não tem matrícula) — sem sair do card. */
function CrachasPendentes({ pessoas, dando, onAutomatico, onTirar }: {
  pessoas: Colaborador[]; dando: boolean; onAutomatico: (provisorio?: boolean) => void; onTirar: (ids: number[]) => void;
}) {
  const api = useApi();
  const [valores, setValores] = useState<Record<number, string>>({});
  const [erros, setErros] = useState<Record<number, string>>({});
  const [salvando, setSalvando] = useState(false);
  const comNumero = pessoas.filter((c) => c.cracha_vale || c.matricula);
  const digitados = pessoas.filter((c) => (valores[c.id] ?? '').trim());
  const salvar = async () => {
    setSalvando(true);
    const novos: Record<number, string> = {};
    let ok = 0;
    for (const c of digitados) {
      try { await api.put(`/efetivo/colaboradores/${c.id}/cracha`, { cracha: valores[c.id].trim() }); ok += 1; }
      catch (e) { novos[c.id] = (e as Error).message; }
    }
    setErros(novos); setSalvando(false);
    if (ok) toast.success(`${ok} crachá(s) salvo(s)`);
    if (Object.keys(novos).length) toast.warning(`${Object.keys(novos).length} crachá(s) não salvo(s) — veja ao lado do nome`);
  };
  return (
    <div className="flex flex-col gap-2 rounded-m-md border border-m-warning/40 bg-m-warning-subtle px-3 py-2.5 text-[12.5px] text-m-text-primary">
      <p><b>{pessoas.length} pessoa(s) sem crachá do Simova</b> — sem crachá não entram em equipe. Resolva aqui mesmo:</p>
      <div className="flex flex-wrap items-center gap-2">
        <Botao onClick={() => onAutomatico(true)} disabled={dando}>{dando ? 'Definindo…' : `Dar crachá aos ${pessoas.length} (Vale, matrícula ou provisório)`}</Botao>
        {comNumero.length > 0 && <Botao variante="secundario" onClick={() => onAutomatico(false)} disabled={dando}>Só crachá Vale ou matrícula ({comNumero.length})</Botao>}
      </div>
      <p className="text-m-text-secondary">
        Provisório = PROV00001, PROV00002… até chegar o crachá da contratante (Vale): entra na equipe, na presença e no organograma,
        não vai ao Simova e é trocado sozinho quando a planilha trouxer o crachá Vale (ou ao digitar o crachá na lista).
        {comNumero.length > 0 && ' Quem tem crachá Vale ou matrícula livre recebe esse número em vez do provisório.'}
      </p>
      <p className="text-m-text-secondary">Ou digite o crachá de cada um:</p>
      <ul className="grid max-h-[220px] gap-x-4 gap-y-1 overflow-auto md:grid-cols-2">
        {pessoas.map((c) => (
          <li key={c.id} className="flex flex-col gap-0.5">
            <label className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate" title={c.nome}>{c.nome}</span>
              <input value={valores[c.id] ?? ''} onChange={(e) => setValores((v) => ({ ...v, [c.id]: e.target.value }))}
                placeholder={c.cracha_vale ?? c.matricula ?? 'crachá'} aria-label={`Crachá de ${c.nome}`}
                className="h-8 w-[110px] shrink-0 rounded-[8px] border border-m-stroke bg-m-surface-field px-2 text-[12.5px] tabular-nums outline-none focus:border-m-accent" />
            </label>
            {erros[c.id] && <span className="text-[11.5px] font-semibold text-m-danger">{erros[c.id]}</span>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Botao variante="secundario" onClick={salvar} disabled={!digitados.length || salvando}>{salvando ? 'Salvando…' : `Salvar crachás digitados (${digitados.length})`}</Botao>
        <Botao variante="secundario" onClick={() => onTirar(pessoas.map((c) => c.id))}>Tirar os sem crachá da seleção</Botao>
      </div>
    </div>
  );
}
