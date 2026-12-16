'use client';

import { useEffect, useState } from 'react';
import { vendorFetch } from '@/lib/vendor-fetch';
import { cedis } from '@/lib/admin-fetch';

interface OrderRow {
  id: string;
  status: string;
  subtotal: number;
  item_count: number;
  order_id: string;
  order_number: string;
  email: string;
  phone: string | null;
  payment_status: string;
  customer_confirmed_at: string | null;
  order_created_at: string;
  items: { name: string; variant: string | null; quantity: number; unit_price: number; total_price: number }[];
}

const STATUSES = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'];
const LABEL: Record<string, string> = {
  pending: 'New',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export default function VendorOrdersPage() {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = async () => {
    const { orders } = await vendorFetch<{ orders: OrderRow[] }>('/api/vendor/orders');
    setOrders(orders);
  };

  useEffect(() => {
    (async () => {
      try {
        await load();
      } catch (err: any) {
        setError(err?.message || 'Could not load your orders.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const changeStatus = async (id: string, status: string) => {
    setSavingId(id);
    setError('');
    try {
      await vendorFetch(`/api/vendor/orders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status } : o)));
    } catch (err: any) {
      setError(err?.message || 'Could not update the order.');
    } finally {
      setSavingId(null);
    }
  };

  if (loading) return <p className="py-16 text-center text-sm text-ui-500">Loading orders…</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-black tracking-tight text-ui-900">Orders</h1>
        <p className="text-sm text-ui-500">Orders that include your items. You only see and fulfil your own lines.</p>
      </div>

      {error && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{error}</div>}

      {orders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-ui-200 px-5 py-12 text-center text-sm text-ui-500">
          No orders yet.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => (
            <div key={o.id} className="bg-white rounded-2xl border border-ui-200 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-ui-100 bg-ui-50/60">
                <div>
                  <p className="text-sm font-black text-ui-900">{o.order_number}</p>
                  <p className="text-xs text-ui-500">
                    {new Date(o.order_created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                    {' · '}{o.email}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {o.customer_confirmed_at && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600">
                      <i className="ri-checkbox-circle-line" /> Customer confirmed
                    </span>
                  )}
                  <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                    o.payment_status === 'paid' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                  }`}>
                    {o.payment_status === 'paid' ? 'Paid' : 'Unpaid'}
                  </span>
                  <span className="text-sm font-black text-ui-900">{cedis(o.subtotal)}</span>
                </div>
              </div>

              <div className="px-5 py-4 space-y-2">
                {o.items.map((it, idx) => (
                  <div key={idx} className="flex items-center justify-between text-sm">
                    <span className="text-ui-700">
                      {it.quantity}× {it.name}{it.variant ? ` (${it.variant})` : ''}
                    </span>
                    <span className="font-bold text-ui-900">{cedis(it.total_price)}</span>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-t border-ui-100">
                <div className="text-xs text-ui-500">
                  {o.phone ? <>Phone: <span className="font-bold text-ui-700">{o.phone}</span></> : 'No phone on file'}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-ui-600">Fulfilment</span>
                  <select
                    value={o.status}
                    disabled={savingId === o.id}
                    onChange={(e) => changeStatus(o.id, e.target.value)}
                    className="px-3 py-2 rounded-lg border border-ui-200 text-sm text-ui-900 bg-white focus:outline-none focus:ring-2 focus:ring-brand-deep/20 disabled:opacity-60"
                  >
                    {STATUSES.map((s) => <option key={s} value={s}>{LABEL[s] || s}</option>)}
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
