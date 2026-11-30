'use client';

import { Download, Printer, QrCode, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { useLogo, useMarcaObra } from '@/components/Obra/LogosObra';
import { Botao } from '@/components/Obra/ui';
import { useObra } from '@/lib/obra/ObraProvider';

/**
 * QR code dos endereços de acesso pela matrícula (spec 159): encarregado, apontador e emociograma. Abre o código grande para
 * apontar a câmera ali mesmo, baixa um cartaz em PNG e imprime em A4 — com a logo e a cor da contratada (Marca da obra), o
 * nome da obra e o passo a passo (matrícula; primeiro acesso 123456). Tudo gerado no navegador.
 */
const PADRAO = '#284E4F';
const L = 1240; // cartaz A4 a 150 dpi (1240 × 1754)
const A = 1754;

function textoSobre(cor: string) {
  const h = cor.replace('#', '');
  if (h.length !== 6) return '#FFFFFF';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#0B0D12' : '#FFFFFF';
}
const carregar = (src: string) => new Promise<HTMLImageElement>((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => falha(new Error('imagem')); i.src = src; });

function quebrar(ctx: CanvasRenderingContext2D, texto: string, largura: number): string[] {
  const linhas: string[] = [];
  let atual = '';
  for (const p of texto.split(' ')) {
    const t = atual ? `${atual} ${p}` : p;
    if (ctx.measureText(t).width > largura && atual) { linhas.push(atual); atual = p; } else atual = t;
  }
  if (atual) linhas.push(atual);
  return linhas;
}

async function cartaz(o: { link: string; titulo: string; chamada: string; obra: string; empresa: string; cor: string; logo: string | null }): Promise<string> {
  const QR = await import('qrcode');
  const qr = await carregar(await QR.toDataURL(o.link, { margin: 1, width: 900, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#FFFFFF' } }));
  const c = document.createElement('canvas');
  c.width = L; c.height = A;
  const x = c.getContext('2d')!;
  const sobre = textoSobre(o.cor);
  x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, L, A);
  // faixa de cima na cor da empresa, com a logo num cartão branco
  x.fillStyle = o.cor; x.fillRect(0, 0, L, 330);
  let tx = 80;
  if (o.logo) {
    try {
      const lg = await carregar(o.logo);
      const h = 150, w = Math.min(380, (lg.naturalWidth / lg.naturalHeight) * h);
      x.fillStyle = '#FFFFFF';
      x.beginPath(); x.roundRect(70, 90, w + 40, h, 18); x.fill();
      x.drawImage(lg, 90, 100, w, h - 20);
      tx = 70 + w + 80;
    } catch { /* sem logo, só o nome */ }
  }
  x.fillStyle = sobre; x.textBaseline = 'middle';
  x.font = '700 64px Figtree, system-ui, sans-serif';
  const tit = quebrar(x, o.titulo, L - tx - 70);
  tit.slice(0, 2).forEach((t, i) => x.fillText(t, tx, (tit.length > 1 ? 112 : 150) + i * 72));
  x.font = '500 34px Figtree, system-ui, sans-serif';
  x.fillText(`${o.empresa} · ${o.obra}`.slice(0, 70), tx, 272);
  // chamada
  x.fillStyle = '#111827'; x.textAlign = 'center';
  x.font = '700 54px Figtree, system-ui, sans-serif';
  quebrar(x, o.chamada, L - 160).slice(0, 2).forEach((t, i) => x.fillText(t, L / 2, 410 + i * 64));
  // QR com moldura na cor
  const q = 800, qx = (L - q) / 2, qy = 600;
  x.strokeStyle = o.cor; x.lineWidth = 14;
  x.beginPath(); x.roundRect(qx - 30, qy - 30, q + 60, q + 60, 36); x.stroke();
  x.drawImage(qr, qx, qy, q, q);
  // passo a passo
  x.font = '600 40px Figtree, system-ui, sans-serif'; x.fillStyle = '#111827';
  const passos = ['1. Aponte a câmera do celular para o código', '2. Entre com a sua matrícula', '3. Primeiro acesso: senha 123456 — depois você cria a sua'];
  passos.forEach((t, i) => x.fillText(t, L / 2, 1530 + i * 58));
  x.font = '400 28px Figtree, system-ui, sans-serif'; x.fillStyle = '#4B5563';
  x.fillText(o.link.replace(/^https?:\/\//, ''), L / 2, 1712);
  return c.toDataURL('image/png');
}

export function QrAcesso({ link, titulo, chamada, arquivo, rotulo = 'QR code' }: {
  link: string; titulo: string; chamada: string; arquivo: string; rotulo?: string;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Botao variante="secundario" onClick={() => setAberto(true)}><QrCode size={16} /> {rotulo}</Botao>
      {aberto && <CartaoQr link={link} titulo={titulo} chamada={chamada} arquivo={arquivo} onFechar={() => setAberto(false)} />}
    </>
  );
}

function CartaoQr({ link, titulo, chamada, arquivo, onFechar }: { link: string; titulo: string; chamada: string; arquivo: string; onFechar: () => void }) {
  const { obra } = useObra();
  const m = useMarcaObra();
  const logo = useLogo('contratada', m.data?.contratada, m.data?.versao);
  const [img, setImg] = useState<string | null>(null);
  const cor = obra?.cor || PADRAO;
  const pronto = !m.isLoading && (!m.data?.contratada || !logo.isLoading);
  useEffect(() => {
    if (!pronto) return;
    let vivo = true;
    void cartaz({ link, titulo, chamada, obra: obra?.nome ?? '', empresa: m.data?.nome_contratada || 'Malhet', cor, logo: logo.data ?? null })
      .then((u) => { if (vivo) setImg(u); }).catch(() => toast.error('Não consegui gerar o QR code'));
    return () => { vivo = false; };
  }, [pronto, link, titulo, chamada, obra?.nome, m.data?.nome_contratada, cor, logo.data]);
  useEffect(() => { const esc = (e: KeyboardEvent) => e.key === 'Escape' && onFechar(); window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc); }, [onFechar]);

  const baixar = () => { if (!img) return; const a = document.createElement('a'); a.href = img; a.download = `${arquivo}.png`; a.click(); };
  const imprimir = () => {
    if (!img) return;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    const d = f.contentDocument!;
    d.open();
    d.write(`<!doctype html><html><head><title>${arquivo}</title><style>@page{size:A4;margin:0}html,body{margin:0}img{width:210mm;height:297mm;display:block}</style></head><body><img src="${img}"></body></html>`);
    d.close();
    const im = d.querySelector('img')!;
    const ir = () => { f.contentWindow?.focus(); f.contentWindow?.print(); setTimeout(() => f.remove(), 1500); };
    if (im.complete) ir(); else im.onload = ir;
  };

  return createPortal(
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/45 p-4" role="dialog" aria-modal="true" aria-label={`QR code — ${titulo}`} onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      <div className="flex max-h-full w-full max-w-[440px] flex-col gap-3 overflow-auto rounded-[20px] border border-m-stroke-subtle bg-m-surface-raised p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-semibold leading-6 text-m-text-primary">{titulo}</h2>
            <p className="text-[13px] text-m-text-secondary">Aponte a câmera do celular ou imprima o cartaz para a obra.</p>
          </div>
          <button type="button" aria-label="Fechar" onClick={onFechar} className="grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-m-surface-hover"><X size={18} /></button>
        </div>
        {img
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={img} alt={`Cartaz com o QR code de ${titulo}`} className="w-full rounded-[12px] border border-m-stroke-subtle" />
          : <div className="aspect-[1240/1754] w-full animate-pulse rounded-[12px] bg-m-surface-hover" />}
        <code className="break-all text-center text-[12px] text-m-text-tertiary">{link}</code>
        <div className="grid grid-cols-2 gap-2">
          <Botao variante="secundario" disabled={!img} onClick={baixar}><Download size={16} /> Baixar PNG</Botao>
          <Botao disabled={!img} onClick={imprimir}><Printer size={16} /> Imprimir A4</Botao>
        </div>
      </div>
    </div>,
    document.body,
  );
}
