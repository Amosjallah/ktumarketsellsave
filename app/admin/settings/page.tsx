'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import PayHalfSwitch from '@/components/admin/PayHalfSwitch';
import OrderAlertsCard from '@/components/admin/OrderAlertsCard';

/**
 * Shop settings: the on/off choices the owner changes now and then.
 * Order alerts are per device, so staff see that part too; the checkout
 * choice belongs to the owner.
 */
export default function ShopSettingsPage() {
  const [role, setRole] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user?.id) return;
      const { data } = await supabase.from('profiles').select('role').eq('id', session.user.id).maybeSingle();
      if (active) setRole(data?.role || null);
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-ui-900">Shop settings</h1>
        <p className="mt-1 text-ui-500">Switch checkout options and order alerts on or off.</p>
      </div>

      {role === 'admin' && (
        <section aria-label="Checkout" className="rounded-2xl border border-ui-200 bg-white p-5">
          <PayHalfSwitch />
        </section>
      )}

      <section aria-label="Order alerts" className="rounded-2xl border border-ui-200 bg-white p-5">
        <OrderAlertsCard />
      </section>
    </div>
  );
}
