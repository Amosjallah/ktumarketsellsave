import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Orders that include at least one item from the signed-in vendor. */
export async function GET(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;
  const { vendorId } = auth.vendor;

  const { data: vendorOrders, error } = await supabaseAdmin
    .from('vendor_orders')
    .select(`
      id, status, subtotal, item_count, fulfilled_at, created_at, order_id,
      orders (
        id, order_number, email, phone, status, payment_method, payment_status, payment_plan, amount_paid, balance_due, total, shipping_address, customer_confirmed_at, created_at, metadata
      )
    `)
    .eq('vendor_id', vendorId)
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const orderIds = (vendorOrders || []).map((vo: any) => vo.order_id).filter(Boolean);
  const itemsByOrder: Record<string, any[]> = {};

  if (orderIds.length > 0) {
    const { data: orderItems } = await supabaseAdmin
      .from('order_items')
      .select('order_id, product_name, variant_name, quantity, unit_price, total_price')
      .eq('vendor_id', vendorId)
      .in('order_id', orderIds);

    for (const item of orderItems || []) {
      if (!itemsByOrder[item.order_id]) itemsByOrder[item.order_id] = [];
      itemsByOrder[item.order_id].push({
        name: item.product_name,
        variant: item.variant_name,
        quantity: item.quantity,
        unit_price: Number(item.unit_price),
        total_price: Number(item.total_price),
      });
    }
  }

  const orders = (vendorOrders || []).map((vo: any) => {
    const o = vo.orders || {};
    const escrowEntry = o.metadata?.store_escrow?.[vendorId] || null;
    return {
      id: vo.id,
      status: vo.status,
      subtotal: Number(vo.subtotal || 0),
      item_count: Number(vo.item_count || 0),
      fulfilled_at: vo.fulfilled_at,
      created_at: vo.created_at,
      order_id: vo.order_id,
      order_number: o.order_number || '',
      email: o.email || '',
      phone: o.phone || '',
      order_status: o.status || 'pending',
      payment_method: o.payment_method || 'pay_on_delivery',
      payment_status: o.payment_status || 'pending',
      payment_plan: o.payment_plan || 'full',
      amount_paid: Number(o.amount_paid || 0),
      balance_due: Number(o.balance_due || 0),
      order_total: Number(o.total || 0),
      shipping_address: o.shipping_address || null,
      customer_confirmed_at: o.customer_confirmed_at || null,
      order_created_at: o.created_at || vo.created_at,
      escrow_status: escrowEntry?.payoutStatus || 'held',
      escrow_amount: Number(escrowEntry?.amount ?? vo.subtotal ?? 0),
      delivery_confirmed_at: escrowEntry?.deliveryConfirmedAt || null,
      has_confirmation_code: Boolean(escrowEntry?.confirmationCode),
      items: itemsByOrder[vo.order_id] || [],
    };
  });

  return NextResponse.json({ orders });
}
