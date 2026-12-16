import 'server-only';

import { createHash } from 'crypto';
import { readFile, rm, stat } from 'fs/promises';
import path from 'path';
import { query } from '@/lib/db/pool';
import {
  DEFAULT_WATERMARK_SETTINGS,
  WATERMARK_SETTINGS_KEY,
  isValidLogoPath,
  parseWatermarkSettings,
  usesLogo,
  type WatermarkSettings,
} from './settings';

const SETTINGS_TTL_MS = 30_000;

export const PUBLIC_ROOT = path.join(process.cwd(), 'public');
export const WATERMARK_CACHE_DIR = path.join(process.cwd(), '.next', 'cache', 'watermarks');
const NEXT_IMAGE_CACHE_DIR = path.join(process.cwd(), '.next', 'cache', 'images');

export type ActiveWatermark = {
  settings: WatermarkSettings;
  logo: Buffer | null;
  /** Changes whenever the settings or the logo file change; part of every cache key. */
  version: string;
};

let active: { value: ActiveWatermark; loadedAt: number } | null = null;
let loading: Promise<ActiveWatermark> | null = null;

export function resolvePublicPath(sitePath: string): string | null {
  if (!isValidLogoPath(sitePath)) return null;
  const full = path.join(PUBLIC_ROOT, ...sitePath.split('/').filter(Boolean));
  return full.startsWith(PUBLIC_ROOT + path.sep) ? full : null;
}

const STORAGE_URL = /^\/api\/storage\/([A-Za-z0-9_-]+)\/(.+)$/;

export async function loadLogo(sitePath: string): Promise<{ data: Buffer; mtimeMs: number } | null> {
  const stored = sitePath.match(STORAGE_URL);
  if (stored && !stored[2].split('/').includes('..')) {
    try {
      const { rows } = await query<{ data: Buffer; created_at: string | null; size: number }>(
        `SELECT data, created_at, size FROM storage_objects WHERE bucket = $1 AND path = $2 LIMIT 1`,
        [stored[1], stored[2]]
      );
      const row = rows[0];
      if (!row?.data) return null;
      const data = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
      const mtimeMs = row.created_at ? new Date(row.created_at).getTime() : Number(row.size) || 0;
      return { data, mtimeMs };
    } catch (err) {
      console.error('[watermark] stored logo not readable', sitePath, err);
      return null;
    }
  }

  const full = resolvePublicPath(sitePath);
  if (!full) return null;
  try {
    const [data, info] = await Promise.all([readFile(full), stat(full)]);
    return { data, mtimeMs: info.mtimeMs };
  } catch (err) {
    console.error('[watermark] logo not readable', sitePath, err);
    return null;
  }
}

/** Product photo or logo, from public files or the storage table. */
export async function loadImageBytes(sitePath: string): Promise<Buffer | null> {
  const loaded = await loadLogo(sitePath);
  return loaded?.data ?? null;
}

export async function buildActiveWatermark(settings: WatermarkSettings): Promise<ActiveWatermark> {
  const logo = settings.enabled && usesLogo(settings) ? await loadLogo(settings.logoUrl) : null;
  const version = createHash('sha1')
    .update(JSON.stringify(settings))
    .update(String(logo?.mtimeMs ?? 0))
    .digest('hex')
    .slice(0, 16);
  return { settings, logo: logo?.data ?? null, version };
}

export async function readWatermarkSettings(): Promise<WatermarkSettings> {
  const { rows } = await query<{ value: unknown }>(`SELECT value FROM site_settings WHERE key = $1 LIMIT 1`, [
    WATERMARK_SETTINGS_KEY,
  ]);
  return parseWatermarkSettings(rows[0]?.value ?? DEFAULT_WATERMARK_SETTINGS);
}

/** Current watermark config for serving images. Never throws: a DB outage serves images unwatermarked rather than broken. */
export async function getActiveWatermark(): Promise<ActiveWatermark> {
  if (active && Date.now() - active.loadedAt < SETTINGS_TTL_MS) return active.value;
  if (!loading) {
    loading = readWatermarkSettings()
      .then(buildActiveWatermark)
      .then((value) => {
        active = { value, loadedAt: Date.now() };
        return value;
      })
      .catch(async (err) => {
        console.error('[watermark] could not load settings', err);
        return active?.value ?? buildActiveWatermark({ ...DEFAULT_WATERMARK_SETTINGS, enabled: false });
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

export async function saveWatermarkSettings(settings: WatermarkSettings): Promise<void> {
  await query(
    `INSERT INTO site_settings (key, value, category)
     VALUES ($1, $2::jsonb, 'branding')
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [WATERMARK_SETTINGS_KEY, JSON.stringify(settings)]
  );
  active = null;
  await purgeDerivedImages();
}

/** Drops rendered watermarks and Next's optimised-image cache so the new watermark shows on the next request. */
async function purgeDerivedImages(): Promise<void> {
  await Promise.all(
    [WATERMARK_CACHE_DIR, NEXT_IMAGE_CACHE_DIR].map((dir) =>
      rm(dir, { recursive: true, force: true }).catch((err) => console.error('[watermark] cache purge failed', dir, err))
    )
  );
}
