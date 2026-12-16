'use client';

import { useEffect, useState } from 'react';
import { vendorFetch } from '@/lib/vendor-fetch';

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  message: string;
  read_at: string | null;
  created_at: string;
}

export default function VendorNotificationsPage() {
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    const res = await vendorFetch<{ notifications: NotificationRow[]; unreadCount: number }>(
      '/api/vendor/notifications'
    );
    setItems(res.notifications || []);
    setUnreadCount(Number(res.unreadCount || 0));
  };

  useEffect(() => {
    (async () => {
      try {
        await load();
      } catch (err: any) {
        setError(err?.message || 'Could not load notifications.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const markRead = async (id: string) => {
    await vendorFetch('/api/vendor/notifications', {
      method: 'PATCH',
      body: JSON.stringify({ id }),
    });
    await load();
    window.dispatchEvent(new Event('vendor-notifications-updated'));
  };

  const markAllRead = async () => {
    await vendorFetch('/api/vendor/notifications', {
      method: 'PATCH',
      body: JSON.stringify({ markAll: true }),
    });
    await load();
    window.dispatchEvent(new Event('vendor-notifications-updated'));
  };

  if (loading) return <p className="py-16 text-center text-sm text-ui-500">Loading notifications…</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black tracking-tight text-ui-900">Notifications</h1>
          <p className="text-sm text-ui-500">{unreadCount} unread alert(s) for your shop.</p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={markAllRead}
            className="px-4 py-2 rounded-xl bg-ui-950 text-white text-xs font-bold hover:bg-brand-deep transition-colors cursor-pointer"
          >
            Mark all as read
          </button>
        )}
      </div>

      {error && <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-4 py-3">{error}</div>}

      <div className="bg-white rounded-2xl border border-ui-200 overflow-hidden">
        {items.length === 0 ? (
          <div className="px-5 py-12 text-center space-y-2">
            <p className="text-sm font-semibold text-ui-700">No notifications yet</p>
            <p className="text-xs text-ui-500">New order alerts and shop updates will appear here.</p>
          </div>
        ) : (
          <ul className="divide-y divide-ui-100">
            {items.map((n) => (
              <li
                key={n.id}
                className={`p-4 sm:p-5 flex items-start justify-between gap-4 ${
                  !n.read_at ? 'bg-brand-cream/40' : ''
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    {!n.read_at && <span className="w-2 h-2 rounded-full bg-red-600 flex-shrink-0" />}
                    <p className="text-sm font-bold text-ui-900">{n.title}</p>
                  </div>
                  <p className="text-xs text-ui-600">{n.message}</p>
                  <p className="text-[11px] text-ui-400">{new Date(n.created_at).toLocaleString()}</p>
                </div>
                {!n.read_at && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="px-3 py-1.5 rounded-lg border border-ui-200 text-xs font-bold text-ui-700 hover:bg-ui-100 flex-shrink-0 cursor-pointer"
                  >
                    Mark read
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
