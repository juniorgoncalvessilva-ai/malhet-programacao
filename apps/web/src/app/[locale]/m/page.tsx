'use client';

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Bell, Camera, Check, ChevronRight, Eye, Fish, ListChecks, Plus, ScanFace, ShieldAlert, ShieldCheck, Wind } from 'lucide-react';
import { dataLonga, hojeIso, useDiaCampo } from '@/components/Mobile/campo';
import { useApi } from '@/hooks/programacao/useApi';
import { Link } from '@/i18n/navigation';
import { usePendentesCadastro } from '@/components/Obra/CadastrosPendentes';
import type { AcaoRestricao } from '@/lib/api/types';
import { useObra } from '@/lib/obra/ObraProvider';
import { useSessao } from '@/lib/auth/AuthProvider';
import { Avatar } from '@/components/Perfil/Avatar';
import { nomeDe, usePerfil } from '@/lib/perfil';
import { useContagemNotificacoes } from '@/lib/notificacoes';
import { Esqueleto } from '@/components/Obra/Esqueleto';
import { ModosPortal } from '@/components/Mobile/ModosPortal';

const saudacao = () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };

/** Início do campo: meta do dia, o que fazer agora e os atalhos de ações (spec 078 — sem a lista de atividades). */
export default function CampoInicio() {
  const hoje = hojeIso();
  const dia = useDiaCampo(hoje);
  const api = useApi();
  const { obra, podeVerMobile: ver } = useObra();
  const { usuario } = useSessao();
  const restr = useQuery({ queryKey: ['restricoes'], queryFn: () => api.get<AcaoRestricao[]>('/restricoes') });
  const meusPend = usePendentesCadastro(true);
  const d = dia.data;
  const linhas = d?.linhas ?? [];
  const lancadas = linhas.filter((l) => l.realizado != null).length;
  const pct = linhas.length ? lancadas / linhas.length : 0;
  const pendRestr = (restr.data ?? []).filter((a) => a.status1 === 'Pendente').length;
  const perfil = usePerfil();
  const nome = nomeDe(perfil.data, usuario?.email).split(' ')[0];

  return (
    <>
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[13px] leading-[18px] text-m-text-muted">{dataLonga(hoje)} · {obra?.nome}</span>
          <h1 className="text-[24px] font-semibold leading-[30px]">{saudacao()}{nome ? `, ${nome}` : ''}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <SinoCampo />
          <Link href="/m/perfil" aria-label="Meu perfil"><Avatar tamanho={44} /></Link>
        </div>
      </header>

      {!!meusPend.data?.length && (
        <section className="flex flex-col gap-1 rounded-[16px] border border-m-warning/40 bg-m-warning-subtle p-3.5">
          <span className="flex items-center gap-1.5 text-[14px] font-semibold text-m-warning"><AlertTriangle size={16} /> {meusPend.data.length} cadastro(s) seu(s) para completar</span>
          <span className="text-[12.5px] text-m-text-secondary">Pessoas que você cadastrou pelo crachá, só com nome e função. Avise o DP/RH para incluir a matrícula: {meusPend.data.slice(0, 3).map((p) => p.nome).join(', ')}{meusPend.data.length > 3 ? '…' : ''}.</span>
        </section>
      )}

      <section className="flex flex-col gap-3 rounded-[20px] bg-m-accent-strong p-5 text-m-on-accent">
        <span className="text-[12px] font-medium uppercase leading-4 tracking-[0.48px] opacity-80">Meta de hoje</span>
        {dia.isLoading ? <Esqueleto className="h-4 w-48 bg-white/30" /> : !d?.programacao ? (
          <span className="text-[15px]">Nenhuma programação emitida cobre hoje.</span>
        ) : (
          <>
            <div className="flex items-baseline gap-2">
              <span className="text-[56px] font-semibold leading-[56px] tabular-nums">{linhas.length}</span>
              <span className="text-[16px] opacity-90">atividade{linhas.length === 1 ? '' : 's'} programada{linhas.length === 1 ? '' : 's'}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/20" role="progressbar" aria-valuemin={0} aria-valuemax={linhas.length} aria-valuenow={lancadas} aria-label="Atividades lançadas hoje">
              <div className="h-full rounded-full bg-[#6FB3B1]" style={{ width: `${pct * 100}%` }} />
            </div>
            <span className="text-[13px] leading-[18px] opacity-90">{lancadas} de {linhas.length} lançada{lancadas === 1 ? '' : 's'} · {d.programacao.titulo.split(' · ')[0]}{d.so_minha_equipe ? ' · só a sua equipe' : ''}</span>
          </>
        )}
      </section>

      <div className="grid grid-cols-2 gap-2.5">
        {ver('/m/pendencias') && (
        <Link href="/m/pendencias" className="flex flex-col gap-1 rounded-[14px] border border-m-stroke-subtle bg-m-surface-raised p-3.5">
          <span className="text-[12px] leading-4 text-m-text-muted">Dias sem lançar</span>
          <span className="text-[26px] font-semibold leading-8 tabular-nums">{d ? d.pendentes.length : '—'}</span>
        </Link>
        )}
        {ver('/m/restricoes') && (
        <Link href="/m/restricoes" className="flex flex-col gap-1 rounded-[14px] border border-m-warning/30 bg-m-warning-subtle p-3.5">
          <span className="text-[12px] leading-4 text-m-warning">Restrições abertas</span>
          <span className="text-[26px] font-semibold leading-8 tabular-nums">{restr.data ? pendRestr : '—'}</span>
        </Link>
        )}
      </div>

      <h2 className="mt-0.5 text-[13px] font-semibold leading-[18px] text-m-text-secondary">O que fazer agora</h2>
      <div className="flex flex-col gap-2">
        {d?.programacao && ver('/m/lancar') && (
          <Link href="/m/lancar" className={`flex min-h-[60px] items-center gap-3 rounded-[14px] bg-m-surface-raised px-3.5 ${lancadas < linhas.length ? 'border-2 border-m-accent-strong' : 'border border-m-stroke-subtle'}`}>
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${lancadas < linhas.length ? 'bg-m-accent-strong text-m-on-accent' : 'bg-m-success-subtle text-m-success'}`}>{lancadas < linhas.length ? <Plus size={18} /> : <Check size={18} />}</span>
            <span className="flex flex-1 flex-col"><span className="text-[15px] font-semibold leading-5">{lancadas < linhas.length ? 'Lançar o dia' : 'Dia lançado'}</span>
              <span className="text-[12px] leading-4 text-m-text-muted">{linhas.length - lancadas} de {linhas.length} atividade(s) sem realizado</span></span>
            <ChevronRight size={18} className="text-m-accent" aria-hidden="true" />
          </Link>
        )}
        {!!d?.pendentes.length && ver('/m/pendencias') && (
          <Link href="/m/pendencias" className="flex min-h-[60px] items-center gap-3 rounded-[14px] border border-m-stroke-subtle bg-m-surface-raised px-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-m-warning-subtle text-m-warning"><AlertTriangle size={18} /></span>
            <span className="flex flex-1 flex-col"><span className="text-[15px] font-medium leading-5">Dias anteriores sem realizado</span>
              <span className="text-[12px] leading-4 text-m-text-muted">{d.pendentes.length} lançamento(s) atrasado(s)</span></span>
            <ChevronRight size={18} className="text-m-text-muted" aria-hidden="true" />
          </Link>
        )}
        {ver('/m/auditorias') && (
        <Link href="/m/auditorias/nova" className="flex min-h-[60px] items-center gap-3 rounded-[14px] border border-m-stroke-subtle bg-m-surface-raised px-3.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-m-danger-subtle text-m-danger"><ShieldAlert size={18} /></span>
          <span className="flex flex-1 flex-col"><span className="text-[15px] font-medium leading-5">Auditoria de segurança</span>
            <span className="text-[12px] leading-4 text-m-text-muted">Notificação, interdição, inspeção, N3 · envia no WhatsApp</span></span>
          <ChevronRight size={18} className="text-m-text-muted" aria-hidden="true" />
        </Link>
        )}
        {ver('/m/acoes') && (
        <Link href="/m/acoes" className="flex min-h-[60px] items-center gap-3 rounded-[14px] border border-m-stroke-subtle bg-m-surface-raised px-3.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-m-info-subtle text-m-info"><ListChecks size={18} /></span>
          <span className="flex flex-1 flex-col"><span className="text-[15px] font-medium leading-5">Ações 5W2H</span>
            <span className="text-[12px] leading-4 text-m-text-muted">Concluir com foto e verificar a eficácia</span></span>
          <ChevronRight size={18} className="text-m-text-muted" aria-hidden="true" />
        </Link>
        )}
        {ver('/m/fotos') && (
        <Link href="/m/fotos" className="flex min-h-[60px] items-center gap-3 rounded-[14px] border border-m-stroke-subtle bg-m-surface-raised px-3.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-m-accent-subtle text-m-accent"><Camera size={18} /></span>
          <span className="flex flex-1 flex-col"><span className="text-[15px] font-medium leading-5">Registrar atividade</span>
            <span className="text-[12px] leading-4 text-m-text-muted">Fora da programação · foto, frente e o que foi feito</span></span>
          <ChevronRight size={18} className="text-m-text-muted" aria-hidden="true" />
        </Link>
        )}
        {ver('/m/ocorrencias') && (
        <Link href="/m/ocorrencias/nova" className="flex min-h-[60px] items-center gap-3 rounded-[14px] border border-m-stroke-subtle bg-m-surface-raised px-3.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-m-warning-subtle text-m-warning"><Camera size={18} /></span>
          <span className="flex flex-1 flex-col"><span className="text-[15px] font-medium leading-5">Registrar ocorrência</span>
            <span className="text-[12px] leading-4 text-m-text-muted">Foto, local e causa</span></span>
          <ChevronRight size={18} className="text-m-text-muted" aria-hidden="true" />
        </Link>
        )}
      </div>

      <ModosPortal titulo="Abrir como" soOsQuePode />
      <h2 className="mt-1 text-[13px] font-semibold leading-[18px] text-m-text-secondary">Atalhos</h2>
      <div className="grid grid-cols-3 gap-2 pb-2">
        {ATALHOS.filter((a) => ver(a.tela)).map((a) => {
          const I = a.icone;
          return (
            <Link key={a.url} href={a.url} className="flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-[16px] border border-m-stroke-subtle bg-m-surface-raised p-2 text-center text-[12.5px] font-medium leading-4">
              <I size={24} className="text-m-accent" aria-hidden="true" />{a.titulo}
            </Link>
          );
        })}
      </div>
    </>
  );
}

/** Atalhos de ações do campo (spec 078): o Início concentra o que fazer; as atividades ficam na Programação e no Lançar. */
const ATALHOS = [
  { url: '/m/presenca', tela: '/m/presenca', titulo: 'Ler presença', icone: ScanFace },
  { url: '/m/vigente', tela: '/m/vigente', titulo: 'Programação', icone: Eye },
  { url: '/m/restricoes/nova', tela: '/m/restricoes', titulo: 'Nova restrição', icone: Fish },
  { url: '/m/preventivos/etilometro', tela: '/m/preventivos', titulo: 'Etilômetro', icone: Wind },
  { url: '/m/lgpd', tela: '/m/lgpd', titulo: 'Termo LGPD', icone: ShieldCheck },
  { url: '/m/notificacoes', tela: '/m/notificacoes', titulo: 'Notificações', icone: Bell },
];

function SinoCampo() {
  const n = useContagemNotificacoes();
  return (
    <Link href="/m/notificacoes" aria-label={n ? `Notificações: ${n} não lidas` : 'Notificações'} className="relative grid h-11 w-11 place-items-center rounded-full border border-m-stroke-subtle bg-m-surface-raised text-m-text-secondary">
      <Bell size={21} />
      {n > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-m-danger px-1 text-[10.5px] font-bold text-white">{n > 99 ? '99+' : n}</span>}
    </Link>
  );
}
