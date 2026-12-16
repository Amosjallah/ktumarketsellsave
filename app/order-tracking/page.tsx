'use client';

import Link from 'next/link';
import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import ProductThumb from '@/components/ProductThumb';
import { BRAND } from '@/lib/brand';
import { formatGhs } from '@/lib/payments';
import { supabase } from '@/lib/supabase';

interface TrackedOrder {
  order_number: string;
  status: string;
  payment_status: string;
  total: number;
  balance_due: number;
  shipping_method: string;
  town: string;
  created_at: string;
  paid_at: string | null;
  tracking_number: string | null;
}

interface TrackedItem {
  id: string;
  product_name: string;
  variant_name: string | null;
  quantity: number;
  unit_price: number;
  total_price: number;
  image: string | null;
}

type StepState = 'done' | 'current' | 'upcoming';

interface Step {
  key: string;
  icon: string;
  title: string;
  body: string;
  state: StepState;
}

const dateTime = (value: string | null) =>
  value
    ? new Date(value).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

/** How the shopper asked to get the order, in plain words. */
function deliveryLabel(order: TrackedOrder): string {
  switch (order.shipping_method) {
    case 'pickup':
      return 'Store pickup';
    case 'doorstep':
      return order.town ? `To your door, ${order.town}` : 'To your door';
    case 'outside-accra':
      return order.town ? `Bus station, ${order.town}` : 'Bus station';
    case 'international':
      return order.town ? `Sent abroad, ${order.town}` : 'Sent abroad';
    default:
      return order.town || 'Delivery';
  }
}

const STATUS_LABELS: Record<string, string> = {
  awaiting_payment: 'Waiting for payment',
  pending: 'Order received',
  processing: 'Being packed',
  shipped: 'Packed',
  delivered: 'Completed',
  cancelled: 'Cancelled',
};

/** The steps an order goes through, built only from what the shop has recorded. */
function buildSteps(order: TrackedOrder): Step[] {
  const pickup = order.shipping_method === 'pickup';
  const paid = order.payment_status === 'paid';
  const partPaid = order.payment_status === 'partially_paid';
  const stage = ['pending', 'processing', 'shipped', 'delivered'].indexOf(order.status);
  const moneyIn = paid || partPaid;

  return [
    {
      key: 'placed',
      icon: 'ri-file-list-3-line',
      title: 'Order received',
      body: dateTime(order.created_at),
      state: 'done',
    },
    {
      key: 'payment',
      icon: 'ri-wallet-3-line',
      title: 'Payment',
      body: paid
        ? order.paid_at
          ? `Paid in full on ${dateTime(order.paid_at)}`
          : 'Paid in full'
        : partPaid
          ? `Part paid. ${formatGhs(order.balance_due)} left to pay.`
          : order.payment_status === 'failed'
            ? 'The payment did not go through.'
            : 'We have not received payment yet.',
      state: paid ? 'done' : 'current',
    },
    {
      key: 'packing',
      icon: 'ri-box-3-line',
      title: 'We pack your order',
      body: stage >= 2 ? 'Packed and ready.' : 'We are packing your order at the shop.',
      // Packing is finished once the shop marks the order as packed.
      state: stage >= 2 ? 'done' : moneyIn && stage >= 0 ? 'current' : 'upcoming',
    },
    pickup
      ? {
          key: 'handover',
          icon: 'ri-store-2-line',
          title: stage >= 3 ? 'Collected' : 'Collect it from the shop',
          body: stage >= 3 ? 'You have your order.' : `${BRAND.contact.store}. Bring your order number.`,
          state: stage >= 3 ? 'done' : stage === 2 ? 'current' : 'upcoming',
        }
      : {
          key: 'handover',
          icon: 'ri-truck-line',
          title: stage >= 3 ? 'Delivered' : 'We send it to you',
          body:
            stage >= 3
              ? 'Your order has reached you.'
              : 'We call or WhatsApp you to confirm delivery before it leaves.',
          state: stage >= 3 ? 'done' : stage === 2 ? 'current' : 'upcoming',
        },
  ];
}

const inputClass =
  'w-full h-12 px-4 rounded-xl border border-brand-forest/25 bg-white text-base text-brand-ink placeholder:text-ui-500 outline-none focus:border-brand-forest focus:ring-1 focus:ring-brand-forest';

function OrderTrackingContent() {
  const searchParams = useSearchParams();

  const [orderNumber, setOrderNumber] = useState(searchParams.get('order') || '');
  const [contact, setContact] = useState(searchParams.get('email') || '');
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [items, setItems] = useState<TrackedItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Signed-in shoppers do not have to type their email again.
  useEffect(() => {
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        const sessionEmail = data.session?.user?.email;
        if (active && sessionEmail) setContact((current) => current || sessionEmail);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!orderNumber.trim()) {
      setError('Enter your order number. It starts with ORD-.');
      return;
    }
    if (!contact.trim()) {
      setError('Enter the email or phone number you ordered with.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/storefront/order-tracking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber: orderNumber.trim(), contact: contact.trim() }),
      });
      const data = await res.json().catch(() => null);

      if (!data?.success) {
        setError(data?.message || 'We could not find that order. Please try again.');
        return;
      }
      setOrder(data.order);
      setItems(data.items || []);
      window.scrollTo({ top: 0 });
    } catch {
      setError('We could not reach the shop just now. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const reset = () => {
    setOrder(null);
    setItems([]);
    setOrderNumber('');
    setContact('');
    setError('');
  };

  /* ── Look up an order ─────────────────────────────── */
  if (!order) {
    return (
      <main className="min-h-screen bg-brand-cream/30 px-4 py-12">
        <div className="mx-auto max-w-xl">
          <div className="mb-8 text-center">
            <h1 className="font-serif text-3xl italic text-brand-ink sm:text-4xl">Track your order</h1>
            <p className="mt-3 text-brand-mid">
              Enter your order number and the email or phone number you ordered with.
            </p>
          </div>

          <form onSubmit={handleTrack} noValidate className="rounded-2xl bg-white p-6 shadow-sm sm:p-7">
            <div className="space-y-5">
              <div>
                <label htmlFor="track-order" className="mb-1.5 block text-sm font-semibold text-brand-ink">
                  Order number
                </label>
                <input
                  id="track-order"
                  type="text"
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                  placeholder="ORD-1234567890-123"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-describedby="track-order-hint"
                  className={`${inputClass} font-mono`}
                />
                <p id="track-order-hint" className="mt-1.5 text-sm text-brand-mid">
                  It is in the SMS and email we sent when you ordered.
                </p>
              </div>

              <div>
                <label htmlFor="track-contact" className="mb-1.5 block text-sm font-semibold text-brand-ink">
                  Email or phone number
                </label>
                <input
                  id="track-contact"
                  type="text"
                  inputMode="email"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="you@example.com or 024 123 4567"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="search"
                  className={inputClass}
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-brand-forest/25 bg-brand-ivory/60 p-4 text-sm text-brand-ink"
                >
                  <i className="ri-error-warning-line mt-0.5 text-base" aria-hidden="true" />
                  <span>{error}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-forest font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-60"
              >
                {loading && <i className="ri-loader-4-line animate-spin" aria-hidden="true" />}
                {loading ? 'Looking for your order' : 'Track order'}
              </button>
            </div>
          </form>

          <p className="mt-6 text-center text-sm text-brand-mid">
            Cannot find your order number?{' '}
            <a
              href={`${BRAND.contact.whatsappUrl}?text=${encodeURIComponent('Hi KTU MARKET, I need help finding my order.')}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-brand-forest underline underline-offset-4"
            >
              Chat with us on WhatsApp
            </a>
          </p>
        </div>
      </main>
    );
  }

  /* ── The order ────────────────────────────────────── */
  const cancelled = order.status === 'cancelled';
  const owes = !cancelled && order.balance_due > 0.005;
  const steps = buildSteps(order);

  return (
    <main className="min-h-screen bg-brand-cream/30 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <button
          type="button"
          onClick={reset}
          className="mb-5 inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-brand-forest underline underline-offset-4"
        >
          <i className="ri-arrow-left-line" aria-hidden="true" />
          Track another order
        </button>

        <section className="mb-6 rounded-2xl bg-white p-6 shadow-sm sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-brand-mid">Order number</p>
              <h1 className="break-all font-mono text-xl font-bold text-brand-ink">{order.order_number}</h1>
            </div>
            <span className="rounded-full bg-brand-cream px-4 py-1.5 text-sm font-semibold text-brand-ink">
              {STATUS_LABELS[order.status] || order.status}
            </span>
          </div>

          <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-brand-forest/10 pt-5 sm:grid-cols-3">
            <div>
              <dt className="text-sm text-brand-mid">How you get it</dt>
              <dd className="font-semibold text-brand-ink">{deliveryLabel(order)}</dd>
            </div>
            <div>
              <dt className="text-sm text-brand-mid">Total</dt>
              <dd className="font-semibold text-brand-ink">{formatGhs(order.total)}</dd>
            </div>
            <div>
              <dt className="text-sm text-brand-mid">Ordered</dt>
              <dd className="font-semibold text-brand-ink">
                {new Date(order.created_at).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </dd>
            </div>
            {order.tracking_number && (
              <div className="sm:col-span-3">
                <dt className="text-sm text-brand-mid">Waybill or tracking number</dt>
                <dd className="break-all font-mono font-semibold text-brand-ink">{order.tracking_number}</dd>
              </div>
            )}
          </dl>

          {owes && (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-brand-ivory/60 p-4">
              <p className="text-sm text-brand-ink">
                <span className="font-semibold">{formatGhs(order.balance_due)}</span> left to pay on this order.
              </p>
              <Link
                href={`/pay/${order.order_number}`}
                className="inline-flex h-11 items-center rounded-xl bg-brand-forest px-5 text-sm font-semibold text-white"
              >
                Pay now
              </Link>
            </div>
          )}
        </section>

        <section className="mb-6 rounded-2xl bg-white p-6 shadow-sm sm:p-7">
          <h2 className="mb-5 text-lg font-semibold text-brand-ink">Where your order is</h2>

          {cancelled ? (
            <p className="text-brand-ink">
              This order was cancelled. If you did not ask for this, call us on{' '}
              <a href={`tel:${BRAND.contact.phoneTel}`} className="font-semibold text-brand-forest underline underline-offset-4">
                {BRAND.contact.phoneDisplay}
              </a>
              .
            </p>
          ) : (
            <ol>
              {steps.map((step, index) => (
                <li key={step.key} className="flex gap-4">
                  <div className="flex flex-col items-center">
                    <span
                      className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full ${
                        step.state === 'done'
                          ? 'bg-brand-forest text-white'
                          : step.state === 'current'
                            ? 'bg-brand-ivory text-brand-forest ring-2 ring-brand-forest'
                            : 'bg-brand-cream/70 text-brand-mid'
                      }`}
                    >
                      <i className={`${step.state === 'done' ? 'ri-check-line' : step.icon} text-lg`} aria-hidden="true" />
                    </span>
                    {index < steps.length - 1 && (
                      <span
                        aria-hidden="true"
                        className={`my-1 w-0.5 flex-1 ${step.state === 'done' ? 'bg-brand-forest' : 'bg-brand-cream'}`}
                      />
                    )}
                  </div>
                  <div className={index < steps.length - 1 ? 'pb-6 pt-1.5' : 'pt-1.5'}>
                    <p className={`font-semibold ${step.state === 'upcoming' ? 'text-brand-mid' : 'text-brand-ink'}`}>
                      {step.title}
                      {step.state === 'current' && <span className="sr-only"> (current step)</span>}
                    </p>
                    <p className="mt-0.5 text-sm text-brand-mid">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="rounded-2xl bg-white p-6 shadow-sm sm:p-7">
          <h2 className="mb-4 text-lg font-semibold text-brand-ink">
            {items.length === 1 ? '1 item' : `${items.length} items`}
          </h2>
          <ul className="divide-y divide-brand-forest/10">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-xl border border-brand-forest/10">
                  <ProductThumb src={item.image} sizes="64px" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-brand-ink">{item.product_name}</p>
                  <p className="text-sm text-brand-mid">
                    {[item.variant_name, `Qty ${item.quantity}`].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <p className="flex-shrink-0 font-semibold text-brand-ink">{formatGhs(item.total_price)}</p>
              </li>
            ))}
          </ul>
        </section>

        <p className="mt-6 text-center text-sm text-brand-mid">
          Need help with this order?{' '}
          <a
            href={`${BRAND.contact.whatsappUrl}?text=${encodeURIComponent(`Hi KTU MARKET, I have a question about order ${order.order_number}.`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-brand-forest underline underline-offset-4"
          >
            Chat with us on WhatsApp
          </a>{' '}
          or see{' '}
          <Link href="/returns" className="font-semibold text-brand-forest underline underline-offset-4">
            exchanges and returns
          </Link>
          .
        </p>
      </div>
    </main>
  );
}

export default function OrderTrackingPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-brand-cream/30">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-brand-forest border-t-transparent" />
        </main>
      }
    >
      <OrderTrackingContent />
    </Suspense>
  );
}
