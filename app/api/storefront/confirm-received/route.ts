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
 * POST /api/storefront/confirm-received
 * A signed-in customer confirms they received their order. The order must
 * belong to them; every vendor split is then marked delivered.
 */
export async function POST(request: NextRequest) {
  const token = readToken(request);
  if (!token) {
    return NextResponse.json({ error: 'Please sign in to confirm your order.' }, { status: 401 });
  }

  const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !user) {
    return NextResponse.json({ error: 'Please sign in to confirm your order.' }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const orderNumber = typeof body.orderNumber === 'string' ? body.orderNumber.trim() : '';
  if (!orderNumber) {
    return NextResponse.json({ error: 'Order number is required.' }, { status: 400 });
  }

  const { data: order } = await supabaseAdmin
    .from('orders')
    .select('id')
    .eq('order_number', orderNumber)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!order) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }

  const { error: rpcError } = await supabaseAdmin.rpc('confirm_order_received', { order_ref: orderNumber });
  if (rpcError) {
    return NextResponse.json({ error: rpcError.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
