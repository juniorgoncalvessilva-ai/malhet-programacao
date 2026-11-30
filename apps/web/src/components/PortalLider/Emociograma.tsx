'use client';

import { Check, LogOut, ScanFace, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ColetaTermo } from '@/components/Lgpd/ColetaTermo';
import { LeitorFacial } from '@/components/Mobile/Leitores';
import { Assinar } from '@/components/Preventivos/Assinar';
import { useLocalizacao } from '@/lib/lgpd';
import { idLocal } from '@/lib/offline/db';
import { type EstadoEmocao, type EuEmociograma, portal } from '@/lib/portal/api';
import type { PessoaBase } from '@/lib/presenca/offline';
import type { Assinatura } from '@/lib/preventivos';

/**
 * Emociograma do colaborador (spec 158): "Como você está hoje?" — Ótimo/Bom, Regular ou Ruim — e o rosto muda de cor e de
 * expressão com a escolha. Antes do primeiro registro: o termo LGPD da obra e o cadastro do rosto (as mesmas peças do
 * etilômetro e da presença). Enviar = assinar pelo rosto (ou na tela, para quem não autorizou a biometria). Um por dia.
 */
const CORES: Record<EstadoEmocao | 'neutro', { cor: string; claro: string; escuro: string }> = {
  bom: { cor: '#22A447', claro: '#B6F28A', escuro: '#0E6B25' },
  regular: { cor: '#F2B705', claro: '#FFF0A0', escuro: '#B07D00' },
  ruim: { cor: '#D93025', claro: '#FF9C8F', escuro: '#8E1A12' },
  neutro: { cor: '#B8BEC6', claro: '#EEF1F4', escuro: '#7C8590' },
};
const BOCA: Record<EstadoEmocao | 'neutro', string> = {
  bom: 'M52 122 Q100 178 148 122',
  regular: 'M60 140 Q100 141 140 140',
  ruim: 'M58 160 Q100 112 142 160',
  neutro: 'M68 142 Q100 146 132 142',
};

/** O rosto: esfera brilhante, olhos e boca; a cor, a boca e as sobrancelhas mudam com o estado (com um "pulo" na troca). */
export function Rosto({ estado, tamanho = 220 }: { estado: EstadoEmocao | null; tamanho?: number }) {
  const k = estado ?? 'neutro';
  const c = CORES[k];
  const id = useMemo(() => `emo-${Math.random().toString(36).slice(2, 8)}`, []);
  const t = 'stop-color .35s ease, fill .35s ease';
  return (
    <svg key={k} viewBox="0 0 200 214" width={tamanho} height={tamanho * 1.07} role="img" aria-label={estado ? `Rosto ${estado}` : 'Escolha como você está'}
      className="emo-pulo drop-shadow-sm">
      <defs>
        <radialGradient id={`${id}-g`} cx="36%" cy="30%" r="78%">
          <stop offset="0%" style={{ stopColor: c.claro, transition: t }} />
          <stop offset="55%" style={{ stopColor: c.cor, transition: t }} />
          <stop offset="100%" style={{ stopColor: c.escuro, transition: t }} />
        </radialGradient>
        <radialGradient id={`${id}-s`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(0,0,0,.28)" /><stop offset="100%" stopColor="rgba(0,0,0,0)" />
        </radialGradient>
      </defs>
      <ellipse cx="100" cy="203" rx="66" ry="9" fill={`url(#${id}-s)`} />
      <circle cx="100" cy="100" r="92" fill={`url(#${id}-g)`} />
      <ellipse cx="68" cy="46" rx="36" ry="17" fill="#fff" opacity=".45" transform="rotate(-28 68 46)" />
      <ellipse cx="148" cy="150" rx="18" ry="8" fill="#fff" opacity=".12" transform="rotate(-40 148 150)" />
      {k === 'ruim' && <g stroke="#1a1a1a" strokeWidth="6" strokeLinecap="round"><path d="M60 68 L90 57" /><path d="M140 68 L110 57" /></g>}
      {k === 'regular' && <g stroke="#1a1a1a" strokeWidth="5" strokeLinecap="round"><path d="M62 62 L90 62" /><path d="M110 62 L138 62" /></g>}
      <g fill="#141414">
        <ellipse cx="78" cy="88" rx="11" ry={k === 'ruim' ? 15 : 18} />
        <ellipse cx="122" cy="88" rx="11" ry={k === 'ruim' ? 15 : 18} />
      </g>
      <circle cx="74" cy="80" r="3.4" fill="#fff" opacity=".8" /><circle cx="118" cy="80" r="3.4" fill="#fff" opacity=".8" />
      <path d={BOCA[k]} fill="none" stroke="#141414" strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}

const CSS = `@keyframes emoPulo{0%{transform:scale(.86)}55%{transform:scale(1.06)}100%{transform:scale(1)}}
.emo-pulo{animation:emoPulo .38s cubic-bezier(.3,1.5,.5,1);transform-origin:50% 50%}
@media (prefers-reduced-motion: reduce){.emo-pulo{animation:none}}`;

type Etapa = 'humor' | 'assinar' | 'termo' | 'rosto';

export function Emociograma({ eu, recarregar, cor, sobre, logo, empresa, obra, onSair }: {
  eu: EuEmociograma; recarregar: () => Promise<void> | void; cor: string; sobre: string; logo: string | null; empresa: string;
  obra: string | null; onSair: () => void;
}) {
  const [estado, setEstado] = useState<EstadoEmocao | null>(null);
  const [etapa, setEtapa] = useState<Etapa>('humor');
  const [enviando, setEnviando] = useState(false);
  const local = useLocalizacao(!!eu.pessoa.lgpd?.localizacao);
  // assinando pelo rosto e nada reconhecido em 8 s: oferece cadastrar o rosto de novo (ele já entrou pela matrícula)
  const [naoReconhece, setNaoReconhece] = useState(false);
  useEffect(() => {
    setNaoReconhece(false);
    if (etapa !== 'assinar') return;
    const t = setTimeout(() => setNaoReconhece(true), 8000);
    return () => clearTimeout(t);
  }, [etapa]);
  const primeiro = eu.nome.split(' ')[0];
  const nome = primeiro.charAt(0) + primeiro.slice(1).toLowerCase();
  const estados = eu.estados;
  const feito = eu.registro;
  // o aparelho dele reconhece só ele: crachá/código dele para assinar o termo
  const busca = useMemo(() => ({
    porCodigo: (c: string) => (eu.pessoa.codigos.includes(c.replace(/\D/g, '').replace(/^0+/, '')) ? eu.pessoa : null),
    porNfc: (s: string | null) => (s && s === eu.pessoa.nfc ? eu.pessoa : null),
  }), [eu.pessoa]);

  const enviar = async (a: Assinatura, foto?: Blob | null) => {
    if (!estado) return;
    setEnviando(true);
    try {
      const fd = new FormData();
      const geo = eu.pessoa.lgpd?.localizacao ? local() : null;
      fd.append('dados', JSON.stringify({ id_local: idLocal(), estado, assinatura: a, dispositivo: navigator.userAgent.slice(0, 200),
        geo: geo ? { lat: geo.lat, lng: geo.lng, precisao: geo.precisao } : null }));
      if (foto) fd.append('foto', foto, 'assinatura.jpg');
      await portal('/emociograma/registrar', { method: 'POST', body: fd });
      toast.success('Registrado. Obrigado!');
      setEtapa('humor');
      await recarregar();
    } catch (e) { toast.error((e as Error).message); } finally { setEnviando(false); }
  };

  const Topo = (
    <header className="relative -mx-4 mb-2 self-stretch overflow-hidden" style={{ color: sobre }}>
      <svg viewBox="0 0 400 150" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <path d="M0 0 H400 V92 C320 70 250 150 150 128 C90 115 40 120 0 140 Z" fill={cor} />
        <path d="M300 0 H400 V70 C370 78 340 70 300 52 Z" fill={`color-mix(in srgb, ${cor} 72%, black)`} />
      </svg>
      <div className="relative flex items-start justify-between px-4 pb-14 pt-[max(env(safe-area-inset-top),14px)]">
        <span className={`flex min-h-[40px] items-center ${logo ? 'rounded-[10px] bg-white px-2 py-1' : ''}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo} alt={empresa} className="h-8 max-w-[140px] object-contain" /> : <span className="text-[18px] font-bold">{empresa}</span>}
        </span>
        <button type="button" onClick={onSair} aria-label="Sair" className="grid h-10 w-10 place-items-center rounded-full bg-white/20"><LogOut size={18} /></button>
      </div>
    </header>
  );

  // ---- antes do primeiro registro: termo LGPD e rosto (as peças que já existem) ----
  if (etapa === 'termo') {
    return (
      <div className="flex flex-col gap-3 pb-6">
        {Topo}
        <ColetaTermo obraId={eu.obra_id} pessoa={eu.pessoa} termo={eu.termo} limite={eu.distancia_max} busca={busca} local={local} meios={['tela', 'codigo']}
          enviar={(d) => portal('/emociograma/lgpd', { method: 'POST', body: d })}
          onConcluir={() => { setEtapa('humor'); void recarregar(); }} onCancelar={() => setEtapa('humor')} />
      </div>
    );
  }
  if (etapa === 'rosto') {
    const denovo = !eu.falta.includes('rosto');
    return (
      <div className="flex flex-col gap-3 pb-6">{Topo}
        <CadastroRosto denovo={denovo} onVoltar={() => setEtapa(denovo && estado ? 'assinar' : 'humor')}
          onPronto={async () => { await recarregar(); setEtapa(denovo && estado ? 'assinar' : 'humor'); }} />
      </div>
    );
  }

  const pendencias = eu.falta;
  return (
    <div className="flex flex-col items-center gap-3 pb-[max(env(safe-area-inset-bottom),16px)]">
      <style>{CSS}</style>
      {Topo}
      <h1 className="text-[26px] font-bold leading-8" style={{ color: cor }}>Olá, {nome}!</h1>
      {pendencias.length > 0 ? (
        <section className="flex w-full flex-col gap-3 rounded-[20px] border border-m-stroke-subtle bg-m-surface-raised p-4">
          <span className="text-[16px] font-semibold">Antes do primeiro registro</span>
          <span className="text-[14px] text-m-text-secondary">Leva um minuto e é só uma vez: o termo de dados pessoais (LGPD) e o cadastro do seu rosto, que vira a sua assinatura.</span>
          <Passo n={1} feito={!pendencias.includes('termo')} titulo="Ler e responder o termo LGPD" onClick={() => setEtapa('termo')} ativo={pendencias[0] === 'termo'} />
          <Passo n={2} feito={false} titulo="Cadastrar o meu rosto" onClick={() => setEtapa('rosto')} ativo={pendencias[0] === 'rosto'} />
        </section>
      ) : feito ? (
        <section className="flex w-full flex-col items-center gap-3 py-2 text-center">
          <Rosto estado={feito.estado} tamanho={200} />
          <span className="text-[18px] font-semibold">Você já registrou hoje: {feito.rotulo}</span>
          <span className="flex items-center gap-1.5 text-[14px] text-m-text-secondary"><Check size={16} className="text-m-success" />
            Assinado às {new Date(feito.hora).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. Volte amanhã.</span>
          {feito.estado === 'ruim' && <span className="rounded-[14px] bg-m-surface-raised p-3 text-[14px] text-m-text-secondary">A equipe de SSMA foi avisada e pode procurar você. Se precisar, fale com o seu encarregado ou com o SSMA.</span>}
        </section>
      ) : etapa === 'assinar' && estado ? (
        <section className="flex w-full flex-col gap-3">
          <div className="flex items-center gap-3 rounded-[16px] border border-m-stroke-subtle bg-m-surface-raised p-3">
            <Rosto estado={estado} tamanho={56} />
            <span className="flex flex-col"><span className="text-[15px] font-semibold">{estados.find((x) => x.estado === estado)?.rotulo}</span>
              <span className="text-[13px] text-m-text-muted">{eu.assinatura === 'facial' ? 'Olhe para a câmera para assinar' : 'Assine com o dedo para confirmar'}</span></span>
          </div>
          {enviando ? <span className="py-6 text-center text-[15px] text-m-text-muted">Enviando…</span> : (
            <Assinar pessoa={eu.pessoa} limite={eu.distancia_max} busca={busca} camera="user" meios={eu.assinatura === 'facial' ? ['rosto'] : ['tela']}
              onAssinar={(a, foto) => void enviar(a, foto)} />
          )}
          {eu.assinatura === 'facial' && naoReconhece && !enviando && (
            <button type="button" onClick={() => setEtapa('rosto')} className="rounded-[14px] border border-m-stroke p-3 text-left text-[14px]">
              <b>Não reconheceu o seu rosto?</b> <span className="text-m-text-secondary">Cadastre de novo agora — você já entrou com a sua matrícula.</span>
            </button>
          )}
          <button type="button" onClick={() => setEtapa('humor')} className="h-12 rounded-full border border-m-stroke text-[15px] font-semibold">Voltar</button>
        </section>
      ) : (
        <>
          <h2 className="text-[19px] font-bold text-m-text-secondary">Como você está hoje?</h2>
          <div role="radiogroup" aria-label="Como você está hoje?" className="grid w-full grid-cols-3 gap-2">
            {estados.map((x) => {
              const sel = estado === x.estado;
              return (
                <button key={x.estado} type="button" role="radio" aria-checked={sel} onClick={() => setEstado(x.estado)}
                  className="flex min-h-[52px] items-center justify-center gap-2 rounded-full px-1 text-[15px] font-medium">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-[3px]" style={{ borderColor: sel ? x.cor : '#4B5563' }}>
                    {sel && <span className="h-5 w-5 rounded-full" style={{ background: x.cor }} />}
                  </span>
                  {x.rotulo}
                </button>
              );
            })}
          </div>
          <div className="flex min-h-[250px] items-center justify-center py-2"><Rosto estado={estado} /></div>
          <button type="button" disabled={!estado} onClick={() => setEtapa('assinar')}
            className="h-14 w-full max-w-[260px] rounded-[12px] text-[20px] font-bold shadow-sm disabled:opacity-40" style={{ background: cor, color: sobre }}>
            Enviar
          </button>
          <span className="text-center text-[12px] text-m-text-muted">{obra ? `${obra} · ` : ''}Sua resposta vai só para a equipe de SSMA; os outros veem só os números da obra.</span>
        </>
      )}
    </div>
  );
}

function Passo({ n, titulo, feito, ativo, onClick }: { n: number; titulo: string; feito: boolean; ativo: boolean; onClick: () => void }) {
  return (
    <button type="button" disabled={feito || !ativo} onClick={onClick}
      className={`flex min-h-[56px] items-center gap-3 rounded-[14px] border px-3.5 text-left ${ativo ? 'border-2 border-m-accent-strong' : 'border-m-stroke'} disabled:opacity-60`}>
      <span className={`grid h-8 w-8 place-items-center rounded-full text-[14px] font-bold ${feito ? 'bg-m-success text-white' : 'bg-m-accent-subtle text-m-accent'}`}>{feito ? <Check size={16} /> : n}</span>
      <span className="text-[15px] font-medium">{titulo}</span>
    </button>
  );
}

/**
 * Cadastro do próprio rosto (spec 158): ele já entrou com a matrícula, então o rosto lido pela câmera da frente é dele — cadastra
 * sozinho, sem pedir confirmação (o consentimento está no termo que ele acabou de responder). Só o código numérico do rosto é
 * guardado, nunca a foto. Também serve para cadastrar de novo quando o rosto antigo não é mais reconhecido.
 */
function CadastroRosto({ onPronto, onVoltar, denovo = false }: { onPronto: () => void; onVoltar: () => void; denovo?: boolean }) {
  const [estado, setEstado] = useState<'lendo' | 'salvando' | 'erro'>('lendo');
  const [erro, setErro] = useState('');
  const ocupado = useRef(false);
  const salvar = async (face: number[], foto: string | null) => {
    if (foto) URL.revokeObjectURL(foto); // a miniatura não sai do aparelho nem é usada
    if (ocupado.current) return;
    ocupado.current = true;
    setEstado('salvando');
    try {
      await portal('/emociograma/rosto', { method: 'POST', body: { face, consentimento: true } });
      toast.success('Rosto cadastrado');
      onPronto();
    } catch (e) {
      setErro((e as Error).message); setEstado('erro'); ocupado.current = false;
    }
  };
  const vazio: PessoaBase[] = [];
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-m-stroke-subtle bg-m-surface-raised p-4">
      <span className="flex items-center gap-2 text-[16px] font-semibold"><ScanFace size={20} className="text-m-accent" /> {denovo ? 'Cadastrar o meu rosto de novo' : 'Cadastrar o meu rosto'}</span>
      <span className="text-[13.5px] text-m-text-secondary">Olhe para a câmera, sem boné nem óculos escuros, com o rosto bem iluminado. O cadastro é feito sozinho assim que o rosto for lido.</span>
      <LeitorFacial proprio pessoas={vazio} limite={0.5} camera="user" pausado={estado !== 'lendo'} rotuloDesconhecido={estado === 'salvando' ? 'Cadastrando…' : 'Lendo o seu rosto…'}
        onLer={() => undefined} onDesconhecido={(face, foto) => void salvar(face, foto)} />
      {estado === 'salvando' && <span role="status" className="text-center text-[14px] font-semibold text-m-accent">Cadastrando o seu rosto…</span>}
      {estado === 'erro' && (
        <div className="flex flex-col gap-2">
          <p role="alert" className="text-[14px] text-m-danger">{erro}</p>
          <button type="button" onClick={() => { setErro(''); setEstado('lendo'); }} className="h-12 rounded-full bg-m-accent-strong text-[15px] font-semibold text-m-on-accent">Ler de novo</button>
        </div>
      )}
      <span className="flex items-start gap-1.5 text-[12.5px] text-m-text-muted"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-m-accent" />
        Guardamos só um código numérico do rosto, nunca a foto, como você autorizou no termo.</span>
      <button type="button" onClick={onVoltar} className="h-12 rounded-full border border-m-stroke text-[14px] font-semibold">Voltar</button>
    </section>
  );
}
