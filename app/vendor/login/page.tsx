'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';

export default function VendorLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password });
      if (authError) throw authError;

      if (data.session) {
        document.cookie = `sb-access-token=${data.session.access_token}; path=/; max-age=${60 * 60 * 24 * 7}; SameSite=Lax; Secure`;
        document.cookie = `sb-refresh-token=${data.session.refresh_token}; path=/; max-age=${60 * 60 * 24 * 30}; SameSite=Lax; Secure`;
        router.push('/vendor');
        router.refresh();
      }
    } catch (err: any) {
      setError(err?.message || 'Login failed');
      setIsLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-brand-deep px-4 py-12">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="w-12 h-12 rounded-xl bg-brand-gold text-brand-deep flex items-center justify-center font-black text-lg mx-auto mb-4">
            KTU
          </div>
          <h1 className="text-2xl font-black tracking-tight text-brand-ivory">KTU MARKET</h1>
          <p className="text-[10px] font-black tracking-[0.4em] uppercase text-brand-gold mt-1">Vendor sign in</p>
        </div>

        <form onSubmit={handleLogin} className="bg-white rounded-2xl shadow-2xl p-6 sm:p-8 space-y-4">
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="email" className="block text-xs font-bold text-ui-700 mb-1.5">Email</label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@ktu.edu.gh"
              className="w-full px-3.5 py-2.5 rounded-xl border border-ui-200 text-sm text-ui-900 focus:outline-none focus:ring-2 focus:ring-brand-deep/20 focus:border-brand-deep"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-bold text-ui-700 mb-1.5">Password</label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password"
                className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-ui-200 text-sm text-ui-900 focus:outline-none focus:ring-2 focus:ring-brand-deep/20 focus:border-brand-deep"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-ui-400 hover:text-ui-700"
              >
                <i className={showPassword ? 'ri-eye-off-line' : 'ri-eye-line'} />
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3 rounded-xl bg-brand-deep text-brand-ivory font-bold text-sm hover:bg-brand-forest transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isLoading ? 'Signing in…' : 'Sign in to my shop'}
          </button>

          <p className="text-center text-sm text-ui-600 pt-1">
            New to KTU MARKET?{' '}
            <Link href="/vendor/register" className="font-bold text-brand-deep hover:underline">
              Open a shop
            </Link>
          </p>
        </form>

        <p className="text-center text-[11px] text-brand-cream/50 mt-6">
          Shopping instead?{' '}
          <Link href="/" className="text-brand-gold hover:underline">Go to the market</Link>
        </p>
      </div>
    </main>
  );
}
