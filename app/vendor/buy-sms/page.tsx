'use client';

import { useState } from 'react';
import { cedis } from '@/lib/admin-fetch';

const SMS_PACKS = [
  { id: 'starter', name: 'Starter Pack', units: 100, price: 20, desc: 'Ideal for new campus shops' },
  { id: 'growth', name: 'Growth Pack', units: 500, price: 85, desc: 'Most popular for active sellers' },
  { id: 'pro', name: 'Campus Pro Pack', units: 1500, price: 220, desc: 'Best rate for high-volume vendors' },
];

export default function VendorBuySmsPage() {
  const [selected, setSelected] = useState(SMS_PACKS[1].id);
  const [requested, setRequested] = useState<string | null>(null);

  const chosen = SMS_PACKS.find((p) => p.id === selected) || SMS_PACKS[1];

  const handleRequest = () => {
    setRequested(`Request noted for ${chosen.name} (${chosen.units} SMS — ${cedis(chosen.price)}). Our campus team will activate your SMS credits shortly.`);
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-black tracking-tight text-ui-900">Buy SMS</h1>
        <p className="text-sm text-ui-500">Top up SMS credits to send instant order &amp; delivery updates to KTU buyers.</p>
      </div>

      {requested && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3">
          {requested}
        </div>
      )}

      <div className="grid sm:grid-cols-3 gap-4">
        {SMS_PACKS.map((pack) => {
          const active = selected === pack.id;
          return (
            <button
              key={pack.id}
              type="button"
              onClick={() => setSelected(pack.id)}
              className={`text-left rounded-2xl border p-5 transition-all cursor-pointer ${
                active
                  ? 'bg-brand-deep text-white border-brand-deep shadow-lg'
                  : 'bg-white text-ui-900 border-ui-200 hover:border-brand-deep/40'
              }`}
            >
              <p className={`text-xs font-bold uppercase tracking-wider ${active ? 'text-brand-gold' : 'text-ui-500'}`}>
                {pack.name}
              </p>
              <p className="text-2xl font-black mt-2">{pack.units.toLocaleString()} SMS</p>
              <p className={`text-sm font-bold mt-1 ${active ? 'text-white/90' : 'text-brand-deep'}`}>
                {cedis(pack.price)}
              </p>
              <p className={`text-xs mt-3 ${active ? 'text-white/75' : 'text-ui-500'}`}>{pack.desc}</p>
            </button>
          );
        })}
      </div>

      <div className="bg-white rounded-2xl border border-ui-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-sm font-bold text-ui-900">Selected: {chosen.name} ({chosen.units} SMS)</p>
          <p className="text-xs text-ui-500">Total payable: {cedis(chosen.price)}</p>
        </div>
        <button
          type="button"
          onClick={handleRequest}
          className="px-5 py-2.5 rounded-xl bg-brand-deep text-white text-sm font-bold hover:bg-brand-forest transition-colors cursor-pointer"
        >
          Request SMS top-up
        </button>
      </div>
    </div>
  );
}
