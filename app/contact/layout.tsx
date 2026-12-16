import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/seo';

export const metadata: Metadata = buildMetadata({
  title: 'Contact Us',
  description:
    'Visit KTU MARKET at KTU Campus, Ghana, call or WhatsApp 059 892 8819, or email support@ktumarket.com. Pickup and delivery available.',
  path: '/contact',
  keywords: ['contact KTU MARKET', 'KTU MARKET WhatsApp', 'campus marketplace'],
});

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
