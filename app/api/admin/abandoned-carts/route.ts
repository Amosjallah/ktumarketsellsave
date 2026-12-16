import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireScreen, logActivity, clientIp } from '@/lib/admin-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/abandoned-carts — all incomplete checkouts across the marketplace. */
export async function GET(request: NextRequest) {
  const auth = await requireScreen(request, 'abandoned_carts');
  if (auth.error) return auth.error;

  const { data, error } = await supabaseAdmin
    .from('abandoned_carts')
    .select('id, session_key, customer_name, email, phone, items, subtotal, stage, status, notes, last_activity_at, created_at')
    .order('last_activity_at', { ascending: false })
    .limit(300);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ carts: data || [] });
}

/** PATCH /api/admin/abandoned-carts — update follow-up status or notes. */
export async function PATCH(request: NextRequest) {
  const auth = await requireScreen(request, 'abandoned_carts');
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => ({}));
  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) return NextResponse.json({ error: 'Cart id is required.' }, { status: 400 });

  const updates: Record<string, any> = { updated_at: new Date().toISOString() };
  if (typeof body.status === 'string' && ['abandoned', 'contacted', 'recovered'].includes(body.status)) {
    updates.status = body.status;
  }
  if (typeof body.notes === 'string') {
    updates.notes = body.notes.trim() || null;
  }

  const { error } = await supabaseAdmin.from('abandoned_carts').update(updates).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await logActivity({
    userId: auth.member.id,
    action: 'abandoned_cart.update',
    entityType: 'abandoned_cart',
    entityId: id,
    details: updates,
    ip: clientIp(request),
  });

  return NextResponse.json({ ok: true });
}

/** DELETE /api/admin/abandoned-carts — remove a cart entry. */
export async function DELETE(request: NextRequest) {
  const auth = await requireScreen(request, 'abandoned_carts');
  if (auth.error) return auth.error;

  const id = request.nextUrl.searchParams.get('id') || '';
  if (!id) return NextResponse.json({ error: 'Cart id is required.' }, { status: 400 });

  const { error } = await supabaseAdmin.from('abandoned_carts').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  return NextResponse.json({ ok: true });
}
