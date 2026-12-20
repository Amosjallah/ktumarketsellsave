import 'server-only';
import { randomInt } from 'crypto';
import { supabaseAdmin } from '@/lib/supabase-admin';

export type EscrowPayoutStatus = 'held' | 'released';

export interface StoreEscrowEntry {
  vendorId: string;
  shopName: string;
  amount: number;
  itemCount: number;
  confirmationCode: string;
  deliveryConfirmedAt: string | null;
  payoutStatus: EscrowPayoutStatus;
  payoutReleasedAt: string | null;
}

export type StoreEscrowMap = Record<string, StoreEscrowEntry>;

/** Generate a cryptographically random 6-digit numeric delivery code. */
export function generateConfirmationCode(used: Set<string>): string {
  for (let i = 0; i < 40; i++) {
    const code = String(randomInt(100000, 1000000));
    if (!used.has(code)) {
      used.add(code);
      return code;
    }
  }
  const fallback = String(randomInt(100000, 1000000));
  used.add(fallback);
  return fallback;
}

/** Normalize Ghana / international phone digits for WhatsApp tracking. */
export function normalizePhoneForWhatsApp(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length >= 10) return `233${digits.slice(1)}`;
  return digits;
}

/** Read the configured Sellers WhatsApp Channel link (if set in site_settings or env). */
export async function getSellerWhatsAppChannelUrl(): Promise<string> {
  const envUrl =
    process.env.NEXT_PUBLIC_SELLER_WHATSAPP_CHANNEL_URL?.trim() ||
    process.env.SELLER_WHATSAPP_CHANNEL_URL?.trim() ||
    '';

  try {
    const { data } = await supabaseAdmin
      .from('site_settings')
      .select('value')
      .eq('key', 'seller_whatsapp_channel')
      .maybeSingle();

    const dbUrl = typeof data?.value?.url === 'string' ? data.value.url.trim() : '';
    return dbUrl || envUrl;
  } catch {
    return envUrl;
  }
}

/**
 * Extract the per-store escrow map from an order's metadata.
 * Returns a fresh copy keyed by vendorId.
 */
export function readOrderEscrow(order: any): StoreEscrowMap {
  const raw = order?.metadata?.store_escrow;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return { ...(raw as StoreEscrowMap) };
}

/**
 * Initialize per-store confirmation codes and held escrow amounts for an order.
 * Safe to call multiple times (idempotent if store_escrow already exists).
 */
export async function initializeOrderEscrow(orderNumber: string) {
  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('*, order_items(*)')
    .eq('order_number', orderNumber)
    .maybeSingle();

  if (error || !order) {
    throw new Error(error?.message || 'Order not found.');
  }

  const existingEscrow = readOrderEscrow(order);
  if (Object.keys(existingEscrow).length > 0) {
    return { order, escrow: existingEscrow, created: false };
  }

  const items: any[] = Array.isArray(order.order_items) ? order.order_items : [];
  const productIds = items.map((i) => i.product_id).filter(Boolean);

  // Backfill vendor_id from products if any order_item omitted it.
  const productVendorMap = new Map<string, { vendorId: string | null; vendorName: string | null }>();
  if (productIds.length > 0) {
    const { data: prods } = await supabaseAdmin
      .from('products')
      .select('id, vendor_id, vendor')
      .in('id', productIds);
    for (const p of prods || []) {
      productVendorMap.set(p.id, { vendorId: p.vendor_id || null, vendorName: p.vendor || null });
    }
  }

  const vendorIds = new Set<string>();
  for (const item of items) {
    const vid = item.vendor_id || productVendorMap.get(item.product_id)?.vendorId;
    if (vid) vendorIds.add(vid);
  }

  const vendorDetails = new Map<string, { id: string; shop_name: string; user_id: string | null }>();
  if (vendorIds.size > 0) {
    const { data: vendors } = await supabaseAdmin
      .from('vendors')
      .select('id, shop_name, user_id')
      .in('id', Array.from(vendorIds));
    for (const v of vendors || []) {
      vendorDetails.set(v.id, v);
    }
  }

  const grouped = new Map<string, { vendorId: string; shopName: string; rawAmount: number; itemCount: number }>();
  for (const item of items) {
    const resolvedVid =
      item.vendor_id || productVendorMap.get(item.product_id)?.vendorId || 'platform';
    const vInfo = resolvedVid !== 'platform' ? vendorDetails.get(resolvedVid) : null;
    const shopName =
      vInfo?.shop_name ||
      (item.product_id ? productVendorMap.get(item.product_id)?.vendorName : null) ||
      'KTU MARKET';

    const cur = grouped.get(resolvedVid) || {
      vendorId: resolvedVid,
      shopName,
      rawAmount: 0,
      itemCount: 0,
    };
    cur.rawAmount += Number(item.total_price ?? Number(item.unit_price || 0) * Number(item.quantity || 1));
    cur.itemCount += Number(item.quantity || 1);
    grouped.set(resolvedVid, cur);
  }

  // Adjust store shares proportionally if a discount reduced order.total below subtotal
  const sumRaw = Array.from(grouped.values()).reduce((s, g) => s + g.rawAmount, 0);
  const orderTotal = Number(order.total || sumRaw || 0);
  const ratio = sumRaw > 0 ? orderTotal / sumRaw : 1;

  const usedCodes = new Set<string>();
  const escrowMap: StoreEscrowMap = {};
  const entries = Array.from(grouped.values());
  let allocated = 0;

  entries.forEach((entry, idx) => {
    const isLast = idx === entries.length - 1;
    const share = isLast
      ? Math.max(0, Math.round((orderTotal - allocated) * 100) / 100)
      : Math.round(entry.rawAmount * ratio * 100) / 100;
    allocated += share;

    const code = generateConfirmationCode(usedCodes);
    escrowMap[entry.vendorId] = {
      vendorId: entry.vendorId,
      shopName: entry.shopName,
      amount: share,
      itemCount: entry.itemCount,
      confirmationCode: code,
      deliveryConfirmedAt: null,
      payoutStatus: 'held',
      payoutReleasedAt: null,
    };
  });

  const nextMeta = {
    ...(order.metadata || {}),
    escrow_mode: 'single_gateway_escrow',
    store_escrow: escrowMap,
  };

  const { data: updatedOrder, error: updateErr } = await supabaseAdmin
    .from('orders')
    .update({ metadata: nextMeta, updated_at: new Date().toISOString() })
    .eq('id', order.id)
    .select('*, order_items(*)')
    .single();

  if (updateErr) {
    throw new Error(updateErr.message);
  }

  // Sync codes + held status onto vendor_orders if those columns are present, and ensure rows exist.
  for (const [vid, entry] of Object.entries(escrowMap)) {
    if (vid === 'platform') continue;

    let voId: string | null = null;
    const { data: existingVo } = await supabaseAdmin
      .from('vendor_orders')
      .select('id')
      .eq('order_id', order.id)
      .eq('vendor_id', vid)
      .maybeSingle();

    if (existingVo?.id) {
      voId = existingVo.id;
    } else {
      const { data: insertedVo } = await supabaseAdmin
        .from('vendor_orders')
        .insert({
          order_id: order.id,
          vendor_id: vid,
          subtotal: entry.amount,
          item_count: entry.itemCount,
          status: 'pending',
        })
        .select('id')
        .maybeSingle();
      voId = insertedVo?.id ?? null;
    }

    if (voId) {
      try {
        await supabaseAdmin
          .from('vendor_orders')
          .update({
            confirmation_code: entry.confirmationCode,
            payout_status: 'held',
          })
          .eq('id', voId);
      } catch {
        // Column may not exist yet before schema.sql re-run; metadata.store_escrow holds source of truth.
      }
    }

    // Notify the store owner (do NOT include the confirmationCode so the buyer holds the secret code!)
    const vInfo = vendorDetails.get(vid);
    if (vInfo?.user_id) {
      try {
        await supabaseAdmin
          .from('notifications')
          .insert({
            user_id: vInfo.user_id,
            type: 'vendor_order',
            title: `New order #${order.order_number}`,
            message: `You received a new order for GH₵${entry.amount.toFixed(2)}. Payment is held in the system and will be released once you confirm delivery with the buyer's 6-digit code.`,
            data: { order_id: order.id, order_number: order.order_number, amount: entry.amount },
          });
      } catch {
        // Non-fatal
      }
    }
  }

  return { order: updatedOrder, escrow: escrowMap, created: true };
}
