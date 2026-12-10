/** Spec 166: crachá automático para quem não tem crachá do Simova (terceiros) — o crachá Vale da planilha ou, sem ele, a
 * matrícula da empresa, só se o número não for de outra pessoa da obra (`POST /efetivo/colaboradores/crachas/automatico`). */
export interface ResultadoCrachas {
  definidos: { id: number; nome: string; cracha: string; origem: string }[];
  /** PROV… até chegar o crachá da contratante (Vale): entra em equipe; não vai ao Simova; a importação troca sozinha */
  provisorios: { id: number; nome: string; cracha: string }[];
  conflitos: { id: number; nome: string; numero: string; origem: string; de: string }[];
  sem_numero: { id: number; nome: string }[];
  sem_cracha_ids: number[];
}

type Post = <T>(url: string, corpo: unknown) => Promise<T>;

export const darCrachas = (post: Post, ids: number[], provisorio = false) =>
  post<ResultadoCrachas>('/efetivo/colaboradores/crachas/automatico', { colaboradores: ids, provisorio });

const lista = (n: string[]) => (n.length > 5 ? `${n.slice(0, 5).join(', ')} e mais ${n.length - 5}` : n.join(', '));

/** O que aconteceu, em frases curtas para o aviso. */
export function resumoCrachas(r: ResultadoCrachas): { ok: string | null; pendente: string | null } {
  const vale = r.definidos.filter((x) => x.origem === 'crachá Vale').length;
  const ok = [
    r.definidos.length ? `${r.definidos.length} crachá(s) definido(s)${vale ? ` — ${vale} pelo crachá Vale, ${r.definidos.length - vale} pela matrícula` : ' pela matrícula'}` : '',
    r.provisorios?.length ? `${r.provisorios.length} crachá(s) provisório(s) (${r.provisorios[0].cracha}${r.provisorios.length > 1 ? '…' : ''}) até chegar o da contratante` : '',
  ].filter(Boolean).join(' · ') || null;
  const partes = [
    r.conflitos.length ? `número já é de outra pessoa: ${lista(r.conflitos.map((x) => `${x.nome} (${x.numero} = ${x.de})`))}` : '',
    r.sem_numero.length ? `sem matrícula nem crachá Vale: ${lista(r.sem_numero.map((x) => x.nome))}` : '',
  ].filter(Boolean);
  return { ok, pendente: partes.length ? `Ficaram sem crachá (defina na lista "definir crachá"): ${partes.join('; ')}` : null };
}
