import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { checkRateLimit, getClientIdentifier, RATE_LIMITS } from '@/lib/rate-limit';
import { orderNumberFromZoeReference, verifyZoeSignature, zoeConfig } from '@/lib/zoepay';
import { confirmZoeAttempt, ORDER_PAYMENT_COLUMNS, type PayableOrder } from '@/lib/zoepay-confirm';

export const dynamic = 'force-dynamic';

/**
 * Zoe Pay calls this when a payment changes. The signature is checked, then
 * the payment is read again from Zoe Pay itself before anything is credited:
 * the request body is never trusted on its own.
 */
export async function POST(req: Request) {
  const rate = checkRateLimit(`zoepay-callback:${getClientIdentifier(req)}`, RATE_LIMITS.callback);
  if (!rate.success) return NextResponse.json({ ok: false, error: 'rate limited' }, { status: 429 });

  const cfg = zoeConfig();
  if (!cfg?.webhookSecret) return NextResponse.json({ ok: false, error: 'not configured' }, { status: 503 });

  const raw = await req.text();
  if (!verifyZoeSignature(raw, req.headers.get('x-zoe-signature'), cfg.webhookSecret)) {
    console.warn('[ZoePay webhook] Bad or missing signature');
    return NextResponse.json({ ok: false, error: 'bad signature' }, { status: 401 });
  }

  let body: { clientReference?: string; event?: string; data?: { clientReference?: string } };
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: 'bad body' }, { status: 400 });
  }
  const clientRef = body.clientReference || body.data?.clientReference;
  if (!clientRef || typeof clientRef !== 'string') return NextResponse.json({ ok: true, ignored: true });

  const orderNumber = orderNumberFromZoeReference(clientRef);
  const { data: order } = await supabaseAdmin
    .from('orders')
    .select(ORDER_PAYMENT_COLUMNS)
    .eq('order_number', orderNumber)
    .maybeSingle();
  if (!order) return NextResponse.json({ ok: true, result: 'not_found' });
  if (order.payment_status === 'paid') return NextResponse.json({ ok: true, result: 'already_paid' });

  let result;
  try {
    result = await confirmZoeAttempt(order as PayableOrder, clientRef);
  } catch (err: any) {
    console.error('[ZoePay webhook] Could not mark paid:', err?.message);
    // A 500 makes Zoe Pay deliver the event again later.
    return NextResponse.json({ ok: false, error: 'update failed' }, { status: 500 });
  }

  if (result.outcome === 'paid') {
    console.log('[ZoePay webhook]', body.event, orderNumber, '| paid');
    return NextResponse.json({ ok: true, result: 'paid' });
  }

  console.log('[ZoePay webhook]', body.event, orderNumber, '| Zoe status:', result.status);

  // Only the latest attempt can fail an order, and never one that has already
  // received money (a failed balance payment must not undo a paid deposit).
  const received = Number(order.amount_paid) > 0.005;
  const isLatest = order.metadata?.zoepay_client_ref === clientRef;
  if ((result.status === 'failed' || result.status === 'expired') && isLatest && !received) {
    await supabaseAdmin
      .from('orders')
      .update({
        payment_status: 'failed',
        metadata: { ...(order.metadata || {}), failure_reason: `Zoe Pay: ${result.status}` },
      })
      .eq('id', order.id)
      .eq('payment_status', 'pending');
  }
  return NextResponse.json({ ok: true, result: result.status });
}

export async function GET() {
  return NextResponse.json({ message: 'Zoe Pay webhook endpoint ready' });
}
