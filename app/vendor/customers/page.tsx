'use client';

import { useEffect, useState } from 'react';
import { vendorFetch } from '@/lib/vendor-fetch';
import { cedis } from '@/lib/admin-fetch';

interface CustomerRow {
  key: string;
  name: string;
  email: string;
  phone: string;
  ordersCount: number;
  itemsCount: number;
  totalSpent: number;
  lastOrderAt: string;
}

export default function VendorCustomersPage() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const res = await vendorFetch<{ customers: CustomerRow[] }>('/api/vendor/customers');
        setCustomers(res.customers || []);
      } catch (err: any) {
        setError(err?.message || 'Could not load customers.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <p className="py-16 text-center text-sm text-ui-500">Loading customers…</p>;

  const q = search.trim().toLowerCase();
  const filtered = q
    ? customers.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q)
      )
    : customers;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black tracking-tight text-ui-900">Customers</h1>
          <p className="text-sm text-ui-500">{customers.length} buyer(s) who purchased from your shop.</p>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, or phone…"
          className="w-full sm:w-72 px-3.5 py-2.5 rounded-xl bg-white border border-ui-200 text-sm text-ui-900 focus:outline-none focus:ring-2 focus:ring-brand-deep/20 focus:border-brand-deep"
        />
      </div>

      {error && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{error}</div>}

      <div className="bg-white rounded-2xl border border-ui-200 overflow-hidden">
        {filtered.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-ui-500">No customers found yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-ui-50 border-b border-ui-200 text-xs font-bold uppercase tracking-wider text-ui-500">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Orders</th>
                  <th className="px-4 py-3">Total spent</th>
                  <th className="px-4 py-3">Last order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ui-100">
                {filtered.map((c) => (
                  <tr key={c.key} className="hover:bg-ui-50/60">
                    <td className="px-4 py-3">
                      <p className="font-bold text-ui-900">{c.name}</p>
                      <p className="text-xs text-ui-500">{c.email}</p>
                    </td>
                    <td className="px-4 py-3 text-ui-700">{c.phone}</td>
                    <td className="px-4 py-3 text-ui-700">{c.ordersCount} ({c.itemsCount} items)</td>
                    <td className="px-4 py-3 font-bold text-ui-900">{cedis(c.totalSpent)}</td>
                    <td className="px-4 py-3 text-xs text-ui-500">
                      {new Date(c.lastOrderAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
