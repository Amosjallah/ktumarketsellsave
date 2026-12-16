import Link from 'next/link';
import type { Metadata } from 'next';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { BRAND } from '@/lib/brand';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: `Campus Stores | ${BRAND.name}`,
  description: `Explore verified student and campus stores on ${BRAND.name}.`,
};

export default async function StoresDirectoryPage() {
  const [{ data: vendors }, { data: products }] = await Promise.all([
    supabaseAdmin
      .from('vendors')
      .select('id, shop_name, slug, description, logo_url, faculty, phone')
      .eq('status', 'approved')
      .order('shop_name', { ascending: true }),
    supabaseAdmin
      .from('products')
      .select('vendor_id')
      .eq('status', 'active')
      .not('vendor_id', 'is', null),
  ]);

  const counts: Record<string, number> = {};
  for (const p of products || []) {
    if (p.vendor_id) counts[p.vendor_id] = (counts[p.vendor_id] || 0) + 1;
  }

  return (
    <main className="min-h-screen bg-white">
      <section className="relative bg-brand-deep text-white py-16 sm:py-24 overflow-hidden">
        <img
          src="/hero-slide-1.jpg"
          alt="KTU Campus Stores"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-brand-deep/90 via-brand-deep/75 to-brand-deep/50" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <div>
            <p className="text-[10px] font-black tracking-[0.4em] uppercase text-brand-gold mb-3">
              Campus Marketplace
            </p>
            <h1 className="font-serif text-4xl sm:text-5xl text-white">Campus Stores</h1>
            <p className="text-white/75 text-sm sm:text-base mt-3 max-w-xl">
              Shop directly from verified student &amp; campus vendors. Click any store to view all of its products.
            </p>
          </div>
          <Link
            href="/vendor/register"
            className="inline-flex items-center gap-2 px-6 py-3.5 rounded-full bg-brand-gold text-brand-deep text-xs font-black tracking-[0.2em] uppercase hover:bg-white transition-colors w-fit"
          >
            <i className="ri-store-2-line text-sm" />
            Open Your Store
          </Link>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        {!vendors || vendors.length === 0 ? (
          <p className="text-center py-16 text-brand-mid text-sm">No stores available yet.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {vendors.map((v: any) => {
              const count = counts[v.id] || 0;
              return (
                <Link
                  key={v.id}
                  href={`/store/${v.slug}`}
                  className="group rounded-3xl border border-brand-forest/15 bg-white p-6 hover:border-brand-gold hover:shadow-[0_18px_45px_-20px_rgba(11,45,113,0.28)] transition-all flex flex-col justify-between gap-5"
                >
                  <div className="space-y-4">
                    <div className="flex items-center gap-4">
                      <div className="w-14 h-14 rounded-2xl bg-brand-deep text-white flex items-center justify-center font-black text-xl overflow-hidden flex-shrink-0">
                        {v.logo_url ? (
                          <img src={v.logo_url} alt={v.shop_name} className="w-full h-full object-cover" />
                        ) : (
                          v.shop_name.charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <h2 className="font-serif text-xl text-brand-ink group-hover:text-brand-forest transition-colors truncate">
                          {v.shop_name}
                        </h2>
                        <p className="text-xs font-semibold text-brand-mid mt-0.5">
                          {v.faculty || 'KTU Campus'} · {count} product{count === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>
                    {v.description && (
                      <p className="text-xs sm:text-sm text-brand-mid line-clamp-2 leading-relaxed">
                        {v.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-brand-cream text-xs font-black tracking-[0.18em] uppercase text-brand-forest">
                    <span>Visit Store</span>
                    <i className="ri-arrow-right-line text-base transition-transform group-hover:translate-x-1" />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
