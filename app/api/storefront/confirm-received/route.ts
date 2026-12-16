import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/pool';
import { verifyToken } from '@/lib/db/jwt';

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
  const claims = token ? await verifyToken(token) : null;
  if (!claims?.sub) {
    return NextResponse.json({ error: 'Please sign in to confirm your order.' }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const orderNumber = typeof body.orderNumber === 'string' ? body.orderNumber.trim() : '';
  if (!orderNumber) {
    return NextResponse.json({ error: 'Order number is required.' }, { status: 400 });
  }

  const { rows } = await query<{ id: string }>(
    `SELECT id FROM orders WHERE order_number = $1 AND user_id = $2 LIMIT 1`,
    [orderNumber, claims.sub]
  );
  if (!rows.length) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }

  await query('SELECT confirm_order_received($1)', [orderNumber]);
  return NextResponse.json({ ok: true });
}
