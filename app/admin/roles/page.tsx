'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { adminFetch } from '@/lib/admin-fetch';
import { ADMIN_SCREENS, type AdminScreen, type StaffPermissions } from '@/lib/admin-permissions';

const GROUP_ORDER: AdminScreen['group'][] = ['Sell', 'Catalog', 'Customers', 'Reports', 'Team', 'Store'];

export default function RolesPage() {
  const [permissions, setPermissions] = useState<StaffPermissions | null>(null);
  const [saved, setSaved] = useState<StaffPermissions | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    adminFetch<{ permissions: StaffPermissions }>('/api/admin/roles')
      .then((data) => {
        setPermissions(data.permissions);
        setSaved(data.permissions);
      })
      .catch((err) => {
        setLoadFailed(true);
        setNotice({ kind: 'error', text: err instanceof Error && err.message ? err.message : 'Could not load staff access.' });
      });
  }, []);

  const groups = useMemo(
    () => GROUP_ORDER.map((group) => ({ group, screens: ADMIN_SCREENS.filter((s) => s.group === group) })),
    []
  );
  const dirty = JSON.stringify(permissions) !== JSON.stringify(saved);
  const grantedCount = permissions ? Object.values(permissions).filter(Boolean).length : 0;
  const grantableCount = ADMIN_SCREENS.filter((s) => !s.adminOnly).length;

  async function save() {
    if (!permissions) return;
    setSaving(true);
    setNotice(null);
    try {
      const data = await adminFetch<{ permissions: StaffPermissions; message: string }>('/api/admin/roles', {
        method: 'PUT',
        body: JSON.stringify({ permissions }),
      });
      setPermissions(data.permissions);
      setSaved(data.permissions);
      setNotice({ kind: 'ok', text: data.message });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Could not save.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Roles &amp; access</h1>
          <p className="text-gray-600 mt-1">
            Choose which screens staff can open. To add people, or change one person&apos;s screens, go to{' '}
            <Link href="/admin/staff" className="font-medium text-slate-700 hover:underline">Staff</Link>.
          </p>
        </div>
        <button
          onClick={save}
          disabled={!dirty || saving}
          className="rounded-lg bg-slate-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 self-start"
        >
          {saving ? 'Saving…' : dirty || !permissions ? 'Save access' : 'Saved'}
        </button>
      </div>

      {notice && (
        <div className={`p-4 rounded-lg text-sm border ${notice.kind === 'ok' ? 'bg-green-50 border-green-100 text-green-800' : 'bg-red-50 border-red-100 text-red-800'}`}>
          {notice.text}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl bg-slate-700 p-5 text-white">
          <p className="flex items-center gap-2 font-semibold"><i className="ri-vip-crown-line" /> Admin</p>
          <p className="mt-1 text-sm text-slate-100">Opens every screen, including staff, roles, activity and supplier costs. This cannot be limited.</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
          <p className="flex items-center gap-2 font-semibold text-slate-900"><i className="ri-user-line" /> Staff</p>
          <p className="mt-1 text-sm text-slate-900/80">
            {permissions ? `Opens ${grantedCount} of ${grantableCount} screens, unless a person has their own screens set on the Staff page. ` : ''}
            Sales they ring up and changes they make show under their name.
          </p>
        </div>
      </div>

      {!permissions ? (
        loadFailed ? null : <p className="py-12 text-center text-gray-500">Loading…</p>
      ) : (
        <div className="space-y-4">
          {groups.map(({ group, screens }) => (
            <section key={group} className="rounded-2xl border border-gray-200 bg-white">
              <h2 className="border-b border-gray-100 px-5 py-3 text-xs font-semibold uppercase tracking-wider text-gray-500">{group}</h2>
              <ul className="divide-y divide-gray-100">
                {screens.map((screen) => {
                  const on = screen.adminOnly ? false : permissions[screen.key] === true;
                  return (
                    <li key={screen.key} className="flex items-center justify-between gap-4 px-5 py-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${on ? 'bg-slate-100 text-slate-700' : 'bg-gray-100 text-gray-400'}`}>
                          <i className={screen.icon} />
                        </span>
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900">{screen.title}</p>
                          <p className="text-sm text-gray-500 truncate">{screen.description}</p>
                        </div>
                      </div>
                      {screen.adminOnly ? (
                        <span className="shrink-0 rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-500">
                          <i className="ri-lock-line mr-1" />Admin only
                        </span>
                      ) : (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label={`Staff can open ${screen.title}`}
                          onClick={() => setPermissions({ ...permissions, [screen.key]: !on })}
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${on ? 'bg-slate-700' : 'bg-gray-300'}`}
                        >
                          <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
