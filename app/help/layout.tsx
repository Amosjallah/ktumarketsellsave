import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/seo';

export const metadata: Metadata = buildMetadata({
  title: 'Help Centre',
  description:
    'Browse the KTU MARKET help centre for guides on orders, returns, item care, delivery, payments and account help.',
  path: '/help',
  keywords: ['KTU MARKET help', 'campus help centre', 'order help'],
});

export default function HelpLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
