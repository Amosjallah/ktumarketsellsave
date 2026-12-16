import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { query } from '@/lib/db/pool';
import { sendSMS } from '@/lib/notifications';
import { BRAND } from '@/lib/brand';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const BASE_URL = (process.env.NEXT_PUBLIC_APP_URL || BRAND.url).replace(/\/+$/, '');
const MAX_WINDOW_DAYS = 31;

function parseDay(value: unknown): string | null {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const d = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime())) return null;
    return value;
}

function batchIdFor(from: string, to: string): string {
    return `resend-${from}-to-${to}`;
}

function getName(order: any): string {
    const { shipping_address, metadata } = order;
    if (shipping_address?.full_name) return shipping_address.full_name;
    if (shipping_address?.firstName) {
        return shipping_address.lastName
            ? `${shipping_address.firstName} ${shipping_address.lastName}`
            : shipping_address.firstName;
    }
    if (metadata?.first_name) {
        return metadata.last_name
            ? `${metadata.first_name} ${metadata.last_name}`
            : metadata.first_name;
    }
    return 'Customer';
}

function buildMessage(order: any): { message: string | null; reason?: string } {
    const { id, order_number, status, payment_status, total, phone, shipping_address, metadata } = order;
    const name = getName(order);
    const trackingNumber = metadata?.tracking_number || '';
    const trackingUrl = `${BASE_URL}/order-tracking?order=${order_number || id}`;
    const phoneValue = phone || shipping_address?.phone;
    if (!phoneValue) return { message: null, reason: 'no_phone' };
    if (status === 'cancelled') return { message: null, reason: 'cancelled' };

    const isSettledPayment = payment_status === 'paid' || payment_status === 'partially_paid';
    if (!isSettledPayment || status === 'pending') {
        const paymentUrl = `${BASE_URL}/pay/${id}`;
        const amount = Number(total || 0).toFixed(2);
        return {
            message: `Hi ${name}, complete your ${BRAND.name} order #${order_number || id} (GH\u20b5${amount}) here: ${paymentUrl}`,
        };
    }

    if (status === 'shipped' || status === 'dispatched_to_rider') {
        return {
            message: trackingNumber
                ? `Hi ${name}, ${BRAND.name} order #${order_number || id} is on the way. Tracking: ${trackingNumber}. Track: ${trackingUrl}`
                : `Hi ${name}, ${BRAND.name} order #${order_number || id} is on the way. Track: ${trackingUrl}`,
        };
    }
    if (status === 'delivered') {
        return { message: `Hi ${name}, your ${BRAND.name} order #${order_number || id} has been delivered. Enjoy your purchase!` };
    }
    if (status === 'processing') {
        return {
            message: `Hi ${name}, your ${BRAND.name} order #${order_number || id} is being processed. Track: ${trackingUrl}`,
        };
    }

    return {
        message: `Hi ${name}, your ${BRAND.name} order #${order_number || id}. Status: ${status}. Track: ${trackingUrl}`,
    };
}

const DEFAULT_APOLOGY =
    `Hi, we apologise for the delayed SMS updates about your order(s). You should now receive messages on time. Thank you for your patience. ${BRAND.name}`;

async function handleSeed(from: string, to: string, apology: string, includeApology: boolean) {
    const fromIso = `${from}T00:00:00.000Z`;
    const toDate = new Date(`${to}T00:00:00.000Z`);
    toDate.setUTCDate(toDate.getUTCDate() + 1);
    const toIso = toDate.toISOString();
    const spanDays = (toDate.getTime() - new Date(fromIso).getTime()) / 86_400_000;
    if (spanDays <= 0 || spanDays > MAX_WINDOW_DAYS) {
        return { ok: false, error: `Choose a range of 1 to ${MAX_WINDOW_DAYS} days.` };
    }

    const batchId = batchIdFor(from, to);
    const { data: orders, error } = await supabaseAdmin
        .from('orders')
        .select('id, order_number, status, payment_status, total, phone, shipping_address, metadata, created_at')
        .gte('created_at', fromIso)
        .lt('created_at', toIso)
        .order('created_at', { ascending: true })
        .limit(5000);

    if (error) return { ok: false, error: error.message };

    const orderRows: Array<{ order_id: string; phone: string; message: string }> = [];
    const skipped: Record<string, number> = {};
    const uniquePhones = new Set<string>();

    for (const order of orders || []) {
        const phone = order.phone || order.shipping_address?.phone;
        if (!phone) {
            skipped.no_phone = (skipped.no_phone || 0) + 1;
            continue;
        }
        uniquePhones.add(String(phone));
        const built = buildMessage(order);
        if (!built.message) {
            skipped[built.reason || 'unknown'] = (skipped[built.reason || 'unknown'] || 0) + 1;
            continue;
        }
        orderRows.push({ order_id: order.id, phone: String(phone), message: built.message });
    }

    let ordersInserted = 0;
    for (const row of orderRows) {
        const res = await query(
            `INSERT INTO public.sms_resend_log (batch_id, phase, order_id, phone, message, status)
             VALUES ($1, 'orders', $2, $3, $4, 'pending')
             ON CONFLICT (batch_id, phase, order_id) WHERE phase = 'orders' DO NOTHING`,
            [batchId, row.order_id, row.phone, row.message]
        );
        ordersInserted += res.rowCount || 0;
    }

    let apologyInserted = 0;
    if (includeApology && apology.trim()) {
        for (const phone of uniquePhones) {
            const res = await query(
                `INSERT INTO public.sms_resend_log (batch_id, phase, phone, message, status)
                 VALUES ($1, 'apology', $2, $3, 'pending')
                 ON CONFLICT (batch_id, phase, phone) WHERE phase = 'apology' DO NOTHING`,
                [batchId, phone, apology.trim()]
            );
            apologyInserted += res.rowCount || 0;
        }
    }

    return {
        ok: true,
        batchId,
        totals: {
            orders_considered: (orders || []).length,
            orders_rows_planned: orderRows.length,
            orders_rows_inserted: ordersInserted,
            unique_phones: uniquePhones.size,
            apology_rows_inserted: apologyInserted,
            skipped,
        },
    };
}

async function handleStats(batchId: string) {
    const { data, error } = await supabaseAdmin
        .from('sms_resend_log')
        .select('phase, status')
        .eq('batch_id', batchId);
    if (error) return { ok: false, error: error.message };

    const counts: Record<string, Record<string, number>> = {};
    for (const row of data || []) {
        const phase = row.phase as string;
        const status = row.status as string;
        counts[phase] = counts[phase] || {};
        counts[phase][status] = (counts[phase][status] || 0) + 1;
    }
    return { ok: true, batchId, counts };
}

async function handleRun({
    batchId,
    phase,
    limit,
    includeFailed,
}: {
    batchId: string;
    phase: string;
    limit: number;
    includeFailed: boolean;
}) {
    // A text stopped by an empty SMS balance must go out on retry after a top-up.
    const statuses = includeFailed ? ['pending', 'failed', 'insufficient_balance'] : ['pending'];
    const { data: rows, error } = await supabaseAdmin
        .from('sms_resend_log')
        .select('id, phone, message, attempts')
        .eq('batch_id', batchId)
        .eq('phase', phase)
        .in('status', statuses)
        .order('created_at', { ascending: true })
        .limit(limit);

    if (error) return { ok: false, error: error.message };
    if (!rows || rows.length === 0) {
        return { ok: true, processed: 0, sent: 0, failed: 0, insufficient_balance: 0, done: true };
    }

    let sent = 0;
    let failed = 0;
    let insufficient = 0;

    for (const row of rows) {
        const result = await sendSMS({ to: row.phone, message: row.message });
        const attempts = (row.attempts || 0) + 1;
        let newStatus: 'sent' | 'failed' | 'insufficient_balance' = 'failed';
        let moolreCode: string | null = null;
        let errorMsg: string | null = null;

        if (result && typeof result === 'object') {
            const status = (result as any).status;
            const code = (result as any).code;
            moolreCode = code !== undefined && code !== null ? String(code) : null;
            if (status === 1) {
                newStatus = 'sent';
                sent += 1;
            } else {
                const resultText = JSON.stringify(result).toLowerCase();
                if (resultText.includes('balance') || resultText.includes('insufficient') || resultText.includes('funds')) {
                    newStatus = 'insufficient_balance';
                    insufficient += 1;
                    errorMsg = JSON.stringify(result).slice(0, 500);
                } else {
                    newStatus = 'failed';
                    failed += 1;
                    errorMsg = JSON.stringify(result).slice(0, 500);
                }
            }
        } else {
            newStatus = 'failed';
            failed += 1;
            errorMsg = 'no_response';
        }

        await supabaseAdmin
            .from('sms_resend_log')
            .update({
                status: newStatus,
                moolre_code: moolreCode,
                error_message: errorMsg,
                attempts,
                last_attempted_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
            })
            .eq('id', row.id);

        if (newStatus === 'insufficient_balance') {
            return {
                ok: false,
                stopped: 'insufficient_balance',
                processed: sent + failed + insufficient,
                sent,
                failed,
                insufficient_balance: insufficient,
                done: false,
            };
        }

        await new Promise((r) => setTimeout(r, 200));
    }

    const { count: remaining } = await supabaseAdmin
        .from('sms_resend_log')
        .select('id', { count: 'exact', head: true })
        .eq('batch_id', batchId)
        .eq('phase', phase)
        .in('status', statuses);

    return {
        ok: true,
        processed: rows.length,
        sent,
        failed,
        insufficient_balance: insufficient,
        done: (remaining || 0) === 0,
        remaining: remaining || 0,
    };
}

async function requireSmsAdmin(req: Request) {
    const auth = await verifyAuth(req, { requireAdmin: true });
    if (!auth.authenticated) {
        return NextResponse.json({ error: auth.error || 'Unauthorized' }, { status: 401 });
    }
    if (auth.role !== 'admin') {
        return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }
    return null;
}

export async function POST(req: Request) {
    const denied = await requireSmsAdmin(req);
    if (denied) return denied;

    let body: any = {};
    try {
        body = await req.json();
    } catch {
        body = {};
    }

    const action = body.action as 'seed' | 'stats' | 'run' | 'test' | undefined;
    const from = parseDay(body.from);
    const to = parseDay(body.to);
    const batchId = typeof body.batchId === 'string' && body.batchId ? body.batchId : from && to ? batchIdFor(from, to) : '';

    if (action === 'test') {
        const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
        if (!phone) return NextResponse.json({ error: 'phone required' }, { status: 400 });
        const result = await sendSMS({
            to: phone,
            message: `${BRAND.name}: resend test SMS. If you received this, the system is working.`,
        });
        return NextResponse.json({ ok: true, phone, result });
    }

    if (!batchId) return NextResponse.json({ error: 'Choose a start and end date.' }, { status: 400 });

    if (action === 'seed') {
        if (!from || !to) return NextResponse.json({ error: 'Choose a start and end date.' }, { status: 400 });
        const apology = typeof body.apology === 'string' && body.apology.trim() ? body.apology : DEFAULT_APOLOGY;
        return NextResponse.json(await handleSeed(from, to, apology, body.includeApology !== false));
    }

    if (action === 'stats') return NextResponse.json(await handleStats(batchId));

    if (action === 'run') {
        const phase = typeof body.phase === 'string' && body.phase ? body.phase : 'orders';
        const limit = Math.min(Math.max(parseInt(body.limit || '25', 10) || 25, 1), 100);
        return NextResponse.json(await handleRun({
            batchId,
            phase,
            limit,
            includeFailed: body.includeFailed === true,
        }));
    }

    return NextResponse.json({ error: 'Unknown action. Use one of: test, seed, stats, run' }, { status: 400 });
}
