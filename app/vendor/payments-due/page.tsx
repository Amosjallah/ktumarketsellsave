'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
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
  payment_status: string;
  payment_plan?: string;
  amount_paid?: number;
  balance_due?: number;
  order_created_at: string;
  items: { name: string; quantity: number }[];
}

export default function VendorPaymentsDuePage() {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const res = await vendorFetch<{ orders: OrderRow[] }>('/api/vendor/orders');
        const due = (res.orders || []).filter(
          (o) =>
            o.status !== 'cancelled' &&
            (o.payment_status === 'pending' ||
              o.payment_status === 'partially_paid' ||
              Number(o.balance_due || 0) > 0)
        );
        setOrders(due);
      } catch (err: any) {
        setError(err?.message || 'Could not load payments due.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <p className="py-16 text-center text-sm text-ui-500">Loading payments due…</p>;

  const totalDue = orders.reduce(
    (sum, o) => sum + (Number(o.balance_due || 0) > 0 ? Number(o.balance_due) : Number(o.subtotal || 0)),
    0
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black tracking-tight text-ui-900">Payments due</h1>
          <p className="text-sm text-ui-500">Orders with pending or partial payments from buyers.</p>
        </div>
        <div className="bg-white border border-ui-200 rounded-2xl px-4 py-2.5 text-right">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ui-500">Total outstanding</p>
          <p className="text-lg font-black text-brand-deep">{cedis(totalDue)}</p>
        </div>
      </div>

      {error && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{error}</div>}

      <div className="bg-white rounded-2xl border border-ui-200 overflow-hidden">
        {orders.length === 0 ? (
          <div className="px-5 py-12 text-center space-y-2">
            <p className="text-sm font-semibold text-ui-700">No payments due right now</p>
            <p className="text-xs text-ui-500">All active orders for your shop are fully paid.</p>
          </div>
        ) : (
          <ul className="divide-y divide-ui-100">
            {orders.map((o) => {
              const dueAmt = Number(o.balance_due || 0) > 0 ? Number(o.balance_due) : Number(o.subtotal || 0);
              return (
                <li key={o.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-ui-900">{o.order_number}</span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                        {o.payment_status.replace('_', ' ')}
                      </span>
                      {o.payment_plan === 'half' && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-brand-deep">
                          50% deposit plan
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ui-500">
                      {o.email} {o.phone ? `· ${o.phone}` : ''} · {new Date(o.order_created_at).toLocaleDateString()}
                    </p>
                    <p className="text-xs text-ui-600 truncate">
                      {o.items.map((it) => `${it.name} × ${it.quantity}`).join(', ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 flex-shrink-0">
                    <div className="text-right">
                      <p className="text-sm font-black text-ui-900">{cedis(dueAmt)} due</p>
                      <p className="text-[11px] text-ui-500">Paid: {cedis(Number(o.amount_paid || 0))}</p>
                    </div>
                    <Link
                      href="/vendor/orders"
                      className="px-3.5 py-2 rounded-xl border border-ui-200 text-xs font-bold text-ui-800 hover:bg-ui-50 transition-colors"
                    >
                      View order
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
