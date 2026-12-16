import 'server-only';

import sharp from 'sharp';
import { usesLogo, usesText, type WatermarkPosition, type WatermarkSettings } from './settings';

export const WATERMARKABLE_FORMATS = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
} as const;

export type WatermarkableExt = keyof typeof WATERMARKABLE_FORMATS;

export function isWatermarkableExt(ext: string): ext is WatermarkableExt {
  return Object.prototype.hasOwnProperty.call(WATERMARKABLE_FORMATS, ext);
}

/** Rough average glyph width of a bold sans-serif, as a fraction of the font size. */
const GLYPH_WIDTH_EM = 0.62;
const TILE_ANGLE = -30;
const TILE_GAP = 1.2;

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
}

function outlineFor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const luminance = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return luminance > 0.55 ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.55)';
}

async function renderText(text: string, color: string, fontSize: number): Promise<sharp.Sharp> {
  const size = Math.max(8, Math.round(fontSize));
  const stroke = Math.max(1, Math.round(size * 0.08));
  const width = Math.ceil(text.length * size * GLYPH_WIDTH_EM + stroke * 4 + size * 0.4);
  const height = Math.ceil(size * 1.35 + stroke * 2);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <text x="50%" y="50%" dominant-baseline="central" text-anchor="middle"
    font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-weight="700" font-size="${size}"
    fill="${color}" stroke="${outlineFor(color)}" stroke-width="${stroke}" paint-order="stroke">${escapeXml(text)}</text>
</svg>`;
  return sharp(Buffer.from(svg)).trim({ threshold: 0 });
}

/** Builds the watermark graphic (logo, text, or both stacked) at the given target width, fully opaque. */
async function buildMark(settings: WatermarkSettings, logo: Buffer | null, targetWidth: number): Promise<Buffer | null> {
  const parts: Buffer[] = [];

  let logoHeight = 0;
  if (usesLogo(settings) && logo) {
    const resized = await sharp(logo)
      .resize({ width: targetWidth, height: targetWidth, fit: 'inside', withoutEnlargement: false })
      .ensureAlpha()
      .png()
      .toBuffer({ resolveWithObject: true });
    logoHeight = resized.info.height;
    parts.push(resized.data);
  }

  if (usesText(settings)) {
    const fitWidth = targetWidth / (settings.text.length * GLYPH_WIDTH_EM);
    const fontSize = logoHeight > 0 ? Math.min(fitWidth, logoHeight * 0.32) : fitWidth;
    parts.push(await (await renderText(settings.text, settings.textColor, fontSize)).png().toBuffer());
  }

  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];

  const metas = await Promise.all(parts.map((p) => sharp(p).metadata()));
  const gap = Math.round(logoHeight * 0.08);
  const width = Math.max(...metas.map((m) => m.width ?? 0));
  const height = metas.reduce((sum, m) => sum + (m.height ?? 0), 0) + gap;
  let top = 0;
  const layers = parts.map((input, i) => {
    const layer = { input, top, left: Math.round((width - (metas[i].width ?? 0)) / 2) };
    top += (metas[i].height ?? 0) + gap;
    return layer;
  });
  return sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers)
    .png()
    .toBuffer();
}

function withOpacity(mark: Buffer, opacity: number): Promise<Buffer> {
  return sharp(mark).ensureAlpha().linear([1, 1, 1, opacity], [0, 0, 0, 0]).png().toBuffer();
}

function placement(
  position: Exclude<WatermarkPosition, 'tiled'>,
  image: { width: number; height: number },
  mark: { width: number; height: number },
  margin: number
): { top: number; left: number } {
  const [vertical, horizontal] = position === 'center' ? ['center', 'center'] : position.split('-');
  const left =
    horizontal === 'left' ? margin : horizontal === 'right' ? image.width - mark.width - margin : (image.width - mark.width) / 2;
  const top =
    vertical === 'top' ? margin : vertical === 'bottom' ? image.height - mark.height - margin : (image.height - mark.height) / 2;
  return { top: Math.max(0, Math.round(top)), left: Math.max(0, Math.round(left)) };
}

function encode(pipeline: sharp.Sharp, ext: WatermarkableExt): sharp.Sharp {
  switch (ext) {
    case 'png':
      return pipeline.png({ compressionLevel: 8 });
    case 'webp':
      return pipeline.webp({ quality: 88 });
    case 'avif':
      return pipeline.avif({ quality: 62 });
    default:
      return pipeline.jpeg({ quality: 88, mozjpeg: true });
  }
}

/**
 * Returns the watermarked image, or null when the image should be served untouched
 * (too small, or nothing to draw — e.g. logo mode with a missing logo file).
 */
export async function applyWatermark(
  input: Buffer,
  ext: WatermarkableExt,
  settings: WatermarkSettings,
  logo: Buffer | null
): Promise<Buffer | null> {
  const meta = await sharp(input, { failOn: 'none' }).metadata();
  if (!meta.width || !meta.height || (meta.pages ?? 1) > 1) return null;
  const rotated = (meta.orientation ?? 1) >= 5;
  const image = rotated ? { width: meta.height, height: meta.width } : { width: meta.width, height: meta.height };
  if (image.width < settings.minImageWidth) return null;

  const margin = Math.round((Math.min(image.width, image.height) * settings.margin) / 100);
  const targetWidth = Math.max(16, Math.round((image.width * settings.size) / 100));
  const opaque = await buildMark(settings, logo, targetWidth);
  if (!opaque) return null;

  let mark = await withOpacity(opaque, settings.opacity);
  const base = sharp(input, { failOn: 'none' }).rotate();

  if (settings.position === 'tiled') {
    const rotatedMark = await sharp(mark)
      .rotate(TILE_ANGLE, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .toBuffer({ resolveWithObject: true });
    const padX = Math.round((rotatedMark.info.width * TILE_GAP) / 2);
    const padY = Math.round((rotatedMark.info.height * TILE_GAP) / 2);
    const padded = await sharp(rotatedMark.data)
      .extend({ top: padY, bottom: padY, left: padX, right: padX, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    const tile = await sharp(padded)
      .resize({ width: image.width, height: image.height, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    return encode(base.composite([{ input: tile, tile: true, gravity: 'center' }]), ext).toBuffer();
  }

  let markMeta = await sharp(mark).metadata();
  const maxW = image.width - margin * 2;
  const maxH = image.height - margin * 2;
  if ((markMeta.width ?? 0) > maxW || (markMeta.height ?? 0) > maxH) {
    mark = await sharp(mark).resize({ width: maxW, height: maxH, fit: 'inside' }).png().toBuffer();
    markMeta = await sharp(mark).metadata();
  }
  const { top, left } = placement(
    settings.position,
    image,
    { width: markMeta.width ?? 0, height: markMeta.height ?? 0 },
    margin
  );
  return encode(base.composite([{ input: mark, top, left }]), ext).toBuffer();
}
