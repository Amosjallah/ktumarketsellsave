import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { checkRateLimit, getClientIdentifier } from '@/lib/rate-limit';
import { outstandingBalance } from '@/lib/payments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Look up an order so a shopper can follow it.
 *
 * Order numbers embed a timestamp and are therefore guessable, so the email or
 * phone on the order is checked here on the server, and the response carries
 * only what the tracking page shows: never the street address, email or phone.
 */
export async function POST(req: Request) {
  const clientId = getClientIdentifier(req);
  const rl = checkRateLimit(`order-tracking:${clientId}`, { maxRequests: 12, windowSeconds: 60 });
  if (!rl.success) {
    return NextResponse.json(
      { success: false, message: 'Too many tries. Please wait a minute and try again.' },
      { status: 429 },
    );
  }

  let body: { orderNumber?: unknown; contact?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, message: 'Invalid request' }, { status: 400 });
  }

  const orderNumber = typeof body.orderNumber === 'string' ? body.orderNumber.trim() : '';
  const contact = typeof body.contact === 'string' ? body.contact.trim() : '';

  if (!orderNumber || !contact) {
    return NextResponse.json(
      { success: false, message: 'Enter your order number and the email or phone you ordered with.' },
      { status: 400 },
    );
  }

  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('id, order_number, email, phone, status, payment_status, total, amount_paid, shipping_method, shipping_address, created_at, metadata')
    .eq('order_number', orderNumber)
    .maybeSingle();

  // One message for "no such order" and "contact does not match" so this
  // endpoint cannot be used to find out which order numbers exist.
  const mismatch = NextResponse.json(
    {
      success: false,
      message: 'We could not find an order with those details. Check the order number and the email or phone you ordered with.',
    },
    { status: 404 },
  );

  if (error || !order) return mismatch;

  const digits = (value: string) => value.replace(/\D/g, '');
  const emailMatches = (order.email || '').toLowerCase() === contact.toLowerCase();
  const phoneMatches =
    digits(contact).length >= 9 &&
    digits(order.phone || '').endsWith(digits(contact).slice(-9));

  if (!emailMatches && !phoneMatches) return mismatch;

  const { data: items } = await supabaseAdmin
    .from('order_items')
    .select('id, product_name, variant_name, quantity, unit_price, total_price, metadata')
    .eq('order_id', order.id);

  const address = (order.shipping_address || {}) as Record<string, unknown>;
  const town = [address.city, address.region]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(', ');

  return NextResponse.json({
    success: true,
    order: {
      order_number: order.order_number,
      status: order.status,
      payment_status: order.payment_status,
      total: Number(order.total) || 0,
      balance_due: outstandingBalance(order),
      shipping_method: order.shipping_method || '',
      town,
      created_at: order.created_at,
      paid_at: order.metadata?.payment_verified_at ?? null,
      tracking_number: order.metadata?.tracking_number ?? null,
    },
    items: (items || []).map((item) => ({
      id: item.id,
      product_name: item.product_name,
      variant_name: item.variant_name,
      quantity: Number(item.quantity) || 0,
      unit_price: Number(item.unit_price) || 0,
      total_price: Number(item.total_price) || Number(item.unit_price) * Number(item.quantity) || 0,
      image: item.metadata?.image ?? null,
    })),
  });
}
