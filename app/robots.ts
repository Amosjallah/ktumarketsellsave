import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        // Product photos are served from /api/storage, so they stay crawlable.
        allow: ['/', '/api/storage/'],
        disallow: [
          '/admin',
          '/admin/',
          '/api/',
          '/account',
          '/account/',
          '/checkout',
          '/cart',
          '/wishlist',
          '/order-success',
          '/order-tracking',
          '/order-failed',
          '/pay',
          '/affiliate/dashboard',
          '/pay/',
          '/auth/reset-password',
          '/auth/forgot-password',
          '/maintenance',
          '/offline',
          '/support/',
          '/pwa-settings',
        ],
      },
    ],
    sitemap: `${SITE.url}/sitemap.xml`,
    host: SITE.url,
  };
}
