import Link from 'next/link';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/seo';
import { BRAND, whatsappHref } from '@/lib/brand';

export const metadata: Metadata = buildMetadata({
  title: 'Delivery & Pickup in Accra and Across Ghana',
  description:
    'How to get your KTU MARKET order: free pickup on campus, doorstep delivery in Accra, bus station delivery across Ghana, and delivery to other countries.',
  path: '/shipping',
  keywords: ['delivery Ghana', 'campus pickup', 'send items outside Accra'],
});

const WAYS = [
  {
    icon: 'ri-store-2-line',
    title: 'Store pickup',
    cost: 'Free',
    body: `Collect your order from our shop at ${BRAND.contact.store}. Bring your order number with you.`,
  },
  {
    icon: 'ri-home-4-line',
    title: 'Doorstep delivery in Accra',
    cost: 'We confirm the cost',
    body: 'A rider brings your order to your door. After you order, we call you with the delivery cost for your area.',
  },
  {
    icon: 'ri-bus-2-line',
    title: 'Outside Accra',
    cost: 'We confirm the cost',
    body: 'We send your order to a bus station near you, such as VIP, OA or STC, and you collect it there.',
  },
  {
    icon: 'ri-flight-takeoff-line',
    title: 'Other countries',
    cost: 'We confirm the cost',
    body: 'Not in Ghana? At checkout, choose "Send to another country". We contact you to confirm the delivery cost before we send it.',
  },
];

export default function ShippingPage() {
  return (
    <div className="min-h-screen bg-white">
      <header className="bg-brand-deep px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-5xl">
          <h1 className="font-serif text-4xl italic text-brand-ivory sm:text-5xl">Delivery and pickup</h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-brand-cream">
            Collect your order from our campus pickup point, or have it delivered in Accra, across Ghana or abroad.
          </p>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <h2 className="font-serif text-3xl italic text-brand-ink">Ways to get your order</h2>
        <ul className="mt-8 divide-y divide-brand-gold/40 border-y border-brand-gold/40">
          {WAYS.map((way) => (
            <li key={way.title} className="flex gap-4 py-6">
              <i className={`${way.icon} mt-0.5 flex-none text-2xl text-brand-forest`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="text-lg font-semibold text-brand-ink">{way.title}</h3>
                  <p className="text-sm font-semibold text-brand-forest">{way.cost}</p>
                </div>
                <p className="mt-1.5 max-w-2xl leading-relaxed text-brand-ink/80">{way.body}</p>
              </div>
            </li>
          ))}
        </ul>

        <section className="mt-14 grid gap-10 md:grid-cols-2">
          <div>
            <h2 className="font-serif text-2xl italic text-brand-ink">What delivery costs</h2>
            <p className="mt-3 leading-relaxed text-brand-ink/80">
              You do not pay for delivery at checkout. The cost depends on where you are, so we call or message
              you after you order to confirm it before your order leaves the shop. Pickup from the shop is free.
            </p>
          </div>
          <div>
            <h2 className="font-serif text-2xl italic text-brand-ink">Follow your order</h2>
            <p className="mt-3 leading-relaxed text-brand-ink/80">
              After you pay, we send your order number by SMS and email. Use it on the{' '}
              <Link href="/order-tracking" className="font-semibold text-brand-forest underline underline-offset-4">
                Track Order
              </Link>{' '}
              page to see where your order has reached.
            </p>
          </div>
        </section>

        <section className="mt-14 rounded-2xl bg-brand-cream/50 p-6 sm:p-8">
          <h2 className="font-serif text-2xl italic text-brand-ink">Ask about delivery to your area</h2>
          <p className="mt-2 text-brand-ink/80">Tell us where you are and we will tell you the cost.</p>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <a
              href={whatsappHref('Hi KTU MARKET! How much is delivery to my area? I am in: ')}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-brand-forest px-7 text-sm font-semibold text-brand-ivory"
            >
              <i className="ri-whatsapp-line" aria-hidden="true" /> WhatsApp {BRAND.contact.whatsappDisplay}
            </a>
            <a
              href={`tel:${BRAND.contact.phoneTel}`}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-brand-forest/40 px-7 text-sm font-semibold text-brand-forest"
            >
              <i className="ri-phone-line" aria-hidden="true" /> Call {BRAND.contact.phoneDisplay}
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
