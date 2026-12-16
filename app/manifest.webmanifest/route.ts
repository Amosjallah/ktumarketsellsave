import type { MetadataRoute } from 'next';
import { BRAND } from '@/lib/brand';

/**
 * Install details for the shop app, at the same address as before
 * (/manifest.webmanifest). It is a plain route instead of Next's app/manifest.ts
 * because that file forces its link onto every page, and the admin area needs
 * to point at its own install file (see app/admin/layout.tsx).
 */
export const dynamic = 'force-static';

function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: `${BRAND.name} — ${BRAND.tagline}`,
    short_name: BRAND.shortName,
    description: BRAND.description,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: BRAND.colors.cream,
    theme_color: BRAND.themeColor,
    lang: 'en',
    categories: ['shopping', 'education', 'lifestyle'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-192-maskable.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
    shortcuts: [
      { name: 'Shop All', short_name: 'Shop', url: '/shop' },
      { name: 'Categories', short_name: 'Categories', url: '/categories' },
      { name: 'My Account', short_name: 'Account', url: '/account' },
    ],
  };
}

export function GET() {
  return new Response(JSON.stringify(manifest()), {
    headers: {
      'Content-Type': 'application/manifest+json',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
