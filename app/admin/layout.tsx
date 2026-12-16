import type { Metadata } from 'next';
import AdminShell from './AdminShell';

/**
 * The admin area installs as its own app ("KTU MARKET Admin"), separate from
 * the shop's. Its manifest opens on /admin, which sends anyone who is not
 * signed in straight to the admin login.
 *
 * Next replaces these keys whole, so `icons` and `appleWebApp` repeat every
 * entry the admin pages need instead of adding to the shop's.
 */
export const metadata: Metadata = {
  title: { absolute: 'KTU MARKET Admin' },
  manifest: '/admin-app.webmanifest',
  applicationName: 'KTU MARKET Admin',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'KTU MARKET Admin',
  },
  icons: {
    icon: [
      { url: '/admin-icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/admin-icon-512.png', sizes: '512x512', type: 'image/png' },
      { url: '/favicon.ico', sizes: '32x32' },
    ],
    shortcut: [{ url: '/favicon.ico' }],
    apple: [{ url: '/admin-apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
