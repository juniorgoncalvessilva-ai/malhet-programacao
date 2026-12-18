'use client';

import type { CatalogoSetores, ModuloObra } from '@/lib/api/types';
import { Chip } from '@/components/Obra/ui';

/** Liga um setor com as dependências dele; desliga junto quem depende dele (spec 167). */
export function alternarSetor(cat: CatalogoSetores, atuais: string[], chave: string): string[] {
  const ordem = cat.setores.map((s) => s.chave);
  let novo: Set<string>;
  if (atuais.includes(chave)) {
    novo = new Set(atuais.filter((c) => c !== chave));
    let mudou = true;
    while (mudou) {
      mudou = false;
      for (const s of cat.setores) if (novo.has(s.chave) && s.depende_de.some((d) => !novo.has(d))) { novo.delete(s.chave); mudou = true; }
    }
  } else {
    novo = new Set([...atuais, chave, ...(cat.setores.find((s) => s.chave === chave)?.depende_de ?? [])]);
  }
  return ordem.filter((c) => novo.has(c));
}

const NOME_PACOTE: Record<string, string> = { essencial: 'Essencial', completa: 'Obra completa' };

/** Nome curto do que a obra contratou: o pacote, quando bate, ou quantos setores. */
export function rotuloSetores(cat: CatalogoSetores | undefined, setores: string[] | undefined): string | null {
  if (!cat || !setores) return null;
  const chave = Object.entries(cat.pacotes).find(([, v]) => v.length === setores.length && v.every((c) => setores.includes(c)))?.[0];
  if (chave === 'completa') return null;
  return chave ? NOME_PACOTE[chave] ?? chave : `${setores.length} de ${cat.setores.length} setores`;
}

export function SetoresObra({ catalogo, modulos, setores, desligados, onChange }: {
  catalogo: CatalogoSetores; modulos: ModuloObra[]; setores: string[]; desligados: string[];
  onChange: (setores: string[], desligados: string[]) => void;
}) {
  const nomes = Object.fromEntries(catalogo.setores.map((s) => [s.chave, s.nome]));
  return (
    <fieldset className="flex flex-col gap-3 rounded-[14px] border border-m-stroke-subtle p-3">
      <legend className="px-1 text-[12px] font-semibold text-m-text-secondary">Setores contratados</legend>
      <p className="text-[12px] text-m-text-muted">
        Setor fora do contrato some do computador, do celular e dos portais desta obra. Os dados ficam guardados; contratar de novo devolve tudo.
        Cadastros, efetivo, equipes, frentes, acessos e LGPD estão sempre ligados.
      </p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pacotes prontos">
        {Object.entries(catalogo.pacotes).map(([k, v]) => {
          const ativo = v.length === setores.length && v.every((c) => setores.includes(c));
          return <Chip key={k} ativo={ativo} onClick={() => onChange([...v], desligados)}>{NOME_PACOTE[k] ?? k}</Chip>;
        })}
      </div>
      {catalogo.setores.map((s) => {
        const ligado = setores.includes(s.chave);
        const opcionais = modulos.filter((m) => m.setor === s.chave);
        return (
          <div key={s.chave} className="flex flex-col gap-1.5">
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" className="mt-0.5" checked={ligado} aria-label={s.nome}
                onChange={() => onChange(alternarSetor(catalogo, setores, s.chave), desligados)} />
              <span>
                <b className="font-semibold text-m-text-primary">{s.nome}</b>
                <span className="block text-[12px] text-m-text-muted">{s.descricao}</span>
                {!!s.depende_de.length && <span className="block text-[11px] text-m-text-tertiary">precisa de {s.depende_de.map((d) => nomes[d] ?? d).join(' e ')}</span>}
              </span>
            </label>
            {ligado && opcionais.map((m) => {
              const on = !desligados.includes(m.chave);
              return (
                <label key={m.chave} className="ml-6 flex items-start gap-2 text-[12px]">
                  <input type="checkbox" className="mt-0.5" checked={on} aria-label={m.nome}
                    onChange={() => onChange(setores, on ? [...desligados, m.chave] : desligados.filter((x) => x !== m.chave))} />
                  <span><span className="font-medium text-m-text-secondary">{m.nome}</span>
                    <span className="block text-[11px] text-m-text-muted">{m.descricao}</span></span>
                </label>
              );
            })}
          </div>
        );
      })}
    </fieldset>
  );
}
