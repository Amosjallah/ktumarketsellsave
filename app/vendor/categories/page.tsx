'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { vendorFetch } from '@/lib/vendor-fetch';

interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  image_url: string | null;
  status: string;
  vendor_product_count: number;
}

export default function VendorCategoriesPage() {
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const res = await vendorFetch<{ categories: CategoryRow[] }>('/api/vendor/categories');
    setCategories(res.categories || []);
  };

  useEffect(() => {
    (async () => {
      try {
        await load();
      } catch (err: any) {
        setError(err?.message || 'Could not load categories.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const createCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError('');
    try {
      await vendorFetch('/api/vendor/categories', {
        method: 'POST',
        body: JSON.stringify({ name, description }),
      });
      setName('');
      setDescription('');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not create category.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p className="py-16 text-center text-sm text-ui-500">Loading categories…</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black tracking-tight text-ui-900">Categories</h1>
          <p className="text-sm text-ui-500">Browse marketplace categories and see how many items you have in each.</p>
        </div>
        <Link
          href="/vendor/products"
          className="px-4 py-2.5 rounded-xl bg-brand-deep text-white text-sm font-bold hover:bg-brand-forest transition-colors"
        >
          Manage products
        </Link>
      </div>

      {error && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{error}</div>}

      <form onSubmit={createCategory} className="bg-white rounded-2xl border border-ui-200 p-4 sm:p-5 flex flex-col sm:flex-row gap-3">
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New category name (e.g. Lab Coats)"
          className="flex-1 px-3.5 py-2.5 rounded-xl border border-ui-200 text-sm text-ui-900 focus:outline-none focus:ring-2 focus:ring-brand-deep/20 focus:border-brand-deep"
        />
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Short description (optional)"
          className="flex-1 px-3.5 py-2.5 rounded-xl border border-ui-200 text-sm text-ui-900 focus:outline-none focus:ring-2 focus:ring-brand-deep/20 focus:border-brand-deep"
        />
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-xl bg-ui-950 text-white text-sm font-bold hover:bg-brand-deep transition-colors disabled:opacity-60 cursor-pointer"
        >
          {saving ? 'Adding…' : 'Add category'}
        </button>
      </form>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {categories.map((c) => (
          <div key={c.id} className="bg-white rounded-2xl border border-ui-200 p-4 flex items-center gap-4">
            <img
              src={c.image_url || '/no-image.png'}
              alt={c.name}
              className="w-14 h-14 rounded-xl object-cover bg-ui-100 flex-shrink-0 border border-ui-200"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-ui-900 truncate">{c.name}</p>
              <p className="text-xs text-ui-500 mt-0.5">{c.vendor_product_count} of your product(s)</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
