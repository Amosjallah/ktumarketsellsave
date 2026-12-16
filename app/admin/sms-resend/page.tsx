'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adminFetch } from '@/lib/admin-fetch';

type Stats = { counts?: Record<string, Record<string, number>> };

function daysAgo(n: number): string {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d.toISOString().slice(0, 10);
}

function countOf(stats: Stats | null, phase: string, status: string): number {
    return stats?.counts?.[phase]?.[status] || 0;
}

export default function SmsResendPage() {
    const [from, setFrom] = useState(daysAgo(7));
    const [to, setTo] = useState(daysAgo(0));
    const [apology, setApology] = useState(
        'Hi, we apologise for the delayed SMS updates about your order(s). You should now receive messages on time. Thank you for your patience. KTU MARKET'
    );
    const [includeApology, setIncludeApology] = useState(true);
    const [testPhone, setTestPhone] = useState('');
    const [stats, setStats] = useState<Stats | null>(null);
    const [log, setLog] = useState<string[]>([]);
    const [busy, setBusy] = useState<string | null>(null);
    const statsRequest = useRef(0);

    const append = useCallback((line: string) => {
        setLog((prev) => [`${new Date().toLocaleTimeString()}: ${line}`, ...prev].slice(0, 80));
    }, []);

    // The batch is always the one for the dates on screen, so the counts and the send buttons can never point at an older range.
    const payload = useMemo(() => ({ from, to }), [from, to]);

    const refresh = useCallback(async () => {
        if (!from || !to) {
            setStats(null);
            return;
        }
        const request = ++statsRequest.current;
        const res = await adminFetch<Stats & { ok?: boolean }>('/api/admin/sms/resend-window', {
            method: 'POST',
            body: JSON.stringify({ action: 'stats', from, to }),
        });
        if (request !== statsRequest.current) return;
        setStats(res?.ok ? res : null);
    }, [from, to]);

    // Show what is already waiting for these dates as soon as the page opens or the dates change. This only reads counts.
    useEffect(() => {
        setStats(null);
        refresh().catch(() => {
            /* counts stay at zero; loading orders reports the real error */
        });
    }, [refresh]);

    const ordersWaiting = countOf(stats, 'orders', 'pending');
    const ordersFailed = countOf(stats, 'orders', 'failed');
    const apologyWaiting = countOf(stats, 'apology', 'pending');

    const seed = async () => {
        setBusy('seed');
        try {
            const res = await adminFetch<any>('/api/admin/sms/resend-window', {
                method: 'POST',
                body: JSON.stringify({ action: 'seed', from, to, apology, includeApology }),
            });
            if (!res?.ok) throw new Error(res?.error || 'Could not load orders');
            append(
                `Loaded ${res.totals?.orders_rows_inserted ?? 0} order messages and ${res.totals?.apology_rows_inserted ?? 0} apology messages (${res.totals?.orders_considered ?? 0} orders in range).`
            );
            await refresh();
        } catch (err: any) {
            append(err.message || 'Could not load orders');
        } finally {
            setBusy(null);
        }
    };

    const sendTest = async () => {
        setBusy('test');
        try {
            const res = await adminFetch<any>('/api/admin/sms/resend-window', {
                method: 'POST',
                body: JSON.stringify({ action: 'test', phone: testPhone, ...payload }),
            });
            append(
                res?.result?.status === 1
                    ? `Test text sent to ${res.phone || testPhone}.`
                    : 'The test text was not sent. Check the number and the SMS balance.'
            );
        } catch (err: any) {
            append(err.message || 'Test failed');
        } finally {
            setBusy(null);
        }
    };

    const runPhase = async (phase: 'orders' | 'apology', includeFailed = false) => {
        // A retry sends the failed texts plus any still waiting, which is what the server does.
        const waiting = phase === 'apology' ? apologyWaiting : includeFailed ? ordersFailed + ordersWaiting : ordersWaiting;
        if (waiting === 0) return;
        const what = phase === 'apology' ? 'apology' : 'order';
        if (!window.confirm(`Send ${waiting} ${what} text${waiting === 1 ? '' : 's'} now? Each one uses SMS credit.`)) return;
        setBusy(phase);
        append(includeFailed ? `Retrying failed ${phase} messages...` : `Sending ${phase} messages...`);
        let done = false;
        let iterations = 0;
        let totalSent = 0;
        try {
            while (!done && iterations < 50) {
                iterations += 1;
                const res = await adminFetch<any>('/api/admin/sms/resend-window', {
                    method: 'POST',
                    body: JSON.stringify({ action: 'run', phase, limit: 25, includeFailed, ...payload }),
                });
                if (!res?.ok && res?.stopped === 'insufficient_balance') {
                    append('Stopped: the SMS balance is too low. Top up, then retry.');
                    break;
                }
                if (!res?.ok) {
                    append(res?.error || 'Sending stopped because of an error. Nothing more was sent.');
                    break;
                }
                totalSent += res.sent || 0;
                append(`Batch ${iterations}: ${res.sent || 0} sent, ${res.failed || 0} failed, ${res.remaining ?? 0} left.`);
                done = res.done === true;
                await refresh();
            }
            append(`Finished ${phase}. Sent ${totalSent}.`);
        } catch (err: any) {
            append(err.message || 'Send failed');
        } finally {
            setBusy(null);
        }
    };

    return (
        <div className="max-w-3xl">
            <h1 className="text-2xl font-semibold text-slate-900">SMS Resend</h1>
            <p className="mt-1 text-sm text-slate-500">
                Send order updates again for a date range. Each message is sent once. Top up SMS credit before a large batch.
            </p>

            <div className="mt-6 grid gap-4 rounded-2xl border border-slate-200 bg-white p-5">
                <div className="grid grid-cols-2 gap-3">
                    <label className="text-sm text-slate-600">
                        From
                        <input type="date" className="input mt-1" value={from} onChange={(e) => setFrom(e.target.value)} />
                    </label>
                    <label className="text-sm text-slate-600">
                        To
                        <input type="date" className="input mt-1" value={to} onChange={(e) => setTo(e.target.value)} />
                    </label>
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={includeApology} onChange={(e) => setIncludeApology(e.target.checked)} />
                    Also send one apology SMS per phone number
                </label>
                {includeApology && (
                    <textarea className="input min-h-24" aria-label="Apology message" value={apology} onChange={(e) => setApology(e.target.value)} />
                )}
                <button type="button" className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" disabled={!!busy} onClick={seed}>
                    {busy === 'seed' ? 'Loading...' : 'Load orders in this range'}
                </button>
            </div>

            {log.length > 0 && (
                <p role="status" className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800">
                    {log[0]}
                </p>
            )}

            <div className="mt-4 grid grid-cols-2 gap-3">
                <Stat label="Order SMS waiting" value={ordersWaiting} />
                <Stat label="Order SMS sent" value={countOf(stats, 'orders', 'sent')} />
                <Stat label="Apology waiting" value={apologyWaiting} />
                <Stat label="Apology sent" value={countOf(stats, 'apology', 'sent')} />
            </div>

            {ordersFailed > 0 && (
                <p className="mt-3 text-sm text-red-700">
                    {ordersFailed} order {ordersFailed === 1 ? 'text' : 'texts'} failed. Use Retry failed orders to send {ordersFailed === 1 ? 'it' : 'them'} again.
                </p>
            )}
            {ordersWaiting === 0 && apologyWaiting === 0 && ordersFailed === 0 && (
                <p className="mt-3 text-sm text-slate-600">Nothing is waiting for these dates. Load orders first.</p>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={!!busy || ordersWaiting === 0} onClick={() => runPhase('orders')}>
                    Send order updates
                </button>
                <button type="button" className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 disabled:opacity-50" disabled={!!busy || apologyWaiting === 0} onClick={() => runPhase('apology')}>
                    Send apologies
                </button>
                <button type="button" className="rounded-xl border border-slate-300 px-4 py-2 text-sm text-slate-700 disabled:opacity-50" disabled={!!busy || ordersFailed === 0} onClick={() => runPhase('orders', true)}>
                    Retry failed orders
                </button>
            </div>

            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
                <p className="text-sm font-medium text-slate-800">Send a test first</p>
                <p className="mt-1 text-xs text-slate-600">Sends one real text to this number and uses SMS credit.</p>
                <div className="mt-3 flex gap-2">
                    <input className="input" type="tel" aria-label="Phone number for the test text" placeholder="Phone number" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} />
                    <button type="button" className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={!!busy || !testPhone} onClick={sendTest}>
                        {busy === 'test' ? 'Sending...' : 'Send test'}
                    </button>
                </div>
            </div>

            {log.length > 1 && (
                <ul className="mt-4 space-y-1 text-sm text-slate-700">
                    {log.slice(1).map((line, i) => <li key={`${log.length - i}-${line}`}>{line}</li>)}
                </ul>
            )}
        </div>
    );
}

function Stat({ label, value }: { label: string; value: number }) {
    return (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
        </div>
    );
}
