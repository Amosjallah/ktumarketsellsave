import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/seo';

export const metadata: Metadata = buildMetadata({
  title: 'Exchanges & Returns',
  description:
    'KTU MARKET does not offer refunds. Unused items may be exchanged within 24 hours of purchase.',
  path: '/returns',
  keywords: ['item exchange Ghana', 'exchange policy', 'KTU MARKET returns'],
});

export default function ReturnsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
