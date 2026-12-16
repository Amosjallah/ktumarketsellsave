import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/vendor/abandoned-carts — abandoned checkouts containing this seller's items. */
export async function GET(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;
  const { vendorId } = auth.vendor;

  const { data, error } = await supabaseAdmin
    .from('abandoned_carts')
    .select('id, customer_name, email, phone, items, subtotal, stage, status, notes, last_activity_at, created_at')
    .contains('vendor_ids', [vendorId])
    .order('last_activity_at', { ascending: false })
    .limit(200);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const carts = (data || []).map((c: any) => {
    const allItems = Array.isArray(c.items) ? c.items : [];
    const myItems = allItems.filter((it: any) => it.vendor_id === vendorId);
    const mySubtotal = myItems.reduce(
      (sum: number, it: any) => sum + Number(it.price || 0) * Number(it.quantity || 1),
      0
    );
    return {
      id: c.id,
      customer_name: c.customer_name || 'Campus Visitor',
      email: c.email || '',
      phone: c.phone || '',
      items: myItems,
      subtotal: mySubtotal,
      stage: c.stage,
      status: c.status,
      notes: c.notes || '',
      last_activity_at: c.last_activity_at,
      created_at: c.created_at,
    };
  });

  return NextResponse.json({ carts });
}

/** PATCH /api/vendor/abandoned-carts — mark contacted/recovered or save outreach note. */
export async function PATCH(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;
  const { vendorId } = auth.vendor;

  const body = await request.json().catch(() => ({}));
  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) return NextResponse.json({ error: 'Cart id is required.' }, { status: 400 });

  const { data: existing } = await supabaseAdmin
    .from('abandoned_carts')
    .select('id')
    .eq('id', id)
    .contains('vendor_ids', [vendorId])
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Abandoned cart not found.' }, { status: 404 });
  }

  const updates: Record<string, any> = { updated_at: new Date().toISOString() };
  if (typeof body.status === 'string' && ['abandoned', 'contacted', 'recovered'].includes(body.status)) {
    updates.status = body.status;
  }
  if (typeof body.notes === 'string') {
    updates.notes = body.notes.trim() || null;
  }

  const { error } = await supabaseAdmin.from('abandoned_carts').update(updates).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  return NextResponse.json({ ok: true });
}
