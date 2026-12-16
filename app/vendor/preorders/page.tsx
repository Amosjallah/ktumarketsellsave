'use client';

import { useEffect, useState } from 'react';
import { vendorFetch } from '@/lib/vendor-fetch';
import { cedis } from '@/lib/admin-fetch';

interface OrderRow {
  id: string;
  status: string;
  subtotal: number;
  item_count: number;
  order_number: string;
  email: string;
  phone: string | null;
  order_status?: string;
  payment_status: string;
  payment_plan?: string;
  order_created_at: string;
  items: { name: string; quantity: number }[];
}

export default function VendorPreordersPage() {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await vendorFetch<{ orders: OrderRow[] }>('/api/vendor/orders');
        const pre = (res.orders || []).filter(
          (o) =>
            o.status !== 'cancelled' &&
            (o.order_status === 'awaiting_payment' ||
              o.payment_plan === 'half' ||
              o.status === 'pending')
        );
        setOrders(pre);
      } catch (err: any) {
        setError(err?.message || 'Could not load preorders.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const markProcessing = async (id: string) => {
    setSavingId(id);
    setError('');
    try {
      await vendorFetch(`/api/vendor/orders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'processing' }),
      });
      setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status: 'processing' } : o)));
    } catch (err: any) {
      setError(err?.message || 'Could not update preorder.');
    } finally {
      setSavingId(null);
    }
  };

  if (loading) return <p className="py-16 text-center text-sm text-ui-500">Loading preorders…</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-black tracking-tight text-ui-900">Preorders</h1>
        <p className="text-sm text-ui-500">New reservations, awaiting-payment orders, and deposit bookings for your items.</p>
      </div>

      {error && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{error}</div>}

      <div className="bg-white rounded-2xl border border-ui-200 overflow-hidden">
        {orders.length === 0 ? (
          <div className="px-5 py-12 text-center space-y-2">
            <p className="text-sm font-semibold text-ui-700">No preorders yet</p>
            <p className="text-xs text-ui-500">Incoming reservations and deposit orders will appear here.</p>
          </div>
        ) : (
          <ul className="divide-y divide-ui-100">
            {orders.map((o) => (
              <li key={o.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-black text-ui-900">{o.order_number}</span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-ui-100 text-ui-700">
                      {o.status}
                    </span>
                  </div>
                  <p className="text-xs text-ui-500">
                    {o.email} {o.phone ? `· ${o.phone}` : ''} · {new Date(o.order_created_at).toLocaleDateString()}
                  </p>
                  <p className="text-xs text-ui-700">
                    {o.items.map((it) => `${it.name} × ${it.quantity}`).join(', ')}
                  </p>
                </div>

                <div className="flex items-center gap-3 flex-shrink-0">
                  <span className="text-sm font-black text-ui-900">{cedis(o.subtotal)}</span>
                  {o.status === 'pending' && (
                    <button
                      onClick={() => markProcessing(o.id)}
                      disabled={savingId === o.id}
                      className="px-3.5 py-2 rounded-xl bg-brand-deep text-white text-xs font-bold hover:bg-brand-forest transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {savingId === o.id ? 'Updating…' : 'Accept & process'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
