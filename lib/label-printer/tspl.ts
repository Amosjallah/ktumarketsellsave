/**
 * Turns a drawn label into TSPL, the command language of Xprinter label
 * printers. The whole label is sent as one black-and-white picture, so what is
 * printed is exactly what the preview shows.
 */

export type Pixels = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };

export type MonoBitmap = { widthBytes: number; height: number; data: Uint8Array };

/**
 * Packs RGBA pixels into one bit per dot. In a TSPL BITMAP a 0 bit is a black
 * dot and a 1 bit is left white.
 */
export function toMonoBitmap(pixels: Pixels, threshold = 150): MonoBitmap {
  const { width, height, data } = pixels;
  const widthBytes = Math.ceil(width / 8);
  const out = new Uint8Array(widthBytes * height).fill(0xff);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const alpha = data[i + 3] / 255;
      // Blend onto white so see-through pixels do not print as black.
      const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * alpha + 255 * (1 - alpha);
      if (lum < threshold) out[y * widthBytes + (x >> 3)] &= ~(0x80 >> (x & 7));
    }
  }
  return { widthBytes, height, data: out };
}

export type TsplJob = {
  bitmap: MonoBitmap;
  widthMm: number;
  heightMm: number;
  /** 0 for a plain paper roll with no stickers. */
  gapMm: number;
  density: number;
  flip: boolean;
  copies: number;
};

const ascii = (text: string) => {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0x7f;
  return bytes;
};

const mm = (n: number) => String(Math.round(n * 10) / 10);

/** The bytes to send to the printer for one label, printed `copies` times. */
export function buildTspl(job: TsplJob): Uint8Array {
  const copies = Math.max(1, Math.min(99, Math.round(job.copies)));
  const head = ascii(
    [
      `SIZE ${mm(job.widthMm)} mm,${mm(job.heightMm)} mm`,
      `GAP ${mm(job.gapMm)} mm,0 mm`,
      `DIRECTION ${job.flip ? 1 : 0},0`,
      'REFERENCE 0,0',
      `DENSITY ${Math.max(1, Math.min(15, Math.round(job.density)))}`,
      'SET TEAR ON',
      'CLS',
      `BITMAP 0,0,${job.bitmap.widthBytes},${job.bitmap.height},0,`,
    ].join('\r\n')
  );
  const tail = ascii(`\r\nPRINT 1,${copies}\r\n`);
  const out = new Uint8Array(head.length + job.bitmap.data.length + tail.length);
  out.set(head, 0);
  out.set(job.bitmap.data, head.length);
  out.set(tail, head.length + job.bitmap.data.length);
  return out;
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
