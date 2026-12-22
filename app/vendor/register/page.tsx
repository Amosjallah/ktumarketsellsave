'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';

const FACULTIES = [
  'Applied Sciences',
  'Engineering',
  'Business',
  'Health Sciences',
  'Arts & Social Sciences',
  'Computing & Informatics',
  'Other',
];

export default function VendorRegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    ownerName: '',
    shopName: '',
    email: '',
    password: '',
    phone: '',
    whatsappPhone: '',
    faculty: FACULTIES[0],
    description: '',
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const res = await fetch('/api/vendor/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Could not create your shop');

      // Persist the session in the browser just like a normal sign-in.
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: form.email,
        password: form.password,
      });
      if (authError) throw authError;

      if (data.session) {
        document.cookie = `sb-access-token=${data.session.access_token}; path=/; max-age=${60 * 60 * 24 * 7}; SameSite=Lax; Secure`;
        document.cookie = `sb-refresh-token=${data.session.refresh_token}; path=/; max-age=${60 * 60 * 24 * 30}; SameSite=Lax; Secure`;
      }
      if (json?.whatsappChannelUrl) {
        window.open(json.whatsappChannelUrl, '_blank', 'noopener,noreferrer');
      }
      router.push('/vendor');
      router.refresh();
    } catch (err: any) {
      setError(err?.message || 'Could not create your shop');
      setIsLoading(false);
    }
  };

  const inputClass =
    'w-full px-3.5 py-2.5 rounded-xl border border-ui-200 text-sm text-ui-900 focus:outline-none focus:ring-2 focus:ring-brand-deep/20 focus:border-brand-deep';

  return (
    <main className="min-h-screen flex items-center justify-center bg-brand-deep px-4 py-12">
      <div className="w-full max-w-lg">
        <div className="text-center mb-8">
          <div className="w-12 h-12 rounded-xl bg-brand-gold text-brand-deep flex items-center justify-center font-black text-lg mx-auto mb-4">
            KTU
          </div>
          <h1 className="text-2xl font-black tracking-tight text-brand-ivory">Open a shop on KTU MARKET</h1>
          <p className="text-[11px] text-brand-cream/70 mt-2">
            Create your seller account and start uploading &amp; managing your products right away.
          </p>
          <div className="mt-4 inline-flex rounded-full bg-white/10 p-1 text-xs font-bold">
            <Link
              href="/auth/signup"
              className="px-4 py-1.5 rounded-full text-brand-cream/80 hover:text-white transition-colors"
            >
              Register as Buyer
            </Link>
            <span className="px-4 py-1.5 rounded-full bg-brand-gold text-brand-deep">
              Register as Seller
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="bg-white rounded-2xl shadow-2xl p-6 sm:p-8 space-y-4">
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">
              {error}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ownerName" className="block text-xs font-bold text-ui-700 mb-1.5">Your full name</label>
              <input id="ownerName" required value={form.ownerName} onChange={set('ownerName')} placeholder="e.g. Kwame Mensah" className={inputClass} />
            </div>
            <div>
              <label htmlFor="shopName" className="block text-xs font-bold text-ui-700 mb-1.5">Shop name</label>
              <input id="shopName" required value={form.shopName} onChange={set('shopName')} placeholder="e.g. Kwame's Textbooks" className={inputClass} />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="email" className="block text-xs font-bold text-ui-700 mb-1.5">Email</label>
              <input id="email" type="email" required value={form.email} onChange={set('email')} placeholder="you@ktu.edu.gh" className={inputClass} />
            </div>
            <div>
              <label htmlFor="password" className="block text-xs font-bold text-ui-700 mb-1.5">Password</label>
              <input id="password" type="password" required minLength={8} value={form.password} onChange={set('password')} placeholder="At least 8 characters" className={inputClass} />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="phone" className="block text-xs font-bold text-ui-700 mb-1.5">Phone / MoMo number</label>
              <input id="phone" required value={form.phone} onChange={set('phone')} placeholder="055 000 0000" className={inputClass} />
              <p className="text-[11px] text-ui-500 mt-1">For calls and Mobile Money payouts when orders are confirmed.</p>
            </div>
            <div>
              <label htmlFor="whatsappPhone" className="block text-xs font-bold text-ui-700 mb-1.5">WhatsApp number</label>
              <input id="whatsappPhone" required value={form.whatsappPhone} onChange={set('whatsappPhone')} placeholder="055 000 0000" className={inputClass} />
              <p className="text-[11px] text-ui-500 mt-1">You will be added straight to the Sellers WhatsApp Channel.</p>
            </div>
          </div>

          <div>
            <label htmlFor="faculty" className="block text-xs font-bold text-ui-700 mb-1.5">Faculty / area</label>
            <select id="faculty" value={form.faculty} onChange={set('faculty')} className={inputClass}>
              {FACULTIES.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>

          <div>
            <label htmlFor="description" className="block text-xs font-bold text-ui-700 mb-1.5">What will you sell? (optional)</label>
            <textarea id="description" rows={3} value={form.description} onChange={set('description')} placeholder="Tell students what your shop is about" className={inputClass} />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3 rounded-xl bg-brand-deep text-brand-ivory font-bold text-sm hover:bg-brand-forest transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isLoading ? 'Creating your shop…' : 'Create my shop'}
          </button>

          <p className="text-center text-sm text-ui-600 pt-1">
            Already selling here?{' '}
            <Link href="/vendor/login" className="font-bold text-brand-deep hover:underline">Sign in</Link>
          </p>
        </form>
      </div>
    </main>
  );
}
