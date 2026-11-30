/**
 * Data e hora em que a foto foi tirada, lidas do próprio arquivo (EXIF), para a foto escolhida na galeria (spec 157).
 *
 * Vale só o registro da câmera — DateTimeOriginal (0x9003) ou DateTimeDigitized (0x9004), com o fuso (OffsetTimeOriginal,
 * 0x9011) quando houver. A data de modificação (0x0132) e a data do arquivo no aparelho NÃO valem: mudam ao editar,
 * copiar ou baixar do WhatsApp. Sem o registro da câmera, a foto não tem rastreabilidade de data e horário e não entra.
 * Lê JPEG e qualquer arquivo com o bloco "Exif\0\0" (HEIC); nada sai do aparelho.
 */
const LER = 512 * 1024;

function tiff(v: DataView, base: number): { data: string | null; fuso: string | null } {
  const le = v.getUint16(base) === 0x4949;
  const u16 = (o: number) => v.getUint16(base + o, le);
  const u32 = (o: number) => v.getUint32(base + o, le);
  if (u16(2) !== 42) return { data: null, fuso: null };
  const texto = (o: number, n: number) => {
    const p = n > 4 ? u32(o + 8) : o + 8;
    let s = '';
    for (let k = 0; k < n - 1 && base + p + k < v.byteLength; k++) s += String.fromCharCode(v.getUint8(base + p + k));
    return s.trim();
  };
  const entradas = (ifd: number) => {
    const out = new Map<number, string | number>();
    if (base + ifd + 2 > v.byteLength) return out;
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const o = ifd + 2 + i * 12;
      if (base + o + 12 > v.byteLength) break;
      const tag = u16(o), tipo = u16(o + 2), cont = u32(o + 4);
      if (tipo === 2) out.set(tag, texto(o, cont));
      else if (tipo === 4) out.set(tag, u32(o + 8));
    }
    return out;
  };
  const ifd0 = entradas(u32(4));
  const exifPtr = ifd0.get(0x8769);
  if (typeof exifPtr !== 'number') return { data: null, fuso: null };
  const exif = entradas(exifPtr);
  const data = (exif.get(0x9003) ?? exif.get(0x9004) ?? null) as string | null;
  const fuso = (exif.get(0x9011) ?? exif.get(0x9012) ?? null) as string | null;
  return { data: data || null, fuso: fuso || null };
}

function inicioTiff(v: DataView): number | null {
  if (v.byteLength > 4 && v.getUint16(0) === 0xffd8) { // JPEG: segmentos até o APP1 "Exif"
    let o = 2;
    while (o + 4 <= v.byteLength) {
      const marca = v.getUint16(o);
      if ((marca & 0xff00) !== 0xff00) break;
      const tam = v.getUint16(o + 2);
      if (marca === 0xffe1 && o + 10 <= v.byteLength && v.getUint32(o + 4) === 0x45786966 && v.getUint16(o + 8) === 0) return o + 10;
      if (marca === 0xffda) break; // início da imagem: não há mais cabeçalho
      o += 2 + tam;
    }
    return null;
  }
  for (let o = 0; o + 10 < v.byteLength; o++) { // HEIC e outros: procura "Exif\0\0"
    if (v.getUint32(o) === 0x45786966 && v.getUint16(o + 4) === 0) {
      const b = v.getUint16(o + 6);
      if (b === 0x4949 || b === 0x4d4d) return o + 6;
    }
  }
  return null;
}

/** "2026:11:30 14:05:09" (+ "-03:00") → Date; null se não for uma data válida. */
export function dataExif(texto: string | null, fuso?: string | null): Date | null {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(texto ?? '');
  if (!m) return null;
  const [a, me, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0));
  if (a < 1990 || me < 1 || me > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const f = /^([+-])(\d{2}):?(\d{2})$/.exec(fuso ?? '');
  if (f) {
    const min = (Number(f[2]) * 60 + Number(f[3])) * (f[1] === '-' ? -1 : 1);
    return new Date(Date.UTC(a, me - 1, d, h, mi, s || 0) - min * 60000);
  }
  return new Date(a, me - 1, d, h, mi, s || 0); // sem fuso: a hora do aparelho que fotografou
}

export function dataDoBuffer(buf: ArrayBuffer): Date | null {
  try {
    const v = new DataView(buf);
    const ini = inicioTiff(v);
    if (ini == null) return null;
    const r = tiff(v, ini);
    return dataExif(r.data, r.fuso);
  } catch { return null; }
}

/** Quando a foto foi tirada, pelo registro da câmera no arquivo; null = sem rastreabilidade de data e horário. */
export async function dataDaFoto(arq: Blob): Promise<Date | null> {
  try { return dataDoBuffer(await arq.slice(0, LER).arrayBuffer()); } catch { return null; }
}

export const SEM_DATA = 'Esta foto não pode ser registrada: o arquivo não traz a data e a hora em que foi tirada (sem rastreabilidade). Tire a foto pela câmera ou escolha a original, sem edição nem reenvio por aplicativo de mensagens.';
