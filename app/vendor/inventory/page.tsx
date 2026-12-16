'use client';

import { useEffect, useState } from 'react';
import { vendorFetch } from '@/lib/vendor-fetch';
import { cedis } from '@/lib/admin-fetch';
import ProductThumb from '@/components/ProductThumb';

interface ProductRow {
  id: string;
  name: string;
  price: number;
  quantity: number;
  status: string;
  category_name: string | null;
  image_url: string | null;
}

export default function VendorInventoryPage() {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [draftQty, setDraftQty] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<'all' | 'low' | 'out'>('all');
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const res = await vendorFetch<{ products: ProductRow[] }>('/api/vendor/products');
        setProducts(res.products || []);
        const map: Record<string, number> = {};
        for (const p of res.products || []) map[p.id] = p.quantity;
        setDraftQty(map);
      } catch (err: any) {
        setError(err?.message || 'Could not load inventory.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const updateStock = async (id: string, quantity: number) => {
    setSavingId(id);
    setError('');
    const nextQty = Math.max(0, Math.floor(quantity));
    try {
      await vendorFetch(`/api/vendor/products/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity: nextQty }),
      });
      setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, quantity: nextQty } : p)));
      setDraftQty((prev) => ({ ...prev, [id]: nextQty }));
    } catch (err: any) {
      setError(err?.message || 'Could not update stock.');
    } finally {
      setSavingId(null);
    }
  };

  if (loading) return <p className="py-16 text-center text-sm text-ui-500">Loading inventory…</p>;

  const visible = products.filter((p) => {
    if (filter === 'out') return p.quantity === 0;
    if (filter === 'low') return p.quantity > 0 && p.quantity <= 5;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black tracking-tight text-ui-900">Inventory</h1>
          <p className="text-sm text-ui-500">Update stock quantities for your products in real time.</p>
        </div>

        <div className="inline-flex rounded-xl bg-white border border-ui-200 p-1 text-xs font-bold">
          {([
            ['all', `All (${products.length})`],
            ['low', `Low stock (${products.filter((p) => p.quantity > 0 && p.quantity <= 5).length})`],
            ['out', `Out of stock (${products.filter((p) => p.quantity === 0).length})`],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                filter === k ? 'bg-ui-950 text-white' : 'text-ui-600 hover:text-ui-950'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{error}</div>}

      <div className="bg-white rounded-2xl border border-ui-200 overflow-hidden">
        {visible.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-ui-500">No products match this stock filter.</p>
        ) : (
          <ul className="divide-y divide-ui-100">
            {visible.map((p) => {
              const val = draftQty[p.id] ?? p.quantity;
              const dirty = val !== p.quantity;
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-12 h-12 rounded-xl overflow-hidden bg-ui-100 border border-ui-200 flex-shrink-0">
                      <ProductThumb src={p.image_url} sizes="48px" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ui-900 truncate">{p.name}</p>
                      <p className="text-xs text-ui-500">
                        {p.category_name || 'Uncategorised'} · {cedis(p.price)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDraftQty((prev) => ({ ...prev, [p.id]: Math.max(0, val - 1) }))}
                      className="w-8 h-8 rounded-lg border border-ui-200 text-ui-700 hover:bg-ui-100 cursor-pointer"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min="0"
                      value={val}
                      onChange={(e) => setDraftQty((prev) => ({ ...prev, [p.id]: Math.max(0, Number(e.target.value) || 0) }))}
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-ui-200 text-sm text-center font-bold text-ui-900"
                    />
                    <button
                      type="button"
                      onClick={() => setDraftQty((prev) => ({ ...prev, [p.id]: val + 1 }))}
                      className="w-8 h-8 rounded-lg border border-ui-200 text-ui-700 hover:bg-ui-100 cursor-pointer"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      disabled={!dirty || savingId === p.id}
                      onClick={() => updateStock(p.id, val)}
                      className="px-3.5 py-1.5 rounded-lg bg-brand-deep text-white text-xs font-bold hover:bg-brand-forest disabled:opacity-40 cursor-pointer"
                    >
                      {savingId === p.id ? 'Saving…' : 'Save'}
                    </button>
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
