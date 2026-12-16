import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { checkRateLimit, getClientIdentifier, RATE_LIMITS } from '@/lib/rate-limit';
import { zoeEnabled } from '@/lib/zoepay';
import { confirmZoeOrder, ORDER_PAYMENT_COLUMNS, type PayableOrder } from '@/lib/zoepay-confirm';
import { outstandingBalance } from '@/lib/payments';

/**
 * Asks Zoe Pay whether an order was paid and credits it if so. This is the
 * second line of defence when the webhook is late: the order-success page
 * calls it when the shopper returns, and staff call it from the order page.
 *
 * The `payment_success=true` flag on the return address is never proof of
 * payment; only Zoe Pay's own answer is.
 */
export async function POST(req: Request) {
  try {
    const rate = checkRateLimit(`zoepay-verify:${getClientIdentifier(req)}`, RATE_LIMITS.payment);
    if (!rate.success) {
      return NextResponse.json({ success: false, message: 'Too many verification requests. Please wait.' }, { status: 429 });
    }

    const { orderNumber } = await req.json().catch(() => ({}));
    if (typeof orderNumber !== 'string' || !/^[A-Z0-9-]{8,64}$/.test(orderNumber)) {
      return NextResponse.json({ success: false, message: 'Invalid order number format' }, { status: 400 });
    }

    const { data: order } = await supabaseAdmin
      .from('orders')
      .select(ORDER_PAYMENT_COLUMNS)
      .eq('order_number', orderNumber)
      .maybeSingle();
    if (!order) return NextResponse.json({ success: false, message: 'Order not found' }, { status: 404 });

    if (order.payment_status === 'paid') {
      return NextResponse.json({
        success: true,
        status: order.status,
        payment_status: 'paid',
        amount_paid: Number(order.amount_paid) || 0,
        balance_due: 0,
        message: 'Order already paid',
      });
    }

    if (!zoeEnabled()) {
      return NextResponse.json(
        { success: false, status: order.status, payment_status: order.payment_status, message: 'Payment verification unavailable' },
        { status: 503 }
      );
    }

    const result = await confirmZoeOrder(order as PayableOrder);
    if (result.outcome !== 'paid') {
      return NextResponse.json({
        success: false,
        status: order.status,
        payment_status: order.payment_status,
        message: result.message || 'Payment not yet confirmed by Zoe Pay',
      });
    }

    const settled = result.order;
    return NextResponse.json({
      success: true,
      status: settled.status ?? 'processing',
      payment_status: settled.payment_status ?? 'paid',
      amount_paid: Number(settled.amount_paid) || 0,
      balance_due: outstandingBalance(settled),
      message: result.newlyCredited ? 'Payment verified and order updated' : 'Payment already recorded',
    });
  } catch (err: any) {
    console.error('[ZoePay verify] Error:', err?.message);
    return NextResponse.json({ success: false, message: 'Internal error' }, { status: 500 });
  }
}
