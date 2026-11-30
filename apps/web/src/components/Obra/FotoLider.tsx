'use client';

import { useQuery } from '@tanstack/react-query';
import { Camera, ImagePlus, ShieldCheck, Trash2, X } from 'lucide-react';
import { createContext, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { reduzirFoto } from '@/components/Mobile/Fotos';
import { useConfirmar } from '@/components/Obra/Confirmar';
import { useApi } from '@/hooks/programacao/useApi';
import { iniciais, semCracha } from '@/lib/efetivo/gerencial';

/**
 * Foto do líder no organograma gerencial (spec 157). O Malhet não guarda foto dos colaboradores por padrão (LGPD): a foto
 * só entra com a declaração de que a pessoa autorizou (fica registrado quem declarou e quando), sai a qualquer momento e
 * fica só no servidor (dado sensível, nunca vai à nuvem). A foto é reduzida no navegador antes de subir (sem os dados do
 * arquivo, como local e aparelho).
 */
export const AUTORIZACAO = 'A pessoa autorizou o uso da foto dela no organograma da obra, só para identificar a liderança. Ela pode pedir para tirar a foto a qualquer momento.';

export interface FotoLiderInfo { colaborador_id: number; versao: number; autorizado_por: string; autorizado_em: string | null }
interface Ctx { mostrar: boolean; idDe: (nome: string | null) => number | null; versao: Map<number, number>; editar: ((nome: string) => void) | null }
const FotosCtx = createContext<Ctx>({ mostrar: false, idDe: () => null, versao: new Map(), editar: null });
export const ProvedorFotos = FotosCtx.Provider;

export function useFotosLideres() {
  const api = useApi();
  return useQuery({ queryKey: ['efetivo', 'fotos-lideres'], queryFn: () => api.get<FotoLiderInfo[]>('/efetivo/fotos-lideres') });
}

function useFoto(id: number | null, versao: number | undefined, mini = true) {
  const api = useApi();
  return useQuery({
    queryKey: ['efetivo', 'foto-lider', id, versao, mini], enabled: id != null && versao != null, staleTime: Infinity,
    queryFn: async () => URL.createObjectURL(await api.blob(`/efetivo/fotos-lideres/${id}${mini ? '?mini=true' : ''}`)),
  });
}

/** Círculo do líder: a foto (se houver e estiver ligada) ou as iniciais. Quem planeja toca para pôr/trocar a foto. */
export function AvatarLider({ nome, cor, tam = 40, claro = false }: { nome: string | null; cor: string; tam?: number; claro?: boolean }) {
  const c = useContext(FotosCtx);
  const id = nome ? c.idDe(nome) : null;
  const v = id != null ? c.versao.get(id) : undefined;
  const foto = useFoto(c.mostrar ? id : null, v);
  const estilo = { width: tam, height: tam, border: `2px solid ${claro ? 'rgba(255,255,255,.7)' : cor}` };
  const corpo = foto.data ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={foto.data} alt="" className="h-full w-full rounded-full object-cover" />
  ) : iniciais(nome);
  const classe = 'grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold';
  const fundo = { fontSize: tam * 0.38, background: claro ? 'rgba(255,255,255,.14)' : `color-mix(in srgb, ${cor} 14%, white)`, color: claro ? '#fff' : cor };
  if (c.editar && nome && id != null) {
    return (
      <button type="button" onClick={(e) => { e.stopPropagation(); c.editar!(nome); }} title={v ? 'Trocar ou tirar a foto' : 'Pôr a foto (com autorização da pessoa)'}
        aria-label={`Foto de ${semCracha(nome)}`} className={`${classe} relative hover:ring-2 hover:ring-[#0B2A5B]/30`} style={{ ...estilo, ...fundo }}>{corpo}</button>
    );
  }
  return <span aria-hidden="true" className={classe} style={{ ...estilo, ...fundo }}>{corpo}</span>;
}

/** Cartão para pôr, trocar ou tirar a foto do líder (com a autorização). */
export function CartaoFotoLider({ nome, id, info, onFechar }: { nome: string; id: number; info: FotoLiderInfo | undefined; onFechar: () => void }) {
  const api = useApi();
  const confirmar = useConfirmar();
  const atual = useFoto(id, info?.versao, false);
  const [nova, setNova] = useState<Blob | null>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const [autorizado, setAutorizado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => { if (!nova) { setPrevia(null); return; } const u = URL.createObjectURL(nova); setPrevia(u); return () => URL.revokeObjectURL(u); }, [nova]);
  useEffect(() => { const esc = (e: KeyboardEvent) => e.key === 'Escape' && onFechar(); window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc); }, [onFechar]);

  const escolher = async (arq: File | undefined) => {
    if (!arq) return;
    try { setNova(await reduzirFoto(arq, 640)); } catch { toast.error('Não consegui abrir a imagem'); }
  };
  const salvar = async () => {
    if (!nova) return;
    if (!autorizado) { toast.error('Confirme a autorização da pessoa'); return; }
    setEnviando(true);
    try {
      const fd = new FormData();
      fd.append('autorizado', 'true'); fd.append('arquivo', nova, 'foto.jpg');
      await api.post(`/efetivo/fotos-lideres/${id}`, fd);
      toast.success('Foto no organograma'); onFechar();
    } catch (e) { toast.error((e as Error).message || 'Não consegui enviar a foto'); } finally { setEnviando(false); }
  };
  const tirar = async () => {
    if (!(await confirmar({ titulo: `Tirar a foto de ${semCracha(nome)}?`, mensagem: 'O círculo volta a mostrar as iniciais. A foto é apagada do servidor.', acao: 'Tirar a foto' }))) return;
    try { await api.del(`/efetivo/fotos-lideres/${id}`); toast.success('Foto retirada'); onFechar(); } catch { toast.error('Não consegui tirar a foto'); }
  };
  const mostrada = previa ?? atual.data ?? null;
  const quando = info?.autorizado_em ? new Date(info.autorizado_em).toLocaleDateString('pt-BR') : null;

  return createPortal(
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={`Foto de ${semCracha(nome)}`} onClick={onFechar}>
      <div className="flex w-full max-w-[400px] flex-col gap-4 rounded-[20px] border border-m-stroke-subtle bg-m-surface-raised p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-semibold leading-6 text-m-text-primary">Foto no organograma</h2>
            <p className="text-[13px] text-m-text-secondary">{semCracha(nome)}</p>
          </div>
          <button type="button" aria-label="Fechar" onClick={onFechar} className="grid h-9 w-9 place-items-center rounded-full hover:bg-m-surface-hover"><X size={18} /></button>
        </div>
        <div className="flex items-center gap-4">
          <span className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-full border-2 border-m-stroke bg-m-surface-hover text-[28px] font-semibold text-m-text-secondary">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {mostrada ? <img src={mostrada} alt="" className="h-full w-full object-cover" /> : iniciais(nome)}
          </span>
          <div className="flex flex-col gap-2">
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-m-stroke px-3 text-[13px] font-medium hover:bg-m-surface-hover">
              <ImagePlus size={15} aria-hidden="true" /> Escolher foto
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Escolher foto" onChange={(e) => { void escolher(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-m-stroke px-3 text-[13px] font-medium hover:bg-m-surface-hover">
              <Camera size={15} aria-hidden="true" /> Tirar agora
              <input type="file" accept="image/*" capture="user" className="sr-only" aria-label="Tirar foto agora" onChange={(e) => { void escolher(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          </div>
        </div>
        {nova && (
          <label className="flex items-start gap-2 rounded-[14px] border border-m-stroke-subtle bg-m-surface-hover/50 p-3 text-[13px] leading-5 text-m-text-primary">
            <input type="checkbox" className="mt-0.5" checked={autorizado} onChange={(e) => setAutorizado(e.target.checked)} />
            <span><ShieldCheck size={14} className="mr-1 inline text-m-accent" aria-hidden="true" />{AUTORIZACAO}</span>
          </label>
        )}
        {info && !nova && <p className="text-[12px] text-m-text-muted">Autorização registrada{quando ? ` em ${quando}` : ''}. A foto fica só no servidor da obra.</p>}
        {!info && !nova && <p className="text-[12px] text-m-text-muted">Sem foto: o círculo mostra as iniciais. A foto só entra com a autorização da pessoa (LGPD) e fica só no servidor da obra.</p>}
        <div className="flex flex-wrap justify-between gap-2">
          {info ? <button type="button" onClick={tirar} className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-m-danger hover:bg-m-danger-subtle"><Trash2 size={15} /> Tirar a foto</button> : <span />}
          <button type="button" disabled={!nova || !autorizado || enviando} onClick={salvar}
            className="h-10 rounded-full bg-m-accent-strong px-5 text-[14px] font-semibold text-m-on-accent disabled:opacity-40">{enviando ? 'Enviando…' : 'Salvar foto'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
