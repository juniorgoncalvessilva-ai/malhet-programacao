'use client';

import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Loader2, Users, type LucideIcon } from 'lucide-react';
import { useLocale } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { useApi } from '@/hooks/programacao/useApi';
import { useObra } from '@/lib/obra/ObraProvider';
import { type Sessao, enderecoDoPerfil, guardarObra, guardarOrigemApp, guardarRota, guardarToken, usarPerfil } from '@/lib/portal/api';

/**
 * Spec 163: quem usa o app com a conta do Malhet (Acessos e usuários) abre a tela do apontador e a do encarregado sem digitar
 * matrícula e senha. O servidor confere pelo crachá da conta na obra quem é no efetivo e devolve a sessão do portal em nome
 * dessa pessoa; o app guarda a sessão no perfil certo do aparelho e abre o endereço da obra.
 */
type PerfilModo = 'apontador' | 'lider';
interface Modo { pode: boolean; motivo: string | null }
export interface ModosConta { cracha: string | null; pessoa: { nome: string; matricula: string | null; funcao: string | null } | null; modos: Record<PerfilModo, Modo> }

const MODOS: { perfil: PerfilModo; titulo: string; texto: string; icone: LucideIcon }[] = [
  { perfil: 'apontador', titulo: 'Modo apontador', texto: 'Todas as equipes, presença, faltas e equipamentos', icone: ClipboardList },
  { perfil: 'lider', titulo: 'Modo encarregado', texto: 'Minhas equipes, fotos e projetos da frente', icone: Users },
];

export function useModosConta() {
  const api = useApi();
  const { obra } = useObra();
  return useQuery({ queryKey: ['lideres', 'modos', obra?.id], queryFn: () => api.get<ModosConta>('/lideres/modos'), enabled: !!obra, staleTime: 60_000 });
}

export function useAbrirModo() {
  const api = useApi();
  const locale = useLocale();
  const [abrindo, setAbrindo] = useState<PerfilModo | null>(null);
  const abrir = async (perfil: PerfilModo) => {
    setAbrindo(perfil);
    try {
      const r = await api.post<Sessao>('/lideres/modo', { perfil });
      usarPerfil(perfil); // cada perfil guarda a sua sessão no aparelho (spec 147)
      guardarToken(r.token ?? null);
      if (r.obra_id) guardarObra(r.obra_id);
      const endereco = enderecoDoPerfil(r.rota?.endereco ?? '/encarregado');
      guardarRota(endereco);
      guardarOrigemApp(true);
      window.location.assign(`/${locale}${endereco}`);
    } catch (e) {
      toast.error((e as Error).message);
      setAbrindo(null);
    }
  };
  return { abrir, abrindo };
}

/** Cartões dos modos. Mostra os que a conta abre; Planejamento/administração e encarregados também veem o porquê dos outros. */
export function ModosPortal({ titulo = 'Outros modos', soOsQuePode = false }: { titulo?: string; soOsQuePode?: boolean }) {
  const q = useModosConta();
  const { obra } = useObra();
  const { abrir, abrindo } = useAbrirModo();
  if (!q.data) return null;
  const explica = !soOsQuePode && !!obra && ['admin', 'planejador', 'encarregado'].includes(obra.papel);
  const itens = MODOS.filter((m) => q.data.modos[m.perfil]?.pode || explica);
  if (!itens.length) return null;
  return (
    <section aria-label={titulo} className="flex flex-col gap-2">
      <h2 className="text-[13px] font-semibold leading-[18px] text-m-text-secondary">{titulo}</h2>
      {itens.map((m) => {
        const modo = q.data.modos[m.perfil];
        const I = m.icone;
        return (
          <button key={m.perfil} type="button" disabled={!modo.pode || abrindo !== null} onClick={() => void abrir(m.perfil)}
            className="flex min-h-[60px] items-center gap-3 rounded-[16px] border border-m-stroke-subtle bg-m-surface-raised px-3 py-2.5 text-left disabled:cursor-not-allowed">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${modo.pode ? 'bg-m-accent-subtle text-m-accent' : 'bg-m-surface-hover text-m-text-muted'}`}>
              {abrindo === m.perfil ? <Loader2 size={20} className="animate-spin" /> : <I size={20} aria-hidden="true" />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <b className={`text-[14.5px] ${modo.pode ? '' : 'text-m-text-tertiary'}`}>{m.titulo}</b>
              <span className="text-[12.5px] leading-4 text-m-text-muted">{modo.pode ? `${m.texto}${q.data.pessoa ? ` · como ${q.data.pessoa.nome.split(' ')[0]}` : ''}` : modo.motivo}</span>
            </span>
          </button>
        );
      })}
    </section>
  );
}
