'use client';

import { useEffect, useMemo, useState } from 'react';
import { adminFetch, cedis } from '@/lib/admin-fetch';

interface VendorRow {
  id: string;
  shop_name: string;
  slug: string;
  email: string | null;
  phone: string | null;
  faculty: string | null;
  description: string | null;
  status: 'pending' | 'approved' | 'suspended' | 'rejected';
  rejection_reason: string | null;
  created_at: string;
  owner_email: string | null;
  product_count: number;
  order_count: number;
  revenue: number;
}

const FILTERS = ['pending', 'approved', 'suspended', 'rejected', 'all'] as const;
type Filter = (typeof FILTERS)[number];

const BADGE: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-700',
  approved: 'bg-emerald-100 text-emerald-700',
  suspended: 'bg-orange-100 text-orange-700',
  rejected: 'bg-red-100 text-red-700',
};

export default function AdminVendorsPage() {
  const [vendors, setVendors] = useState<VendorRow[]>([]);
  const [filter, setFilter] = useState<Filter>('pending');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    const { vendors } = await adminFetch<{ vendors: VendorRow[] }>('/api/admin/vendors');
    setVendors(vendors);
  };

  useEffect(() => {
    (async () => {
      try {
        await load();
      } catch (err: any) {
        setError(err?.message || 'Could not load vendors.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const setStatus = async (id: string, status: string, rejection_reason?: string) => {
    setBusyId(id);
    setError('');
    try {
      await adminFetch('/api/admin/vendors', {
        method: 'PATCH',
        body: JSON.stringify({ id, status, rejection_reason }),
      });
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not update the shop.');
    } finally {
      setBusyId(null);
    }
  };

  const reject = (v: VendorRow) => {
    const reason = prompt(`Reason for rejecting "${v.shop_name}"? (optional)`);
    if (reason === null) return;
    setStatus(v.id, 'rejected', reason);
  };

  const counts = useMemo(() => {
    const out: Record<string, number> = { pending: 0, approved: 0, suspended: 0, rejected: 0, all: vendors.length };
    for (const v of vendors) out[v.status] = (out[v.status] || 0) + 1;
    return out;
  }, [vendors]);

  const shown = filter === 'all' ? vendors : vendors.filter((v) => v.status === filter);

  if (loading) return <p className="py-16 text-center text-sm text-ui-500">Loading vendors…</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black tracking-tight text-ui-900">Vendors</h1>
        <p className="text-sm text-ui-500">Approve the shops that sell on KTU MARKET.</p>
      </div>

      {error && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{error}</div>}

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-4 py-2 rounded-xl text-sm font-bold capitalize border transition-colors cursor-pointer ${
              filter === f ? 'bg-brand-forest text-brand-ivory border-brand-forest' : 'bg-white text-ui-700 border-ui-200 hover:bg-ui-50'
            }`}
          >
            {f} <span className="opacity-70">({counts[f] || 0})</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="bg-white rounded-2xl border border-ui-200 px-5 py-12 text-center text-sm text-ui-500">
          No {filter === 'all' ? '' : filter} shops.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {shown.map((v) => (
            <div key={v.id} className="bg-white rounded-2xl border border-ui-200 p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-base font-black text-ui-900 truncate">{v.shop_name}</p>
                  <p className="text-xs text-ui-500 truncate">{v.owner_email || v.email || 'No email'}</p>
                </div>
                <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full capitalize whitespace-nowrap ${BADGE[v.status]}`}>
                  {v.status}
                </span>
              </div>

              {v.description && <p className="text-sm text-ui-600 line-clamp-2">{v.description}</p>}

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-ui-50 py-2">
                  <p className="text-sm font-black text-ui-900">{Number(v.product_count)}</p>
                  <p className="text-[10px] font-bold uppercase text-ui-400">Products</p>
                </div>
                <div className="rounded-xl bg-ui-50 py-2">
                  <p className="text-sm font-black text-ui-900">{Number(v.order_count)}</p>
                  <p className="text-[10px] font-bold uppercase text-ui-400">Orders</p>
                </div>
                <div className="rounded-xl bg-ui-50 py-2">
                  <p className="text-sm font-black text-ui-900">{cedis(Number(v.revenue))}</p>
                  <p className="text-[10px] font-bold uppercase text-ui-400">Sales</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-ui-500">
                {v.faculty && <span className="px-2 py-1 rounded-lg bg-ui-50">{v.faculty}</span>}
                {v.phone && <span className="px-2 py-1 rounded-lg bg-ui-50">{v.phone}</span>}
                <span className="px-2 py-1 rounded-lg bg-ui-50">/shops/{v.slug}</span>
              </div>

              {v.status === 'rejected' && v.rejection_reason && (
                <p className="text-xs text-red-600">Reason: {v.rejection_reason}</p>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                {v.status !== 'approved' && (
                  <button
                    disabled={busyId === v.id}
                    onClick={() => setStatus(v.id, 'approved')}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    Approve
                  </button>
                )}
                {v.status !== 'suspended' && v.status === 'approved' && (
                  <button
                    disabled={busyId === v.id}
                    onClick={() => setStatus(v.id, 'suspended')}
                    className="px-4 py-2 rounded-xl border border-ui-200 text-orange-700 text-sm font-bold hover:bg-orange-50 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    Suspend
                  </button>
                )}
                {v.status !== 'rejected' && (
                  <button
                    disabled={busyId === v.id}
                    onClick={() => reject(v)}
                    className="px-4 py-2 rounded-xl border border-ui-200 text-red-600 text-sm font-bold hover:bg-red-50 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    Reject
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
