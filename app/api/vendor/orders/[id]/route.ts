import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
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

  const { data: existing } = await supabaseAdmin
    .from('vendor_orders')
    .select('id, fulfilled_at')
    .eq('id', id)
    .eq('vendor_id', auth.vendor.vendorId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }

  const updates: Record<string, any> = {
    status,
    updated_at: new Date().toISOString(),
  };
  if ((status === 'delivered' || status === 'cancelled') && !existing.fulfilled_at) {
    updates.fulfilled_at = new Date().toISOString();
  }

  const { error } = await supabaseAdmin.from('vendor_orders').update(updates).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  return NextResponse.json({ ok: true });
}
