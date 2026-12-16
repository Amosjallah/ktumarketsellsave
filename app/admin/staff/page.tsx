'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { adminFetch, cedis } from '@/lib/admin-fetch';
import { ADMIN_SCREENS, blankStaffPermissions, type StaffPermissions } from '@/lib/admin-permissions';

type Member = {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  role: 'admin' | 'staff';
  created_at: string;
  last_sign_in_at: string | null;
  sales: number;
  revenue: number;
  actions_today: number;
  screens: StaffPermissions;
};

type Form = { id?: string; email: string; fullName: string; phone: string; role: 'admin' | 'staff'; password: string; screens: StaffPermissions };

const EMPTY: Form = { email: '', fullName: '', phone: '', role: 'staff', password: '', screens: blankStaffPermissions() };

function lastSeen(iso: string | null) {
  if (!iso) return 'Never signed in';
  return `Last signed in ${new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
}

export default function StaffPage() {
  const [members, setMembers] = useState<Member[]>([]);
  const [me, setMe] = useState('');
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [formError, setFormError] = useState('');
  const [removeError, setRemoveError] = useState('');
  const [removeBusy, setRemoveBusy] = useState(false);
  // New staff start with the screens chosen on Roles & access.
  const [defaultScreens, setDefaultScreens] = useState<StaffPermissions | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await adminFetch<{ staff: Member[]; me: string }>('/api/admin/staff');
      setMembers(data.staff);
      setMe(data.me);
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Could not load the team.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    adminFetch<{ permissions: StaffPermissions }>('/api/admin/roles')
      .then((data) => setDefaultScreens(data.permissions))
      .catch(() => setDefaultScreens(null));
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setFormError('');
    try {
      const editing = Boolean(form.id);
      const result = await adminFetch<{ message: string }>('/api/admin/staff', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(
          editing
            ? { userId: form.id, fullName: form.fullName, phone: form.phone, role: form.role, password: form.password || undefined, permissions: form.screens }
            : { ...form, permissions: form.screens }
        ),
      });
      setNotice({ kind: 'ok', text: result.message });
      setForm(null);
      await load();
    } catch (err) {
      // Shown inside the form, so it is not hidden behind the dialog.
      setFormError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  }

  async function remove(member: Member) {
    if (removeBusy) return;
    setRemoveBusy(true);
    setRemoveError('');
    try {
      const result = await adminFetch<{ message: string }>(`/api/admin/staff?userId=${member.id}`, { method: 'DELETE' });
      setNotice({ kind: 'ok', text: result.message });
      setRemoving(null);
      await load();
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : 'Could not remove.');
    } finally {
      setRemoveBusy(false);
    }
  }

  const admins = members.filter((m) => m.role === 'admin').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Staff</h1>
          <p className="text-gray-600 mt-1">
            {members.length} on the team · {admins} admin{admins === 1 ? '' : 's'}, {members.length - admins} staff.
            New staff start with the screens set on{' '}
            <Link href="/admin/roles" className="font-medium text-slate-700 hover:underline">Roles &amp; access</Link>.
            Use Edit to change one person.
          </p>
        </div>
        <button
          onClick={() => {
            setNotice(null);
            setFormError('');
            setForm({ ...EMPTY, screens: { ...(defaultScreens || blankStaffPermissions()) } });
          }}
          className="rounded-lg bg-slate-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 flex items-center gap-2 self-start"
        >
          <i className="ri-user-add-line" /> Add team member
        </button>
      </div>

      {notice && (
        <div
          className={`p-4 rounded-lg text-sm border ${notice.kind === 'ok' ? 'bg-green-50 border-green-100 text-green-800' : 'bg-red-50 border-red-100 text-red-800'}`}
        >
          {notice.text}
        </div>
      )}

      {loading ? (
        <p className="py-12 text-center text-gray-500">Loading…</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {members.map((m) => (
            <div key={m.id} className="rounded-2xl border border-gray-200 bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-slate-700 text-lg font-bold text-white">
                    {(m.full_name || m.email || '?').charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 truncate">
                      {m.full_name || m.email}
                      {m.id === me && <span className="ml-1 text-xs font-normal text-gray-500">(you)</span>}
                    </p>
                    <p className="text-sm text-gray-500 truncate">{m.email}</p>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${m.role === 'admin' ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-800'}`}
                >
                  {m.role === 'admin' ? 'Admin' : 'Staff'}
                </span>
              </div>

              <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-gray-50 p-3 text-center">
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-gray-500">Sales</dt>
                  <dd className="font-semibold text-gray-900 tabular-nums">{m.sales}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-gray-500">Sold</dt>
                  <dd className="font-semibold text-gray-900 tabular-nums text-sm">{cedis(m.revenue)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-gray-500">Actions today</dt>
                  <dd className="font-semibold text-gray-900 tabular-nums">{m.actions_today}</dd>
                </div>
              </dl>

              <p className="mt-3 text-xs text-gray-500">{lastSeen(m.last_sign_in_at)}{m.phone ? ` · ${m.phone}` : ''}</p>

              <div className="mt-4 flex flex-wrap gap-2">
                <Link
                  href={`/admin/activity?user=${m.id}`}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Activity
                </Link>
                <button
                  onClick={() => {
                    setFormError('');
                    setForm({
                      id: m.id,
                      email: m.email,
                      fullName: m.full_name || '',
                      phone: m.phone || '',
                      role: m.role,
                      password: '',
                      screens: m.screens || blankStaffPermissions(),
                    });
                  }}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Edit
                </button>
                {m.id !== me && (
                  <button
                    onClick={() => {
                      setRemoveError('');
                      setRemoving(m);
                    }}
                    className="rounded-lg border border-red-100 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
                  >
                    Remove access
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={save} className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <h2 className="text-xl font-bold text-gray-900">{form.id ? 'Edit team member' : 'Add team member'}</h2>
              <button type="button" onClick={() => setForm(null)} aria-label="Close" className="text-gray-400 hover:text-gray-700">
                <i className="ri-close-line text-2xl" />
              </button>
            </div>
            <div className="space-y-4 overflow-y-auto px-6 py-4">

            <Field label="Full name">
              <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="input" />
            </Field>
            <Field label="Email (used to sign in)">
              <input
                required
                type="email"
                disabled={Boolean(form.id)}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="input disabled:bg-gray-50 disabled:text-gray-500"
              />
            </Field>
            <Field label="Phone (optional)">
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="input" />
            </Field>
            {/* Not a <label>: clicking the word "Role" would press the first button. */}
            <div role="group" aria-label="Role">
              <span className="mb-1 block text-sm font-medium text-gray-700">Role</span>
              <div className="grid grid-cols-2 gap-2">
                {(['staff', 'admin'] as const).map((role) => (
                  <button
                    key={role}
                    type="button"
                    disabled={form.id === me}
                    onClick={() => setForm({ ...form, role })}
                    aria-pressed={form.role === role}
                    className={`rounded-xl border p-3 text-left text-sm disabled:cursor-not-allowed ${form.role === role ? 'border-slate-700 bg-slate-50 ring-1 ring-slate-700' : 'border-gray-200 disabled:opacity-50'}`}
                  >
                    <p className="font-semibold text-gray-900">{role === 'admin' ? 'Admin' : 'Staff'}</p>
                    <p className="text-xs text-gray-500">{role === 'admin' ? 'Everything, including team and costs' : 'Only the screens you allow'}</p>
                  </button>
                ))}
              </div>
              {form.id === me && <p className="mt-1 text-xs text-gray-500">You cannot change your own role.</p>}
            </div>
            <Field label={form.id ? 'New password (leave blank to keep)' : 'Password'}>
              <input
                type="password"
                minLength={8}
                required={!form.id}
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="input"
              />
              <p className="mt-1 text-xs text-gray-500">At least 8 characters. Share it with them privately.</p>
            </Field>
            {form.role === 'staff' && (
              <div>
                <p className="mb-2 text-sm font-medium text-gray-700">Screens this person can open</p>
                <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-gray-200 p-2">
                  {ADMIN_SCREENS.filter((screen) => !screen.adminOnly).map((screen) => (
                    <label key={screen.key} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-gray-50">
                      <input
                        type="checkbox"
                        checked={form.screens[screen.key] === true}
                        onChange={(e) => setForm({ ...form, screens: { ...form.screens, [screen.key]: e.target.checked } })}
                        className="mt-1 h-4 w-4 rounded border border-gray-400"
                      />
                      <span>
                        <span className="block text-sm font-semibold text-gray-900">{screen.title}</span>
                        <span className="block text-xs text-gray-500">{screen.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            </div>

            {formError && (
              <p role="alert" className="mx-6 my-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-800">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-gray-100 px-6 py-4">
              <button type="button" onClick={() => setForm(null)} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100">
                Cancel
              </button>
              <button disabled={saving} className="rounded-lg bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
                {saving ? 'Saving…' : form.id ? 'Save changes' : 'Add to team'}
              </button>
            </div>
          </form>
        </div>
      )}

      {removing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-gray-900">Remove {removing.full_name || removing.email}?</h2>
            <p className="mt-2 text-sm text-gray-600">
              They will lose admin access straight away. Their past sales and activity stay on record.
            </p>
            {removeError && (
              <p role="alert" className="mt-4 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-800">
                {removeError}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button onClick={() => setRemoving(null)} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100">
                Cancel
              </button>
              <button
                onClick={() => remove(removing)}
                disabled={removeBusy}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {removeBusy ? 'Removing…' : 'Remove access'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-gray-700">{label}</span>
      {children}
    </label>
  );
}
