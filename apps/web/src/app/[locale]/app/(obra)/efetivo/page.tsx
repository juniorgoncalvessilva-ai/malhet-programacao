'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, History, Plus, Route, Upload, UserMinus, UserPlus, Users } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useConfirmar } from '@/components/Obra/Confirmar';
import { Abas } from '@/components/Obra/Abas';
import { ResumoEfetivo } from '@/components/Obra/ResumoEfetivo';
import { CadastrosPendentes } from '@/components/Obra/CadastrosPendentes';
import { FichaColaborador } from '@/components/Efetivo/FichaColaborador';
import { Botao, Cabecalho, Campo, Chip, Indicador, Painel, Pilula, Selecao, UploadForm, dataBR } from '@/components/Obra/ui';
import { chaves, useEquipes } from '@/hooks/programacao/queries';
import { k, useEfetivo, useMovimentosEfetivo, useResumoEfetivo } from '@/hooks/programacao/planejamento';
import { useApi } from '@/hooks/programacao/useApi';
import { Link } from '@/i18n/navigation';
import type { Colaborador, SituacaoEfetivo } from '@/lib/api/types';
import { useObra } from '@/lib/obra/ObraProvider';
import { SITUACOES, TOM_SITUACAO } from '@/lib/efetivo/situacoes';
import { Carregando, LinhasCarregando } from '@/components/Obra/Esqueleto';
import { NovaEquipeEfetivo } from '@/components/Efetivo/NovaEquipeEfetivo';
import { type ResultadoCrachas, darCrachas, resumoCrachas } from '@/lib/efetivo/crachas';

const TOM = TOM_SITUACAO;
/** Desenha a lista aos poucos (todo mundo aparece: mais linhas entram ao rolar), para a tela não travar com milhares. */
const LOTE = 200;

/** Resposta de PUT /efetivo/equipe (spec 161): ao tirar, quem saiu, quem já estava sem equipe e quem continua. */
interface RespostaMover {
  movidos: number; equipe: string | null; tirados?: string[]; ja_sem_equipe?: string[]; ainda_em_equipe?: string[]; encarregando?: string[];
}
const lista = (n: string[]) => (n.length > 6 ? `${n.slice(0, 6).join(', ')} e mais ${n.length - 6}` : n.join(', '));
/** O aviso diz o que de fato aconteceu — nunca "sucesso" quando ninguém saiu. */
function avisarMover(r: RespostaMover | null, equipe: string | null | undefined) {
  if (!r) return;
  if (equipe) { toast.success(`${r.movidos} pessoa(s) em ${equipe}`); return; }
  const t = r.tirados ?? [], ja = r.ja_sem_equipe ?? [], ainda = r.ainda_em_equipe ?? [], enc = r.encarregando ?? [];
  if (t.length) toast.success(`${t.length} pessoa(s) tirada(s) da equipe: ${lista(t)}`, { duration: 7000 });
  if (ja.length) toast.info(`${ja.length} já estava(m) sem equipe: ${lista(ja)}`, { duration: 7000 });
  if (ainda.length) toast.error(`Não saiu(saíram) da equipe: ${lista(ainda)}. Avise o suporte com este nome.`, { duration: 12000 });
  if (enc.length) toast.warning(`É encarregado de equipe (troque o encarregado em Equipes): ${lista(enc)}`, { duration: 12000 });
  if (!t.length && !ja.length && !ainda.length && !enc.length) toast.info('Nada mudou');
}

export default function EfetivoPage() {
  const { pode } = useObra();
  const planejar = pode('planejador');
  const api = useApi();
  const qc = useQueryClient();
  const confirmar = useConfirmar();
  const lista = useEfetivo();
  const resumo = useResumoEfetivo();
  const movimentos = useMovimentosEfetivo();
  const equipes = useEquipes();
  // spec 147: equipamento que a pessoa opera (cadastro em Equipamentos)
  const operaQ = useQuery({ queryKey: ['equipamentos', 'por-operador'], queryFn: () => api.get<Record<string, { id: number; nome: string; tag: string | null; situacao: string }[]>>('/equipamentos/por-operador') });
  const [fSit, setFSit] = useState<Set<SituacaoEfetivo>>(new Set(['MOBILIZADO', 'AGUARDANDO_CRACHA', 'EM_PROCESSO', 'PREVISTO', 'AFASTADO']));
  const [empresa, setEmpresa] = useState('');
  const [q, setQ] = useState('');
  const [soSemEquipe, setSoSemEquipe] = useState(false);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [criando, setCriando] = useState(false);
  const [destino, setDestino] = useState('');
  const [importando, setImportando] = useState(false);
  const [diario, setDiario] = useState<EfetivoDiario | null>(null);
  const atualizar = () => { qc.invalidateQueries({ queryKey: k.efetivo }); qc.invalidateQueries({ queryKey: chaves.equipes }); qc.invalidateQueries({ queryKey: ['programacao'] }); };

  const todos = lista.data ?? [];
  const empresas = useMemo(() => [...new Set(todos.map((c) => c.empresa))].sort(), [todos]);
  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    return todos.filter((c) => (!fSit.size || fSit.has(c.situacao)) && (!empresa || c.empresa === empresa)
      && (!soSemEquipe || !c.equipe_id)
      && (!t || c.nome.toLowerCase().includes(t) || (c.matricula ?? '').includes(t) || (c.cracha ?? '').toLowerCase().includes(t) || (c.funcao ?? '').toLowerCase().includes(t) || (c.equipe ?? '').toLowerCase().includes(t)));
  }, [todos, fSit, empresa, q, soSemEquipe]);
  const selecionados = todos.filter((c) => sel.has(c.id));
  const [mostrar, setMostrar] = useState(LOTE);
  useEffect(() => { setMostrar(LOTE); }, [fSit, empresa, q, soSemEquipe]);
  const fim = useRef<HTMLTableRowElement>(null);
  const rolagem = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = fim.current;
    if (!el || mostrar >= filtrados.length) return;
    // a tabela rola dentro da própria caixa: o fim dela é observado nessa rolagem
    const ob = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) setMostrar((m) => m + LOTE); }, { root: rolagem.current, rootMargin: '400px' });
    ob.observe(el);
    return () => ob.disconnect();
  }, [mostrar, filtrados.length]);
  const fora = todos.length - filtrados.length;
  const r = resumo.data;

  const importar = async (fd: FormData) => {
    const arq = fd.get('arquivo');
    if (!(arq instanceof File) || !arq.size) { toast.error('Escolha a planilha de efetivo.'); return; }
    setImportando(true);
    try {
      const x = await api.post<{ novos: number; atualizados: number; fora_do_arquivo: number; sem_matricula: number; efetivo_diario?: EfetivoDiario }>('/efetivo/importar', fd);
      setDiario(x.efetivo_diario ?? null);
      toast.success(x.efetivo_diario
        ? `Efetivo diário de ${dataBR(x.efetivo_diario.data)}: ${x.efetivo_diario.presencas} presença(s), ${x.efetivo_diario.faltas} falta(s)`
        : `${x.novos} novo(s), ${x.atualizados} atualizado(s), ${x.fora_do_arquivo} fora do arquivo`);
      atualizar();
    } catch (e) { toast.error((e as Error).message); } finally { setImportando(false); }
  };
  const mover = async (equipeId: number | null) => {
    const nomeEq = equipes.data?.find((e) => e.id === equipeId)?.nome;
    let resposta: RespostaMover | null = null;
    // spec 166: terceiros sem crachá do Simova ganham o crachá Vale (ou a matrícula) antes de entrar — sem ir à lista um a um
    const semCracha = equipeId ? selecionados.filter((c) => !c.cracha) : [];
    let crachas: ResultadoCrachas | null = null;
    const ok = await confirmar({
      titulo: equipeId ? `Colocar ${sel.size} pessoa(s) em ${nomeEq}?` : `Tirar ${sel.size} pessoa(s) da equipe?`,
      mensagem: equipeId
        ? <>Quem estiver em outra equipe sai dela (cada pessoa fica em uma equipe só).
            {semCracha.length > 0 && <><br /><br /><b>{semCracha.length} pessoa(s) sem crachá do Simova</b> (ex.: {semCracha.slice(0, 3).map((c) => c.nome).join(', ')}).
              Cada uma recebe o <b>crachá Vale</b> da planilha ou, sem ele, a <b>matrícula</b> da empresa (se o número não for de outra pessoa);
              quem não tiver número recebe um <b>crachá provisório</b> (PROV…) até chegar o da contratante — não vai ao Simova e é trocado
              sozinho quando a planilha trouxer o crachá Vale.</>}</>
        : 'As pessoas continuam no efetivo, sem equipe.',
      acao: equipeId ? (semCracha.length ? 'Definir crachás e mover' : 'Mover') : 'Tirar da equipe', perigo: !equipeId,
      executar: async () => {
        let ids = [...sel];
        if (semCracha.length) {
          crachas = await darCrachas(api.post, semCracha.map((c) => c.id), true);
          const fora = new Set(crachas.sem_cracha_ids);
          ids = ids.filter((id) => !fora.has(id));
          if (!ids.length) { const p = resumoCrachas(crachas).pendente; throw new Error(p ?? 'Ninguém ficou com crachá para entrar na equipe.'); }
        }
        resposta = await api.put<RespostaMover>('/efetivo/equipe', { colaboradores: ids, equipe_id: equipeId });
      },
    });
    if (crachas) {
      const r = resumoCrachas(crachas);
      if (r.ok) toast.success(r.ok);
      if (r.pendente) toast.warning(r.pendente, { duration: 15000 });
    }
    if (ok) {
      avisarMover(resposta, equipeId ? nomeEq : null);
      const pendentes = new Set((crachas as ResultadoCrachas | null)?.sem_cracha_ids ?? []);
      setSel(new Set([...sel].filter((id) => pendentes.has(id)))); // quem não entrou fica selecionado
      setDestino(''); atualizar();
    }
  };
  // spec 161: os desmobilizados do aviso, de uma vez
  const tirarDesmobilizados = async () => {
    const ids = r?.desmobilizados_em_equipe_ids ?? [];
    if (!ids.length) return;
    let resposta: RespostaMover | null = null;
    const ok = await confirmar({
      titulo: `Tirar ${ids.length} desmobilizado(s) da equipe?`, mensagem: 'Continuam no efetivo, sem equipe. Cada saída vai para Equipes › Movimentações.',
      acao: 'Tirar da equipe', executar: async () => { resposta = await api.put<RespostaMover>('/efetivo/equipe', { colaboradores: ids, equipe_id: null }); },
    });
    if (ok) { avisarMover(resposta, null); atualizar(); }
  };
  const [crachaEd, setCrachaEd] = useState<{ id: number; valor: string } | null>(null);
  const salvarCracha = async (c: Colaborador) => {
    if (!crachaEd) return;
    try { await api.put(`/efetivo/colaboradores/${c.id}/cracha`, { cracha: crachaEd.valor }); toast.success('Crachá salvo'); setCrachaEd(null); atualizar(); }
    catch (e) { toast.error((e as Error).message); }
  };
  const [aba, setAba] = useState<'efetivo' | 'resumo' | 'importar'>('efetivo');
  const [ficha, setFicha] = useState<number | 'novo' | null>(null);
  const marcarTodos = () => setSel(sel.size ? new Set() : new Set(filtrados.map((c) => c.id)));

  return (
    <>
      <Cabecalho
        eyebrow="Efetivo · mobilização"
        titulo={r ? `${r.ativos} pessoas no efetivo ativo, ${r.em_mobilizacao} em mobilização` : 'Efetivo da obra'}
        acoes={<>
          {planejar && <Botao onClick={() => setFicha('novo')}><UserPlus size={16} /> Novo colaborador</Botao>}
          <Link href="/app/efetivo/mobilizacao"><Botao variante="secundario"><Route size={16} /> Mobilização</Botao></Link>
          <Link href="/app/efetivo/organograma"><Botao variante="secundario"><Users size={16} /> Organograma</Botao></Link>
        </>}
      />

      <CadastrosPendentes />

      <Abas rotulo="Seções do efetivo" ativa={aba} onTrocar={setAba}
        abas={[{ chave: 'efetivo', titulo: 'Efetivo' }, { chave: 'resumo', titulo: 'Resumo por função' }, { chave: 'importar', titulo: 'Importar e histórico' }]} />

      {aba === 'resumo' && (lista.data ? <ResumoEfetivo efetivo={lista.data} /> : <Carregando />)}

      {aba === 'importar' && <>
      {planejar && (
        <Painel titulo={<span className="inline-flex items-center gap-2"><Upload size={18} className="text-m-accent" />Importar a planilha de efetivo</span>}>
          <UploadForm campos={[{ nome: 'arquivo', rotulo: 'Planilha de efetivo (.xls ou .xlsx)' }]} accept=".xls,.xlsx,.xlsm" rotulo="Importar" pendente={importando} onEnviar={importar} />
          <p className="mt-3 text-[12.5px] leading-5 text-m-text-tertiary">
            Dois modelos, reconhecidos pelo cabeçalho: <b className="text-m-text-secondary">Efetivo geral do DP</b> (STATUS, admissão, demissão) e{' '}
            <b className="text-m-text-secondary">Efetivo diário do RDO</b> (SITUAÇÃO e &quot;DATA DO RDO&quot;). No diário, PRESENTE = mobilizado e presente na obra,
            NOITE = presente no turno da noite; FALTA, férias, treinamento e afastado viram falta do dia com o motivo. Quem está em outra obra não entra.
          </p>
          {diario && <ResultadoDiario d={diario} />}
        </Painel>
      )}
      <Painel titulo={<span className="inline-flex items-center gap-2"><History size={18} className="text-m-accent" />O que mudou no efetivo?</span>}>
        <div className="max-h-[320px] overflow-auto text-[13px]">
          {(movimentos.data ?? []).map((m) => (
            <div key={m.id} className="flex flex-wrap gap-x-2 border-b border-m-row py-1.5">
              <span className="w-[130px] shrink-0 text-m-text-muted">{new Date(m.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
              <b className="text-m-text-primary">{m.nome}</b>
              <span className="text-m-text-secondary">{({ ENTRADA: 'entrou no efetivo', SITUACAO: 'situação', FUNCAO: 'função', EQUIPE: 'equipe', FORA_DO_ARQUIVO: 'não veio no arquivo', TURNO: 'turno', CRACHA: 'crachá' } as Record<string, string>)[m.tipo] ?? m.tipo}</span>
              {(m.de || m.para) && m.tipo !== 'FORA_DO_ARQUIVO' && <span>{m.de ?? '—'} → <b>{m.para ?? 'sem equipe'}</b></span>}
            </div>
          ))}
          {!movimentos.data?.length && <p className="text-m-text-muted">Nada ainda.</p>}
        </div>
      </Painel>
      </>}

      {aba === 'efetivo' && <>

      {r && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Indicador rotulo="Efetivo ativo" valor={r.ativos} detalhe="mobilizados e afastados" />
          <Indicador rotulo="Em mobilização" valor={r.em_mobilizacao} detalhe="crachá, exame ou previsto" />
          <Indicador rotulo="Ativos sem equipe" valor={r.sem_equipe} detalhe="não entram na programação" />
          <Indicador rotulo="Desmobilizados em equipe" valor={r.desmobilizados_em_equipe_total ?? r.desmobilizados_em_equipe.length} detalhe="tire da equipe" />
          <Indicador rotulo="Fora do último arquivo" valor={r.fora_do_ultimo_arquivo} detalhe="confira com o DP" />
          <Indicador rotulo="Funções sem de-para" valor={r.funcoes_sem_depara} detalhe={<Link href="/app/efetivo/funcoes" className="font-semibold text-m-accent">associar</Link>} />
        </div>
      )}
      {!!r?.desmobilizados_em_equipe.length && (
        <p className="rounded-m-md border border-m-warning/40 bg-m-warning-subtle px-4 py-2 text-[13px] text-m-text-primary">
          <b>Desmobilizados ainda em equipe:</b> {r.desmobilizados_em_equipe.slice(0, 12).join(', ')}{r.desmobilizados_em_equipe.length > 12 ? '…' : ''}.{' '}
          {pode('planejador') && !!r.desmobilizados_em_equipe_ids?.length && (
            <button type="button" onClick={() => void tirarDesmobilizados()} className="font-semibold text-m-danger underline">Tirar os {r.desmobilizados_em_equipe_ids.length} da equipe</button>
          )}
        </p>
      )}
      {!!r?.crachas_provisorios && (
        <p className="rounded-m-md border border-m-warning/40 bg-m-warning-subtle px-4 py-2 text-[13px] text-m-text-primary">
          <b>{r.crachas_provisorios} pessoa(s) com crachá provisório (PROV…):</b> estão nas equipes, mas não vão ao Simova. O crachá da
          contratante entra sozinho quando a planilha trouxer o crachá Vale, ou em &quot;crachá da contratante&quot; na linha da pessoa{' '}
          <button type="button" className="font-semibold text-m-accent underline" onClick={() => setQ('PROV')}>(ver quem)</button>.
        </p>
      )}
      {!!r?.em_mobilizacao_em_equipe?.length && (
        <p className="rounded-m-md border border-m-info/40 bg-m-info-subtle px-4 py-2 text-[13px] text-m-text-primary">
          <b>Em mobilização já em equipe{(r.em_mobilizacao_em_equipe_total ?? 0) > 1 ? ` (${r.em_mobilizacao_em_equipe_total})` : ''}:</b>{' '}
          {r.em_mobilizacao_em_equipe.slice(0, 12).map((x, i) => (
            <span key={x.id}>{i ? ', ' : ''}<button type="button" className="font-semibold underline" onClick={() => setFicha(x.id)}>{x.nome}</button>
              {' '}<span className="text-m-text-secondary">({x.situacao}{x.status_planilha ? ` · STATUS na planilha do DP: ${x.status_planilha}` : ' · STATUS em branco na planilha do DP'})</span></span>
          ))}
          {r.em_mobilizacao_em_equipe.length > 12 ? '…' : ''}. Não é desmobilizado: a situação vem da coluna STATUS da planilha do DP — vira Mobilizado
          quando o DP marcar &quot;V&quot; ou quando a pessoa vier no Efetivo diário (RDO).
        </p>
      )}
      {!!r?.desmobilizados_encarregando?.length && (
        <p className="rounded-m-md border border-m-warning/40 bg-m-warning-subtle px-4 py-2 text-[13px] text-m-text-primary">
          <b>Desmobilizados que ainda são encarregados:</b> {r.desmobilizados_encarregando.slice(0, 12).join(', ')}. Troque o encarregado da equipe em <a href="equipes" className="font-semibold underline">Equipes</a>.
        </p>
      )}

      <Painel
        titulo="Quem está na obra e em que equipe?"
        subtitulo={`${filtrados.length} de ${todos.length} pessoas${sel.size ? ` · ${sel.size} selecionada(s)` : ''}`}
        acoes={planejar && <div className="flex flex-wrap items-end gap-2">
          <Botao disabled={!sel.size} onClick={() => setCriando(true)}><Plus size={16} /> Criar equipe com selecionados</Botao>
          <Selecao rotulo="Mover para" value={destino} onChange={(e) => setDestino(e.target.value)} className="w-[230px]">
            <option value="">Escolha a equipe…</option>
            {equipes.data?.filter((e) => e.ativo).map((e) => <option key={e.id} value={e.id}>{e.codigo_simova ? `${e.codigo_simova} · ` : ''}{e.nome}</option>)}
          </Selecao>
          <Botao variante="secundario" disabled={!sel.size || !destino} onClick={() => mover(Number(destino))}><ArrowRightLeft size={16} /> Mover</Botao>
          <Botao variante="perigo" disabled={!sel.size} onClick={() => mover(null)}><UserMinus size={16} /> Tirar da equipe</Botao>
        </div>}
      >
        <div className="flex flex-wrap items-center gap-2">
          {SITUACOES.map((s) => (
            <Chip key={s.v} ativo={fSit.has(s.v)} onClick={() => setFSit((x) => { const n = new Set(x); if (n.has(s.v)) n.delete(s.v); else n.add(s.v); return n; })}>
              {s.rotulo} · {r?.por_situacao[s.v] ?? 0}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Campo rotulo="Buscar" placeholder="nome, matrícula, crachá, função ou equipe" value={q} onChange={(e) => setQ(e.target.value)} className="w-[300px]" />
          <Selecao rotulo="Empresa" value={empresa} onChange={(e) => setEmpresa(e.target.value)} className="w-[200px]">
            <option value="">Todas</option>
            {empresas.map((e) => <option key={e}>{e}</option>)}
          </Selecao>
          <label className="flex items-center gap-2 pb-2.5 text-[13px] text-m-text-secondary"><input type="checkbox" checked={soSemEquipe} onChange={(e) => setSoSemEquipe(e.target.checked)} /> Só sem equipe</label>
        </div>
        <p className="text-[12.5px] text-m-text-secondary">
          <b className="text-m-text-primary">{filtrados.length}</b> de {todos.length} pessoa{todos.length === 1 ? '' : 's'} do efetivo
          {fora > 0 && <> · {fora} fora dos filtros (situação, empresa, busca) — <button type="button" className="font-semibold text-m-accent underline"
            onClick={() => { setFSit(new Set()); setEmpresa(''); setQ(''); setSoSemEquipe(false); }}>ver todo mundo</button></>}
        </p>
        <div ref={rolagem} className="-mx-1 max-h-[65vh] overflow-auto px-1">
          <table className="w-full border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-10 bg-m-surface-raised">
              <tr className="text-left text-[10.5px] font-semibold uppercase tracking-[0.3px] text-m-text-muted">
                <th className="w-8 px-2 py-2">{planejar && <input type="checkbox" aria-label="Selecionar todos os filtrados" checked={!!sel.size} onChange={marcarTodos} />}</th>
                <th className="px-2 py-2">Matrícula · crachá</th><th className="px-2 py-2">Nome</th><th className="px-2 py-2">Função (efetivo → composição)</th>
                <th className="px-2 py-2">Empresa · DP</th><th className="px-2 py-2">Situação</th><th className="px-2 py-2">Equipe</th>
              </tr>
            </thead>
            <tbody>
              {lista.isLoading && <LinhasCarregando colunas={7} />}
              {!lista.isLoading && !filtrados.length && <tr><td colSpan={7} className="py-8 text-center text-m-text-muted">{todos.length ? 'Ninguém com esses filtros.' : 'Importe a planilha de efetivo.'}</td></tr>}
              {filtrados.slice(0, mostrar).map((c) => (
                <tr key={c.id} className={`${sel.has(c.id) ? 'bg-m-accent-subtle' : 'hover:bg-m-surface-hover'} ${c.no_ultimo_arquivo ? '' : 'opacity-60'}`}>
                  <td className="border-b border-m-row px-2 py-1.5">{planejar && <input type="checkbox" aria-label={`Selecionar ${c.nome}`} checked={sel.has(c.id)} onChange={() => setSel((x) => { const n = new Set(x); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} />}</td>
                  <td className="whitespace-nowrap border-b border-m-row px-2 py-1.5 tabular-nums">
                    {c.matricula ?? <span className="text-m-text-muted">sem matrícula</span>}
                    {c.cracha && c.cracha !== c.matricula && <div className={`text-[11px] ${c.cracha_provisorio ? 'font-semibold text-m-warning' : 'text-m-text-muted'}`}>crachá {c.cracha}{c.cracha_provisorio ? ' · provisório' : ''}</div>}
                    {(!c.cracha || c.cracha_provisorio) && planejar && (crachaEd?.id === c.id
                      ? <form className="mt-1 flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); salvarCracha(c); }}>
                          <input autoFocus aria-label={`Crachá do Simova de ${c.nome}`} value={crachaEd.valor} onChange={(e) => setCrachaEd({ id: c.id, valor: e.target.value })} onKeyDown={(e) => e.key === 'Escape' && setCrachaEd(null)}
                            className="h-7 w-[90px] rounded-[6px] border border-m-accent bg-m-surface-field px-1.5 text-[12px]" placeholder="crachá" />
                          <button type="submit" className="text-[11px] font-semibold text-m-accent">salvar</button>
                        </form>
                      : <div><button type="button" className="text-[11px] font-semibold text-m-accent underline" onClick={() => setCrachaEd({ id: c.id, valor: '' })}>{c.cracha_provisorio ? 'crachá da contratante' : 'definir crachá'}</button></div>)}
                  </td>
                  <td className="border-b border-m-row px-2 py-1.5"><button type="button" className="text-left font-semibold text-m-text-primary hover:text-m-accent hover:underline" title="Abrir a ficha" onClick={() => setFicha(c.id)}>{c.nome}</button>{!c.no_ultimo_arquivo && <div className="text-[11px] text-m-warning">fora do último arquivo</div>}</td>
                  <td className="border-b border-m-row px-2 py-1.5">{c.funcao ?? '—'}<div className="text-[11px] text-m-text-muted">{c.funcao_composicao ? `→ ${c.funcao_composicao}` : 'sem de-para'}</div>
                    {operaQ.data?.[String(c.id)]?.length ? <div className="text-[11px] font-semibold text-m-info" title="Operador do equipamento (Equipamentos)">opera {operaQ.data[String(c.id)].map((x) => x.tag ?? x.nome).join(', ')}</div> : null}</td>
                  <td className="border-b border-m-row px-2 py-1.5">{c.empresa}<div className="text-[11px] text-m-text-muted">{[c.dp, c.tipo_mo].filter(Boolean).join(' · ')}</div></td>
                  <td className="whitespace-nowrap border-b border-m-row px-2 py-1.5">
                    <Pilula tom={TOM[c.situacao]}>{c.situacao_rotulo}</Pilula>
                    <div className="mt-0.5 text-[11px] text-m-text-muted">{c.mobilizacao_prevista ? `prevista ${dataBR(c.mobilizacao_prevista)}` : c.status_original && !['V', 'DEM'].includes(c.status_original) ? `planilha: ${c.status_original}` : c.demissao ? `demissão ${dataBR(c.demissao)}` : ''}</div>
                  </td>
                  <td className="border-b border-m-row px-2 py-1.5">
                    {c.encarregado_de ? <><b className="text-m-text-primary">{c.encarregado_de}</b><div className="text-[11px] text-m-text-muted">encarregado</div></>
                      : c.equipe ?? <span className="text-m-text-muted">—</span>}
                    {c.equipe && ['DESMOBILIZADO', 'DESISTENCIA'].includes(c.situacao) && <div className="text-[11px] font-semibold text-m-warning">desmobilizado na equipe</div>}
                    {c.equipe && ['EM_PROCESSO', 'AGUARDANDO_CRACHA', 'PREVISTO'].includes(c.situacao) && <div className="text-[11px] font-semibold text-m-info">em mobilização na equipe</div>}
                  </td>
                </tr>
              ))}
              {filtrados.length > mostrar && <tr ref={fim}><td colSpan={7} className="py-3 text-center text-[12px] text-m-text-muted">
                Carregando mais… <button type="button" className="font-semibold text-m-accent underline" onClick={() => setMostrar(filtrados.length)}>mostrar todos os {filtrados.length}</button></td></tr>}
            </tbody>
          </table>
        </div>
      </Painel>

      {/* spec 166: com gente selecionada, as ações ficam presas embaixo — cria a equipe sem sair da lista */}
      {planejar && sel.size > 0 && (
        <div className="sticky bottom-3 z-30 flex flex-wrap items-center gap-2 rounded-m-lg border border-m-accent/40 bg-m-surface-card px-4 py-2.5 shadow-lg">
          <span className="text-[13px] font-semibold text-m-text-primary"><Users size={16} className="mr-1 inline" strokeWidth={1.75} />{sel.size} selecionada(s)</span>
          <Botao onClick={() => setCriando(true)}><Plus size={16} /> Criar equipe</Botao>
          <select aria-label="Mover para a equipe" value={destino} onChange={(e) => setDestino(e.target.value)}
            className="h-9 max-w-[230px] rounded-full border border-m-stroke-subtle bg-m-surface-field px-3 text-[13px]">
            <option value="">Mover para…</option>
            {equipes.data?.filter((e) => e.ativo).map((e) => <option key={e.id} value={e.id}>{e.codigo_simova ? `${e.codigo_simova} · ` : ''}{e.nome}</option>)}
          </select>
          <Botao variante="secundario" disabled={!destino} onClick={() => mover(Number(destino))}><ArrowRightLeft size={16} /> Mover</Botao>
          <Botao variante="perigo" onClick={() => mover(null)}><UserMinus size={16} /> Tirar da equipe</Botao>
          <button type="button" className="ml-auto text-[12.5px] font-semibold text-m-text-secondary underline" onClick={() => setSel(new Set())}>Limpar seleção</button>
        </div>
      )}

      </>}
      {criando && (
        <NovaEquipeEfetivo selecionados={selecionados} efetivo={todos} onFechar={() => setCriando(false)}
          onCriada={() => {
            setCriando(false); setSel(new Set()); atualizar();
            qc.invalidateQueries({ queryKey: ['equipes-config'] }); qc.invalidateQueries({ queryKey: [...k.efetivo, 'setores'] });
          }} />
      )}
      {ficha && <FichaColaborador id={ficha === 'novo' ? null : ficha} onFechar={() => setFicha(null)} onCriado={(id) => setFicha(id)} />}
    </>
  );
}

interface EfetivoDiario {
  data: string; obra_codigo: string | null; por_situacao: Record<string, number>; turno_mudou: number; outra_obra: number;
  nao_entendidas: Record<string, number>; sem_situacao: number; presencas: number; faltas: number; ja_tinham_presenca: number;
  cracha_prevaleceu: number; falta_do_apontador: number;
}

/** Spec 165: o que o efetivo diário lançou no dia do RDO. */
function ResultadoDiario({ d }: { d: EfetivoDiario }) {
  const avisos = [
    d.outra_obra ? `${d.outra_obra} pessoa(s) de outra obra ficaram de fora` : '',
    d.cracha_prevaleceu ? `${d.cracha_prevaleceu} com falta na planilha tiveram o crachá lido no dia — vale o crachá` : '',
    d.falta_do_apontador ? `${d.falta_do_apontador} falta(s) já apontadas no campo foram mantidas` : '',
    d.sem_situacao ? `${d.sem_situacao} sem situação: entram no efetivo, sem presença nem falta` : '',
    ...Object.entries(d.nao_entendidas).map(([t, n]) => `Situação "${t}" não reconhecida (${n}): sem presença nem falta`),
  ].filter(Boolean);
  return (
    <div className="mt-4 rounded-[14px] border border-m-stroke-subtle bg-m-surface-raised p-4">
      <p className="text-[13px] font-semibold text-m-text-primary">
        Efetivo diário de {dataBR(d.data)}{d.obra_codigo ? ` · obra ${d.obra_codigo}` : ''}: {d.presencas} presença(s) e {d.faltas} falta(s) lançadas no dia
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {Object.entries(d.por_situacao).map(([s, n]) => <Pilula key={s} tom={s === 'Falta' ? 'atencao' : s === 'Noite' ? 'info' : s === 'Presente' ? 'sucesso' : 'neutro'}>{s} · {n}</Pilula>)}
      </div>
      {d.turno_mudou > 0 && <p className="mt-2 text-[12.5px] text-m-text-secondary">{d.turno_mudou} pessoa(s) com o turno atualizado (Noite = noturno).</p>}
      {avisos.length > 0 && <ul className="mt-2 list-disc pl-5 text-[12.5px] text-m-text-tertiary">{avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
    </div>
  );
}
