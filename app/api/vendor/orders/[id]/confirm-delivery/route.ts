import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireVendor } from '@/lib/vendor-session';
import { readOrderEscrow } from '@/lib/escrow';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/vendor/orders/[id]/confirm-delivery
 * Body: { code: string }
 * Verifies the buyer's 6-digit confirmation code for this store's split of the
 * order. Once verified, marks this store's split delivered and releases its
 * held payout without affecting other stores on the same order.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireVendor(request, { approvedOnly: true });
  if (auth.error) return auth.error;
  const { id } = await params;
  const { vendorId, shopName } = auth.vendor;

  const body = await request.json().catch(() => ({}));
  const submittedCode = typeof body.code === 'string' ? body.code.replace(/\D/g, '').trim() : '';

  if (submittedCode.length !== 6) {
    return NextResponse.json({ error: 'Enter the 6-digit confirmation code from the buyer.' }, { status: 400 });
  }

  const { data: vo, error: voError } = await supabaseAdmin
    .from('vendor_orders')
    .select('id, order_id, vendor_id, status, subtotal')
    .eq('id', id)
    .eq('vendor_id', vendorId)
    .maybeSingle();

  if (voError || !vo) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }

  const { data: order, error: orderError } = await supabaseAdmin
    .from('orders')
    .select('id, order_number, status, payment_status, total, amount_paid, metadata')
    .eq('id', vo.order_id)
    .single();

  if (orderError || !order) {
    return NextResponse.json({ error: 'Parent order not found.' }, { status: 404 });
  }

  const escrow = readOrderEscrow(order);
  const storeEntry = escrow[vendorId];

  if (!storeEntry || !storeEntry.confirmationCode) {
    return NextResponse.json(
      { error: 'No confirmation code is set for this order yet.' },
      { status: 400 }
    );
  }

  if (storeEntry.payoutStatus === 'released') {
    return NextResponse.json({
      ok: true,
      alreadyReleased: true,
      message: 'Delivery already confirmed and payout released.',
    });
  }

  if (storeEntry.confirmationCode !== submittedCode) {
    return NextResponse.json(
      { error: 'Invalid confirmation code. Check the 6-digit code with the buyer and try again.' },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  escrow[vendorId] = {
    ...storeEntry,
    deliveryConfirmedAt: now,
    payoutStatus: 'released',
    payoutReleasedAt: now,
  };

  const allEntries = Object.values(escrow);
  const allReleased = allEntries.length > 0 && allEntries.every((e) => e.payoutStatus === 'released');
  const releasedTotal = allEntries
    .filter((e) => e.payoutStatus === 'released')
    .reduce((sum, e) => sum + Number(e.amount || 0), 0);

  const nextOrderMeta = {
    ...(order.metadata || {}),
    store_escrow: escrow,
  };

  // Update parent order: mark paid/delivered once all stores are confirmed, or partially_paid as each store confirms.
  await supabaseAdmin
    .from('orders')
    .update({
      metadata: nextOrderMeta,
      amount_paid: Math.min(Number(order.total || 0), Math.round(releasedTotal * 100) / 100),
      payment_status: allReleased ? 'paid' : releasedTotal > 0 ? 'partially_paid' : order.payment_status,
      status: allReleased ? 'delivered' : order.status,
      customer_confirmed_at: allReleased ? now : undefined,
      updated_at: now,
    })
    .eq('id', order.id);

  // Mark this store's split delivered.
  await supabaseAdmin
    .from('vendor_orders')
    .update({
      status: 'delivered',
      fulfilled_at: now,
      updated_at: now,
    })
    .eq('id', vo.id);

  // Also persist payout_status/delivery_confirmed_at if columns exist in DB.
  try {
    await supabaseAdmin
      .from('vendor_orders')
      .update({
        delivery_confirmed_at: now,
        payout_status: 'released',
        payout_released_at: now,
      })
      .eq('id', vo.id);
  } catch {
    // Non-fatal if schema.sql hasn't been re-run yet
  }

  // Notify seller of released payout.
  try {
    await supabaseAdmin.from('notifications').insert({
      user_id: auth.vendor.userId,
      type: 'payout_released',
      title: `Payout released for #${order.order_number}`,
      message: `Delivery confirmed for ${shopName}. GH₵${Number(storeEntry.amount || vo.subtotal || 0).toFixed(2)} has been released.`,
      data: { order_id: order.id, order_number: order.order_number, amount: storeEntry.amount },
    });
  } catch {
    // Non-fatal
  }

  return NextResponse.json({
    ok: true,
    releasedAmount: Number(storeEntry.amount || vo.subtotal || 0),
    payoutStatus: 'released',
    deliveryConfirmedAt: now,
  });
}
