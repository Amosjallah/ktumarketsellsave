import { BRAND_COLORS } from '@/lib/brand';

/**
 * Install details for the admin app. It lives outside /admin on purpose:
 * middleware.ts sends every signed-out request under /admin to the login
 * page, and a phone has to be able to read this file before anyone signs in.
 */
export const dynamic = 'force-static';

const manifest = {
  id: '/admin',
  name: 'KTU MARKET Admin',
  short_name: 'KTU Admin',
  description: 'Orders, vendors, stock, sales and staff tools for the KTU MARKET team.',
  // /admin opens the dashboard for someone signed in and the login page for everyone else.
  start_url: '/admin',
  scope: '/admin',
  display: 'standalone',
  background_color: BRAND_COLORS.deep,
  theme_color: BRAND_COLORS.deep,
  lang: 'en',
  categories: ['business', 'productivity'],
  icons: [
    { src: '/admin-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/admin-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/admin-icon-192-maskable.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    { src: '/admin-icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    { src: '/admin-apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
  ],
  shortcuts: [
    { name: 'Orders', short_name: 'Orders', url: '/admin/orders' },
    { name: 'Point of sale', short_name: 'POS', url: '/admin/pos' },
    { name: 'Products', short_name: 'Products', url: '/admin/products' },
  ],
};

export function GET() {
  return new Response(JSON.stringify(manifest), {
    headers: {
      'Content-Type': 'application/manifest+json',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
