import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PageHero from '@/components/PageHero';
import ProductCard from '@/components/ProductCard';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { BRAND } from '@/lib/brand';
import { buildMetadata, breadcrumbJsonLd, itemListJsonLd, jsonLdScript, plainText } from '@/lib/seo';
import { parseStorePricingValue } from '@/lib/pricing';
import { CHECKOUT_SETTINGS_KEY, parseCheckoutSettings } from '@/lib/checkout-settings';
import { CARD_SELECT, toStorefrontCard, type StorefrontCard } from '@/lib/storefront-cards';

// Stock and prices change through the day, so render on each request.
export const dynamic = 'force-dynamic';

type Category = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  image_url: string | null;
  parent_id: string | null;
  position: number | null;
};

type Loaded =
  | {
      state: 'found';
      category: Category;
      parent: Category | null;
      children: Category[];
      siblings: Category[];
      products: StorefrontCard[];
      payHalfOffered: boolean;
    }
  | { state: 'missing' }
  | { state: 'error' };

async function loadCategory(slug: string): Promise<Loaded> {
  try {
    const { data: all, error } = await supabaseAdmin
      .from('categories')
      .select('id, name, slug, description, image_url, parent_id, position')
      .eq('status', 'active')
      .order('position', { ascending: true });

    if (error) {
      console.error('[category page] categories query failed', error);
      return { state: 'error' };
    }

    const categories = (all || []) as Category[];
    const category = categories.find((c) => c.slug === slug);
    if (!category) return { state: 'missing' };

    const children = categories.filter((c) => c.parent_id === category.id);
    const parent = category.parent_id
      ? categories.find((c) => c.id === category.parent_id) || null
      : null;
    // Other places to go: sister categories for a sub-category, the main ones otherwise.
    const siblings = categories
      .filter((c) => c.id !== category.id && c.parent_id === (parent ? parent.id : null))
      .slice(0, 8);

    const [{ data: rows, error: productError }, { data: pricingRow }, { data: checkoutRow }] = await Promise.all([
      supabaseAdmin
        .from('products')
        .select(CARD_SELECT)
        .eq('status', 'active')
        .in('category_id', [category.id, ...children.map((c) => c.id)])
        .order('featured', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(60),
      supabaseAdmin.from('site_settings').select('value').eq('key', 'store_pricing').maybeSingle(),
      supabaseAdmin.from('site_settings').select('value').eq('key', CHECKOUT_SETTINGS_KEY).maybeSingle(),
    ]);

    if (productError) {
      console.error('[category page] products query failed', productError);
      return { state: 'error' };
    }

    const salesActive = parseStorePricingValue(pricingRow?.value).sales_active;
    return {
      state: 'found',
      category,
      parent,
      children,
      siblings,
      products: (rows || []).map((p: any) => toStorefrontCard(p, salesActive)),
      payHalfOffered: parseCheckoutSettings(checkoutRow?.value).half_payment_enabled,
    };
  } catch (err) {
    console.error('[category page] load failed', err);
    return { state: 'error' };
  }
}

const cardPrice = (p: StorefrontCard) =>
  p.hasVariants && p.minVariantPrice ? p.minVariantPrice : p.price;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const loaded = await loadCategory(slug);

  if (loaded.state === 'missing') {
    return buildMetadata({ title: 'Category Not Found', path: `/category/${slug}`, noindex: true });
  }
  if (loaded.state === 'error') {
    return buildMetadata({ title: 'Shop by Category', path: `/category/${slug}` });
  }

  const { category, products } = loaded;
  const about = plainText(category.description || '');
  const prices = products.map(cardPrice).filter((n) => n > 0);
  const from = prices.length ? ` From GH₵ ${Math.min(...prices).toFixed(2)}.` : '';

  return buildMetadata({
    title: `${category.name} in Accra, Ghana`,
    description: `${about ? `${about} ` : ''}Buy ${category.name.toLowerCase()} at KTU MARKET on KTU Campus, Ghana.${from} Pay with Mobile Money. Pickup or delivery across Ghana.`,
    path: `/category/${category.slug}`,
    image: category.image_url || undefined,
    keywords: [
      `${category.name} Ghana`,
      `${category.name} Accra`,
      `${category.name} price in Ghana`,
      `buy ${category.name} online Ghana`,
    ],
    // An empty shelf is not worth a search result.
    noindex: products.length === 0,
  });
}

const PAYMENT_FACT_TITLE = 'Pay with Mobile Money';

const BUYING_FACTS = [
  {
    icon: 'ri-store-2-line',
    title: 'Pick up on campus',
    body: `Collect your order free at ${BRAND.contact.store}.`,
  },
  {
    icon: 'ri-truck-line',
    title: 'Delivery across Ghana',
    body: 'To your door in Accra, or to a bus station near you outside Accra. We confirm the delivery cost with you after you order.',
  },
  {
    icon: 'ri-smartphone-line',
    title: PAYMENT_FACT_TITLE,
    body: 'MTN, Telecel or AirtelTigo, or a bank card.',
  },
];

export default async function CategoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const loaded = await loadCategory(slug);

  if (loaded.state === 'missing') notFound();

  if (loaded.state === 'error') {
    return (
      <div className="min-h-[60vh] bg-white flex items-center justify-center px-4 py-24">
        <div className="max-w-md text-center">
          <h1 className="font-serif italic text-4xl text-brand-ink">We could not load this page</h1>
          <p className="mt-4 text-brand-mid">Please try again in a moment, or browse the whole shop.</p>
          <Link
            href="/shop"
            className="mt-8 inline-flex items-center gap-2 rounded-full bg-brand-forest px-7 py-3.5 text-sm font-semibold text-brand-ivory"
          >
            Go to the shop <i className="ri-arrow-right-line" aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  const { category, parent, children, siblings, products, payHalfOffered } = loaded;
  // Paying half is only promised while the owner has it switched on (admin, Shop settings).
  const buyingFacts = BUYING_FACTS.map((fact) =>
    fact.title === PAYMENT_FACT_TITLE && payHalfOffered
      ? { ...fact, body: `${fact.body} You can pay half now and the rest later.` }
      : fact
  );
  const about = plainText(category.description || '');
  const path = `/category/${category.slug}`;

  const breadcrumb = breadcrumbJsonLd([
    { name: 'Home', url: '/' },
    { name: 'Categories', url: '/categories' },
    ...(parent ? [{ name: parent.name, url: `/category/${parent.slug}` }] : []),
    { name: category.name, url: path },
  ]);

  const itemList = itemListJsonLd(
    `${category.name} at KTU MARKET`,
    products.map((p) => ({ name: p.name, slug: p.slug, image: p.photo || undefined }))
  );

  return (
    <div className="min-h-screen bg-white">
      <script {...jsonLdScript(breadcrumb)} />
      {products.length > 0 && <script {...jsonLdScript(itemList)} />}

      <PageHero
        image={category.image_url || '/hero_shop.jpg'}
        imageAlt={`${category.name} at KTU MARKET`}
        eyebrow={parent ? parent.name : 'Shop'}
        breadcrumb={[
          { label: 'Home', href: '/' },
          { label: 'Categories', href: '/categories' },
          ...(parent ? [{ label: parent.name, href: `/category/${parent.slug}` }] : []),
          { label: category.name },
        ]}
        title={
          <h1 className="italic leading-[0.98] drop-shadow-xl">
            <span className="block" style={{ fontSize: 'clamp(2.25rem, 6vw, 4rem)' }}>
              {category.name}
            </span>
            <span
              className="mt-2 block font-medium not-italic text-brand-ivory"
              style={{ fontSize: 'clamp(1.125rem, 2.6vw, 1.75rem)' }}
            >
              in Accra, Ghana
            </span>
          </h1>
        }
        description={about || undefined}
      />

      <section className="py-12 lg:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <p className="max-w-3xl text-base leading-relaxed text-brand-ink">
            Shop {category.name.toLowerCase()} from KTU MARKET, the campus marketplace at {BRAND.contact.store}.
            Order online and collect it from the shop, or have it delivered anywhere in Ghana.
          </p>

          {children.length > 0 && (
            <nav aria-label={`Types of ${category.name}`} className="mt-8 flex flex-wrap gap-2.5">
              {children.map((child) => (
                <Link
                  key={child.id}
                  href={`/category/${child.slug}`}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-brand-forest/25 px-5 text-sm font-semibold text-brand-forest transition-colors hover:border-brand-forest hover:bg-brand-cream/50"
                >
                  {child.name}
                </Link>
              ))}
            </nav>
          )}

          <div className="mt-10 flex items-baseline justify-between gap-4 border-b border-brand-gold/40 pb-4">
            <h2 className="font-serif text-2xl italic text-brand-ink lg:text-3xl">
              {products.length > 0 ? `${category.name} in stock and to order` : category.name}
            </h2>
            {products.length > 0 && (
              <p className="flex-none text-sm text-brand-mid">
                {products.length} {products.length === 1 ? 'product' : 'products'}
              </p>
            )}
          </div>

          {products.length > 0 ? (
            <div className="mt-8 grid grid-cols-2 gap-4 md:gap-6 lg:grid-cols-4">
              {products.map(({ photo: _photo, ...card }) => (
                <ProductCard key={card.id} {...card} />
              ))}
            </div>
          ) : (
            <div className="mt-8 rounded-2xl bg-brand-cream/40 px-6 py-14 text-center">
              <p className="font-serif text-2xl italic text-brand-ink">Nothing on this shelf today</p>
              <p className="mx-auto mt-3 max-w-md text-brand-ink/80">
                New stock arrives often. Ask us on WhatsApp what is coming, or look through the rest of the shop.
              </p>
              <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link
                  href="/shop"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-brand-forest px-7 text-sm font-semibold text-brand-ivory"
                >
                  See all products <i className="ri-arrow-right-line" aria-hidden="true" />
                </Link>
                <a
                  href={BRAND.contact.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-brand-forest/40 px-7 text-sm font-semibold text-brand-forest"
                >
                  <i className="ri-whatsapp-line" aria-hidden="true" /> Ask on WhatsApp
                </a>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="bg-brand-cream/40 py-12 lg:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <h2 className="font-serif text-2xl italic text-brand-ink lg:text-3xl">
            How to buy {category.name.toLowerCase()} from KTU MARKET
          </h2>
          <dl className="mt-8 grid gap-8 md:grid-cols-3">
            {buyingFacts.map((fact) => (
              <div key={fact.title} className="flex gap-4">
                <i className={`${fact.icon} mt-0.5 flex-none text-2xl text-brand-forest`} aria-hidden="true" />
                <div>
                  <dt className="font-semibold text-brand-ink">{fact.title}</dt>
                  <dd className="mt-1.5 text-[0.9375rem] leading-relaxed text-brand-ink/80">{fact.body}</dd>
                </div>
              </div>
            ))}
          </dl>
          <p className="mt-8 text-[0.9375rem] text-brand-ink/80">
            Questions about length, texture or price? Call{' '}
            <a href={`tel:${BRAND.contact.phoneTel}`} className="font-semibold text-brand-forest underline underline-offset-4">
              {BRAND.contact.phoneDisplay}
            </a>{' '}
            or{' '}
            <a
              href={BRAND.contact.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-brand-forest underline underline-offset-4"
            >
              WhatsApp {BRAND.contact.whatsappDisplay}
            </a>
            .
          </p>
        </div>
      </section>

      {siblings.length > 0 && (
        <section className="py-12 lg:py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <h2 className="font-serif text-2xl italic text-brand-ink lg:text-3xl">More to shop</h2>
            <ul className="mt-6 flex flex-wrap gap-2.5">
              {siblings.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/category/${c.slug}`}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-brand-forest/25 px-5 text-sm font-semibold text-brand-forest transition-colors hover:border-brand-forest hover:bg-brand-cream/50"
                  >
                    {c.name}
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href="/shop"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-brand-forest px-5 text-sm font-semibold text-brand-ivory"
                >
                  All products <i className="ri-arrow-right-line" aria-hidden="true" />
                </Link>
              </li>
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}
