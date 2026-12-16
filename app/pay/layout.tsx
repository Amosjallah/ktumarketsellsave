import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/seo';

export const metadata: Metadata = buildMetadata({
  title: 'Pay Your Balance',
  description: 'Pay what is left on your KTU MARKET order with Mobile Money or card.',
  path: '/pay',
  noindex: true,
});

export default function PayLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
