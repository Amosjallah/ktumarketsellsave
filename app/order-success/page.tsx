'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { BRAND } from '@/lib/brand';
import { outstandingBalance } from '@/lib/payments';

function OrderSuccessContent() {
  const searchParams = useSearchParams();
  const orderNumber = searchParams.get('order');
  const paymentSuccess = searchParams.get('payment_success');
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [user, setUser] = useState<any>(null);

  const paymentSuccessFlag = paymentSuccess === 'true';

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user || null));
  }, []);

  const fetchOrder = async () => {
    if (!orderNumber) return null;
    const { data: orderData, error } = await supabase
      .from('orders')
      .select(`*, order_items (*)`)
      .eq('order_number', orderNumber)
      .single();
    if (error) throw error;
    return orderData;
  };

  // Auto-reconcile: the shopper is back from Zoe Pay before its webhook has landed
  useEffect(() => {
    let cancelled = false;

    async function run() {
      if (!orderNumber) {
        setLoading(false);
        return;
      }

      try {
        let orderData = await fetchOrder();
        if (cancelled) return;
        if (orderData && !cancelled) setOrder(orderData);

        const needsReconcile =
          paymentSuccessFlag &&
          orderData &&
          orderData.payment_method === 'zoepay' &&
          orderData.payment_status !== 'paid' &&
          orderData.payment_status !== 'refunded';

        if (needsReconcile) {
          setVerifying(true);
          await new Promise((resolve) => setTimeout(resolve, 3000));
          if (cancelled) return;

          try {
            const refreshed = await fetchOrder();
            if (refreshed?.payment_status === 'paid') {
              orderData = refreshed;
            } else {
              try {
                const res = await fetch('/api/payment/zoepay/verify', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ orderNumber }),
                });
                const result = await res.json().catch(() => ({}));
                if (result?.success && result?.payment_status === 'paid') {
                  const updated = await fetchOrder();
                  if (updated) orderData = updated;
                } else {
                  orderData = await fetchOrder();
                }
              } catch (verifyErr) {
                console.warn('Verify failed (non-blocking):', verifyErr);
              }
            }
          } catch (refetchErr) {
            console.warn('Refetch during verify failed:', refetchErr);
          } finally {
            if (!cancelled) setVerifying(false);
          }
        }

        if (!cancelled) setOrder(orderData);
      } catch (err) {
        console.error('Error fetching order:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    run();
    return () => {
      cancelled = true;
    };
    // fetchOrder is stable enough — depends only on orderNumber which is in deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderNumber, paymentSuccessFlag]);

  useEffect(() => {
    if (!order || !orderNumber) return;
    const status = (order.payment_status || 'pending').toLowerCase();
    if (status !== 'pending') return;

    let cancelled = false;
    const interval = setInterval(async () => {
      try {
        // A Mobile Money approval can take a minute. Asking Zoe Pay again here
        // settles the order even if its webhook never reaches the shop.
        if (order.payment_method === 'zoepay') {
          await fetch('/api/payment/zoepay/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderNumber }),
          }).catch(() => null);
          if (cancelled) return;
        }
        const { data } = await supabase
          .from('orders')
          .select('*, order_items(*)')
          .eq('order_number', orderNumber)
          .single();
        if (cancelled || !data) return;
        if ((data.payment_status || '').toLowerCase() !== 'pending') {
          setOrder(data);
        }
      } catch {
        /* retry */
      }
    }, 15000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [order, orderNumber]);

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 via-white to-blue-50/50">
        <div className="text-center">
          <i className="ri-loader-4-line text-4xl text-blue-600 animate-spin mb-4 block" />
          <p className="text-gray-500 text-sm">Loading order details…</p>
        </div>
      </main>
    );
  }

  if (!order) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 via-white to-blue-50/50 px-4">
        <div className="text-center max-w-md">
          <div className="w-16 h-16 rounded-full bg-red-50 border border-red-100 flex items-center justify-center mx-auto mb-5">
            <i className="ri-error-warning-line text-3xl text-red-500" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Order Not Found</h1>
          <p className="text-gray-600 mb-6">We couldn&apos;t locate the order details.</p>
          <Link
            href="/shop"
            className="inline-flex items-center gap-2 bg-slate-900 hover:bg-blue-600 text-white px-6 py-3 rounded-lg font-semibold transition-colors"
          >
            Return to Shop <i className="ri-arrow-right-line" />
          </Link>
        </div>
      </main>
    );
  }

  const orderDate = new Date(order.created_at).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const isPayOnDelivery = order.payment_method === 'pay_on_delivery';
  const isPayAfterDelivery = order.payment_method === 'pay_after_delivery';
  const isDeliveryPayment = isPayOnDelivery || isPayAfterDelivery;
  const isPaid = order.payment_status === 'paid';
  // A deposit confirms the order too: the shop starts packing and the rest is
  // paid on delivery or online.
  const isPartial = order.payment_status === 'partially_paid';
  const isConfirmed = isPaid || isPartial || isDeliveryPayment;
  const paidSoFar = Number(order.amount_paid || 0);
  const balanceLeft = outstandingBalance(order);
  const storeEscrowEntries = Object.values(
    ((order.metadata?.store_escrow || {}) as Record<string, any>)
  );

  // What happens next depends on how the shopper chose to get the order.
  const method: string = order.shipping_method || '';
  const deliveryLabel =
    method === 'pickup'
      ? order.shipping_address?.pickupPoint === 'hostel'
        ? 'Hostel pickup'
        : 'On Campus — Ceremony Ground'
      : method === 'doorstep'
        ? 'Hostel delivery'
        : method === 'international'
          ? 'Another country'
          : 'Delivery';
  const sendBody =
    method === 'doorstep'
      ? 'A rider brings it directly to your hostel.'
      : method === 'international'
        ? 'We send it to your address abroad.'
        : 'We send it to you.';
  const nextSteps: Array<{ icon: string; title: string; body: string; state: 'done' | 'current' | 'upcoming' }> = [
    {
      icon: 'ri-mail-line',
      title: 'Order confirmation',
      body: `Sent by SMS and to ${order.email}`,
      state: isConfirmed ? 'done' : 'current',
    },
    ...(method === 'pickup'
      ? [
          {
            icon: 'ri-box-3-line',
            title: 'We pack your order',
            body: 'Your order is packed at the shop.',
            state: isConfirmed ? ('current' as const) : ('upcoming' as const),
          },
          {
            icon: 'ri-store-2-line',
            title:
              order.shipping_address?.pickupPoint === 'hostel'
                ? 'Collect at your hostel'
                : 'Collect at Ceremony Ground',
            body: order.shipping_address?.address
              ? `${order.shipping_address.address}. Bring your order number.`
              : `${BRAND.contact.store}. Bring your order number.`,
            state: 'upcoming' as const,
          },
        ]
      : [
          {
            icon: 'ri-phone-line',
            title: 'We confirm delivery with you',
            body: 'We call or message you with the delivery cost.',
            state: isConfirmed ? ('current' as const) : ('upcoming' as const),
          },
          {
            icon: 'ri-truck-line',
            title: 'We send your order',
            body: sendBody,
            state: 'upcoming' as const,
          },
        ]),
  ];

  const verifyingCopy =
    "We're confirming your payment with Zoe Pay. This page will update by itself, so there is no need to refresh.";

  const status = verifying
    ? {
        label: 'Verifying payment',
        title: 'Almost there…',
        copy: verifyingCopy,
        icon: 'ri-loader-4-line',
        spin: true,
        ring: 'bg-blue-50 border-blue-100',
        iconColor: 'text-blue-600',
      }
    : isPaid
      ? {
          label: 'Order confirmed',
          title: 'Order Confirmed!',
          copy: "Thank you for your purchase. We've received your payment and your order is now being prepared.",
          icon: 'ri-checkbox-circle-fill',
          spin: false,
          ring: 'bg-emerald-50 border-emerald-100',
          iconColor: 'text-emerald-600',
        }
      : isPartial
        ? {
            label: 'Deposit received',
            title: 'Order Confirmed!',
            copy: `We've received your payment of GH₵ ${paidSoFar.toFixed(2)} and your order is now being prepared. GH₵ ${balanceLeft.toFixed(2)} is left to pay, on delivery or online any time.`,
            icon: 'ri-checkbox-circle-fill',
            spin: false,
            ring: 'bg-emerald-50 border-emerald-100',
            iconColor: 'text-emerald-600',
          }
      : isDeliveryPayment
        ? {
            label: isPayAfterDelivery ? 'Payment after delivery' : 'Payment on delivery',
            title: 'Order Placed!',
            copy: isPayAfterDelivery
              ? 'Your order is confirmed. Inspect your items on delivery, pay after delivery, and share each store’s 6-digit code to release their payout.'
              : 'Your order is confirmed. Pay on delivery and share each store’s 6-digit code with the seller when your items arrive.',
            icon: 'ri-checkbox-circle-fill',
            spin: false,
            ring: 'bg-emerald-50 border-emerald-100',
            iconColor: 'text-emerald-600',
          }
        : {
            label: 'Order received',
            title: 'Order Placed',
            copy: "Thanks! We've received your order. Once payment is confirmed we'll start packing right away.",
            icon: 'ri-time-line',
            spin: false,
            ring: 'bg-amber-50 border-amber-100',
            iconColor: 'text-amber-600',
          };

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-blue-50/50">
      <section className="py-12 sm:py-16">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <div
            className={`bg-white rounded-2xl shadow-lg shadow-slate-200/60 ring-1 ring-slate-100/80 p-8 md:p-12 text-center mb-8 transition-shadow ${
              isConfirmed && !verifying ? 'ring-emerald-100/80' : ''
            }`}
          >
            <div
              className={`w-20 h-20 sm:w-24 sm:h-24 rounded-full border-2 ${status.ring} flex items-center justify-center mx-auto mb-6`}
            >
              <i
                className={`${status.icon} ${status.iconColor} text-5xl ${status.spin ? 'animate-spin' : ''}`}
              />
            </div>

            <p className="text-[10px] font-black tracking-[0.4em] uppercase text-slate-400 mb-2">
              {status.label}
            </p>
            <p className="text-xs font-mono text-slate-500 mb-1 truncate max-w-md mx-auto">
              {order.order_number}
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-3">{status.title}</h1>
            <p className="text-base sm:text-lg text-gray-600 max-w-xl mx-auto mb-8 leading-relaxed">
              {status.copy}
            </p>

            <div className="bg-slate-50/90 rounded-xl border border-slate-100 p-5 sm:p-6 mb-8">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-0 sm:divide-x sm:divide-slate-200 text-center">
                <Stat label="Order" value={`#${order.order_number.split('-').slice(-1)[0]}`} />
                <Stat label="Placed" value={orderDate} />
                <Stat label="Delivery" value={deliveryLabel} accent />
                <Stat
                  label="Total"
                  value={`GH₵ ${Number(order.total || 0).toFixed(2)}`}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 justify-center mb-8">
              <Link
                href="/account?tab=orders"
                className="bg-slate-900 hover:bg-blue-600 text-white px-7 py-3.5 rounded-lg font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-sm"
              >
                <i className="ri-file-list-3-line" /> View Order
              </Link>
              <Link
                href="/shop"
                className="border-2 border-slate-200 hover:border-blue-300 hover:bg-white text-slate-700 px-7 py-3.5 rounded-lg font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <i className="ri-shopping-bag-line" /> Continue Shopping
              </Link>
            </div>

          </div>

          {storeEscrowEntries.length > 0 && (
            <div className="bg-white rounded-2xl shadow-sm ring-1 ring-slate-100 p-6 mb-8">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="text-lg font-bold text-gray-900">Your Store Delivery Confirmation Codes</h2>
                <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-3 py-1 rounded-full">
                  Keep until delivery
                </span>
              </div>
              <p className="text-sm text-gray-600 mb-4">
                Give each store&apos;s 6-digit code to the delivery person <strong>only after</strong> you receive their items. Entering the code releases that store&apos;s payment.
              </p>
              <div className="grid sm:grid-cols-2 gap-3">
                {storeEscrowEntries.map((entry: any) => (
                  <div
                    key={entry.vendorId}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-900 truncate">{entry.shopName}</p>
                      <p className="text-xs text-gray-500">
                        {entry.itemCount} item(s) · GH₵ {Number(entry.amount || 0).toFixed(2)}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <span className="inline-block font-mono text-base font-black tracking-[0.2em] bg-brand-deep text-white px-3 py-1.5 rounded-lg">
                        {entry.confirmationCode}
                      </span>
                      <p className="text-[10px] font-bold uppercase tracking-wider mt-1 text-slate-500">
                        {entry.payoutStatus === 'released' ? 'Confirmed' : 'Held in system'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid md:grid-cols-2 gap-6 mb-8">
            <div className="bg-white rounded-2xl shadow-sm ring-1 ring-slate-100 p-6">
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-lg font-bold text-gray-900">Order Items</h2>
                <span className="text-xs text-slate-400">
                  {order.order_items?.length ?? 0}{' '}
                  {(order.order_items?.length ?? 0) === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className="space-y-4">
                {(order.order_items || []).map((item: any) => (
                  <div key={item.id} className="flex items-start gap-4">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 bg-slate-100 rounded-lg overflow-hidden flex-shrink-0 ring-1 ring-slate-100">
                      <img
                        src={item.metadata?.image || '/no-image.png'}
                        alt={item.product_name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-gray-900 text-sm leading-snug line-clamp-2">
                        {item.product_name}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-gray-500">
                        <span>Qty {item.quantity}</span>
                        {item.variant_name && (
                          <>
                            <span className="text-slate-400">·</span>
                            <span>{item.variant_name}</span>
                          </>
                        )}
                      </div>
                      {item.metadata?.preorder_shipping && (
                        <span className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-100 text-[10px] font-bold text-blue-700">
                          <i className="ri-time-line" /> {item.metadata.preorder_shipping}
                        </span>
                      )}
                    </div>
                    <p className="font-bold text-gray-900 text-sm whitespace-nowrap">
                      GH₵ {Number(item.unit_price).toFixed(2)}
                    </p>
                  </div>
                ))}
              </div>

              <div className="border-t border-slate-100 mt-5 pt-4 space-y-2">
                <Row label="Subtotal" value={`GH₵ ${Number(order.subtotal || 0).toFixed(2)}`} />
                <Row
                  label="Shipping"
                  value={
                    Number(order.shipping_total || 0) === 0
                      ? 'FREE'
                      : `GH₵ ${Number(order.shipping_total).toFixed(2)}`
                  }
                />
                <div className="flex justify-between text-base font-bold text-gray-900 border-t border-slate-100 pt-3 mt-2">
                  <span>{isPaid ? 'Total Paid' : 'Total'}</span>
                  <span>GH₵ {Number(order.total || 0).toFixed(2)}</span>
                </div>
                {isPartial && (
                  <>
                    <Row label="Paid" value={`GH₵ ${paidSoFar.toFixed(2)}`} />
                    <Row label="Left to pay" value={`GH₵ ${balanceLeft.toFixed(2)}`} />
                    <Link
                      href={`/pay/${order.id}`}
                      className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-blue-700 underline underline-offset-4 hover:text-blue-900"
                    >
                      Pay the rest online <i className="ri-arrow-right-line" aria-hidden="true" />
                    </Link>
                  </>
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl shadow-sm ring-1 ring-slate-100 p-6 flex flex-col">
              <h2 className="text-lg font-bold text-gray-900 mb-5">Delivery Details</h2>

              {order.shipping_address && (
                <dl className="space-y-3.5 text-sm">
                  <Field
                    label="Recipient"
                    value={
                      `${order.shipping_address.firstName || ''} ${order.shipping_address.lastName || ''}`.trim() ||
                      '—'
                    }
                  />
                  <Field
                    label={order.shipping_method === 'pickup' ? 'Pickup point' : 'Address'}
                    value={
                      order.shipping_method === 'pickup' && !order.shipping_address.address ? (
                        <>
                          Store pickup
                          <br />
                          {BRAND.contact.store}
                        </>
                      ) : (
                      <>
                        {order.shipping_address.address}
                        <br />
                        {[order.shipping_address.city, order.shipping_address.region]
                          .filter(Boolean)
                          .join(', ')
                        }
                        {order.shipping_address.postalCode && (
                          <>
                            <br />
                            {order.shipping_address.postalCode}
                          </>
                        )}
                      </>
                      )
                    }
                  />
                  <Field label="Phone" value={order.phone} />
                  <Field label="Email" value={order.email} />
                </dl>
              )}

              <div className="mt-6 pt-6 border-t border-slate-100">
                <h3 className="text-sm font-bold text-gray-900 mb-4">What happens next</h3>
                <ol className="relative border-l-2 border-slate-100 ml-2 pl-6 space-y-5">
                  {nextSteps.map((step) => (
                    <Step key={step.title} icon={step.icon} title={step.title} body={step.body} state={step.state} />
                  ))}
                </ol>
              </div>
            </div>
          </div>

          <div className="text-center">
            <p className="text-gray-600 text-sm mb-4">Need help with your order?</p>
            <div className="flex flex-wrap justify-center gap-x-6 gap-y-2">
              <Link
                href="/contact"
                className="text-slate-700 hover:text-blue-600 font-semibold whitespace-nowrap inline-flex items-center gap-1.5 text-sm transition-colors"
              >
                <i className="ri-customer-service-line" /> Contact Support
              </Link>
              <Link
                href="/account?tab=orders"
                className="text-slate-700 hover:text-blue-600 font-semibold whitespace-nowrap inline-flex items-center gap-1.5 text-sm transition-colors"
              >
                <i className="ri-question-line" /> Order Help
              </Link>
              <Link
                href="/returns"
                className="text-slate-700 hover:text-blue-600 font-semibold whitespace-nowrap inline-flex items-center gap-1.5 text-sm transition-colors"
              >
                <i className="ri-arrow-left-right-line" /> Returns Policy
              </Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

function Stat({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="px-2 sm:px-3 py-1 sm:py-0">
      <p className="text-[10px] sm:text-xs text-gray-500 mb-1 uppercase tracking-wider font-medium">
        {label}
      </p>
      <p
        className={`text-sm sm:text-base font-bold leading-tight sm:truncate ${
          accent ? 'text-blue-600' : 'text-gray-900'
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-gray-600">{label}</span>
      <span className="text-gray-900 font-medium">{value}</span>
    </div>
  );
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-gray-500 mb-0.5">{label}</dt>
      <dd className="text-gray-900 leading-relaxed font-medium text-sm">{value}</dd>
    </div>
  );
}

function Step({
  icon,
  title,
  body,
  state,
}: {
  icon: string;
  title: string;
  body: ReactNode;
  state: 'done' | 'current' | 'upcoming';
}) {
  const styles =
    state === 'done'
      ? 'bg-emerald-500 text-white'
      : state === 'current'
        ? 'bg-blue-600 text-white'
        : 'bg-slate-100 text-slate-400';
  return (
    <li className="relative">
      <span
        className={`absolute -left-[33px] top-0 w-6 h-6 rounded-full ring-4 ring-white flex items-center justify-center ${styles}`}
      >
        <i className={`${icon} text-[11px]`} />
      </span>
      <p className="text-sm font-semibold text-gray-900">{title}</p>
      <p className="text-sm text-gray-500 mt-0.5">{body}</p>
    </li>
  );
}

export default function OrderSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 via-white to-blue-50/50">
          <div className="w-12 h-12 border-2 border-slate-200 border-t-blue-600 rounded-full animate-spin" />
        </div>
      }
    >
      <OrderSuccessContent />
    </Suspense>
  );
}
