/** Turns shop records (orders, products, a POS sale) into what the labels show. */
import { supabase } from '@/lib/supabase';
import { outstandingBalance } from '@/lib/payments';
import { parseStorePricingValue, resolveProductPrice, resolveVariantPrice } from '@/lib/pricing';
import type { DeliveryLabel, ProductLabel } from './render';

const METHOD_NAMES: Record<string, string> = {
  pickup: 'Pickup',
  doorstep: 'Doorstep delivery',
  delivery: 'Delivery',
  'outside-accra': 'Outside Accra',
  international: 'International',
};

function methodName(method: string | null | undefined) {
  const key = String(method || '').trim().toLowerCase();
  if (!key) return '';
  if (METHOD_NAMES[key]) return METHOD_NAMES[key];
  const words = key.replace(/[_-]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

type OrderLike = {
  order_number: string;
  email?: string | null;
  phone?: string | null;
  total: number;
  amount_paid?: number | null;
  shipping_method?: string | null;
  shipping_address?: any;
  profiles?: { full_name?: string | null } | null;
  order_items?: { quantity?: number | null }[] | null;
};

export function deliveryLabelFromOrder(order: OrderLike): DeliveryLabel {
  const a = order.shipping_address || {};
  const first = String(a.firstName || '').trim();
  const last = String(a.lastName || '').trim();
  const name =
    [first, last].filter(Boolean).join(' ') ||
    String(a.full_name || '').trim() ||
    String(order.profiles?.full_name || '').trim() ||
    String(order.email || '').split('@')[0] ||
    'Customer';
  const town = [a.city, a.region || a.state].map((v) => String(v || '').trim()).filter(Boolean).join(', ');
  const country = String(a.country || '').trim();
  return {
    orderNumber: order.order_number,
    name,
    phone: String(a.phone || order.phone || '').trim(),
    addressLines: [
      String(a.address || a.address_line1 || '').trim(),
      String(a.address_line2 || '').trim(),
      town,
      // Ghana is the default, so only name the country when it is somewhere else.
      country && !/^gh(ana)?$/i.test(country) ? country : '',
    ].filter(Boolean),
    method: methodName(order.shipping_method),
    itemCount: (order.order_items || []).reduce((n, item) => n + (Number(item.quantity) || 0), 0),
    balanceDue: outstandingBalance({ total: order.total, amount_paid: order.amount_paid }),
  };
}

/**
 * Price labels for the given products at today's selling prices: one per
 * variant when a product has variants, otherwise one for the product.
 */
export async function loadProductLabels(productIds: string[]): Promise<ProductLabel[]> {
  if (!productIds.length) return [];
  const [{ data: pricingRow }, { data: products, error }] = await Promise.all([
    supabase.from('site_settings').select('value').eq('key', 'store_pricing').maybeSingle(),
    supabase
      .from('products')
      .select('id, name, sku, price, sale_price, compare_at_price, product_variants(id, name, sku, price, sale_price, option1, option2, option3)')
      .in('id', productIds),
  ]);
  if (error) throw error;
  const salesActive = parseStorePricingValue(pricingRow?.value).sales_active;

  const labels: ProductLabel[] = [];
  // Keep the order the products were picked in.
  const byId = new Map((products || []).map((p: any) => [p.id, p]));
  for (const id of productIds) {
    const p: any = byId.get(id);
    if (!p) continue;
    const variants: any[] = Array.isArray(p.product_variants) ? p.product_variants : [];
    if (!variants.length) {
      labels.push({
        name: p.name,
        price: resolveProductPrice({ salesActive, price: p.price, salePrice: p.sale_price, compareAtPrice: p.compare_at_price }).effective,
        sku: p.sku || undefined,
        showBarcode: true,
      });
      continue;
    }
    for (const v of variants) {
      const detail = [v.option1, v.option2, v.option3].map((o) => String(o || '').trim()).filter(Boolean).join(' / ') || String(v.name || '').trim();
      labels.push({
        name: p.name,
        detail: detail || undefined,
        price: resolveVariantPrice({
          salesActive,
          productPrice: p.price,
          productSalePrice: p.sale_price,
          variantPrice: v.price,
          variantSalePrice: v.sale_price,
          compareAtPrice: p.compare_at_price,
        }).effective,
        sku: v.sku || undefined,
        showBarcode: true,
      });
    }
  }
  return labels;
}
