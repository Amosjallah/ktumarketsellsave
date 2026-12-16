import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { supabaseAdmin } from '@/lib/supabase-admin';
import {
  buildMetadata,
  productJsonLd,
  breadcrumbJsonLd,
  jsonLdScript,
  plainText,
  SITE,
} from '@/lib/seo';
import { parseStorePricingValue, resolveProductPrice } from '@/lib/pricing';
import { sortStorefrontMedia, resolveProductImageUrl } from '@/lib/product-image';
import ProductDetailClient from './ProductDetailClient';
import { CHECKOUT_SETTINGS_KEY, parseCheckoutSettings } from '@/lib/checkout-settings';

// Prices and stock change through the day, so render on each request.
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Loaded =
  | { state: 'found'; product: any; salesActive: boolean; payHalfOffered: boolean }
  | { state: 'missing' }
  | { state: 'error' };

/**
 * Load everything the product page shows. `missing` (no such product) and
 * `error` (database unreachable) are kept apart so a brief outage never
 * tells search engines to drop the page.
 */
async function loadProduct(slug: string): Promise<Loaded> {
  try {
    let query = supabaseAdmin
      .from('products')
      .select('*, categories(name, slug), vendors(shop_name, slug), product_variants(*), product_images(url, position, alt_text)');
    query = UUID.test(slug) ? query.eq('id', slug) : query.eq('slug', slug);

    const [{ data, error }, { data: pricingRow }, { data: checkoutRow }] = await Promise.all([
      query.maybeSingle(),
      supabaseAdmin.from('site_settings').select('value').eq('key', 'store_pricing').maybeSingle(),
      supabaseAdmin.from('site_settings').select('value').eq('key', CHECKOUT_SETTINGS_KEY).maybeSingle(),
    ]);

    if (error) {
      console.error('[product page] query failed', error);
      return { state: 'error' };
    }
    if (!data) return { state: 'missing' };

    // What the shop paid for an item is never sent to the browser.
    const { cost_per_item: _cost, ...product } = data as any;
    return {
      state: 'found',
      product,
      salesActive: parseStorePricingValue(pricingRow?.value).sales_active,
      payHalfOffered: parseCheckoutSettings(checkoutRow?.value).half_payment_enabled,
    };
  } catch (err) {
    console.error('[product page] load failed', err);
    return { state: 'error' };
  }
}

/** Lowest price a shopper can pay for this product right now. */
function fromPrice(product: any, salesActive: boolean): number {
  const base = resolveProductPrice({
    salesActive,
    price: Number(product.price ?? 0),
    salePrice: product.sale_price,
    compareAtPrice: product.compare_at_price,
  }).effective;

  const variantPrices = (product.product_variants || [])
    .map((v: any) => {
      const sale = Number(v.sale_price);
      if (salesActive && sale > 0) return sale;
      return Number(v.price ?? product.price ?? 0);
    })
    .filter((n: number) => n > 0);

  return variantPrices.length ? Math.min(...variantPrices) : base;
}

function isInStock(product: any): boolean {
  if (product.status !== 'active') return false;
  if (product.track_quantity === false || product.continue_selling) return true;
  const variants = product.product_variants || [];
  if (variants.length) return variants.some((v: any) => Number(v.quantity ?? v.stock ?? 0) > 0);
  return Number(product.quantity ?? 0) > 0;
}

function imageUrls(product: any): string[] {
  return sortStorefrontMedia(product.product_images || [])
    .map((img: any) => resolveProductImageUrl(img.url))
    .filter((src: string) => src && !/\.(mp4|webm|mov)(\?|$)/i.test(src));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const loaded = await loadProduct(slug);

  if (loaded.state === 'missing') {
    return buildMetadata({
      title: 'Product Not Found',
      description: 'This product is no longer available.',
      path: `/product/${slug}`,
      noindex: true,
    });
  }

  if (loaded.state === 'error') {
    return buildMetadata({ title: 'Product', path: `/product/${slug}` });
  }

  const { product, salesActive } = loaded;
  const categoryName: string | undefined = product.categories?.name;
  const price = fromPrice(product, salesActive);
  const summary = plainText(product.short_description || product.description || '');
  const priceLine = `GH₵ ${price.toFixed(2)} at KTU MARKET, KTU Campus, Ghana. Pickup or delivery across Ghana.`;
  const room = 158 - priceLine.length;
  const lead = summary.length > room ? `${summary.slice(0, Math.max(room - 1, 0)).trimEnd()}…` : summary;

  return buildMetadata({
    title: product.seo_title || (categoryName ? `${product.name} | ${categoryName}` : product.name),
    description: product.seo_description || [lead, priceLine].filter(Boolean).join(' '),
    path: `/product/${product.slug}`,
    image: imageUrls(product)[0],
    type: 'product',
    keywords: [product.name, categoryName, `${product.name} Ghana`, `${product.name} Accra`].filter(Boolean) as string[],
    noindex: product.status !== 'active',
  });
}

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const loaded = await loadProduct(slug);

  if (loaded.state === 'missing') notFound();

  // Database unreachable: let the browser try again rather than failing the page.
  if (loaded.state === 'error') return <ProductDetailClient slug={slug} />;

  const { product, salesActive, payHalfOffered } = loaded;
  const category = product.categories as { name?: string; slug?: string } | null;
  const images = imageUrls(product);

  const productSchema = productJsonLd({
    name: product.name,
    description: plainText(product.short_description || product.description || '') || product.name,
    image: images.length ? images : `${SITE.url}/og-image.png`,
    slug: product.slug,
    sku: product.sku || product.id,
    price: fromPrice(product, salesActive),
    availability: isInStock(product) ? 'in_stock' : 'out_of_stock',
    brand: product.brand || undefined,
    category: category?.name,
    rating: Number(product.rating_avg) || undefined,
    reviewCount: Number(product.review_count) || undefined,
  });

  const breadcrumb = breadcrumbJsonLd([
    { name: 'Home', url: '/' },
    category?.name && category?.slug
      ? { name: category.name, url: `/category/${category.slug}` }
      : { name: 'Shop', url: '/shop' },
    { name: product.name, url: `/product/${product.slug}` },
  ]);

  return (
    <>
      <script {...jsonLdScript(productSchema)} />
      <script {...jsonLdScript(breadcrumb)} />
      <ProductDetailClient slug={slug} initialProduct={product} payHalfOffered={payHalfOffered} />
    </>
  );
}
