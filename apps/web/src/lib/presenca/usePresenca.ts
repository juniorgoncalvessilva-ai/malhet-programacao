'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '@/hooks/programacao/useApi';
import { codigoLido } from '@/lib/presenca/leitores';
import { useObra } from '@/lib/obra/ObraProvider';
import {
  type BasePresenca, type LeituraLocal, type Meio, type PessoaBase, type PresencaRemota, guardarLeitura, guardarVinculo, hojeLocal, idLocal,
  lerRemotos, leiturasDoDia, salvarRemotos,
  lerBase, limparAntigas, normalizarCodigo, pendentes, salvarBase, sincronizar,
} from '@/lib/presenca/offline';

export type Resultado =
  | { tipo: 'ok'; pessoa: PessoaBase; hora: string; meio: Meio; frente?: number | null; mudouDe?: number | null; troca?: boolean }
  | { tipo: 'repetido'; pessoa: PessoaBase; hora: string; outro?: boolean }
  | { tipo: 'desconhecido'; codigo: string; meio: Meio; nfc?: string | null };

/** Como a presença conversa com o servidor: a conta do Malhet (`/m/presenca`) ou a sessão do apontador (spec 150). */
export interface TransportePresenca {
  obraId: number;
  get: <T>(caminho: string) => Promise<T>;
  post: <T>(caminho: string, corpo: unknown) => Promise<T>;
}

/** Estado da presença do dia no aparelho: base offline, leituras de hoje, fila e sincronização (spec 063). */
export function usePresenca() {
  const api = useApi();
  const { obra } = useObra();
  const t = useMemo<TransportePresenca>(() => ({ obraId: obra?.id ?? 0, get: api.get, post: api.post as <T>(p: string, b: unknown) => Promise<T> }), [api, obra?.id]);
  return usePresencaCom(t);
}

/** O mesmo estado, com o transporte escolhido (a rota do apontador usa o token do portal). */
export function usePresencaCom(transporte: TransportePresenca) {
  const api = transporte;
  const obraId = transporte.obraId;
  const [base, setBase] = useState<BasePresenca | null>(null);
  const [baixando, setBaixando] = useState(false);
  const [erroBase, setErroBase] = useState<string | null>(null);
  const [hoje, setHoje] = useState<LeituraLocal[]>([]);
  const [fila, setFila] = useState(0);
  const [online, setOnline] = useState(true);
  const [remotos, setRemotos] = useState<PresencaRemota[]>([]);
  const data = hojeLocal();
  // spec 168: frente de serviço escolhida antes de ler — fica no aparelho só no dia
  const chaveFrente = `malhet.presenca.frente.${obraId}`;
  const [frente, setFrenteEstado] = useState<number | null>(null);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(chaveFrente) ?? 'null') as { data: string; id: number | null } | null;
      setFrenteEstado(v && v.data === data ? v.id : null);
    } catch { setFrenteEstado(null); }
  }, [chaveFrente, data]);
  const escolherFrente = useCallback((id: number | null) => {
    setFrenteEstado(id);
    try { localStorage.setItem(chaveFrente, JSON.stringify({ data, id })); } catch { /* sem armazenamento: vale só agora */ }
  }, [chaveFrente, data]);
  const post = api.post;

  const recarregar = useCallback(async () => {
    if (!obraId) return;
    setHoje(await leiturasDoDia(obraId, data));
    setFila((await pendentes(obraId)).length);
    setRemotos(await lerRemotos(obraId, data));
  }, [obraId, data]);

  const baixarBase = useCallback(async () => {
    if (!obraId) return;
    setBaixando(true);
    try {
      const b = await api.get<BasePresenca>('/presenca/base');
      await salvarBase(obraId, b); setBase(b); setErroBase(null);
    } catch (e) {
      setErroBase((e as Error).message);
    } finally { setBaixando(false); }
  }, [api, obraId]);

  const enviar = useCallback(async () => {
    if (!obraId) return;
    await sincronizar(post, obraId);
    // presenças já lidas por outros celulares (spec 069): avisa na hora e não registra de novo
    try { await salvarRemotos(obraId, data, await api.get<PresencaRemota[]>(`/presenca/hoje?data=${data}`)); } catch { /* sem rede */ }
    await recarregar();
  }, [post, api, obraId, data, recarregar]);

  useEffect(() => {
    if (!obraId) return;
    let vivo = true;
    (async () => {
      const b = await lerBase(obraId);
      if (vivo && b) setBase(b);
      await recarregar();
      limparAntigas().catch(() => undefined);
      if (navigator.onLine !== false) { await baixarBase(); await enviar(); }
    })();
    const on = () => { setOnline(true); enviar(); baixarBase(); };
    const off = () => setOnline(false);
    setOnline(navigator.onLine !== false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    const t = setInterval(() => { if (navigator.onLine !== false) enviar(); }, 20000);
    return () => { vivo = false; window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(t); };
  }, [obraId]); // eslint-disable-line react-hooks/exhaustive-deps

  // índices para achar a pessoa na hora (código/matrícula/crachá e NFC)
  const indice = useMemo(() => {
    const cod = new Map<string, PessoaBase>(); const nfc = new Map<string, PessoaBase>(); const id = new Map<number, PessoaBase>();
    for (const p of base?.pessoas ?? []) {
      id.set(p.id, p);
      for (const c of p.codigos) cod.set(normalizarCodigo(c), p);
      if (p.nfc) nfc.set(normalizarCodigo(p.nfc), p);
    }
    return { cod, nfc, id };
  }, [base]);
  // presentes = o que já está no servidor (todos os celulares) + as leituras deste celular que não ficaram duplicadas
  const presentes = useMemo(() => {
    const m = new Map<number, { hora: string; meio: string; outro: boolean }>();
    for (const r of remotos) m.set(r.colaborador_id, { hora: r.hora, meio: r.meio, outro: !hoje.some((l) => l.id_local === r.id_local) });
    for (const l of hoje) {
      if (l.valida === false) continue;
      const ja = m.get(l.colaborador_id);
      if (!ja || l.hora < ja.hora) m.set(l.colaborador_id, { hora: l.hora, meio: l.meio, outro: false });
    }
    return m;
  }, [hoje, remotos]);
  // frente do dia de cada pessoa: a leitura mais recente com frente (deste celular ou já no servidor) — spec 168
  const frenteHoje = useMemo(() => {
    const m = new Map<number, { hora: string; area: number }>();
    for (const r of remotos) if (r.area_id != null) m.set(r.colaborador_id, { hora: '', area: r.area_id });
    for (const l of [...hoje].sort((a, b) => a.hora.localeCompare(b.hora))) {
      if (l.area_id != null && !l.erro) m.set(l.colaborador_id, { hora: l.hora, area: l.area_id });
    }
    return new Map([...m].map(([k, v]) => [k, v.area]));
  }, [hoje, remotos]);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);

  const registrar = useCallback(async (p: PessoaBase, meio: Meio): Promise<Resultado> => {
    const ja = presentes.get(p.id);
    const antes = frenteHoje.get(p.id) ?? null;
    // já presente: só grava de novo se foi lido noutra frente (troca de frente no dia, spec 168)
    if (ja && (frente == null || antes === frente)) return { tipo: 'repetido', pessoa: p, hora: ja.hora, outro: ja.outro };
    const agora = new Date();
    const l: LeituraLocal = { id_local: idLocal(), obra_id: obraId, colaborador_id: p.id, nome: p.nome, data, hora: agora.toISOString(), meio, enviada: false, area_id: frente };
    await guardarLeitura(l);
    setHoje((h) => [l, ...h]); setFila((n) => n + 1);
    if (espera.current) clearTimeout(espera.current);
    espera.current = setTimeout(() => { if (navigator.onLine !== false) enviar(); }, 1500); // junta leituras seguidas num envio
    return { tipo: 'ok', pessoa: p, hora: l.hora, meio, frente, mudouDe: ja ? antes : null, troca: !!ja };
  }, [presentes, frenteHoje, frente, obraId, data, enviar]);

  const porCodigo = useCallback((codigo: string, meio: Meio) => {
    const c = codigoLido(codigo);
    const p = indice.cod.get(normalizarCodigo(c));
    return p ? registrar(p, meio) : Promise.resolve<Resultado>({ tipo: 'desconhecido', codigo: c, meio });
  }, [indice, registrar]);

  const porNfc = useCallback((serial: string | null, textos: string[]) => {
    const p = (serial && indice.nfc.get(normalizarCodigo(serial))) || textos.map((t) => indice.cod.get(normalizarCodigo(t))).find(Boolean);
    return p ? registrar(p, 'nfc') : Promise.resolve<Resultado>({ tipo: 'desconhecido', codigo: serial ?? textos[0] ?? '?', meio: 'nfc', nfc: serial });
  }, [indice, registrar]);

  // crachá desconhecido (spec 065): liga à pessoa já no aparelho (funciona sem internet) e registra a presença
  const atualizarPessoa = useCallback(async (p: PessoaBase) => {
    if (!base) return;
    const nova = { ...base, pessoas: base.pessoas.some((x) => x.id === p.id) ? base.pessoas.map((x) => (x.id === p.id ? p : x)) : [...base.pessoas, p] };
    setBase(nova); await salvarBase(obraId, nova);
  }, [base, obraId]);

  const vincular = useCallback(async (p: PessoaBase, r: Extract<Resultado, { tipo: 'desconhecido' }>): Promise<Resultado> => {
    const nfc = r.meio === 'nfc' ? (r.nfc ?? null) : null;
    const codigo = nfc ? null : r.codigo;
    await guardarVinculo(obraId, { colaborador_id: p.id, codigo, nfc });
    const atual: PessoaBase = { ...p, nfc: nfc ? normalizarCodigo(nfc) : p.nfc, codigos: codigo ? [...new Set([...p.codigos, normalizarCodigo(codigo)])] : p.codigos };
    await atualizarPessoa(atual);
    const res = await registrar(atual, r.meio);
    if (navigator.onLine !== false) enviar();
    return res;
  }, [obraId, atualizarPessoa, registrar, enviar]);

  const cadastrar = useCallback(async (nome: string, funcaoChave: string, r: Extract<Resultado, { tipo: 'desconhecido' }>): Promise<Resultado> => {
    const nfc = r.meio === 'nfc' ? (r.nfc ?? null) : null;
    const p = await post<PessoaBase>('/presenca/pessoa-simplificada', { nome, funcao_chave: funcaoChave, nfc, codigo: nfc ? null : r.codigo });
    await atualizarPessoa(p);
    return registrar(p, r.meio);
  }, [post, atualizarPessoa, registrar]);

  // rosto não reconhecido (spec 103): cadastra o rosto na pessoa (com o consentimento dela) e já registra a presença;
  // funciona sem internet — vai na mesma fila dos crachás ligados no campo
  const cadastrarRosto = useCallback(async (p: PessoaBase, face: number[]): Promise<Resultado> => {
    await guardarVinculo(obraId, { colaborador_id: p.id, face, consentimento: true });
    const atual: PessoaBase = { ...p, face };
    await atualizarPessoa(atual);
    const res = await registrar(atual, 'facial');
    if (navigator.onLine !== false) enviar();
    return res;
  }, [obraId, atualizarPessoa, registrar, enviar]);

  return { frente, escolherFrente, frenteHoje, vincular, cadastrar, cadastrarRosto, obraId, base, baixando, erroBase, baixarBase, hoje, presentes, fila, online, enviar, registrar, porCodigo, porNfc, indice, data };
}
