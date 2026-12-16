import { getProductCardPricing } from '@/lib/pricing';
import { firstStorefrontMedia, firstProductThumb, firstProductPhoto } from '@/lib/product-image';
import { getColorHex, type ColorVariant } from '@/lib/color-swatches';

/** Columns a product card needs. Leaves out what the shop paid for the item. */
export const CARD_SELECT =
  'id, slug, name, vendor, price, sale_price, compare_at_price, quantity, moq, rating_avg, featured, created_at, category_id, ' +
  'vendors(shop_name, slug), product_images(url, position), product_variants(price, sale_price, quantity, option2)';

export type StorefrontCard = {
  id: string;
  slug: string;
  name: string;
  price: number;
  originalPrice?: number;
  image: string;
  /** A still photo, for search engines and link previews. */
  photo: string;
  /** A real still photo for the card to show before its video loads; '' when the product has none. */
  poster: string;
  rating: number;
  reviewCount: number;
  badge?: string;
  inStock: boolean;
  maxStock: number;
  moq: number;
  hasVariants: boolean;
  minVariantPrice?: number;
  colorVariants: ColorVariant[];
  shopName?: string;
  shopSlug?: string;
};

/** Turn a product row (with images and variants) into ProductCard props. */
export function toStorefrontCard(p: any, salesActive: boolean): StorefrontCard {
  const variants: any[] = p.product_variants || [];
  const hasVariants = variants.length > 0;
  const pricing = getProductCardPricing(p, salesActive);
  const stock = hasVariants
    ? variants.reduce((sum, v) => sum + Number(v.quantity || 0), 0)
    : Number(p.quantity || 0);

  const colorVariants: ColorVariant[] = [];
  const seen = new Set<string>();
  for (const v of variants) {
    const name = typeof v.option2 === 'string' ? v.option2.trim() : '';
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    const hex = getColorHex(name);
    if (hex) {
      seen.add(key);
      colorVariants.push({ name, hex });
    }
  }

  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    price: Number(pricing.price),
    originalPrice: pricing.originalPrice,
    image: firstStorefrontMedia(p.product_images) || '',
    photo: firstProductThumb(p.product_images) || '',
    poster: firstProductPhoto(p.product_images),
    rating: Number(p.rating_avg) || 0,
    reviewCount: 0,
    badge: pricing.saleBadge ? 'Sale' : undefined,
    inStock: stock > 0,
    maxStock: stock || 50,
    moq: Number(p.moq) || 1,
    hasVariants,
    minVariantPrice: pricing.minVariantPrice,
    colorVariants,
    shopName: p.vendors?.shop_name || p.vendor || undefined,
    shopSlug: p.vendors?.slug || undefined,
  };
}
