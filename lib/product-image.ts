import { publicAsset } from '@/lib/assets';

const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogg|avi)(\?|$)/i;

export function isVideoUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return VIDEO_EXT.test(url.split('?')[0]);
}

/** Matching still for a product video (`foo.mp4` → `foo.jpg`). */
export function videoPosterUrl(url: string): string {
  return url.replace(/\.(mp4|webm|mov|m4v|ogg|avi)(\?.*)?$/i, '.jpg$2');
}

type MediaItem = { url?: string; position?: number } | string;

function normalizeMedia(images?: MediaItem[] | null) {
  if (!images?.length) return [];
  return images.map((item, index) =>
    typeof item === 'string' ? { url: item, position: index } : item
  );
}

/** Videos first (then stills), so customers see motion before a photo. */
export function sortStorefrontMedia<T extends { url?: string; position?: number }>(images?: T[] | null): T[] {
  if (!images?.length) return [];
  return [...images].sort((a, b) => {
    const aVid = isVideoUrl(a.url) ? 0 : 1;
    const bVid = isVideoUrl(b.url) ? 0 : 1;
    if (aVid !== bVid) return aVid - bVid;
    return (a.position ?? 0) - (b.position ?? 0);
  });
}

/** First media customers should see — video when the product has one. */
export function firstStorefrontMedia(images?: MediaItem[] | null): string {
  const sorted = sortStorefrontMedia(normalizeMedia(images));
  const picked = sorted.find((item) => item.url)?.url || '';
  return resolveProductImageUrl(picked);
}

/** First still photo for cards/admin. Never returns a video URL. */
export function firstProductThumb(images?: MediaItem[] | null): string {
  const sorted = [...normalizeMedia(images)].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const still = sorted.find((item) => item.url && !isVideoUrl(item.url));
  const picked = still?.url || (sorted[0]?.url ? videoPosterUrl(sorted[0].url) : '');
  return resolveProductImageUrl(picked);
}

/**
 * A real still photo of the product, or '' when it only has videos.
 * Product cards show this until the video is close to the screen, so unlike
 * firstProductThumb it never guesses a `.jpg` name that may not exist.
 */
export function firstProductPhoto(images?: MediaItem[] | null): string {
  const sorted = [...normalizeMedia(images)].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const still = sorted.find((item) => item.url && !isVideoUrl(item.url));
  return resolveProductImageUrl(still?.url);
}

/**
 * Normalize product image URLs for the storefront.
 * - /api/storage/... is returned untouched
 * - /products/... get a public cache-bust query for static files in /public
 */
export function resolveProductImageUrl(url: string | undefined | null): string {
  if (!url) return '';

  if (url.startsWith('/api/storage/')) {
    return url;
  }

  if (url.startsWith('/products/')) {
    return publicAsset(url.split('?')[0]);
  }

  return url;
}

/**
 * Loads storage photos straight from /api/storage, full size. Still used by the
 * product page gallery and the checkout summary.
 *
 * History: added in Sept 2026 because the image optimiser answered 400 for
 * /api/storage addresses and every card showed "No Image". That no longer
 * happens (checked on the live site, Dec 2026), so product cards now use
 * productCardImageUnoptimized below and get small AVIF/WebP pictures.
 */
export function productImageUnoptimized(url: string | undefined | null): boolean {
  if (!url) return false;
  return url.startsWith('/api/storage/');
}

/**
 * For product cards and lists: storage photos go through the image optimiser,
 * which turns a 200 KB to 1 MB upload into roughly 50 KB at card size.
 * Only an address with a query string is loaded directly, because the
 * optimiser accepts local addresses with no query (see `localPatterns` in
 * next.config.ts) and would answer 400.
 * Saving a watermark change clears the optimiser's stored pictures
 * (lib/watermark/store.ts), so new visitors see the change at once.
 */
export function productCardImageUnoptimized(url: string | undefined | null): boolean {
  if (!url) return false;
  return url.startsWith('/api/storage/') && url.includes('?');
}
