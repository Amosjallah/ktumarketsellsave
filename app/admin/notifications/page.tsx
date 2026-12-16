'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';

type Recipient = { email: string | null; phone: string | null; name: string | null };
type Channels = { email: boolean; sms: boolean };
type Pending = { recipients: Recipient[]; smsCount: number; emailCount: number };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function countsText(channels: Channels, smsCount: number, emailCount: number) {
    const parts: string[] = [];
    if (channels.sms) parts.push(`${smsCount} SMS`);
    if (channels.email) parts.push(plural(emailCount, 'email', 'emails'));
    return parts.join(' and ');
}

export default function NotificationsPage() {
    const [loading, setLoading] = useState(false);
    const [success, setSuccess] = useState('');
    const [error, setError] = useState('');
    const [pending, setPending] = useState<Pending | null>(null);

    const [form, setFormState] = useState({
        subject: '',
        message: '',
        channels: { email: true, sms: false } as Channels,
        audience: 'all'
    });

    // Any edit cancels a waiting confirmation, so the counts shown always match the form.
    const setForm = (next: typeof form) => {
        setPending(null);
        setFormState(next);
    };

    // Step 1: work out who will get the message and ask the admin to confirm. Nothing is sent here.
    const handleReview = async (e: React.FormEvent) => {
        e.preventDefault();
        if (pending) return;
        setLoading(true);
        setError('');
        setSuccess('');

        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.access_token) {
                throw new Error('Please sign in again as an admin to send a campaign.');
            }

            if (form.audience === 'newsletter' && !form.channels.email) {
                throw new Error('Newsletter subscribers only have email addresses. Tick Send Email, or choose All Customers.');
            }

            // Recipients come from the customers table (includes secondary contacts).
            // "Newsletter Subscribers" must only reach people who signed up for the newsletter.
            let customers: any[] = [];
            if (form.audience === 'newsletter') {
                const { data: subscribers, error: subError } = await supabase
                    .from('newsletter_subscribers')
                    .select('email')
                    .eq('is_active', true);
                if (subError) {
                    console.error('[Campaign] Could not load subscribers:', subError);
                    throw new Error('Could not load your newsletter subscribers. Please try again.');
                }
                customers = (subscribers || []).map((sub: any) => ({
                    email: sub.email,
                    phone: null,
                    full_name: null,
                    secondary_phone: null,
                    secondary_email: null,
                }));
            } else {
                const { data: customerRows, error: fetchError } = await supabase
                    .from('customers')
                    .select('email, phone, full_name, secondary_phone, secondary_email');
                if (fetchError) {
                    console.error('[Campaign] Could not load customers:', fetchError);
                    throw new Error('Could not load your customers. Please try again.');
                }
                customers = customerRows || [];
            }

            // Build recipients with deduplication
            const seenPhones = new Set<string>();
            const seenEmails = new Set<string>();

            const normalizePhone = (p: string) => p.replace(/[\s\-\(\)\.]+/g, '').replace(/^00/, '+');

            const recipients: Recipient[] = [];
            for (const c of customers) {
                const phones = [c.phone, c.secondary_phone].filter(Boolean).map((p: string) => normalizePhone(p));
                // Walk-in POS customers get a placeholder "<phone>@pos.local" address that cannot receive mail.
                const emails = [c.email, c.secondary_email]
                    .filter(Boolean)
                    .map((e: string) => e.toLowerCase().trim())
                    .filter((e: string) => !/@(pos|store)\.local$/.test(e));

                // Pick first unique phone for this customer
                const uniquePhone = phones.find(p => !seenPhones.has(p)) || null;
                if (uniquePhone) seenPhones.add(uniquePhone);

                // Pick first unique email for this customer
                const uniqueEmail = emails.find(e => !seenEmails.has(e)) || null;
                if (uniqueEmail) seenEmails.add(uniqueEmail);

                // Also mark all their contact info as seen to avoid duplicates from other customers
                phones.forEach(p => seenPhones.add(p));
                emails.forEach(e => seenEmails.add(e));

                const recipient: Recipient = { email: uniqueEmail, phone: uniquePhone, name: c.full_name };

                // Filter based on selected channels
                if (form.channels.sms && !form.channels.email && !recipient.phone) continue;
                if (form.channels.email && !form.channels.sms && !recipient.email) continue;
                if (!recipient.email && !recipient.phone) continue;

                recipients.push(recipient);
            }

            if (recipients.length === 0) {
                throw new Error(
                    form.audience === 'newsletter'
                        ? 'No active newsletter subscribers to send to.'
                        : 'No customers have the contact details needed for this campaign.'
                );
            }

            setPending({
                recipients,
                smsCount: recipients.filter(r => r.phone).length,
                emailCount: recipients.filter(r => r.email).length,
            });
        } catch (err: any) {
            setError(err?.message || 'Something went wrong. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    // Step 2: the admin pressed "Send now". This is the only place messages go out.
    const handleSend = async () => {
        if (!pending || loading) return;
        const { recipients } = pending;
        setLoading(true);
        setError('');
        setSuccess('');

        let totalEmail = 0;
        let totalSms = 0;
        let totalErrors = 0;
        const sentSoFar = () => {
            const parts: string[] = [];
            if (totalEmail > 0) parts.push(plural(totalEmail, 'email', 'emails'));
            if (totalSms > 0) parts.push(`${totalSms} SMS`);
            return parts.join(' and ');
        };

        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.access_token) {
                throw new Error('Please sign in again as an admin to send a campaign.');
            }

            // Send in batches to avoid API timeout
            const BATCH_SIZE = 50;
            for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
                const batch = recipients.slice(i, i + BATCH_SIZE);

                const res = await fetch('/api/notifications', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${session.access_token}`
                    },
                    body: JSON.stringify({
                        type: 'campaign',
                        payload: {
                            recipients: batch,
                            // The server needs a subject even for SMS only, where it is not used.
                            subject: form.channels.email ? form.subject : 'KTU MARKET',
                            message: form.message,
                            channels: form.channels,
                        }
                    })
                });

                // Handle non-JSON responses (e.g. timeouts, server errors)
                const contentType = res.headers.get('content-type') || '';
                if (!contentType.includes('application/json')) {
                    console.error('[Campaign] Unexpected server reply:', (await res.text()).slice(0, 200));
                    throw new Error('The server did not answer properly.');
                }
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'The campaign could not be sent.');

                // Parse results from response
                const msg = data.message || '';
                const emailMatch = msg.match(/(\d+) emails/);
                const smsMatch = msg.match(/(\d+) SMS/);
                const errorMatch = msg.match(/(\d+) failed/);
                if (emailMatch) totalEmail += parseInt(emailMatch[1]);
                if (smsMatch) totalSms += parseInt(smsMatch[1]);
                if (errorMatch) totalErrors += parseInt(errorMatch[1]);
            }

            const errorNote = totalErrors > 0 ? ` ${totalErrors} could not be sent.` : '';
            if (totalEmail + totalSms === 0) {
                setError(`Nothing was sent.${errorNote}`);
            } else {
                setSuccess(`Campaign sent: ${sentSoFar()}.${errorNote}`);
                setFormState(prev => ({ ...prev, subject: '', message: '' }));
            }
            setPending(null);
        } catch (err: any) {
            const already = sentSoFar();
            setError(
                `${err?.message || 'The campaign could not be sent.'}${already ? ` ${already} went out before it stopped, so do not send the whole campaign again.` : ' Nothing was sent.'}`
            );
            setPending(null);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="max-w-4xl mx-auto">
            <h1 className="text-3xl font-bold text-gray-900 mb-6">Marketing & Notifications</h1>

            <div className="bg-white p-8 rounded-xl shadow-sm border border-gray-200">
                <h2 className="text-xl font-semibold mb-6">Send New Campaign</h2>

                {success && <div role="status" className="bg-green-50 text-green-800 border border-green-100 p-4 rounded-lg mb-4">{success}</div>}
                {error && <div role="alert" className="bg-red-50 text-red-700 border border-red-100 p-4 rounded-lg mb-4">{error}</div>}

                <form onSubmit={handleReview} className="space-y-6">
                    <div>
                        <label htmlFor="campaign-audience" className="block text-sm font-semibold text-gray-700 mb-2">Audience</label>
                        <select
                            id="campaign-audience"
                            value={form.audience}
                            onChange={e => setForm({ ...form, audience: e.target.value })}
                            className="w-full p-3 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-slate-500"
                        >
                            <option value="all">All Customers</option>
                            <option value="newsletter">Newsletter Subscribers</option>
                        </select>
                    </div>

                    <div className="flex gap-6 p-4 bg-gray-50 rounded-lg border border-gray-100">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={form.channels.email}
                                onChange={e => setForm({ ...form, channels: { ...form.channels, email: e.target.checked } })}
                                className="w-5 h-5 text-slate-600 rounded focus:ring-slate-500 cursor-pointer"
                            />
                            <span className="font-medium text-gray-900">Send Email</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={form.channels.sms}
                                onChange={e => setForm({ ...form, channels: { ...form.channels, sms: e.target.checked } })}
                                className="w-5 h-5 text-slate-600 rounded focus:ring-slate-500 cursor-pointer"
                            />
                            <span className="font-medium text-gray-900">Send SMS</span>
                        </label>
                    </div>
                    {!form.channels.email && !form.channels.sms && (
                        <p className="-mt-3 text-sm text-red-700">Tick Email, SMS or both.</p>
                    )}

                    {form.channels.email && (
                        <div>
                            <label htmlFor="campaign-subject" className="block text-sm font-semibold text-gray-700 mb-2">Email Subject</label>
                            <input
                                id="campaign-subject"
                                type="text"
                                value={form.subject}
                                onChange={e => setForm({ ...form, subject: e.target.value })}
                                className="w-full p-3 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-slate-500"
                                placeholder="e.g., Summer Sale Starts Now!"
                                required={form.channels.email}
                            />
                        </div>
                    )}

                    <div>
                        <label htmlFor="campaign-message" className="block text-sm font-semibold text-gray-700 mb-2">Message Content</label>
                        <textarea
                            id="campaign-message"
                            value={form.message}
                            onChange={e => setForm({ ...form, message: e.target.value })}
                            className="w-full p-3 border border-gray-300 rounded-lg h-40 outline-none focus:ring-2 focus:ring-slate-500"
                            placeholder="Write your message here. Plain text only."
                            required
                        />
                        <p className="text-sm text-gray-500 mt-1">The same message is used for the email and the SMS.</p>
                    </div>

                    {pending ? (
                        <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
                            <p className="font-semibold text-gray-900">
                                This will send {countsText(form.channels, pending.smsCount, pending.emailCount)} to your customers.
                            </p>
                            <p className="mt-1 text-sm text-gray-600">It cannot be undone once sent.</p>
                            <div className="mt-4 flex flex-wrap gap-3">
                                <button
                                    type="button"
                                    onClick={handleSend}
                                    disabled={loading}
                                    className="rounded-lg bg-slate-700 px-6 py-3 font-bold text-white hover:bg-slate-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                >
                                    {loading ? (
                                        <span className="flex items-center justify-center">
                                            <i className="ri-loader-4-line animate-spin mr-2"></i> Sending...
                                        </span>
                                    ) : 'Send now'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPending(null)}
                                    disabled={loading}
                                    className="rounded-lg border border-gray-300 bg-white px-6 py-3 font-semibold text-gray-700 hover:bg-gray-100 transition-colors disabled:opacity-50 cursor-pointer"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    ) : (
                        <button
                            type="submit"
                            disabled={loading || (!form.channels.email && !form.channels.sms)}
                            className="w-full bg-slate-700 text-white py-4 rounded-lg font-bold text-lg hover:bg-slate-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                            {loading ? (
                                <span className="flex items-center justify-center">
                                    <i className="ri-loader-4-line animate-spin mr-2"></i> Checking recipients...
                                </span>
                            ) : 'Send Campaign'}
                        </button>
                    )}
                </form>
            </div>
        </div>
    );
}
