import 'server-only';

import { createHash } from 'crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import { applyWatermark, isWatermarkableExt, WATERMARKABLE_FORMATS, type WatermarkableExt } from './render';
import { getActiveWatermark, WATERMARK_CACHE_DIR, type ActiveWatermark } from './store';

const TYPES: Record<string, string> = {
  ...WATERMARKABLE_FORMATS,
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
};

/** Short browser TTL so turning the watermark on/off reaches returning visitors quickly; ETag makes revalidation cheap. */
const WATERMARKABLE_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=86400';
const ORIGINAL_CACHE_CONTROL = 'public, max-age=86400';

const inFlight = new Map<string, Promise<Buffer | null>>();

function notFound() {
  return new NextResponse('Not found', { status: 404 });
}

/** Resolves URL segments under root, rejecting traversal. */
export function resolveSafePath(root: string, parts: string[]): string | null {
  if (
    parts.length === 0 ||
    parts.some((part) => !part || part === '.' || part === '..' || part.includes('/') || part.includes('\\'))
  ) {
    return null;
  }
  const filePath = path.join(root, ...parts);
  return filePath.startsWith(root + path.sep) ? filePath : null;
}

async function renderCached(
  cacheKey: string,
  filePath: string,
  ext: WatermarkableExt,
  { settings, logo }: ActiveWatermark
): Promise<Buffer | null> {
  const cachePath = path.join(WATERMARK_CACHE_DIR, `${cacheKey}.${ext}`);
  try {
    return await readFile(cachePath);
  } catch {
    // not rendered yet
  }

  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const job = (async () => {
    const output = await applyWatermark(await readFile(filePath), ext, settings, logo);
    if (output) {
      await mkdir(WATERMARK_CACHE_DIR, { recursive: true });
      const tmp = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmp, output);
      await rename(tmp, cachePath);
    }
    return output;
  })().finally(() => inFlight.delete(cacheKey));

  inFlight.set(cacheKey, job);
  return job;
}

/**
 * Serves a file from disk. When `watermark` is true and the watermark is enabled, image files are
 * returned with the store watermark applied; the file on disk is never modified.
 */
export async function serveLocalFile(
  request: Request,
  root: string,
  parts: string[],
  options: { watermark: boolean }
): Promise<NextResponse> {
  const filePath = resolveSafePath(root, parts);
  if (!filePath) return notFound();

  const ext = parts[parts.length - 1].split('.').pop()?.toLowerCase() || '';
  const contentType = TYPES[ext] || 'application/octet-stream';

  let info;
  try {
    info = await stat(filePath);
    if (!info.isFile()) return notFound();
  } catch {
    return notFound();
  }

  if (!options.watermark || !isWatermarkableExt(ext)) {
    return new NextResponse(new Uint8Array(await readFile(filePath)), {
      headers: { 'Content-Type': contentType, 'Cache-Control': ORIGINAL_CACHE_CONTROL },
    });
  }

  const active = await getActiveWatermark();
  const { settings, version } = active;
  const cacheKey = createHash('sha1')
    .update(`${filePath}|${info.mtimeMs}|${info.size}|${settings.enabled ? version : 'off'}`)
    .digest('hex');
  const etag = `"wm-${cacheKey.slice(0, 32)}"`;
  const headers = { 'Content-Type': contentType, 'Cache-Control': WATERMARKABLE_CACHE_CONTROL, ETag: etag };

  if (request.headers.get('if-none-match') === etag) {
    return new NextResponse(null, { status: 304, headers });
  }

  if (settings.enabled) {
    try {
      const output = await renderCached(cacheKey, filePath, ext, active);
      if (output) return new NextResponse(new Uint8Array(output), { headers });
    } catch (err) {
      console.error('[watermark] render failed, serving original', filePath, err);
      return new NextResponse(new Uint8Array(await readFile(filePath)), {
        headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store' },
      });
    }
  }

  return new NextResponse(new Uint8Array(await readFile(filePath)), { headers });
}

async function renderCachedBytes(
  cacheKey: string,
  bytes: Buffer,
  ext: WatermarkableExt,
  active: ActiveWatermark
): Promise<Buffer | null> {
  const cachePath = path.join(WATERMARK_CACHE_DIR, `${cacheKey}.${ext}`);
  try {
    return await readFile(cachePath);
  } catch {
    // not rendered yet
  }

  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const job = (async () => {
    const output = await applyWatermark(bytes, ext, active.settings, active.logo);
    if (output) {
      await mkdir(WATERMARK_CACHE_DIR, { recursive: true });
      const tmp = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmp, output);
      await rename(tmp, cachePath);
    }
    return output;
  })().finally(() => inFlight.delete(cacheKey));

  inFlight.set(cacheKey, job);
  return job;
}

/**
 * Watermarks an image stored in the database. Returns null when the original should be served as-is.
 */
export async function watermarkStoredImage(
  request: Request,
  bucket: string,
  objectPath: string,
  bytes: Buffer
): Promise<NextResponse | null> {
  const ext = objectPath.split('.').pop()?.toLowerCase() || '';
  if (!isWatermarkableExt(ext)) return null;

  const active = await getActiveWatermark();
  if (!active.settings.enabled || !(active.settings.buckets as string[]).includes(bucket)) return null;

  const contentType = WATERMARKABLE_FORMATS[ext];
  const cacheKey = createHash('sha1')
    .update(`storage|${bucket}|${objectPath}|${bytes.length}|${active.version}`)
    .digest('hex');
  const etag = `"wm-${cacheKey.slice(0, 32)}"`;
  const headers = { 'Content-Type': contentType, 'Cache-Control': WATERMARKABLE_CACHE_CONTROL, ETag: etag };

  if (request.headers.get('if-none-match') === etag) {
    return new NextResponse(null, { status: 304, headers });
  }

  try {
    const output = await renderCachedBytes(cacheKey, bytes, ext, active);
    if (output) return new NextResponse(new Uint8Array(output), { headers });
  } catch (err) {
    console.error('[watermark] stored image render failed', bucket, objectPath, err);
  }
  return null;
}
