'use client';

import { useQuery } from '@tanstack/react-query';
import { Copy, FileDown, KeyRound, Link2, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PainelIndicador } from '@/components/Emociograma/PainelIndicador';
import { Calculado } from '@/components/Obra/Calculado';
import { useConfirmar } from '@/components/Obra/Confirmar';
import { Carregando } from '@/components/Obra/Esqueleto';
import { QrAcesso } from '@/components/Obra/QrAcesso';
import { Botao, Cabecalho, Campo, Chip, Indicador, Painel, Tabela } from '@/components/Obra/ui';
import { useApi } from '@/hooks/programacao/useApi';
import { ApiError } from '@/lib/api/client';
import { COR_EMO, type IndicadorEmo, type ListaEmo, ORDEM_EMO, ROTULO_EMO, pctEmo } from '@/lib/emociograma';
import { useObra } from '@/lib/obra/ObraProvider';
import { isoDia } from '@/lib/presenca/dia';

/**
 * Emociograma (spec 158) — tela do SSMA: o endereço para mandar a todo o efetivo, a lista do dia com a assinatura de cada um
 * (rosto ou na tela, com o código da evidência) e a planilha, quem ainda não respondeu e o indicador (o mesmo do celular).
 * Nomes só para o SSMA e a administração da obra; quem mais abre a tela vê o indicador.
 */
type Aba = 'lista' | 'faltam' | 'indicador';
const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export default function EmociogramaPage() {
  const api = useApi();
  const confirmar = useConfirmar();
  const { obra } = useObra();
  const [data, setData] = useState(isoDia(new Date()));
  const [aba, setAba] = useState<Aba>('lista');
  const lista = useQuery({ queryKey: ['emociograma', 'lista', data], retry: false, queryFn: () => api.get<ListaEmo>(`/emociograma/lista?data=${data}`) });
  const ind = useQuery({ queryKey: ['emociograma', 'indicador', data], queryFn: () => api.get<IndicadorEmo>(`/emociograma/indicador?ate=${data}`) });
  const link = useQuery({ queryKey: ['emociograma', 'link'], queryFn: () => api.get<{ endereco: string }>('/emociograma/link') });
  const semNomes = lista.error instanceof ApiError && lista.error.status === 403;
  const aberta: Aba = semNomes ? 'indicador' : aba;
  const origem = `${typeof window !== 'undefined' ? window.location.origin : ''}/pt-BR`;
  const endereco = `${origem}${link.data?.endereco ?? '/emociograma'}`;
  const mensagem = `Emociograma da obra ${obra?.nome ?? ''}: conte como você está hoje (leva menos de 1 minuto).\nEntre com a sua matrícula; no primeiro acesso a senha é 123456 e você cria a sua.\n${endereco}`;
  const l = lista.data;
  const h = ind.data?.hoje;
  const titulo = h ? `${h.respostas} de ${ind.data!.efetivo} responderam${h.ruim ? `; ${h.ruim} ${h.ruim === 1 ? 'está' : 'estão'} Ruim` : ''}` : 'Emociograma';

  const redefinir = async (id: number, nome: string) => {
    if (!(await confirmar({ titulo: `Voltar a senha de ${nome} para 123456?`, mensagem: 'Ele cria outra no próximo acesso. Vale também para o endereço do encarregado, se ele for líder.', acao: 'Redefinir', perigo: false }))) return;
    try { await api.post(`/emociograma/${id}/redefinir-senha`, {}); toast.success('Senha de volta a 123456'); } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <>
      <Cabecalho eyebrow="Segurança · emociograma" cor="var(--m-danger)" titulo={titulo} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Indicador rotulo="Responderam" valor={h ? <Calculado chave="emo:hoje" memoria={() => ind.data!.memorias['emo:hoje']}>{h.respostas}</Calculado> : '—'}
          detalhe={ind.data ? `${pctEmo(h!.respostas, ind.data.efetivo).toLocaleString('pt-BR')}% do efetivo ativo (${ind.data.efetivo})` : undefined} />
        {ORDEM_EMO.map((k) => (
          <Indicador key={k} rotulo={ROTULO_EMO[k]} tom={k === 'ruim' && h?.ruim ? 'perigo' : k === 'bom' ? 'sucesso' : undefined}
            valor={h ? <Calculado chave={`emo:hoje:${k}`} memoria={() => ind.data!.memorias['emo:hoje']}>{h[k]}</Calculado> : '—'}
            detalhe={h ? `${pctEmo(h[k], h.respostas).toLocaleString('pt-BR')}% das respostas` : undefined} />
        ))}
      </div>

      <Painel titulo="Onde o colaborador responde?" subtitulo="Mande este endereço a todo o efetivo (grupo da obra, cartaz com QR, integração). Cada um entra com a matrícula — no primeiro acesso a senha é 123456 e ele cria a dele —, aceita o termo LGPD da obra e cadastra o rosto uma vez. Depois é escolher como está e assinar com o rosto (quem não autorizou o reconhecimento facial assina na tela).">
        <div className="flex flex-wrap items-center gap-2 rounded-m-md border border-m-stroke-subtle px-3 py-2.5">
          <Link2 size={16} className="text-m-accent" aria-hidden="true" />
          <code className="min-w-0 flex-1 break-all text-[13px] text-m-text-primary">{endereco}</code>
          <Botao variante="secundario" onClick={() => navigator.clipboard.writeText(mensagem).then(() => toast.success('Mensagem com o endereço copiada'))}><Copy size={16} /> Copiar mensagem</Botao>
          <QrAcesso link={endereco} titulo="Emociograma" chamada="Como você está hoje? Leva menos de um minuto" arquivo={`qr-emociograma-${obra?.codigo ?? 'obra'}`} />
          <a href={`https://wa.me/?text=${encodeURIComponent(mensagem)}`} target="_blank" rel="noreferrer"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-m-accent-strong px-4 text-[13px] font-semibold text-m-on-accent"><MessageCircle size={16} /> Enviar no WhatsApp</a>
        </div>
      </Painel>

      <Painel titulo="Como está a equipe hoje?" acoes={
        <div className="flex flex-wrap items-end gap-2">
          <Campo rotulo="Dia" type="date" value={data} max={isoDia(new Date())} onChange={(e) => e.target.value && setData(e.target.value)} />
          {!semNomes && <Botao variante="secundario" onClick={() => api.download(`/emociograma/lista.xlsx?data=${data}`, `emociograma-${data}.xlsx`)}><FileDown size={16} /> Lista com assinatura (Excel)</Botao>}
        </div>}>
        <div className="mb-3 flex flex-wrap gap-1.5" role="tablist">
          {!semNomes && <Chip ativo={aberta === 'lista'} onClick={() => setAba('lista')}>Lista com assinatura{l ? ` (${l.respostas})` : ''}</Chip>}
          {!semNomes && <Chip ativo={aberta === 'faltam'} onClick={() => setAba('faltam')}>Não responderam{l ? ` (${l.faltam.length})` : ''}</Chip>}
          <Chip ativo={aberta === 'indicador'} onClick={() => setAba('indicador')}>Indicador</Chip>
        </div>
        {semNomes && <p className="mb-3 text-[13px] text-m-text-tertiary">As respostas pelo nome são do SSMA e da administração da obra. Aqui você vê o indicador da obra.</p>}
        {aberta === 'lista' && (
          !l ? <Carregando /> : (
            <Tabela cabecalho={['Hora', 'Nome', 'Matrícula', 'Função', 'Equipe', 'Como está', 'Assinatura']} vazio={l.itens.length ? false : 'Ninguém respondeu neste dia.'}>
              {l.itens.map((it) => (
                <tr key={it.id} className="border-t border-m-stroke-subtle">
                  <td className="px-3 py-2 tabular-nums">{hora(it.hora)}</td>
                  <td className="px-3 py-2 font-medium">{it.nome}</td>
                  <td className="px-3 py-2 tabular-nums">{it.matricula ?? '—'}</td>
                  <td className="px-3 py-2">{it.funcao ?? '—'}</td>
                  <td className="px-3 py-2">{it.equipe ?? '—'}</td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold"
                      style={{ background: `color-mix(in srgb, ${COR_EMO[it.estado]} 18%, transparent)`, color: it.estado === 'regular' ? '#8A6500' : COR_EMO[it.estado] }}>
                      <span className="h-2 w-2 rounded-full" style={{ background: COR_EMO[it.estado] }} />{it.rotulo}</span>
                  </td>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {it.evidencia?.desenho && <img src={it.evidencia.desenho} alt={`Assinatura de ${it.nome}`} className="h-8 w-[84px] rounded border border-m-stroke-subtle bg-white object-contain" />}
                      <span className="text-[12px] text-m-text-secondary">{it.meio_rotulo}{it.evidencia ? ` · cód. ${it.evidencia.hash.slice(0, 10)}` : ''}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </Tabela>
          )
        )}
        {aberta === 'faltam' && (
          !l ? <Carregando /> : (
            <Tabela cabecalho={['Nome', 'Matrícula', 'Função', '']} vazio={l.faltam.length ? false : 'Todo o efetivo respondeu.'}>
              {l.faltam.map((p) => (
                <tr key={p.id} className="border-t border-m-stroke-subtle">
                  <td className="px-3 py-2 font-medium">{p.nome}</td>
                  <td className="px-3 py-2 tabular-nums">{p.matricula ?? '—'}</td>
                  <td className="px-3 py-2">{p.funcao ?? '—'}</td>
                  <td className="px-3 py-2 text-right">
                    <button type="button" onClick={() => void redefinir(p.id, p.nome)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-m-accent hover:underline"><KeyRound size={14} /> senha 123456</button>
                  </td>
                </tr>
              ))}
            </Tabela>
          )
        )}
        {aberta === 'indicador' && (ind.data ? <PainelIndicador d={ind.data} /> : <Carregando />)}
      </Painel>
    </>
  );
}
