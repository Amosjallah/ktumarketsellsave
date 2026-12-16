import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ProductCard from '@/components/ProductCard';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { BRAND } from '@/lib/brand';
import { parseStorePricingValue } from '@/lib/pricing';
import { CARD_SELECT, toStorefrontCard, type StorefrontCard } from '@/lib/storefront-cards';

export const dynamic = 'force-dynamic';

type Vendor = {
  id: string;
  shop_name: string;
  slug: string;
  description: string | null;
  logo_url: string | null;
  banner_url: string | null;
  phone: string | null;
  faculty: string | null;
};

type LoadedStore =
  | { state: 'found'; vendor: Vendor; products: StorefrontCard[] }
  | { state: 'missing' }
  | { state: 'error' };

async function loadStore(slug: string): Promise<LoadedStore> {
  try {
    const { data: vendor, error } = await supabaseAdmin
      .from('vendors')
      .select('id, shop_name, slug, description, logo_url, banner_url, phone, faculty')
      .eq('slug', slug)
      .eq('status', 'approved')
      .maybeSingle();

    if (error) {
      console.error('[store page] vendor query failed', error);
      return { state: 'error' };
    }
    if (!vendor) return { state: 'missing' };

    const [{ data: pricingRow }, { data: productsData, error: prodError }] = await Promise.all([
      supabaseAdmin.from('site_settings').select('value').eq('key', 'store_pricing').maybeSingle(),
      supabaseAdmin
        .from('products')
        .select(CARD_SELECT)
        .eq('vendor_id', vendor.id)
        .eq('status', 'active')
        .order('featured', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);

    if (prodError) {
      console.error('[store page] products query failed', prodError);
      return { state: 'error' };
    }

    const salesActive = parseStorePricingValue(pricingRow?.value).sales_active;
    const products = (productsData || []).map((p: any) => toStorefrontCard(p, salesActive));

    return { state: 'found', vendor: vendor as Vendor, products };
  } catch (err) {
    console.error('[store page] load failed', err);
    return { state: 'error' };
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const loaded = await loadStore(slug);
  if (loaded.state !== 'found') {
    return { title: `Store | ${BRAND.name}` };
  }
  return {
    title: `${loaded.vendor.shop_name} | ${BRAND.name}`,
    description:
      loaded.vendor.description ||
      `Browse all products from ${loaded.vendor.shop_name} on ${BRAND.name}.`,
  };
}

export default async function StorefrontPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const loaded = await loadStore(slug);

  if (loaded.state === 'missing') {
    notFound();
  }

  if (loaded.state === 'error') {
    return (
      <main className="min-h-screen bg-white flex items-center justify-center px-4 py-24">
        <div className="text-center space-y-4">
          <h1 className="font-serif text-3xl text-brand-ink">Could not load this store</h1>
          <p className="text-sm text-brand-mid">Please try again in a moment.</p>
          <Link
            href="/stores"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-brand-forest text-white text-xs font-black tracking-[0.2em] uppercase"
          >
            Browse all stores
          </Link>
        </div>
      </main>
    );
  }

  const { vendor, products } = loaded;

  return (
    <main className="min-h-screen bg-white">
      {/* Store Banner / Header */}
      <section className="relative bg-brand-deep text-white overflow-hidden">
        {vendor.banner_url && (
          <img
            src={vendor.banner_url}
            alt=""
            className="absolute inset-0 w-full h-full object-cover opacity-25"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-brand-deep via-brand-deep/90 to-brand-forest/80" />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          <div className="mb-6">
            <Link
              href="/stores"
              className="inline-flex items-center gap-2 text-xs font-bold tracking-[0.2em] uppercase text-brand-gold hover:text-white transition-colors"
            >
              <i className="ri-arrow-left-line" /> All Campus Stores
            </Link>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-start sm:items-center gap-5">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-brand-gold text-brand-deep flex items-center justify-center font-black text-2xl sm:text-3xl overflow-hidden flex-shrink-0 shadow-lg">
                {vendor.logo_url ? (
                  <img src={vendor.logo_url} alt={vendor.shop_name} className="w-full h-full object-cover" />
                ) : (
                  vendor.shop_name.charAt(0).toUpperCase()
                )}
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {vendor.faculty && (
                    <span className="px-3 py-1 rounded-full bg-white/10 text-brand-gold text-[10px] font-black tracking-[0.2em] uppercase">
                      {vendor.faculty}
                    </span>
                  )}
                  <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-200 text-[10px] font-bold uppercase tracking-wider">
                    Verified Store
                  </span>
                </div>
                <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl text-white leading-tight">
                  {vendor.shop_name}
                </h1>
                {vendor.description && (
                  <p className="text-sm sm:text-base text-white/80 max-w-2xl leading-relaxed">
                    {vendor.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 flex-shrink-0">
              <div className="rounded-2xl bg-white/10 border border-white/15 px-5 py-3 text-center">
                <p className="text-2xl font-black text-white">{products.length}</p>
                <p className="text-[10px] font-bold tracking-[0.2em] uppercase text-white/70">
                  Products
                </p>
              </div>
              {vendor.phone && (
                <a
                  href={`tel:${vendor.phone}`}
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl bg-brand-gold text-brand-deep text-xs font-black tracking-[0.18em] uppercase hover:bg-white transition-colors"
                >
                  <i className="ri-phone-line text-sm" />
                  {vendor.phone}
                </a>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Store Products Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div>
            <h2 className="font-serif text-2xl sm:text-3xl text-brand-ink">
              Products from {vendor.shop_name}
            </h2>
            <p className="text-sm text-brand-mid mt-1">
              Showing {products.length} item(s) available in this store.
            </p>
          </div>
          <Link
            href="/shop"
            className="text-xs font-black tracking-[0.2em] uppercase text-brand-forest hover:text-brand-gold transition-colors"
          >
            Browse full market <i className="ri-arrow-right-line ml-1" />
          </Link>
        </div>

        {products.length === 0 ? (
          <div className="text-center py-20 border border-dashed border-brand-forest/20 rounded-3xl space-y-3">
            <i className="ri-store-2-line text-4xl text-brand-mid" />
            <p className="text-base font-semibold text-brand-ink">
              No active products in {vendor.shop_name} yet
            </p>
            <p className="text-sm text-brand-mid">Check back soon or browse other campus stores.</p>
            <Link
              href="/stores"
              className="inline-flex items-center gap-2 mt-2 px-6 py-3 rounded-full bg-brand-forest text-white text-xs font-black tracking-[0.2em] uppercase"
            >
              View all stores
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 sm:gap-7">
            {products.map((card) => (
              <ProductCard key={card.id} {...card} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
