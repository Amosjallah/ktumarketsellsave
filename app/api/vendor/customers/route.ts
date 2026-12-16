import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/vendor/customers — buyers who have ordered from this seller's shop. */
export async function GET(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;

  const { data: vendorOrders, error } = await supabaseAdmin
    .from('vendor_orders')
    .select(`
      id, subtotal, item_count, status, created_at,
      orders (
        email, phone, shipping_address, created_at
      )
    `)
    .eq('vendor_id', auth.vendor.vendorId)
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const map = new Map<
    string,
    {
      key: string;
      name: string;
      email: string;
      phone: string;
      ordersCount: number;
      itemsCount: number;
      totalSpent: number;
      lastOrderAt: string;
    }
  >();

  for (const vo of vendorOrders || []) {
    const o: any = vo.orders || {};
    const addr = o.shipping_address || {};
    const email = (o.email || '').trim().toLowerCase();
    const phone = (o.phone || addr.phone || '').trim();
    const name =
      (addr.full_name || `${addr.firstName || ''} ${addr.lastName || ''}`.trim() || email || 'Campus Buyer').trim();
    const key = email || phone || vo.id;
    const orderDate = o.created_at || vo.created_at;
    const spent = vo.status === 'cancelled' ? 0 : Number(vo.subtotal || 0);

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        name,
        email: email || '—',
        phone: phone || '—',
        ordersCount: 1,
        itemsCount: Number(vo.item_count || 0),
        totalSpent: spent,
        lastOrderAt: orderDate,
      });
    } else {
      existing.ordersCount += 1;
      existing.itemsCount += Number(vo.item_count || 0);
      existing.totalSpent += spent;
      if (new Date(orderDate) > new Date(existing.lastOrderAt)) {
        existing.lastOrderAt = orderDate;
      }
    }
  }

  const customers = Array.from(map.values()).sort((a, b) => b.totalSpent - a.totalSpent);
  return NextResponse.json({ customers });
}
