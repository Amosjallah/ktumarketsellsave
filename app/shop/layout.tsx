import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/seo';

export const metadata: Metadata = buildMetadata({
  title: 'Shop Textbooks, Electronics & More',
  description:
    'Shop KTU MARKET for textbooks, laptops, electronics, hostel essentials, fashion and stationery. Buy and sell on campus in Ghana.',
  path: '/shop',
  keywords: ['shop textbooks Ghana', 'buy electronics on campus', 'hostel essentials', 'campus marketplace Ghana'],
});

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
