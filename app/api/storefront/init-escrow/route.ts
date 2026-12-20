import { NextRequest, NextResponse } from 'next/server';
import { initializeOrderEscrow } from '@/lib/escrow';
import { sendOrderConfirmation } from '@/lib/notifications';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/storefront/init-escrow
 * Creates per-store 6-digit delivery confirmation codes and holds each store's
 * payout in escrow on the newly placed order, then emails/SMSs the buyer.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const orderNumber = typeof body.orderNumber === 'string' ? body.orderNumber.trim() : '';

  if (!orderNumber) {
    return NextResponse.json({ error: 'Order number is required.' }, { status: 400 });
  }

  try {
    const { order, escrow, created } = await initializeOrderEscrow(orderNumber);

    if (created) {
      sendOrderConfirmation(order).catch((err) => {
        console.warn('[init-escrow] order confirmation notification warning:', err?.message || err);
      });
    }

    return NextResponse.json({
      ok: true,
      orderNumber,
      stores: Object.values(escrow),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Could not initialize order codes.' }, { status: 500 });
  }
}
