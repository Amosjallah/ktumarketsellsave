import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/pool';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATUSES = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'];

/** Advance a vendor's fulfilment status for one of their order splits. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireVendor(request, { approvedOnly: true });
  if (auth.error) return auth.error;
  const { id } = await params;

  const body = await request.json().catch(() => ({}));
  const status = typeof body.status === 'string' ? body.status : '';
  if (!STATUSES.includes(status)) {
    return NextResponse.json({ error: 'Invalid status.' }, { status: 400 });
  }

  const owned = await query('SELECT 1 FROM vendor_orders WHERE id = $1 AND vendor_id = $2', [
    id,
    auth.vendor.vendorId,
  ]);
  if (!owned.rows.length) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }

  await query(
    `UPDATE vendor_orders
        SET status = $1::vendor_order_status,
            fulfilled_at = CASE WHEN $1 IN ('delivered', 'cancelled') THEN COALESCE(fulfilled_at, now()) ELSE fulfilled_at END,
            updated_at = now()
      WHERE id = $2`,
    [status, id]
  );

  return NextResponse.json({ ok: true });
}
