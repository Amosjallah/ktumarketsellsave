'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { vendorFetch } from '@/lib/vendor-fetch';
import { cedis } from '@/lib/admin-fetch';

interface ProductRow {
  id: string;
  name: string;
  price: number;
  quantity: number;
  status: string;
  image_url: string | null;
}

interface OrderRow {
  id: string;
  status: string;
  subtotal: number;
  item_count: number;
  order_number: string;
  payment_status: string;
  created_at: string;
  items: { name: string; quantity: number }[];
}

const ORDER_STATUS_LABEL: Record<string, string> = {
  pending: 'New',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export default function VendorOverviewPage() {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function load() {
      try {
        const [p, o] = await Promise.all([
          vendorFetch<{ products: ProductRow[] }>('/api/vendor/products'),
          vendorFetch<{ orders: OrderRow[] }>('/api/vendor/orders'),
        ]);
        setProducts(p.products);
        setOrders(o.orders);
      } catch (err: any) {
        setError(err?.message || 'Could not load your dashboard.');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading) {
    return <p className="py-16 text-center text-sm text-ui-500">Loading your shop…</p>;
  }
  if (error) {
    return <p className="py-16 text-center text-sm text-red-600">{error}</p>;
  }

  const liveProducts = products.filter((p) => p.status === 'active').length;
  const revenue = orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + Number(o.subtotal || 0), 0);
  const openOrders = orders.filter((o) => o.status === 'pending' || o.status === 'processing').length;

  const stats = [
    { label: 'Products', value: String(products.length), sub: `${liveProducts} live`, icon: 'ri-box-3-line', tint: 'bg-blue-50 text-blue-600' },
    { label: 'Orders', value: String(orders.length), sub: `${openOrders} to fulfil`, icon: 'ri-shopping-bag-line', tint: 'bg-amber-50 text-amber-600' },
    { label: 'Sales', value: cedis(revenue), sub: 'your items', icon: 'ri-money-dollar-circle-line', tint: 'bg-emerald-50 text-emerald-600' },
  ];

  const recent = orders.slice(0, 6);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black tracking-tight text-ui-900">Overview</h1>
          <p className="text-sm text-ui-500">How your shop is doing today.</p>
        </div>
        <Link
          href="/vendor/products"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-deep text-brand-ivory text-sm font-bold hover:bg-brand-forest transition-colors"
        >
          <i className="ri-add-line" /> Add product
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map((s) => (
          <div key={s.label} className="bg-white rounded-2xl border border-ui-200 p-5">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${s.tint}`}>
              <i className={`${s.icon} text-lg`} />
            </div>
            <p className="mt-4 text-2xl font-black text-ui-900">{s.value}</p>
            <p className="text-xs font-bold text-ui-700">{s.label}</p>
            <p className="text-[11px] text-ui-500 mt-0.5">{s.sub}</p>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-ui-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-ui-100">
          <h2 className="text-sm font-bold text-ui-900">Recent orders</h2>
          <Link href="/vendor/orders" className="text-xs font-bold text-brand-deep hover:underline">View all</Link>
        </div>

        {recent.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ui-500">No orders yet.</p>
        ) : (
          <ul className="divide-y divide-ui-100">
            {recent.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ui-900 truncate">{o.order_number}</p>
                  <p className="text-xs text-ui-500 truncate">
                    {o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ') || `${o.item_count} item(s)`}
                  </p>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-sm font-bold text-ui-900">{cedis(o.subtotal)}</p>
                  <span className="text-[11px] font-bold text-ui-500">{ORDER_STATUS_LABEL[o.status] || o.status}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
