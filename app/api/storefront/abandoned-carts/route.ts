import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function readToken(request: NextRequest): string | null {
  const header = request.headers.get('authorization') || '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim() || null;
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/(?:^|;\s*)sb-access-token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * GET /api/storefront/abandoned-carts
 * Returns the signed-in buyer's own incomplete/abandoned checkouts.
 */
export async function GET(request: NextRequest) {
  const token = readToken(request);
  if (!token) {
    return NextResponse.json({ carts: [] });
  }

  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) {
    return NextResponse.json({ carts: [] });
  }

  const { data, error: queryError } = await supabaseAdmin
    .from('abandoned_carts')
    .select('id, session_key, customer_name, email, phone, items, subtotal, stage, status, last_activity_at, created_at')
    .or(`user_id.eq.${user.id}${user.email ? `,email.eq.${user.email.toLowerCase()}` : ''}`)
    .in('status', ['abandoned', 'contacted'])
    .order('last_activity_at', { ascending: false })
    .limit(20);

  if (queryError) {
    return NextResponse.json({ carts: [], warning: queryError.message });
  }

  return NextResponse.json({ carts: data || [] });
}

/**
 * POST /api/storefront/abandoned-carts
 * Upserts an incomplete checkout (or marks it recovered once an order is placed).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const sessionKey = typeof body.sessionKey === 'string' ? body.sessionKey.trim().slice(0, 100) : '';
  if (!sessionKey) {
    return NextResponse.json({ error: 'sessionKey is required.' }, { status: 400 });
  }

  const token = readToken(request);
  let userId: string | null = null;
  if (token) {
    const { data: { user } } = await supabaseAdmin.auth.getUser(token);
    if (user) userId = user.id;
  }

  // If recovering after order placement, update status directly.
  if (body.status === 'recovered') {
    const now = new Date().toISOString();
    const { error } = await supabaseAdmin
      .from('abandoned_carts')
      .update({
        status: 'recovered',
        recovered_order_id: typeof body.recoveredOrderId === 'string' ? body.recoveredOrderId : null,
        last_activity_at: now,
        updated_at: now,
      })
      .eq('session_key', sessionKey);

    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 200 });
    return NextResponse.json({ ok: true });
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    return NextResponse.json({ ok: true, skipped: true });
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() || null : null;
  const phone = typeof body.phone === 'string' ? body.phone.trim() || null : null;
  const customerName = typeof body.customerName === 'string' ? body.customerName.trim() || null : null;

  // Require at least a contact method or signed-in user so we can reach out later.
  if (!email && !phone && !userId) {
    return NextResponse.json({ ok: true, skipped: true });
  }

  // Look up vendor_id for every product in the cart so sellers see their own abandoned carts.
  const productIds = rawItems
    .map((it: any) => (typeof it.id === 'string' ? it.id : null))
    .filter(Boolean) as string[];

  const vendorByProduct = new Map<string, string>();
  if (productIds.length > 0) {
    const { data: prods } = await supabaseAdmin
      .from('products')
      .select('id, vendor_id')
      .in('id', productIds);
    for (const p of prods || []) {
      if (p.vendor_id) vendorByProduct.set(p.id, p.vendor_id);
    }
  }

  const vendorIdSet = new Set<string>();
  const items = rawItems.map((it: any) => {
    const pid = typeof it.id === 'string' ? it.id : '';
    const vid = vendorByProduct.get(pid) || (typeof it.vendor_id === 'string' ? it.vendor_id : null);
    if (vid) vendorIdSet.add(vid);
    return {
      id: pid,
      slug: typeof it.slug === 'string' ? it.slug : '',
      name: typeof it.name === 'string' ? it.name : 'Product',
      price: Number(it.price || 0),
      quantity: Math.max(1, Number(it.quantity || 1)),
      image: typeof it.image === 'string' ? it.image : '',
      variant: typeof it.variant === 'string' ? it.variant : null,
      vendor_id: vid,
    };
  });

  const subtotal = Number(
    body.subtotal ?? items.reduce((s: number, it: any) => s + it.price * it.quantity, 0)
  );
  const stage = typeof body.stage === 'string' ? body.stage : 'checkout';
  const now = new Date().toISOString();

  const { error } = await supabaseAdmin.from('abandoned_carts').upsert(
    {
      session_key: sessionKey,
      user_id: userId,
      customer_name: customerName,
      email,
      phone,
      items,
      vendor_ids: Array.from(vendorIdSet),
      subtotal,
      stage,
      status: 'abandoned',
      last_activity_at: now,
      updated_at: now,
    },
    { onConflict: 'session_key' }
  );

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 200 });
  }

  return NextResponse.json({ ok: true });
}
