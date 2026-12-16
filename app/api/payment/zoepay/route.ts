import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { checkRateLimit, getClientIdentifier, RATE_LIMITS } from '@/lib/rate-limit';
import { firstChargeAmount, hasReceivedPayment, resolveChargeAmount } from '@/lib/payments';
import { CHECKOUT_SETTINGS_KEY, parseCheckoutSettings } from '@/lib/checkout-settings';
import { BRAND } from '@/lib/brand';
import { createZoePayment, makeZoeClientReference, toZoePhone, zoeEnabled } from '@/lib/zoepay';

function isPublicUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && hostname !== 'localhost' && !/^(127\.|10\.|192\.168\.|\[?::1)/.test(hostname);
  } catch {
    return false;
  }
}

/** Tells the checkout whether online payment is switched on. */
export async function GET() {
  return NextResponse.json({ available: zoeEnabled() }, { headers: { 'Cache-Control': 'no-store' } });
}

/**
 * Opens a Zoe Pay page (Mobile Money or card) for an order.
 *
 * The amount always comes from the saved order. On the first attempt it is the
 * full total, or the 50% deposit when the order asked for it and the owner has
 * "pay half at checkout" switched on. Later attempts charge what is still owed.
 */
export async function POST(req: Request) {
  try {
    const rate = checkRateLimit(`zoepay-init:${getClientIdentifier(req)}`, RATE_LIMITS.payment);
    if (!rate.success) {
      return NextResponse.json(
        { success: false, message: 'Too many payment attempts. Please wait a moment.' },
        { status: 429 }
      );
    }

    if (!zoeEnabled()) {
      console.error('[ZoePay] ZOE_SECRET_KEY is not set');
      return NextResponse.json(
        { success: false, message: 'Online payment is not available right now. Please contact us to complete your order.' },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId);
    if (!isUuid && !/^[A-Z0-9-]{8,64}$/.test(orderId)) {
      return NextResponse.json({ success: false, message: 'Missing or invalid orderId' }, { status: 400 });
    }

    const { data: order, error } = await supabaseAdmin
      .from('orders')
      .select('id, order_number, total, amount_paid, email, phone, payment_status, payment_plan, status, metadata, shipping_address')
      .eq(isUuid ? 'id' : 'order_number', orderId)
      .single();
    if (error || !order) {
      return NextResponse.json({ success: false, message: 'Order not found' }, { status: 404 });
    }
    if (order.payment_status === 'paid') {
      return NextResponse.json({ success: false, message: 'Order is already paid' }, { status: 400 });
    }
    if (order.status === 'cancelled' || order.status === 'refunded') {
      return NextResponse.json(
        { success: false, message: 'This order was cancelled. Please place a new order.' },
        { status: 400 }
      );
    }

    // First payment: the browser-written payable_now is not trusted. A deposit
    // is charged only when the order asked for one and the owner allows it now.
    // Once money has been received the charge is simply what is still owed, so
    // part-paid orders keep working whatever the switch says.
    let amount: number;
    let planForcedToFull = false;
    if (hasReceivedPayment(order)) {
      amount = resolveChargeAmount(order);
    } else if (order.payment_plan === 'half') {
      const { data: settingRow, error: settingError } = await supabaseAdmin
        .from('site_settings')
        .select('value')
        .eq('key', CHECKOUT_SETTINGS_KEY)
        .maybeSingle();
      if (settingError) {
        // Guessing here would charge the shopper half or double by accident.
        console.error('[ZoePay] Could not read checkout options for', order.order_number, '-', settingError.message);
        return NextResponse.json({ success: false, message: 'Could not start the payment. Please try again.' }, { status: 500 });
      }
      const halfPaymentEnabled = parseCheckoutSettings(settingRow?.value).half_payment_enabled;
      amount = firstChargeAmount(order, halfPaymentEnabled);
      planForcedToFull = !halfPaymentEnabled;
    } else {
      amount = firstChargeAmount(order, false);
    }
    if (!amount || amount <= 0) {
      return NextResponse.json({ success: false, message: 'Invalid order amount' }, { status: 400 });
    }

    const orderRef: string = order.order_number;
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin).replace(/\/+$/, '');
    const clientRef = makeZoeClientReference(orderRef);
    const meta = order.metadata || {};
    const address = order.shipping_address || {};

    // Zoe Pay needs a Ghana or Nigeria number on the payment. A shopper abroad
    // still pays by card, so the shop's own number stands in for theirs.
    const phone =
      toZoePhone(order.phone) || toZoePhone(address.phone) || toZoePhone(BRAND.contact.phoneTel) || '';
    const email =
      typeof order.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.email)
        ? order.email
        : `${phone}@customers.ktumarket.com`;
    const name =
      [meta.first_name || address.firstName, meta.last_name || address.lastName].filter(Boolean).join(' ') ||
      address.full_name ||
      `${BRAND.name} customer`;

    // The webhook and verify routes check the amount Zoe Pay reports against
    // payable_now and find the attempt by these references, so both are saved
    // before the shopper is handed over.
    const previousRefs: string[] = Array.isArray(meta.zoepay_refs) ? meta.zoepay_refs : [];
    const { error: saveError } = await supabaseAdmin
      .from('orders')
      .update({
        payment_method: 'zoepay',
        // Paying half was switched off after this order was placed.
        ...(planForcedToFull ? { payment_plan: 'full' } : {}),
        metadata: {
          ...meta,
          payable_now: amount,
          zoepay_client_ref: clientRef,
          zoepay_refs: [clientRef, ...previousRefs].slice(0, 8),
        },
      })
      .eq('id', order.id);
    if (saveError) {
      console.error('[ZoePay] Could not save the payment attempt for', orderRef, '-', saveError.message);
      return NextResponse.json({ success: false, message: 'Could not start the payment. Please try again.' }, { status: 500 });
    }

    const res = await createZoePayment({
      clientReference: clientRef,
      amount,
      description: `${BRAND.name} order ${orderRef}`,
      customer: { name: String(name).slice(0, 120), email, phone },
      returnUrl: `${baseUrl}/order-success?order=${encodeURIComponent(orderRef)}&payment_success=true`,
      cancellationUrl: `${baseUrl}/pay/${order.id}`,
      // Zoe Pay refuses a callback address it cannot reach. On a developer's
      // machine the order-success page and the admin check settle the order.
      ...(isPublicUrl(baseUrl) ? { callbackUrl: `${baseUrl}/api/payment/zoepay/webhook` } : {}),
      metadata: { order_number: orderRef },
    });

    if (!res.ok) {
      console.error('[ZoePay] Could not open the payment page for', orderRef, '-', res.message);
      return NextResponse.json(
        { success: false, message: 'The payment page did not open. Please try again in a moment.' },
        { status: 502 }
      );
    }

    console.log('[ZoePay] Payment opened for', orderRef, '| amount', amount, '|', res.data.environment);
    return NextResponse.json({
      success: true,
      url: res.data.checkoutUrl,
      reference: res.data.reference,
      externalRef: clientRef,
    });
  } catch (err: any) {
    console.error('[ZoePay] Payment API error:', err?.message);
    return NextResponse.json({ success: false, message: 'Internal Server Error' }, { status: 500 });
  }
}
