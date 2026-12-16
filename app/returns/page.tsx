import Link from 'next/link';
import { BRAND, whatsappHref } from '@/lib/brand';

const STEPS = [
  {
    title: 'Tell us within 24 hours',
    body: 'Message us on WhatsApp or call the shop within 24 hours of buying. Have your order number ready.',
  },
  {
    title: 'Keep the item unused',
    body: 'The item must be unused and in its original pack, the way you received it.',
  },
  {
    title: 'Swap it',
    body: 'We tell you how to bring or send the item back and what you can exchange it for.',
  },
];

export default function ReturnsPage() {
  return (
    <div className="min-h-screen bg-white">
      <header className="bg-brand-deep px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-5xl">
          <h1 className="font-serif text-4xl italic text-brand-ivory sm:text-5xl">Exchanges and returns</h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-brand-cream">{BRAND.policies.returns}</p>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <h2 className="font-serif text-3xl italic text-brand-ink">How to exchange an item</h2>
        <ol className="mt-8 grid gap-8 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title}>
              <p className="font-serif text-3xl italic text-brand-forest" aria-hidden="true">
                {i + 1}
              </p>
              <h3 className="mt-2 text-lg font-semibold text-brand-ink">{step.title}</h3>
              <p className="mt-1.5 leading-relaxed text-brand-ink/80">{step.body}</p>
            </li>
          ))}
        </ol>

        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <a
            href={whatsappHref('Hi KTU MARKET! I would like to exchange an item. My order number is: ')}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-brand-forest px-7 text-sm font-semibold text-brand-ivory"
          >
            <i className="ri-whatsapp-line" aria-hidden="true" /> Start an exchange on WhatsApp
          </a>
          <a
            href={`tel:${BRAND.contact.phoneTel}`}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-brand-forest/40 px-7 text-sm font-semibold text-brand-forest"
          >
            <i className="ri-phone-line" aria-hidden="true" /> Call {BRAND.contact.phoneDisplay}
          </a>
        </div>

        <section className="mt-14 grid gap-10 border-t border-brand-gold/40 pt-12 md:grid-cols-2">
          <div>
            <h2 className="font-serif text-2xl italic text-brand-ink">We do not give refunds</h2>
            <p className="mt-3 leading-relaxed text-brand-ink/80">
              Once you have paid, we cannot return your money. Please check the length, colour and texture before
              you order. If you are not sure, ask us first and we will help you choose.
            </p>
          </div>
          <div>
            <h2 className="font-serif text-2xl italic text-brand-ink">Got the wrong item?</h2>
            <p className="mt-3 leading-relaxed text-brand-ink/80">
              Tell us within 24 hours. Send your order number and a photo of what you received, and keep the item
              unused in its pack.
            </p>
          </div>
        </section>

        <p className="mt-12 text-brand-ink/80">
          More answers are on the{' '}
          <Link href="/faqs" className="font-semibold text-brand-forest underline underline-offset-4">
            questions page
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
