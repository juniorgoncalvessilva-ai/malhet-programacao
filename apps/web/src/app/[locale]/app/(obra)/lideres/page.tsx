'use client';

import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck, Copy, KeyRound, Lock, MessageCircle, Search, Smile, Trash2, Unlock, UserPlus, Users } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BuscaEfetivo } from '@/components/Obra/BuscaEfetivo';
import { useConfirmar } from '@/components/Obra/Confirmar';
import { LinhasCarregando } from '@/components/Obra/Esqueleto';
import { MultiSelecao } from '@/components/Obra/MultiSelecao';
import { PedidosEquipe } from '@/components/Obra/PedidosEquipe';
import { QrAcesso } from '@/components/Obra/QrAcesso';
import { Botao, Cabecalho, Chip, Indicador, Painel, Pilula, Tabela, td } from '@/components/Obra/ui';
import { useEfetivo } from '@/hooks/programacao/planejamento';
import { useEquipes } from '@/hooks/programacao/queries';
import { useApi } from '@/hooks/programacao/useApi';
import { useObra } from '@/lib/obra/ObraProvider';
import type { Colaborador } from '@/lib/api/types';

interface Lider {
  colaborador_id?: number; nome: string; matricula: string | null; funcao?: string | null; papeis?: string[]; cadastrado?: boolean;
  equipes?: { id: number; nome: string }[]; equipes_extras?: number[]; situacao?: 'nunca_entrou' | 'senha_inicial' | 'ativo' | 'bloqueado';
  ultimo_acesso?: string | null; fora_do_efetivo?: boolean; equipe?: string; perfil?: 'lider' | 'apontador';
}
interface FuncoesApontador { padrao: boolean; funcoes: string[]; disponiveis: { funcao: string; pessoas: number; apontador: boolean }[] }
interface Resposta {
  endereco: string; endereco_empresa: string; endereco_apontador: string; endereco_apontador_empresa: string;
  endereco_emociograma?: string; endereco_emociograma_empresa?: string; lideres: Lider[];
}
type Rota = 'encarregado' | 'apontador' | 'emociograma';
/** Spec 162: quem entra por qualquer link de matrícula (GET /lideres/acessos). */
interface Acesso {
  colaborador_id: number; nome: string; matricula: string | null; funcao: string | null; situacao_efetivo: string; rotas: Rota[];
  papeis: string[]; equipes: { id: number; nome: string }[]; equipes_extras: number[]; cadastrado: boolean; perfil: 'lider' | 'apontador' | null;
  situacao: 'nunca_entrou' | 'senha_inicial' | 'ativo' | 'bloqueado'; ultimo_acesso: string | null; ultima_rota: Rota | null;
}
const ROTA: Record<Rota, string> = { encarregado: 'Encarregado', apontador: 'Apontador', emociograma: 'Emociograma' };

const SITUACAO = { nunca_entrou: ['Nunca entrou', 'neutro'], senha_inicial: ['Senha inicial (123456)', 'atencao'], ativo: ['Com senha própria', 'sucesso'], bloqueado: ['Bloqueado', 'perigo'] } as const;

/** Um link de acesso pela matrícula: endereço, mensagem pronta, QR code e WhatsApp (spec 162). */
function CartaoLink({ icone, titulo, quem, link, linkEmpresa, mensagem, qr, children }: {
  icone: ReactNode; titulo: string; quem: string; link: string; linkEmpresa: string; mensagem: string;
  qr: { titulo: string; chamada: string; arquivo: string }; children?: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2.5 rounded-m-md border border-m-stroke-subtle p-4">
      <span className="flex items-center gap-2 text-[15px] font-semibold text-m-text-primary">{icone}{titulo}</span>
      <span className="text-[12.5px] leading-[18px] text-m-text-tertiary">{quem}</span>
      <code className="break-all rounded-[10px] bg-m-surface-hover px-2.5 py-2 text-[12.5px] text-m-text-primary">{link}</code>
      <div className="flex flex-wrap gap-2">
        <Botao variante="secundario" onClick={() => navigator.clipboard.writeText(mensagem).then(() => toast.success('Mensagem com o endereço copiada'))}><Copy size={16} /> Copiar mensagem</Botao>
        <QrAcesso link={link} titulo={qr.titulo} chamada={qr.chamada} arquivo={qr.arquivo} />
        <a href={`https://wa.me/?text=${encodeURIComponent(mensagem)}`} target="_blank" rel="noreferrer"
          className="inline-flex h-10 items-center gap-2 rounded-full bg-m-accent-strong px-4 text-[13px] font-semibold text-m-on-accent"><MessageCircle size={16} /> WhatsApp</a>
      </div>
      <span className="flex flex-wrap items-center gap-1.5 text-[12px] text-m-text-tertiary">
        Endereço da empresa (a obra sai da matrícula): <code className="break-all text-m-text-secondary">{linkEmpresa}</code>
        <button type="button" className="font-semibold text-m-accent underline" onClick={() => navigator.clipboard.writeText(linkEmpresa).then(() => toast.success('Endereço da empresa copiado'))}>copiar</button>
      </span>
      {children}
    </section>
  );
}

/**
 * Links e acessos (specs 111, 115, 147, 158 e 162) — antes "Acesso dos líderes": os links de acesso pela matrícula (encarregado,
 * apontador, emociograma) num lugar só e o controle de todos os acessos: redefinir a senha, bloquear e liberar qualquer pessoa,
 * por qual link entrou por último.
 *
 * Acesso dos líderes (specs 111 e 115): o endereço fixo dos encarregados (`/encarregado`) e quem pode entrar — encarregados,
 * responsáveis e supervisores das equipes (automático) e líderes sem a função de encarregado, cadastrados aqui.
 */
export default function LideresPage() {
  const api = useApi();
  const { pode, obra } = useObra();
  const confirmar = useConfirmar();
  const efetivo = useEfetivo();
  const equipes = useEquipes();
  const q = useQuery({ queryKey: ['lideres'], queryFn: () => api.get<Resposta>('/lideres') });
  const [novo, setNovo] = useState<Colaborador | null>(null);
  const [equipesNovo, setEquipesNovo] = useState<string[]>([]);
  const [editando, setEditando] = useState<number | null>(null);
  const [equipesEdit, setEquipesEdit] = useState<string[]>([]);
  const [novoAp, setNovoAp] = useState<Colaborador | null>(null);
  // spec 148: as funções do efetivo que entram como apontador (a obra escolhe; sem escolha, APONTADOR)
  const funcoesAp = useQuery({ queryKey: ['lideres', 'apontador', 'funcoes'], queryFn: () => api.get<FuncoesApontador>('/lideres/apontador/funcoes') });
  const [funcoesSel, setFuncoesSel] = useState<string[] | null>(null);
  const selecionadas = funcoesSel ?? funcoesAp.data?.funcoes ?? [];
  const planejador = pode('planejador');
  // spec 117: endereço da obra e da empresa, montados sozinhos pelo nome da contratada e o código da obra
  const origem = `${typeof window !== 'undefined' ? window.location.origin : ''}/pt-BR`;
  const link = `${origem}${q.data?.endereco ?? '/encarregado'}`;
  const linkEmpresa = `${origem}${q.data?.endereco_empresa ?? '/encarregado'}`;
  const mensagem = `Encarregados e líderes da ${obra?.nome ?? 'obra'}: confiram quem está na sua equipe e avisem quem saiu ou chegou.\n${link}\nEntre com a sua matrícula. Primeiro acesso: senha 123456 (em seguida você cria a sua).`;
  const opcoesEquipes = (equipes.data ?? []).filter((e) => e.ativo).map((e) => ({ valor: String(e.id), rotulo: `${e.nome}${e.encarregado_nome ? ` — Enc. ${e.encarregado_nome}` : ''}` }));
  // spec 147: o apontador entra pela rota dele, com a mesma regra de endereço
  const linkAp = `${origem}${q.data?.endereco_apontador ?? '/apontador'}`;
  const linkApEmpresa = `${origem}${q.data?.endereco_apontador_empresa ?? '/apontador'}`;
  const mensagemAp = `Apontadores da ${obra?.nome ?? 'obra'}: presença das equipes, equipamentos, fotos e produção pelo celular.\n${linkAp}\nEntre com a sua matrícula. Primeiro acesso: senha 123456 (em seguida você cria a sua). Ao abrir, instale o app na tela de início.`;
  const apontadores = q.data?.lideres.filter((l) => !l.fora_do_efetivo && l.perfil === 'apontador') ?? [];
  const lideres = q.data?.lideres.filter((l) => !l.fora_do_efetivo) ?? [];
  const fora = q.data?.lideres.filter((l) => l.fora_do_efetivo) ?? [];
  const exec = async (p: Promise<unknown>, ok: string) => { try { await p; toast.success(ok); return true; } catch (e) { toast.error((e as Error).message); return false; } };
  // spec 162: o emociograma (todo o efetivo) junto dos outros links
  const linkEmo = `${origem}${q.data?.endereco_emociograma ?? '/emociograma'}`;
  const linkEmoEmpresa = `${origem}${q.data?.endereco_emociograma_empresa ?? '/emociograma'}`;
  const mensagemEmo = `Emociograma da ${obra?.nome ?? 'obra'}: conte como você está hoje (leva menos de 1 minuto).\n${linkEmo}\nEntre com a sua matrícula. Primeiro acesso: senha 123456 (em seguida você cria a sua).`;
  // spec 162: todos os acessos (não só líderes), com busca no efetivo
  const [busca, setBusca] = useState('');
  const [termo, setTermo] = useState('');
  useEffect(() => { const t = setTimeout(() => setTermo(busca.trim()), 300); return () => clearTimeout(t); }, [busca]);
  const [filtro, setFiltro] = useState<'todos' | Rota | 'bloqueado' | 'senha_inicial'>('todos');
  const acessos = useQuery({ queryKey: ['lideres', 'acessos', termo.length >= 2 ? termo : ''],
    queryFn: () => api.get<Acesso[]>(`/lideres/acessos${termo.length >= 2 ? `?q=${encodeURIComponent(termo)}` : ''}`) });
  const todos = acessos.data ?? [];
  const visiveis = todos.filter((a) => filtro === 'todos' || (filtro === 'bloqueado' || filtro === 'senha_inicial' ? a.situacao === filtro : a.rotas.includes(filtro)));
  const conta = (f: typeof filtro) => todos.filter((a) => f === 'todos' || (f === 'bloqueado' || f === 'senha_inicial' ? a.situacao === f : a.rotas.includes(f))).length;
  const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

  return (
    <>
      <Cabecalho eyebrow="Pessoas · links e acessos" titulo={acessos.data && !termo ? `3 links pela matrícula · ${todos.length} pessoa(s) com acesso` : 'Links e acessos'} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Indicador rotulo="Com acesso" valor={termo ? '—' : todos.length} detalhe="líderes, apontadores e quem já entrou" />
        <Indicador rotulo="Com senha própria" valor={termo ? '—' : todos.filter((l) => l.situacao === 'ativo').length} tom="sucesso" />
        <Indicador rotulo="Senha inicial (123456)" valor={termo ? '—' : todos.filter((l) => l.situacao === 'senha_inicial').length} />
        <Indicador rotulo="Bloqueados" valor={termo ? '—' : todos.filter((l) => l.situacao === 'bloqueado').length} tom={todos.some((l) => l.situacao === 'bloqueado') ? 'perigo' : undefined} />
      </div>

      <Painel titulo="Por onde cada um entra?" subtitulo="Os links de acesso pela matrícula desta obra, com a marca da empresa desde a abertura. Primeiro acesso com a senha 123456 e a pessoa cria a dela — a mesma senha vale nos três links. Os endereços saem sozinhos do nome da contratada (Marca da obra) e do código da obra.">
        <div className="grid gap-3 lg:grid-cols-3">
          <CartaoLink icone={<Users size={17} className="text-m-accent" />} titulo="Encarregados e líderes" link={link} linkEmpresa={linkEmpresa} mensagem={mensagem}
            quem="Encarregados, responsáveis e supervisores das equipes (sozinhos), quem tem função de liderança e os líderes cadastrados abaixo. Conferem a equipe, avisam quem saiu ou chegou, registram fotos."
            qr={{ titulo: 'Minha equipe', chamada: 'Confira quem está na sua equipe e avise quem saiu ou chegou', arquivo: `qr-encarregado-${obra?.codigo ?? 'obra'}` }} />
          <CartaoLink icone={<ClipboardCheck size={17} className="text-m-accent" />} titulo="Apontador" link={linkAp} linkEmpresa={linkApEmpresa} mensagem={mensagemAp}
            quem={`Quem tem uma das funções escolhidas em "Quem entra como apontador" e os cadastrados como apontador. Presença, equipamentos, fotos e produção. ${apontadores.length} apontador(es) hoje.`}
            qr={{ titulo: 'Apontador', chamada: 'Presença das equipes, equipamentos, fotos e produção pelo celular', arquivo: `qr-apontador-${obra?.codigo ?? 'obra'}` }} />
          <CartaoLink icone={<Smile size={17} className="text-m-accent" />} titulo="Emociograma" link={linkEmo} linkEmpresa={linkEmoEmpresa} mensagem={mensagemEmo}
            quem="Todo o efetivo ativo, sem exceção. Cada um diz como está no dia e assina; as respostas pelo nome ficam com o SSMA."
            qr={{ titulo: 'Emociograma', chamada: 'Como você está hoje? Leva menos de um minuto', arquivo: `qr-emociograma-${obra?.codigo ?? 'obra'}` }} />
        </div>
        <p className="mt-3 text-[12.5px] text-m-text-tertiary">Os links enviados antes (/equipe/…, /encarregado, /apontador, /emociograma) continuam funcionando: levam ao endereço da obra. Para tirar alguém, bloqueie em &ldquo;Quem tem acesso?&rdquo; abaixo.</p>
      </Painel>

      <Painel titulo="Quem tem acesso?" subtitulo="Líderes e apontadores (mesmo sem nunca ter entrado) e toda pessoa que já entrou por algum link. Busque no efetivo inteiro para voltar a senha de qualquer pessoa para 123456 ou bloquear — vale nos três links.">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="flex h-10 min-w-[260px] flex-1 items-center gap-2 rounded-full border border-m-stroke bg-m-surface-field px-3 sm:max-w-[360px]">
            <Search size={16} className="text-m-text-muted" aria-hidden="true" />
            <input aria-label="Buscar no efetivo" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome ou matrícula (busca em todo o efetivo)"
              className="h-full flex-1 border-0 bg-transparent p-0 text-[13.5px] outline-none focus:ring-0" />
          </label>
          {([['todos', 'Todos'], ['encarregado', 'Encarregado'], ['apontador', 'Apontador'], ['emociograma', 'Emociograma'], ['senha_inicial', 'Senha inicial'], ['bloqueado', 'Bloqueados']] as const).map(([v, r]) => (
            <Chip key={v} ativo={filtro === v} onClick={() => setFiltro(v)}>{r} · {conta(v)}</Chip>
          ))}
        </div>
        <Tabela cabecalho={['Pessoa', 'Links', 'Lidera', 'Senha', 'Último acesso', '']} vazio={!acessos.data ? undefined : !visiveis.length && (termo ? 'Ninguém do efetivo com esse nome ou matrícula.' : 'Ninguém com acesso ainda.')}>
          {!acessos.data && <LinhasCarregando colunas={6} linhas={4} />}
          {visiveis.map((l) => {
            const [rot, tom] = SITUACAO[l.situacao];
            return (
              <tr key={l.colaborador_id}>
                <td className={td}><b className="text-m-text-primary">{l.nome}</b><span className="block text-xs text-m-text-muted">{[l.matricula, l.funcao].filter(Boolean).join(' · ')}</span></td>
                <td className={td}><span className="flex flex-wrap gap-1">{l.rotas.length ? l.rotas.map((r) => <Pilula key={r} tom={r === 'emociograma' ? 'neutro' : 'info'}>{ROTA[r]}</Pilula>) : <span className="text-xs text-m-text-muted">nenhum ({l.situacao_efetivo.toLowerCase()})</span>}</span></td>
                <td className={td}>{editando === l.colaborador_id
                  ? <div className="flex items-center gap-2"><MultiSelecao rotulo="Equipes" largura="w-[280px]" comNa={false} valor={equipesEdit} opcoes={opcoesEquipes} onChange={setEquipesEdit} />
                      <Botao onClick={async () => { await exec(api.put(`/lideres/${l.colaborador_id}`, { equipes: equipesEdit.map(Number) }), 'Equipes do líder salvas'); setEditando(null); }}>Salvar</Botao></div>
                  : <span className="text-[13px]">{l.papeis.length ? <span className="block text-xs text-m-text-muted">{l.papeis.join(', ')}</span> : null}{l.equipes.map((e) => e.nome).join(', ') || (l.papeis.length ? '—' : '')}
                      {l.cadastrado && l.perfil !== 'apontador' && planejador && <button type="button" className="ml-2 text-xs font-semibold text-m-accent underline" onClick={() => { setEditando(l.colaborador_id); setEquipesEdit((l.equipes_extras ?? []).map(String)); }}>editar</button>}</span>}</td>
                <td className={td}><Pilula tom={tom}>{rot}</Pilula></td>
                <td className={`${td} whitespace-nowrap`}>{quando(l.ultimo_acesso)}{l.ultima_rota && <span className="block text-xs text-m-text-muted">pelo {ROTA[l.ultima_rota]}</span>}</td>
                <td className={`${td} whitespace-nowrap text-right`}>{planejador && <div className="inline-flex gap-1">
                  <button type="button" title="Voltar a senha para 123456" aria-label={`Redefinir a senha de ${l.nome}`} className="rounded-full p-2 text-m-text-muted hover:bg-m-surface-hover hover:text-m-text-primary"
                    onClick={async () => { if (await confirmar({ titulo: `Voltar a senha de ${l.nome} para 123456?`, mensagem: 'Vale nos três links. A sessão aberta no celular cai; no próximo acesso a pessoa cria outra senha.', acao: 'Redefinir', perigo: false })) await exec(api.post(`/lideres/${l.colaborador_id}/redefinir`), `Senha de ${l.nome} voltou para 123456`); }}><KeyRound size={16} /></button>
                  <button type="button" title={l.situacao === 'bloqueado' ? 'Liberar' : 'Bloquear'} aria-label={`${l.situacao === 'bloqueado' ? 'Liberar' : 'Bloquear'} ${l.nome}`} className="rounded-full p-2 text-m-text-muted hover:bg-m-surface-hover hover:text-m-text-primary"
                    onClick={async () => {
                      const bloquear = l.situacao !== 'bloqueado';
                      if (bloquear && !(await confirmar({ titulo: `Bloquear ${l.nome}?`, mensagem: 'Sai na hora dos três links e não entra mais até ser liberado.' }))) return;
                      await exec(api.put(`/lideres/${l.colaborador_id}`, { ativo: !bloquear }), bloquear ? `${l.nome} bloqueado` : `${l.nome} liberado`);
                    }}>{l.situacao === 'bloqueado' ? <Unlock size={16} /> : <Lock size={16} />}</button>
                  {l.cadastrado && <button type="button" title="Tirar do cadastro de líder/apontador" aria-label={`Tirar ${l.nome} do cadastro`} className="rounded-full p-2 text-m-text-muted hover:bg-m-surface-hover hover:text-m-danger"
                    onClick={async () => { if (await confirmar({ titulo: `Tirar ${l.nome} do cadastro de ${l.perfil === 'apontador' ? 'apontador' : 'líder'}?`, mensagem: 'Se for encarregado/responsável de alguma equipe ou tiver a função, continua entrando por ela (bloqueie para impedir). O emociograma continua.' })) await exec(api.del(`/lideres/${l.colaborador_id}`), 'Tirado do cadastro'); }}><Trash2 size={16} /></button>}
                </div>}</td>
              </tr>
            );
          })}
        </Tabela>
        {!!fora.length && <p className="mt-3 text-[13px] text-m-warning">{fora.length} encarregado(s) de equipe fora do efetivo não conseguem entrar (a matrícula não está no efetivo): {fora.slice(0, 6).map((f) => `${f.nome} (${f.equipe})`).join(', ')}{fora.length > 6 ? '…' : ''}.</p>}
      </Painel>

      <Painel titulo="Quem entra como apontador?" subtitulo="Entram pelo link do apontador quem tem uma das funções escolhidas (qualquer função do efetivo; o padrão é APONTADOR) e quem você cadastrar como apontador, qualquer que seja a função.">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold uppercase tracking-[0.4px] text-m-text-muted">Funções que entram como apontador</span>
            <MultiSelecao rotulo="Funções que entram como apontador" largura="w-[360px]" comNa={false} valor={selecionadas}
              opcoes={[...(funcoesAp.data?.disponiveis ?? []).map((d) => ({ valor: d.funcao, rotulo: `${d.funcao} (${d.pessoas})` })),
                ...selecionadas.filter((f) => !funcoesAp.data?.disponiveis.some((d) => d.funcao === f)).map((f) => ({ valor: f, rotulo: `${f} (ninguém hoje)` }))]}
              disabled={!planejador} onChange={setFuncoesSel} />
            </div>
            {planejador && <Botao disabled={funcoesSel === null} onClick={async () => {
              if (await exec(api.put('/lideres/apontador/funcoes', { funcoes: funcoesSel ?? [] }), 'Funções de apontador salvas')) setFuncoesSel(null);
            }}>Salvar funções</Botao>}
            {planejador && !funcoesAp.data?.padrao && <button type="button" className="text-[12.5px] font-semibold text-m-accent underline" onClick={async () => {
              if (await exec(api.put('/lideres/apontador/funcoes', { funcoes: null }), 'Voltou ao padrão (função APONTADOR)')) setFuncoesSel(null);
            }}>voltar ao padrão</button>}
            <span className="text-[12.5px] text-m-text-tertiary">{funcoesAp.data?.padrao ? 'Padrão: quem tem a função APONTADOR. Escolha qualquer função do efetivo.' : 'Quem tem uma destas funções entra pela rota do apontador.'}</span>
          </div>
          {planejador && (
            <div className="flex flex-wrap items-end gap-3">
              <BuscaEfetivo rotulo="Cadastrar apontador (pessoa do efetivo)" className="w-full max-w-[380px]" pessoas={efetivo.data ?? []} onEscolher={(p) => setNovoAp(p)} />
              <Botao disabled={!novoAp} onClick={async () => {
                if (!novoAp) return;
                await exec(api.post('/lideres', { colaborador_id: novoAp.id, perfil: 'apontador' }), `${novoAp.nome} pode entrar no endereço do apontador (senha 123456)`);
                setNovoAp(null);
              }}><UserPlus size={16} /> Incluir apontador</Botao>
              {novoAp && <span className="text-[13px] text-m-text-secondary">Escolhido: <b className="text-m-text-primary">{novoAp.nome}</b>{novoAp.matricula ? ` · ${novoAp.matricula}` : ''}</span>}
            </div>
          )}
        </div>
      </Painel>

      <PedidosEquipe podeDecidir={planejador} />

      {planejador && (
        <Painel titulo="Quem mais lidera equipe?" subtitulo="Líderes sem a função de encarregado (ex.: líder de turma, mestre): escolha a pessoa no efetivo e as equipes que ela controla.">
          <div className="flex flex-wrap items-end gap-3">
            <BuscaEfetivo rotulo="Pessoa do efetivo" className="w-full max-w-[380px]" pessoas={efetivo.data ?? []} onEscolher={(p) => setNovo(p)} />
            <MultiSelecao rotulo="Equipes que controla" largura="w-[320px]" comNa={false} valor={equipesNovo} opcoes={opcoesEquipes} onChange={setEquipesNovo} />
            <Botao disabled={!novo} onClick={async () => {
              if (!novo) return;
              await exec(api.post('/lideres', { colaborador_id: novo.id, equipes: equipesNovo.map(Number) }), `${novo.nome} pode entrar no endereço dos encarregados (senha 123456)`);
              setNovo(null); setEquipesNovo([]);
            }}><UserPlus size={16} /> Incluir líder</Botao>
          </div>
          {novo && <p className="mt-2 text-[13px] text-m-text-secondary">Escolhido: <b className="text-m-text-primary">{novo.nome}</b>{novo.matricula ? ` · ${novo.matricula}` : ''}{novo.funcao ? ` · ${novo.funcao}` : ''}</p>}
        </Painel>
      )}
    </>
  );
}
