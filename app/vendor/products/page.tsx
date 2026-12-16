'use client';

import { useEffect, useState } from 'react';
import { vendorFetch } from '@/lib/vendor-fetch';
import { cedis } from '@/lib/admin-fetch';
import { supabase } from '@/lib/supabase';
import ProductThumb from '@/components/ProductThumb';

interface ProductRow {
  id: string;
  name: string;
  slug: string;
  description?: string;
  price: number;
  compare_at_price: number | null;
  quantity: number;
  status: string;
  category_id: string | null;
  category_name: string | null;
  image_url: string | null;
}

interface Category {
  id: string;
  name: string;
}

const EMPTY = {
  id: '',
  name: '',
  description: '',
  price: '',
  compare_at_price: '',
  quantity: '',
  category_id: '',
  image_url: '',
  status: 'active',
};

export default function VendorProductsPage() {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ ...EMPTY });
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [formError, setFormError] = useState('');

  const load = async () => {
    const { products } = await vendorFetch<{ products: ProductRow[] }>('/api/vendor/products');
    setProducts(products);
  };

  useEffect(() => {
    (async () => {
      try {
        await load();
        const cats = await fetch('/api/storefront/categories', { cache: 'no-store' }).then((r) => r.json());
        if (Array.isArray(cats)) setCategories(cats);
      } catch (err: any) {
        setError(err?.message || 'Could not load products.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const openCreate = () => {
    setForm({ ...EMPTY });
    setFormError('');
    setShowForm(true);
  };

  const openEdit = (p: ProductRow) => {
    setForm({
      id: p.id,
      name: p.name,
      description: p.description || '',
      price: String(p.price),
      compare_at_price: p.compare_at_price != null ? String(p.compare_at_price) : '',
      quantity: String(p.quantity),
      category_id: p.category_id || '',
      image_url: p.image_url || '',
      status: p.status,
    });
    setFormError('');
    setShowForm(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    setUploadingImage(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const headers: Record<string, string> = {};
      if (session?.access_token) {
        headers.Authorization = `Bearer ${session.access_token}`;
      }
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/vendor/upload', {
        method: 'POST',
        headers,
        body: fd,
        credentials: 'include',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Could not upload image.');
      setForm((prev) => ({ ...prev, image_url: json.url || '' }));
    } catch (err: any) {
      setFormError(err?.message || 'Could not upload image.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    const payload = {
      name: form.name,
      description: form.description,
      price: Number(form.price),
      compare_at_price: form.compare_at_price,
      quantity: Number(form.quantity || 0),
      category_id: form.category_id || null,
      image_url: form.image_url,
      status: form.status,
    };
    try {
      if (form.id) {
        await vendorFetch(`/api/vendor/products/${form.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await vendorFetch('/api/vendor/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      await load();
      setShowForm(false);
    } catch (err: any) {
      setFormError(err?.message || 'Could not save the product.');
    } finally {
      setSaving(false);
    }
  };

  const archive = async (p: ProductRow) => {
    if (!confirm(`Archive "${p.name}"? It will be hidden from the market.`)) return;
    try {
      await vendorFetch(`/api/vendor/products/${p.id}`, { method: 'DELETE' });
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not archive the product.');
    }
  };

  const inputClass =
    'w-full px-3.5 py-2.5 rounded-xl border border-ui-200 text-sm text-ui-900 focus:outline-none focus:ring-2 focus:ring-brand-deep/20 focus:border-brand-deep';

  if (loading) return <p className="py-16 text-center text-sm text-ui-500">Loading products…</p>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black tracking-tight text-ui-900">Products</h1>
          <p className="text-sm text-ui-500">{products.length} item(s) in your shop.</p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-deep text-brand-ivory text-sm font-bold hover:bg-brand-forest transition-colors cursor-pointer"
        >
          <i className="ri-add-line" /> Add product
        </button>
      </div>

      {error && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{error}</div>}

      {/* Form panel */}
      {showForm && (
        <form onSubmit={save} className="bg-white rounded-2xl border border-ui-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-ui-900">{form.id ? 'Edit product' : 'New product'}</h2>
            <button type="button" onClick={() => setShowForm(false)} className="text-ui-400 hover:text-ui-700 cursor-pointer">
              <i className="ri-close-line text-lg" />
            </button>
          </div>

          {formError && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{formError}</div>}

          <div>
            <label className="block text-xs font-bold text-ui-700 mb-1.5">Name</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} />
          </div>

          <div>
            <label className="block text-xs font-bold text-ui-700 mb-1.5">Description</label>
            <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputClass} />
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-ui-700 mb-1.5">Price (GH₵)</label>
              <input required type="number" min="0" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-bold text-ui-700 mb-1.5">Compare at (optional)</label>
              <input type="number" min="0" step="0.01" value={form.compare_at_price} onChange={(e) => setForm({ ...form, compare_at_price: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-bold text-ui-700 mb-1.5">Stock</label>
              <input type="number" min="0" step="1" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className={inputClass} />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-ui-700 mb-1.5">Category</label>
              <select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className={inputClass}>
                <option value="">Uncategorised</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-ui-700 mb-1.5">Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputClass}>
                <option value="active">Active (live)</option>
                <option value="draft">Draft (hidden)</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-ui-700">Product Image</label>
            <div className="flex flex-wrap items-center gap-3">
              {form.image_url && (
                <div className="w-16 h-16 rounded-xl overflow-hidden bg-ui-100 border border-ui-200 flex-shrink-0">
                  <ProductThumb src={form.image_url} sizes="64px" />
                </div>
              )}
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-ui-200 bg-ui-50 hover:bg-ui-100 text-xs font-bold text-ui-800 cursor-pointer transition-colors">
                <i className={uploadingImage ? 'ri-loader-4-line animate-spin' : 'ri-upload-2-line'} />
                {uploadingImage ? 'Uploading…' : 'Upload photo'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handleImageUpload}
                  disabled={uploadingImage}
                  className="hidden"
                />
              </label>
              <input
                value={form.image_url}
                onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                placeholder="Or paste image URL (https://…)"
                className={`${inputClass} flex-1 min-w-[200px]`}
              />
            </div>
          </div>

          <div className="flex gap-3 pt-1">
            <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-brand-deep text-brand-ivory text-sm font-bold hover:bg-brand-forest transition-colors disabled:opacity-60 cursor-pointer">
              {saving ? 'Saving…' : form.id ? 'Save changes' : 'Create product'}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="px-5 py-2.5 rounded-xl border border-ui-200 text-ui-700 text-sm font-bold hover:bg-ui-50 transition-colors cursor-pointer">
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* List */}
      <div className="bg-white rounded-2xl border border-ui-200 overflow-hidden">
        {products.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-ui-500">No products yet. Add your first item.</p>
        ) : (
          <ul className="divide-y divide-ui-100">
            {products.map((p) => (
              <li key={p.id} className="flex items-center gap-4 px-4 py-3">
                <div className="w-14 h-14 rounded-xl overflow-hidden bg-ui-100 flex-shrink-0 border border-ui-200">
                  <ProductThumb src={p.image_url} sizes="56px" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-ui-900 truncate">{p.name}</p>
                  <p className="text-xs text-ui-500">
                    {p.category_name || 'Uncategorised'} · {p.quantity} in stock
                  </p>
                </div>
                <div className="hidden sm:block text-right">
                  <p className="text-sm font-bold text-ui-900">{cedis(p.price)}</p>
                  <span className={`text-[10px] font-black uppercase tracking-wide ${p.status === 'active' ? 'text-emerald-600' : 'text-ui-400'}`}>
                    {p.status}
                  </span>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button onClick={() => openEdit(p)} className="w-9 h-9 flex items-center justify-center rounded-lg text-ui-500 hover:text-brand-deep hover:bg-ui-100 cursor-pointer" title="Edit">
                    <i className="ri-edit-line" />
                  </button>
                  <button onClick={() => archive(p)} className="w-9 h-9 flex items-center justify-center rounded-lg text-ui-500 hover:text-red-600 hover:bg-red-50 cursor-pointer" title="Archive">
                    <i className="ri-archive-line" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
