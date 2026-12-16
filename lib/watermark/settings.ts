export const WATERMARK_SETTINGS_KEY = 'image_watermark';

export const WATERMARK_MODES = ['logo', 'text', 'logo_text'] as const;
export const WATERMARK_POSITIONS = [
  'top-left',
  'top-center',
  'top-right',
  'center-left',
  'center',
  'center-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
  'tiled',
] as const;
export const WATERMARK_BUCKETS = ['products', 'blog', 'media', 'reviews'] as const;

export type WatermarkMode = (typeof WATERMARK_MODES)[number];
export type WatermarkPosition = (typeof WATERMARK_POSITIONS)[number];
export type WatermarkBucket = (typeof WATERMARK_BUCKETS)[number];

export type WatermarkSettings = {
  enabled: boolean;
  mode: WatermarkMode;
  text: string;
  /** Site-relative path to a PNG/JPG/WebP on this server, e.g. /logo.png or /uploads/media/... */
  logoUrl: string;
  position: WatermarkPosition;
  /** 0.05 – 1 */
  opacity: number;
  /** Watermark width as a percentage of the image width. */
  size: number;
  /** Gap from the image edge as a percentage of the image's shorter side. */
  margin: number;
  textColor: string;
  /** Upload folders whose images get watermarked. */
  buckets: WatermarkBucket[];
  /** Also watermark the built-in catalogue photos under /products/. */
  includeCatalog: boolean;
  /** Images narrower than this (px) are served untouched. */
  minImageWidth: number;
};

export const DEFAULT_WATERMARK_SETTINGS: WatermarkSettings = {
  enabled: false,
  mode: 'logo',
  text: 'KTU MARKET',
  logoUrl: '/logo.png',
  position: 'bottom-right',
  opacity: 0.6,
  size: 22,
  margin: 3,
  textColor: '#ffffff',
  buckets: ['products'],
  includeCatalog: true,
  minImageWidth: 200,
};

export const WATERMARK_LIMITS = {
  textMaxLength: 60,
  opacity: { min: 0.05, max: 1 },
  size: { min: 5, max: 60 },
  margin: { min: 0, max: 15 },
  minImageWidth: { min: 0, max: 2000 },
} as const;

const LOGO_PATH = /^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:png|jpe?g|webp)$/i;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function isValidLogoPath(value: string): boolean {
  return LOGO_PATH.test(value) && !value.split('/').includes('..');
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Coerces untrusted JSON (DB row or request body) into valid settings, falling back to defaults per field. */
export function parseWatermarkSettings(value: unknown): WatermarkSettings {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const d = DEFAULT_WATERMARK_SETTINGS;
  const L = WATERMARK_LIMITS;

  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, L.textMaxLength) : d.text;
  const logoUrl = typeof raw.logoUrl === 'string' && isValidLogoPath(raw.logoUrl.trim()) ? raw.logoUrl.trim() : d.logoUrl;
  const textColor = typeof raw.textColor === 'string' && HEX_COLOR.test(raw.textColor) ? raw.textColor.toLowerCase() : d.textColor;
  const buckets = Array.isArray(raw.buckets)
    ? WATERMARK_BUCKETS.filter((b) => (raw.buckets as unknown[]).includes(b))
    : [...d.buckets];

  return {
    enabled: raw.enabled === true,
    mode: pick(raw.mode, WATERMARK_MODES, d.mode),
    text,
    logoUrl,
    position: pick(raw.position, WATERMARK_POSITIONS, d.position),
    opacity: Math.round(clamp(raw.opacity, L.opacity.min, L.opacity.max, d.opacity) * 100) / 100,
    size: Math.round(clamp(raw.size, L.size.min, L.size.max, d.size)),
    margin: Math.round(clamp(raw.margin, L.margin.min, L.margin.max, d.margin) * 10) / 10,
    textColor,
    buckets,
    includeCatalog: raw.includeCatalog === undefined ? d.includeCatalog : raw.includeCatalog === true,
    minImageWidth: Math.round(clamp(raw.minImageWidth, L.minImageWidth.min, L.minImageWidth.max, d.minImageWidth)),
  };
}

export function usesLogo(settings: WatermarkSettings): boolean {
  return settings.mode === 'logo' || settings.mode === 'logo_text';
}

export function usesText(settings: WatermarkSettings): boolean {
  return (settings.mode === 'text' || settings.mode === 'logo_text') && settings.text.length > 0;
}
