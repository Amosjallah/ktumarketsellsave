import type { Metadata } from 'next';
import { buildMetadata, jsonLdScript } from '@/lib/seo';
import { faqPageJsonLd } from '@/lib/faqs';

export const metadata: Metadata = buildMetadata({
  title: 'Questions & Answers: Ordering, Delivery and Payment',
  description:
    'How to order from KTU MARKET: delivery across Ghana, Mobile Money payment, exchanges and where to find us.',
  path: '/faqs',
  keywords: ['campus marketplace FAQ', 'KTU MARKET questions', 'how to order online', 'exchanges FAQ'],
});

export default function FaqsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script {...jsonLdScript(faqPageJsonLd())} />
      {children}
    </>
  );
}
