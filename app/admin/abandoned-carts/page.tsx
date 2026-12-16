'use client';

import { useEffect, useState } from 'react';
import { adminFetch, cedis } from '@/lib/admin-fetch';

interface CartItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  variant?: string | null;
}

interface AbandonedCartRow {
  id: string;
  session_key: string;
  customer_name: string | null;
  email: string | null;
  phone: string | null;
  items: CartItem[];
  subtotal: number;
  stage: string;
  status: 'abandoned' | 'contacted' | 'recovered';
  notes: string | null;
  last_activity_at: string;
}

function whatsappUrl(phone: string, name: string | null, items: CartItem[]) {
  const digits = phone.replace(/[^0-9]/g, '');
  const intl = digits.startsWith('0') ? `233${digits.slice(1)}` : digits;
  const itemNames = items.map((i) => `${i.name} (x${i.quantity})`).join(', ');
  const text = `Hi ${name || 'there'}, we noticed you left ${itemNames} in your KTU MARKET checkout. Let us know if you need any help completing your order!`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

export default function AdminAbandonedCartsPage() {
  const [carts, setCarts] = useState<AbandonedCartRow[]>([]);
  const [filter, setFilter] = useState<'all' | 'abandoned' | 'contacted' | 'recovered'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const load = async () => {
    const res = await adminFetch<{ carts: AbandonedCartRow[] }>('/api/admin/abandoned-carts');
    setCarts(res.carts || []);
  };

  useEffect(() => {
    (async () => {
      try {
        await load();
      } catch (err: any) {
        setError(err?.message || 'Could not load abandoned carts.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const updateStatus = async (id: string, status: 'abandoned' | 'contacted' | 'recovered') => {
    setUpdatingId(id);
    setError('');
    try {
      await adminFetch('/api/admin/abandoned-carts', {
        method: 'PATCH',
        body: JSON.stringify({ id, status }),
      });
      setCarts((prev) => prev.map((c) => (c.id === id ? { ...c, status } : c)));
    } catch (err: any) {
      setError(err?.message || 'Could not update status.');
    } finally {
      setUpdatingId(null);
    }
  };

  if (loading) return <p className="py-16 text-center text-sm text-ui-500">Loading abandoned carts…</p>;

  const q = search.trim().toLowerCase();
  const visible = carts.filter((c) => {
    if (filter !== 'all' && c.status !== filter) return false;
    if (!q) return true;
    return (
      (c.customer_name || '').toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q) ||
      (c.phone || '').toLowerCase().includes(q)
    );
  });

  const abandonedCount = carts.filter((c) => c.status === 'abandoned').length;
  const contactedCount = carts.filter((c) => c.status === 'contacted').length;
  const recoveredCount = carts.filter((c) => c.status === 'recovered').length;
  const openValue = carts
    .filter((c) => c.status !== 'recovered')
    .reduce((sum, c) => sum + Number(c.subtotal || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black tracking-tight text-ui-900">Abandoned carts</h1>
          <p className="text-sm text-ui-500">Follow up with shoppers who started checkout across all stores.</p>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, or phone…"
          className="w-full sm:w-72 px-3.5 py-2.5 rounded-xl bg-white border border-ui-200 text-sm text-ui-900"
        />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-ui-200 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-ui-500">Abandoned</p>
          <p className="text-2xl font-black text-ui-900 mt-1">{abandonedCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-ui-200 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-ui-500">Contacted</p>
          <p className="text-2xl font-black text-ui-900 mt-1">{contactedCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-ui-200 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-ui-500">Recovered</p>
          <p className="text-2xl font-black text-emerald-700 mt-1">{recoveredCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-ui-200 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-ui-500">Open value</p>
          <p className="text-2xl font-black text-brand-deep mt-1">{cedis(openValue)}</p>
        </div>
      </div>

      <div className="inline-flex rounded-xl bg-white border border-ui-200 p-1 text-xs font-bold">
        {(['all', 'abandoned', 'contacted', 'recovered'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={`px-3 py-1.5 rounded-lg capitalize transition-colors cursor-pointer ${
              filter === k ? 'bg-ui-950 text-white' : 'text-ui-600 hover:text-ui-950'
            }`}
          >
            {k}
          </button>
        ))}
      </div>

      {error && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{error}</div>}

      <div className="bg-white rounded-2xl border border-ui-200 overflow-hidden">
        {visible.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-ui-500">No abandoned carts match your filter.</p>
        ) : (
          <ul className="divide-y divide-ui-100">
            {visible.map((c) => (
              <li key={c.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-black text-ui-900">{c.customer_name || 'Campus Visitor'}</p>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold capitalize ${
                          c.status === 'recovered'
                            ? 'bg-emerald-100 text-emerald-800'
                            : c.status === 'contacted'
                            ? 'bg-blue-50 text-brand-deep'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                    <p className="text-xs text-ui-500 mt-0.5">
                      {c.email || 'No email'} {c.phone ? `· ${c.phone}` : ''} ·{' '}
                      {new Date(c.last_activity_at).toLocaleString()}
                    </p>
                  </div>
                  <p className="text-base font-black text-ui-900">{cedis(Number(c.subtotal || 0))}</p>
                </div>

                <div className="bg-ui-50 rounded-xl px-3.5 py-2.5 text-xs text-ui-700 space-y-1">
                  {(c.items || []).map((it, idx) => (
                    <div key={idx} className="flex justify-between gap-4">
                      <span className="truncate">
                        {it.name} {it.variant ? `(${it.variant})` : ''} × {it.quantity}
                      </span>
                      <span className="font-semibold flex-shrink-0">{cedis(it.price * it.quantity)}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {c.phone && (
                    <a
                      href={whatsappUrl(c.phone, c.customer_name, c.items || [])}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                    >
                      <i className="ri-whatsapp-line" /> WhatsApp
                    </a>
                  )}
                  {c.phone && (
                    <a
                      href={`tel:${c.phone}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ui-200 text-xs font-bold text-ui-800 hover:bg-ui-100"
                    >
                      <i className="ri-phone-line" /> Call
                    </a>
                  )}
                  {c.email && (
                    <a
                      href={`mailto:${c.email}?subject=${encodeURIComponent('Complete your KTU MARKET order')}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ui-200 text-xs font-bold text-ui-800 hover:bg-ui-100"
                    >
                      <i className="ri-mail-line" /> Email
                    </a>
                  )}

                  <div className="ml-auto flex items-center gap-2">
                    {c.status !== 'contacted' && (
                      <button
                        type="button"
                        disabled={updatingId === c.id}
                        onClick={() => updateStatus(c.id, 'contacted')}
                        className="px-3 py-1.5 rounded-lg border border-ui-200 text-xs font-bold text-ui-700 hover:bg-ui-100 cursor-pointer"
                      >
                        Mark contacted
                      </button>
                    )}
                    {c.status !== 'recovered' && (
                      <button
                        type="button"
                        disabled={updatingId === c.id}
                        onClick={() => updateStatus(c.id, 'recovered')}
                        className="px-3 py-1.5 rounded-lg bg-ui-950 text-white text-xs font-bold hover:bg-brand-deep cursor-pointer"
                      >
                        Mark recovered
                      </button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
