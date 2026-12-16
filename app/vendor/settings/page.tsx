'use client';

import { useEffect, useState } from 'react';
import { vendorFetch } from '@/lib/vendor-fetch';

interface VendorDetail {
  shop_name: string;
  slug: string;
  description: string | null;
  logo_url: string | null;
  banner_url: string | null;
  phone: string | null;
  email: string | null;
  faculty: string | null;
  status: string;
}

export default function VendorSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [slug, setSlug] = useState('');
  const [form, setForm] = useState({
    shop_name: '',
    description: '',
    phone: '',
    faculty: '',
    logo_url: '',
    banner_url: '',
  });

  useEffect(() => {
    (async () => {
      try {
        const { vendor } = await vendorFetch<{ vendor: VendorDetail | null }>('/api/vendor/profile');
        if (vendor) {
          setSlug(vendor.slug);
          setForm({
            shop_name: vendor.shop_name || '',
            description: vendor.description || '',
            phone: vendor.phone || '',
            faculty: vendor.faculty || '',
            logo_url: vendor.logo_url || '',
            banner_url: vendor.banner_url || '',
          });
        }
      } catch (err: any) {
        setError(err?.message || 'Could not load your shop.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      await vendorFetch('/api/vendor/profile', { method: 'PATCH', body: JSON.stringify(form) });
      setSaved(true);
    } catch (err: any) {
      setError(err?.message || 'Could not save your shop.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full px-3.5 py-2.5 rounded-xl border border-ui-200 text-sm text-ui-900 focus:outline-none focus:ring-2 focus:ring-brand-deep/20 focus:border-brand-deep';

  if (loading) return <p className="py-16 text-center text-sm text-ui-500">Loading shop settings…</p>;

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-xl font-black tracking-tight text-ui-900">Shop settings</h1>
        <p className="text-sm text-ui-500">How your shop appears to students in the market.</p>
      </div>

      <form onSubmit={save} className="bg-white rounded-2xl border border-ui-200 p-5 space-y-4">
        {error && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{error}</div>}
        {saved && <div className="rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-700 text-sm px-4 py-3">Shop saved.</div>}

        <div>
          <label className="block text-xs font-bold text-ui-700 mb-1.5">Shop name</label>
          <input required value={form.shop_name} onChange={(e) => setForm({ ...form, shop_name: e.target.value })} className={inputClass} />
          <p className="text-[11px] text-ui-400 mt-1">Shop link: /shops/{slug || '…'}</p>
        </div>

        <div>
          <label className="block text-xs font-bold text-ui-700 mb-1.5">Description</label>
          <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputClass} />
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-ui-700 mb-1.5">Phone</label>
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-bold text-ui-700 mb-1.5">Faculty / area</label>
            <input value={form.faculty} onChange={(e) => setForm({ ...form, faculty: e.target.value })} className={inputClass} />
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-ui-700 mb-1.5">Logo URL</label>
            <input value={form.logo_url} onChange={(e) => setForm({ ...form, logo_url: e.target.value })} placeholder="https://…" className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-bold text-ui-700 mb-1.5">Banner URL</label>
            <input value={form.banner_url} onChange={(e) => setForm({ ...form, banner_url: e.target.value })} placeholder="https://…" className={inputClass} />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-xl bg-brand-deep text-brand-ivory text-sm font-bold hover:bg-brand-forest transition-colors disabled:opacity-60 cursor-pointer"
        >
          {saving ? 'Saving…' : 'Save shop'}
        </button>
      </form>
    </div>
  );
}
