import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/seo';

export const metadata: Metadata = buildMetadata({
  title: 'About KTU MARKET',
  description:
    'KTU MARKET is the university campus marketplace where students and staff buy and sell textbooks, electronics, hostel essentials, fashion and everyday campus needs.',
  path: '/about',
  keywords: ['about KTU MARKET', 'KTU campus marketplace', 'student marketplace Ghana', 'buy and sell on campus'],
});

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
