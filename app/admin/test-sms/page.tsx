'use client';

import { useState, useTransition } from 'react';
import { testSmsAction } from './actions';
import { supabase } from '@/lib/supabase';

type TestResult = {
    success: boolean;
    error?: string;
    formattedPhone?: string;
    result?: unknown;
};

/** A full Ghana number: 0241234567, 233241234567 or 241234567. */
function isFullPhone(value: string): boolean {
    const digits = value.replace(/\D/g, '');
    return /^0\d{9}$/.test(digits) || /^233\d{9}$/.test(digits) || /^\d{9}$/.test(digits);
}

export default function TestSmsPage() {
    const [isPending, startTransition] = useTransition();
    const [result, setResult] = useState<TestResult | null>(null);
    const [formError, setFormError] = useState('');
    const [phone, setPhone] = useState('');
    const [message, setMessage] = useState('Test message from KTU MARKET Admin');

    const handleSend = () => {
        setResult(null);
        // Checked here first, so an empty or half-typed form never leaves the browser.
        if (!isFullPhone(phone)) {
            setFormError('Enter a full phone number, for example 0241234567.');
            return;
        }
        if (!message.trim()) {
            setFormError('Type a message to send.');
            return;
        }
        setFormError('');
        startTransition(async () => {
            try {
                const { data: { session } } = await supabase.auth.getSession();
                const token = session?.access_token || '';
                const res = await testSmsAction(phone, message, token);
                setResult(res);
            } catch {
                setResult({ success: false, error: 'The test text could not be sent. Please try again.' });
            }
        });
    };

    return (
        <div className="p-6">
            <h1 className="text-2xl font-bold text-gray-900">Test SMS</h1>
            <p className="mt-1 mb-6 text-sm text-gray-600">
                Sends one real text through the store SMS service. It uses SMS credit.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-white p-6 rounded-lg shadow border border-gray-100">
                    <h2 className="text-lg font-semibold mb-4">Send a test text</h2>

                    <div className="space-y-4">
                        <div>
                            <label htmlFor="test-sms-phone" className="block text-sm font-medium text-gray-700 mb-1">
                                Phone number
                            </label>
                            <input
                                id="test-sms-phone"
                                type="tel"
                                inputMode="tel"
                                className="w-full border rounded-md p-2 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-slate-500 outline-none"
                                placeholder="e.g. 0241234567"
                                value={phone}
                                onChange={(e) => {
                                    setPhone(e.target.value);
                                    setFormError('');
                                }}
                            />
                            <p className="text-xs text-gray-500 mt-1">
                                Local numbers such as 024... are sent as +23324...
                            </p>
                        </div>

                        <div>
                            <label htmlFor="test-sms-message" className="block text-sm font-medium text-gray-700 mb-1">
                                Message
                            </label>
                            <textarea
                                id="test-sms-message"
                                className="w-full border rounded-md p-2 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-slate-500 outline-none h-24"
                                placeholder="Type your message..."
                                maxLength={1000}
                                value={message}
                                onChange={(e) => {
                                    setMessage(e.target.value);
                                    setFormError('');
                                }}
                            />
                        </div>

                        {formError && (
                            <p role="alert" className="rounded-md border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-800">
                                {formError}
                            </p>
                        )}

                        <button
                            type="button"
                            onClick={handleSend}
                            disabled={isPending}
                            className={`w-full py-2 px-4 rounded-md text-white font-medium transition-colors ${isPending
                                    ? 'bg-gray-400 cursor-not-allowed'
                                    : 'bg-slate-600 hover:bg-slate-700'
                                }`}
                        >
                            {isPending ? 'Sending...' : 'Send test text'}
                        </button>
                    </div>
                </div>

                <div className="bg-white p-6 rounded-lg shadow border border-gray-100">
                    <h2 className="text-lg font-semibold mb-4">Result</h2>

                    {result ? (
                        <div className="space-y-3">
                            <p
                                role="status"
                                className={`rounded-md border px-3 py-2 text-sm ${result.success
                                        ? 'border-green-100 bg-green-50 text-green-800'
                                        : 'border-red-100 bg-red-50 text-red-800'
                                    }`}
                            >
                                {result.success
                                    ? `Sent to ${result.formattedPhone}. It should arrive within a minute.`
                                    : result.error || `Not sent to ${result.formattedPhone || 'that number'}. See the details below.`}
                            </p>
                            {result.result != null && (
                                <details>
                                    <summary className="cursor-pointer text-sm font-medium text-gray-700">Technical details</summary>
                                    <div className="mt-2 bg-gray-900 text-white p-4 rounded-md font-mono text-xs overflow-auto max-h-[400px]">
                                        <pre>{JSON.stringify(result.result, null, 2)}</pre>
                                    </div>
                                </details>
                            )}
                        </div>
                    ) : (
                        <div className="flex items-center justify-center text-sm text-gray-500 border-2 border-dashed rounded-md min-h-[200px]">
                            {isPending ? 'Sending...' : 'Nothing sent yet.'}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
