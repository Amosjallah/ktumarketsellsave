import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ProductCard from '@/components/ProductCard';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { BRAND } from '@/lib/brand';
import { parseStorePricingValue } from '@/lib/pricing';
import { CARD_SELECT, toStorefrontCard, type StorefrontCard } from '@/lib/storefront-cards';

const DEFAULT_BANNERS: Record<string, string> = {
  'campus-bookshop-print': 'https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?w=1600&auto=format&fit=crop&q=80',
  'ktu-tech-hub': 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=1600&auto=format&fit=crop&q=80',
  'hostel-living-co': 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=1600&auto=format&fit=crop&q=80',
  'ktu-style-glow': 'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?w=1600&auto=format&fit=crop&q=80',
  'campus-bites-services': 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=1600&auto=format&fit=crop&q=80',
};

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
  const bannerImage = vendor.banner_url || DEFAULT_BANNERS[vendor.slug] || '/hero-slide-1.jpg';

  return (
    <main className="min-h-screen bg-white">
      {/* Store Banner / Header */}
      <section className="relative bg-brand-deep text-white overflow-hidden">
        <img
          src={bannerImage}
          alt={vendor.shop_name}
          className="absolute inset-0 w-full h-full object-cover object-center scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-brand-deep/90 via-brand-deep/70 to-brand-deep/45" />
        <div className="absolute inset-0 bg-gradient-to-t from-brand-deep/85 via-transparent to-brand-deep/35" />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16">
          <div className="mb-6">
            <Link
              href="/stores"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 backdrop-blur-md border border-white/15 text-[11px] font-bold tracking-[0.2em] uppercase text-white hover:bg-brand-gold hover:border-brand-gold transition-colors"
            >
              <i className="ri-arrow-left-line" /> All Campus Stores
            </Link>
          </div>

          <div className="rounded-3xl bg-brand-deep/55 backdrop-blur-md border border-white/15 p-6 sm:p-8 shadow-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="flex items-start sm:items-center gap-5">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-brand-gold text-white flex items-center justify-center font-black text-2xl sm:text-3xl overflow-hidden flex-shrink-0 ring-2 ring-white/25 shadow-lg">
                {vendor.logo_url ? (
                  <img src={vendor.logo_url} alt={vendor.shop_name} className="w-full h-full object-cover" />
                ) : (
                  vendor.shop_name.charAt(0).toUpperCase()
                )}
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {vendor.faculty && (
                    <span className="px-3 py-1 rounded-full bg-white/15 border border-white/15 text-brand-ivory text-[10px] font-black tracking-[0.2em] uppercase">
                      {vendor.faculty}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/25 border border-emerald-400/30 text-emerald-100 text-[10px] font-bold uppercase tracking-wider">
                    <i className="ri-verified-badge-fill text-xs" />
                    Verified Store
                  </span>
                </div>
                <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl text-white leading-tight drop-shadow">
                  {vendor.shop_name}
                </h1>
                {vendor.description && (
                  <p className="text-sm sm:text-base text-white/85 max-w-2xl leading-relaxed">
                    {vendor.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 flex-shrink-0">
              <div className="rounded-2xl bg-white/10 backdrop-blur-sm border border-white/20 px-5 py-3 text-center min-w-[100px]">
                <p className="text-2xl font-black text-white">{products.length}</p>
                <p className="text-[10px] font-bold tracking-[0.2em] uppercase text-white/75">
                  Products
                </p>
              </div>
              {vendor.phone && (
                <a
                  href={`tel:${vendor.phone}`}
                  className="inline-flex items-center gap-2 px-5 py-4 rounded-2xl bg-brand-gold text-white text-xs font-black tracking-[0.18em] uppercase hover:bg-white hover:text-brand-deep transition-colors shadow-lg"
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
