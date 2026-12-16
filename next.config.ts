import type { NextConfig } from "next";
import { PUBLIC_ASSET_VERSION } from "./lib/assets";

const PUBLIC_MEDIA_CACHE = 'public, max-age=2592000, stale-while-revalidate=86400';

const nextConfig: NextConfig = {
  // The Dockerfile ships only this self-contained server, which keeps deploys fast.
  output: "standalone",
  experimental: {
    // Requests pass through middleware.ts, which keeps only the first 10 MB of a body by
    // default. That silently cut product videos off at 10 MB. Uploads are capped at 50 MB
    // in the upload routes, so allow a little more than that here.
    middlewareClientMaxBodySize: '60mb',
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    qualities: [50, 60, 70, 75, 80, 82, 85],
    minimumCacheTTL: 2592000,
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256],
    // Local assets carry a ?v= cache-busting query (see lib/assets.ts).
    // `search` must match exactly, so it is derived from the same constant.
    localPatterns: [
      { pathname: '/**', search: '' },
      { pathname: '/**', search: `?v=${PUBLIC_ASSET_VERSION}` },
      { pathname: '/products/**', search: '' },
      { pathname: '/products/**', search: `?v=${PUBLIC_ASSET_VERSION}` },
    ],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'via.placeholder.com',
      },
      {
        protocol: 'https',
        hostname: 'placehold.co',
        pathname: '/**',
      },
    ],
  },
  eslint: {
    // ESLint will run during builds - warnings allowed, errors will fail build
    // Currently only has exhaustive-deps warnings which are acceptable
    ignoreDuringBuilds: false,
  },
  typescript: {
    // TypeScript checks enabled - type errors will fail build
    ignoreBuildErrors: false,
  },
  async rewrites() {
    return {
      // Must run before public/ is checked, otherwise Next serves these files statically and skips the watermark.
      beforeFiles: [
        { source: '/products/:path*', destination: '/catalog-images/:path*' },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  webpack: (config) => {
    // Suppress "Serializing big strings" cache warning (cosmetic only)
    config.infrastructureLogging = {
      level: 'error',
      ...config.infrastructureLogging,
    };
    return config;
  },
  // Security + Caching headers
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-DNS-Prefetch-Control', value: 'on' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }
        ]
      },
      // Service worker - no cache, always fresh
      {
        source: '/service-worker.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' }
        ]
      },
      // Shop app install file (served by app/manifest.webmanifest/route.ts)
      {
        source: '/manifest.webmanifest',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=3600' },
          { key: 'Content-Type', value: 'application/manifest+json' }
        ]
      },
      // Cache storefront API routes aggressively (5 min CDN, revalidate in background)
      {
        source: '/api/storefront/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=900, stale-while-revalidate=1800' }
        ]
      },
      // Cache static assets (JS, CSS, fonts) for 1 year (they have content hashes).
      // Production only: dev chunks keep the same URL between edits, so caching
      // them makes the browser run stale code after every change.
      ...(process.env.NODE_ENV === 'production'
        ? [
            {
              source: '/_next/static/:path*',
              headers: [
                { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }
              ]
            },
          ]
        : []),
      // Cache optimized images for 30 days
      {
        source: '/_next/image',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=2592000, stale-while-revalidate=86400' }
        ]
      },
      // Pictures, videos and fonts in /public: 30 days. Without this they are
      // re-checked on every page view. A file that changes must get a NEW name
      // (or a new ?v=, see lib/assets.ts), because phones keep the old one.
      // Production only, so edits show at once while developing.
      // Left out on purpose: /products/* (watermarked, sets its own short cache),
      // /api/*, /_next/*, the service worker, the install files and every page.
      ...(process.env.NODE_ENV === 'production'
        ? [
            {
              // Files directly in /public, e.g. /logo-h132.webp or /hero-480.mp4
              source: '/:file([^/]+\\.(?:png|jpg|jpeg|webp|avif|svg|ico|mp4|webm|woff2))',
              headers: [{ key: 'Cache-Control', value: PUBLIC_MEDIA_CACHE }]
            },
            {
              source: '/categories/:file([^/]+\\.(?:png|jpg|jpeg|webp|avif))',
              headers: [{ key: 'Cache-Control', value: PUBLIC_MEDIA_CACHE }]
            },
            {
              // Self-hosted icon font and its stylesheet. The folder name carries
              // the version, so these never change under the same address.
              source: '/fonts/:path*',
              headers: [{ key: 'Cache-Control', value: PUBLIC_MEDIA_CACHE }]
            },
          ]
        : []),
    ];
  }
};

export default nextConfig;
