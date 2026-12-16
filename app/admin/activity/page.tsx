'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { adminFetch, cedis } from '@/lib/admin-fetch';
import { paymentMethodLabel } from '@/lib/payments';

type TeamMember = { id: string; name: string; role: string };
type Entry = {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: ({ label?: string | null; fields?: string[]; changes?: Record<string, unknown>; count?: number } & Record<string, any>) | null;
  created_at: string;
  who: string;
  role: string | null;
};
type Sale = {
  id: string;
  product_name: string;
  variant_name: string | null;
  quantity: number;
  total: number;
  order_id: string;
  order_number: string;
  created_at: string;
  payment_status: string;
  payment_method: string | null;
  sold_by: string;
};

const THINGS: Record<string, string> = {
  order: 'order',
  product: 'product',
  orders: 'order',
  order_items: 'order item',
  products: 'product',
  product_variants: 'product option',
  product_images: 'product photo',
  categories: 'category',
  coupons: 'coupon',
  customers: 'customer',
  reviews: 'review',
  site_settings: 'store setting',
  store_modules: 'module',
  blog_posts: 'blog post',
  product_costs: 'supplier cost',
  staff: 'team member',
  roles: 'staff access',
  discounts: 'discount',
  notifications: 'notification',
};

const VERBS: Record<string, { word: string; icon: string; tone: string }> = {
  create: { word: 'added', icon: 'ri-add-line', tone: 'bg-green-50 text-green-700' },
  update: { word: 'changed', icon: 'ri-edit-line', tone: 'bg-slate-50 text-slate-700' },
  delete: { word: 'deleted', icon: 'ri-delete-bin-line', tone: 'bg-red-50 text-red-700' },
  invite: { word: 'invited', icon: 'ri-user-add-line', tone: 'bg-green-50 text-green-700' },
  promote: { word: 'gave admin access to', icon: 'ri-user-star-line', tone: 'bg-green-50 text-green-700' },
  remove: { word: 'removed', icon: 'ri-user-unfollow-line', tone: 'bg-red-50 text-red-700' },
  apply: { word: 'applied', icon: 'ri-percent-line', tone: 'bg-slate-50 text-slate-700' },
  restore: { word: 'ended', icon: 'ri-arrow-go-back-line', tone: 'bg-gray-100 text-gray-700' },
  mark_paid: { word: 'marked paid', icon: 'ri-money-dollar-circle-line', tone: 'bg-green-50 text-green-700' },
};

const STATUS_WORDS: Record<string, string> = { shipped: 'packaged' };
const statusWord = (value: unknown) => STATUS_WORDS[String(value)] || String(value ?? '').replace(/_/g, ' ');

/** Entries the POS, Orders and Products screens write themselves (they use their own action names). */
function describeScreenAction(entry: Entry) {
  const d = entry.details || {};
  if (entry.action === 'pos_sale' || entry.action === 'pos_sale_pending') {
    const pending = entry.action === 'pos_sale_pending';
    const items = Array.isArray(d.items)
      ? d.items.map((i: any) => `${i.quantity} × ${i.name}`).join(', ')
      : '';
    return {
      verb: {
        word: pending ? 'started a Mobile Money sale at the till' : 'made a sale at the till',
        icon: 'ri-store-3-line',
        tone: pending ? 'bg-slate-50 text-slate-700' : 'bg-green-50 text-green-700',
      },
      text: `${pending ? 'started a Mobile Money sale at the till' : 'made a sale at the till'}${d.order_number ? ` (${d.order_number})` : ''}`,
      changes: [d.total != null ? cedis(Number(d.total)) : '', d.payment_method ? `paid by ${paymentMethodLabel(d.payment_method)}` : '', items]
        .filter(Boolean)
        .join(' · '),
    };
  }
  if (entry.action === 'order_status') {
    const verb = { word: 'changed', icon: 'ri-edit-line', tone: 'bg-slate-50 text-slate-700' };
    if (Array.isArray(d.orders)) {
      return {
        verb,
        text: `marked ${d.orders.length} order${d.orders.length === 1 ? '' : 's'} as ${statusWord(d.status)}`,
        changes: d.orders.map((o: any) => o.order_number).filter(Boolean).join(', '),
      };
    }
    return {
      verb,
      text: `updated order${d.order_number ? ` ${d.order_number}` : ''}`,
      changes: d.from === d.to ? `status ${statusWord(d.to)} (notes or tracking saved)` : `status ${statusWord(d.from)} → ${statusWord(d.to)}`,
    };
  }
  if (entry.action === 'product_delete') {
    return {
      verb: VERBS.delete,
      text: `deleted product${d.name ? ` “${d.name}”` : ''}`,
      changes: '',
    };
  }
  return null;
}

function describe(entry: Entry) {
  const screenAction = describeScreenAction(entry);
  if (screenAction) return screenAction;
  const verb = VERBS[entry.action] || { word: entry.action, icon: 'ri-flashlight-line', tone: 'bg-gray-100 text-gray-700' };
  const thing = THINGS[entry.entity_type] || entry.entity_type.replace(/_/g, ' ');
  const label = entry.details?.label;
  const changes = Object.entries(entry.details?.changes || {})
    .map(([k, v]) => `${k.replace(/_/g, ' ')} → ${String(v)}`)
    .join(', ');
  return { verb, text: `${verb.word} ${thing}${label ? ` “${label}”` : ''}`, changes };
}

function link(entry: Entry): string | null {
  if (!entry.entity_id) return null;
  if (entry.entity_type === 'orders' || entry.entity_type === 'order') return `/admin/orders/${entry.entity_id}`;
  // A deleted product has no page to open.
  if (entry.action === 'product_delete' || entry.action === 'delete') return null;
  if (entry.entity_type === 'products' || entry.entity_type === 'product') return `/admin/products/${entry.entity_id}`;
  return null;
}

/** The till, Orders and Products screens save the person's name with the entry, so it survives a deleted account. */
function whoDid(entry: Entry) {
  const saved = entry.details?.actor_name;
  if (entry.who === 'Removed user' && typeof saved === 'string' && saved.trim()) return `${saved.trim()} (removed)`;
  return entry.who;
}

function when(iso: string) {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' });
}

function ActivityView() {
  const router = useRouter();
  const params = useSearchParams();
  const user = params.get('user') || '';
  const view = params.get('view') === 'sales' ? 'sales' : 'activity';

  const [team, setTeam] = useState<TeamMember[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    async (nextPage: number) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ view, page: String(nextPage) });
        if (user) qs.set('user', user);
        const data = await adminFetch<{ team: TeamMember[]; activity?: Entry[]; sales?: Sale[]; hasMore: boolean }>(
          `/api/admin/activity?${qs}`
        );
        setTeam(data.team);
        setHasMore(data.hasMore);
        if (view === 'sales') setSales((prev) => (nextPage ? [...prev, ...(data.sales || [])] : data.sales || []));
        else setEntries((prev) => (nextPage ? [...prev, ...(data.activity || [])] : data.activity || []));
        setPage(nextPage);
        setError('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load activity.');
      } finally {
        setLoading(false);
      }
    },
    [user, view]
  );

  useEffect(() => {
    load(0);
  }, [load]);

  function setFilter(next: { user?: string; view?: string }) {
    const qs = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v) qs.set(k, v);
      else qs.delete(k);
    }
    router.replace(`/admin/activity?${qs}`);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">Staff activity</h1>
        <p className="text-gray-600 mt-1">Till sales, order updates, deleted products and team changes. Also who sold each item.</p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-1">
          {[
            { key: 'activity', label: 'All activity', icon: 'ri-history-line' },
            { key: 'sales', label: 'Sales by staff', icon: 'ri-store-3-line' },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setFilter({ view: tab.key === 'activity' ? '' : tab.key })}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${view === tab.key ? 'bg-slate-700 text-white' : 'text-gray-600 hover:text-gray-900'}`}
            >
              <i className={tab.icon} /> {tab.label}
            </button>
          ))}
        </div>
        <select
          value={user}
          onChange={(e) => setFilter({ user: e.target.value })}
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-slate-600 focus:ring-slate-600"
          aria-label="Filter by team member"
        >
          <option value="">Everyone</option>
          {team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} ({m.role})
            </option>
          ))}
        </select>
      </div>

      {error && <div className="p-4 rounded-lg bg-red-50 text-red-800 text-sm border border-red-100">{error}</div>}

      <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
        {view === 'activity' ? (
          entries.length === 0 && !loading ? (
            <p className="p-12 text-center text-gray-500">
              {user ? 'Nothing recorded for this person yet.' : 'No activity recorded yet. Changes made from now on will show here.'}
            </p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {entries.map((entry) => {
                const { verb, text, changes } = describe(entry);
                const href = link(entry);
                return (
                  <li key={entry.id} className="flex gap-4 px-5 py-4">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${verb.tone}`}>
                      <i className={verb.icon} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-gray-900">
                        <span className="font-semibold">{whoDid(entry)}</span>
                        {entry.role === 'staff' && <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-800">staff</span>}{' '}
                        {href ? <Link href={href} className="text-slate-700 hover:underline">{text}</Link> : text}
                      </p>
                      {changes && <p className="mt-0.5 text-xs text-gray-500">{changes}</p>}
                    </div>
                    <time className="shrink-0 text-xs text-gray-500 tabular-nums">{when(entry.created_at)}</time>
                  </li>
                );
              })}
            </ul>
          )
        ) : sales.length === 0 && !loading ? (
          <p className="p-12 text-center text-gray-500">{user ? 'No till sales by this person yet.' : 'No till sales yet.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-gray-500">
                <tr>
                  <th className="px-5 py-3 font-medium">When</th>
                  <th className="px-5 py-3 font-medium">Item</th>
                  <th className="px-5 py-3 font-medium text-right">Qty</th>
                  <th className="px-5 py-3 font-medium text-right">Amount</th>
                  <th className="px-5 py-3 font-medium">Sold by</th>
                  <th className="px-5 py-3 font-medium">Order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {sales.map((sale) => (
                  <tr key={sale.id}>
                    <td className="px-5 py-3 text-gray-600 tabular-nums whitespace-nowrap">{when(sale.created_at)}</td>
                    <td className="px-5 py-3 font-medium text-gray-900">
                      {sale.product_name}
                      {sale.variant_name && <span className="ml-1 text-gray-500 font-normal">· {sale.variant_name}</span>}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums">{sale.quantity}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{cedis(sale.total)}</td>
                    <td className="px-5 py-3">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800">
                        <i className="ri-user-line" /> {sale.sold_by}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <Link href={`/admin/orders/${sale.order_id}`} className="text-slate-700 hover:underline">{sale.order_number}</Link>
                      {sale.payment_status !== 'paid' && <span className="ml-2 text-xs text-gray-500">({sale.payment_status})</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {loading && <p className="p-6 text-center text-sm text-gray-500">Loading…</p>}
        {hasMore && !loading && (
          <div className="border-t border-gray-100 p-4 text-center">
            <button onClick={() => load(page + 1)} className="text-sm font-semibold text-slate-700 hover:text-slate-900">
              Show more
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ActivityPage() {
  return (
    <Suspense fallback={<p className="py-12 text-center text-gray-500">Loading…</p>}>
      <ActivityView />
    </Suspense>
  );
}
