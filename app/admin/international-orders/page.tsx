'use client';

import Link from 'next/link';
import { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';

type Order = {
    id: string;
    order_number: string;
    email: string;
    phone?: string;
    total: number;
    status: string;
    payment_status: string;
    payment_method?: string;
    shipping_method?: string;
    created_at: string;
    shipping_address?: any;
    metadata?: any;
    order_items?: Array<{
        product_name?: string;
        variant_name?: string;
        sku?: string;
        quantity: number;
        unit_price?: number;
        metadata?: any;
    }>;
};

type DateRange = 'today' | '7d' | '30d' | '90d' | 'custom';

const PRESET_LABEL: Record<DateRange, string> = {
    today: 'Today',
    '7d': 'Last 7 days',
    '30d': 'Last 30 days',
    '90d': 'Last 90 days',
    custom: 'Custom range',
};

function startOfRange(range: DateRange, customFrom?: string): Date | null {
    const now = new Date();
    if (range === 'today') {
        const d = new Date(now);
        d.setHours(0, 0, 0, 0);
        return d;
    }
    if (range === '7d') return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    if (range === '30d') return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    if (range === '90d') return new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    if (range === 'custom' && customFrom) return new Date(customFrom);
    return null;
}

function endOfRange(range: DateRange, customTo?: string): Date | null {
    if (range === 'custom' && customTo) {
        const d = new Date(customTo);
        d.setHours(23, 59, 59, 999);
        return d;
    }
    return null;
}

function formatDate(iso: string) {
    return new Date(iso).toLocaleString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
}

function getCustomerName(o: Order) {
    const addr = o.shipping_address || {};
    if (addr.firstName && addr.lastName) return `${addr.firstName} ${addr.lastName}`.trim();
    if (addr.full_name) return addr.full_name;
    if (o.metadata?.first_name) return `${o.metadata.first_name} ${o.metadata.last_name || ''}`.trim();
    return o.email?.split('@')[0] || 'Customer';
}

function getCountry(o: Order) {
    return o.shipping_address?.country
        || o.metadata?.country
        || (o.metadata?.country_code === 'GH' ? 'Ghana' : '');
}

function getCountryCode(o: Order) {
    return (o.shipping_address?.countryCode || o.metadata?.country_code || '').toUpperCase();
}

export default function InternationalOrdersPage() {
    const [orders, setOrders] = useState<Order[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [range, setRange] = useState<DateRange>('30d');
    const [customFrom, setCustomFrom] = useState<string>('');
    const [customTo, setCustomTo] = useState<string>('');
    const [searchQuery, setSearchQuery] = useState('');
    const [productFilter, setProductFilter] = useState('all');
    const [countryFilter, setCountryFilter] = useState('all');
    const [exporting, setExporting] = useState(false);

    const fetchOrders = useCallback(async () => {
        try {
            setLoading(true);
            setError(null);

            // We grab a generous window and filter client-side. Even with a
            // few thousand international orders this is fine; the dataset for
            // this admin page is intentionally narrow.
            const since = startOfRange('90d')!.toISOString();

            const { data, error } = await supabase
                .from('orders')
                .select(`
                    id,
                    order_number,
                    email,
                    phone,
                    total,
                    status,
                    payment_status,
                    payment_method,
                    shipping_method,
                    created_at,
                    shipping_address,
                    metadata,
                    order_items (
                        product_name,
                        variant_name,
                        sku,
                        quantity,
                        unit_price,
                        metadata
                    )
                `)
                .gte('created_at', since)
                .order('created_at', { ascending: false })
                .limit(2000);

            if (error) throw error;

            const intl = (data || []).filter((o: any) => {
                const code = (o.shipping_address?.countryCode || o.metadata?.country_code || '').toUpperCase();
                const name = (o.shipping_address?.country || o.metadata?.country || '').toLowerCase();
                if (code && code !== 'GH') return true;
                if (!code && name && name !== 'ghana') return true;
                return false;
            });

            setOrders(intl as Order[]);
        } catch (err: any) {
            console.error('[International Orders] Fetch failed:', err);
            setError(err.message || 'Failed to load orders');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchOrders();
    }, [fetchOrders]);

    const filtered = useMemo(() => {
        const from = startOfRange(range, customFrom);
        const to = endOfRange(range, customTo);
        const q = searchQuery.trim().toLowerCase();

        return orders.filter((o) => {
            const created = new Date(o.created_at);
            if (from && created < from) return false;
            if (to && created > to) return false;

            if (countryFilter !== 'all' && getCountryCode(o) !== countryFilter) return false;

            if (productFilter !== 'all') {
                const hasProduct = o.order_items?.some((it) => it.product_name === productFilter);
                if (!hasProduct) return false;
            }

            if (q) {
                const blob = [
                    o.order_number,
                    o.email,
                    o.phone,
                    getCustomerName(o),
                    getCountry(o),
                    o.shipping_address?.city,
                    o.shipping_address?.region,
                    o.shipping_address?.address,
                    ...(o.order_items?.map((i) => i.product_name) || []),
                ].join(' ').toLowerCase();
                if (!blob.includes(q)) return false;
            }

            return true;
        });
    }, [orders, range, customFrom, customTo, searchQuery, productFilter, countryFilter]);

    const stats = useMemo(() => {
        const itemCount = filtered.reduce((n, o) => n + (o.order_items?.reduce((q, it) => q + Number(it.quantity || 0), 0) || 0), 0);
        const revenue = filtered.reduce((n, o) => n + Number(o.total || 0), 0);
        const countries = new Set(filtered.map(getCountry).filter(Boolean));
        return { count: filtered.length, itemCount, revenue, countries: countries.size };
    }, [filtered]);

    const productOptions = useMemo(() => {
        const set = new Set<string>();
        orders.forEach((o) => o.order_items?.forEach((it) => it.product_name && set.add(it.product_name)));
        return Array.from(set).sort();
    }, [orders]);

    const countryOptions = useMemo(() => {
        const map = new Map<string, string>();
        orders.forEach((o) => {
            const code = getCountryCode(o);
            const name = getCountry(o);
            if (code && name) map.set(code, name);
        });
        return Array.from(map.entries())
            .map(([code, name]) => ({ code, name }))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [orders]);

    const handleExportPDF = async () => {
        if (filtered.length === 0) {
            alert('No orders match the current filters.');
            return;
        }
        try {
            setExporting(true);
            // Lazy-loaded so the storefront doesn't pull in jsPDF.
            const [{ default: jsPDF }, autoTableMod] = await Promise.all([
                import('jspdf'),
                import('jspdf-autotable'),
            ]);
            const autoTable: any = (autoTableMod as any).default || (autoTableMod as any);

            const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
            const pageWidth = doc.internal.pageSize.getWidth();
            const now = new Date();
            const rangeLabel = range === 'custom' && customFrom && customTo
                ? `${customFrom} to ${customTo}`
                : PRESET_LABEL[range];

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(16);
            doc.text('KTU MARKET — International Orders Manifest', 40, 40);

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(10);
            doc.setTextColor(80);
            doc.text(`Generated ${now.toLocaleString('en-GB')}`, 40, 58);
            doc.text(`Window: ${rangeLabel}`, 40, 72);
            doc.text(
                `${stats.count} orders · ${stats.itemCount} units · ${stats.countries} countries · Revenue GH₵ ${stats.revenue.toFixed(2)}`,
                40,
                86
            );

            const summaryRows = filtered.map((o) => {
                const addr = o.shipping_address || {};
                const city = [addr.city, addr.region, addr.country].filter(Boolean).join(', ');
                const items = (o.order_items || [])
                    .map((it) => `${it.quantity}× ${it.product_name}${it.variant_name ? ` (${it.variant_name})` : ''}${it.sku ? ` [SKU ${it.sku}]` : ''}`)
                    .join('\n');
                return [
                    o.order_number,
                    formatDate(o.created_at).split(',')[0],
                    getCustomerName(o),
                    o.email + (o.phone ? `\n${o.phone}` : ''),
                    `${addr.address || ''}${addr.address ? '\n' : ''}${city}${addr.postalCode ? `\n${addr.postalCode}` : ''}`,
                    items,
                    `${(o.order_items || []).reduce((n, it) => n + Number(it.quantity || 0), 0)}`,
                    `GH₵ ${Number(o.total || 0).toFixed(2)}`,
                    `${o.payment_status}${o.payment_status === 'partially_paid' && o.metadata?.balance_due ? `\nBal GH₵ ${Number(o.metadata.balance_due).toFixed(2)}` : ''}\n${o.status}`,
                ];
            });

            autoTable(doc, {
                startY: 110,
                head: [[
                    'Order',
                    'Date',
                    'Customer',
                    'Contact',
                    'Shipping address',
                    'Items',
                    'Qty',
                    'Total',
                    'Status',
                ]],
                body: summaryRows,
                styles: { fontSize: 8, cellPadding: 4, valign: 'top', overflow: 'linebreak' },
                headStyles: { fillColor: [4, 120, 87], halign: 'left' },
                bodyStyles: { textColor: 30 },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                columnStyles: {
                    0: { cellWidth: 70, fontStyle: 'bold' },
                    1: { cellWidth: 60 },
                    2: { cellWidth: 90 },
                    3: { cellWidth: 110 },
                    4: { cellWidth: 150 },
                    5: { cellWidth: 200 },
                    6: { cellWidth: 30, halign: 'right' },
                    7: { cellWidth: 60, halign: 'right' },
                    8: { cellWidth: 70 },
                },
                margin: { left: 40, right: 40 },
                didDrawPage: () => {
                    const pageCount = (doc as any).getNumberOfPages();
                    const current = (doc as any).getCurrentPageInfo().pageNumber;
                    doc.setFontSize(8);
                    doc.setTextColor(120);
                    doc.text(`Page ${current} of ${pageCount}`, pageWidth - 90, doc.internal.pageSize.getHeight() - 20);
                    doc.text('sarahlawsonimports.com', 40, doc.internal.pageSize.getHeight() - 20);
                },
            });

            const fname = `international-orders-${now.toISOString().slice(0, 10)}.pdf`;
            doc.save(fname);
        } catch (err: any) {
            console.error('[International Orders] PDF export failed:', err);
            alert('Failed to export PDF: ' + (err.message || 'Unknown error'));
        } finally {
            setExporting(false);
        }
    };

    const statusBadge = (s: string) => {
        const map: Record<string, string> = {
            pending: 'bg-amber-100 text-amber-700 border-amber-200',
            processing: 'bg-blue-100 text-blue-700 border-blue-200',
            shipped: 'bg-emerald-100 text-emerald-700 border-emerald-200',
            dispatched_to_rider: 'bg-indigo-100 text-indigo-700 border-indigo-200',
            delivered: 'bg-green-100 text-green-700 border-green-200',
            cancelled: 'bg-red-100 text-red-700 border-red-200',
        };
        return map[s] || 'bg-gray-100 text-gray-700 border-gray-200';
    };
    const paymentBadge = (s: string) => {
        if (s === 'paid') return 'bg-emerald-100 text-emerald-700 border-emerald-200';
        if (s === 'partially_paid') return 'bg-amber-100 text-amber-800 border-amber-200';
        if (s === 'failed') return 'bg-red-100 text-red-700 border-red-200';
        return 'bg-gray-100 text-gray-700 border-gray-200';
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold text-gray-900 flex items-center gap-3">
                        <span className="inline-flex w-10 h-10 items-center justify-center bg-emerald-100 text-emerald-700 rounded-xl">
                            <i className="ri-earth-line text-xl"></i>
                        </span>
                        International Orders
                    </h1>
                    <p className="text-sm text-gray-600 mt-1">Every order shipping outside Ghana. Filter, then export a packing manifest for your suppliers.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button
                        onClick={fetchOrders}
                        className="inline-flex items-center gap-2 px-4 py-2.5 border-2 border-gray-200 hover:border-gray-300 text-gray-700 rounded-lg font-semibold transition-colors text-sm"
                    >
                        <i className="ri-refresh-line"></i>
                        Refresh
                    </button>
                    <button
                        onClick={handleExportPDF}
                        disabled={exporting || filtered.length === 0}
                        className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg font-semibold transition-colors text-sm"
                    >
                        {exporting ? <i className="ri-loader-4-line animate-spin"></i> : <i className="ri-file-pdf-2-line"></i>}
                        {exporting ? 'Generating…' : 'Download PDF'}
                    </button>
                </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm">
                    <p className="text-xs uppercase tracking-wide text-gray-500 font-semibold">Orders</p>
                    <p className="text-2xl font-bold text-gray-900 mt-1">{stats.count}</p>
                </div>
                <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm">
                    <p className="text-xs uppercase tracking-wide text-gray-500 font-semibold">Units to pack</p>
                    <p className="text-2xl font-bold text-gray-900 mt-1">{stats.itemCount}</p>
                </div>
                <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm">
                    <p className="text-xs uppercase tracking-wide text-gray-500 font-semibold">Countries</p>
                    <p className="text-2xl font-bold text-gray-900 mt-1">{stats.countries}</p>
                </div>
                <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm">
                    <p className="text-xs uppercase tracking-wide text-gray-500 font-semibold">Revenue</p>
                    <p className="text-2xl font-bold text-emerald-700 mt-1">GH₵ {stats.revenue.toFixed(2)}</p>
                </div>
            </div>

            <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm">
                <div className="grid lg:grid-cols-4 gap-4">
                    <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">Date range</label>
                        <select
                            value={range}
                            onChange={(e) => setRange(e.target.value as DateRange)}
                            className="w-full px-3 py-2.5 border-2 border-gray-200 rounded-lg bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-sm"
                        >
                            {(Object.keys(PRESET_LABEL) as DateRange[]).map((k) => (
                                <option key={k} value={k}>{PRESET_LABEL[k]}</option>
                            ))}
                        </select>
                    </div>

                    {range === 'custom' && (
                        <>
                            <div>
                                <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">From</label>
                                <input
                                    type="date"
                                    value={customFrom}
                                    onChange={(e) => setCustomFrom(e.target.value)}
                                    className="w-full px-3 py-2.5 border-2 border-gray-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">To</label>
                                <input
                                    type="date"
                                    value={customTo}
                                    onChange={(e) => setCustomTo(e.target.value)}
                                    className="w-full px-3 py-2.5 border-2 border-gray-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-sm"
                                />
                            </div>
                        </>
                    )}

                    <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">Country</label>
                        <select
                            value={countryFilter}
                            onChange={(e) => setCountryFilter(e.target.value)}
                            className="w-full px-3 py-2.5 border-2 border-gray-200 rounded-lg bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-sm"
                        >
                            <option value="all">All countries</option>
                            {countryOptions.map((c) => (
                                <option key={c.code} value={c.code}>{c.name}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">Product</label>
                        <select
                            value={productFilter}
                            onChange={(e) => setProductFilter(e.target.value)}
                            className="w-full px-3 py-2.5 border-2 border-gray-200 rounded-lg bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-sm"
                        >
                            <option value="all">All products</option>
                            {productOptions.map((p) => (
                                <option key={p} value={p}>{p}</option>
                            ))}
                        </select>
                    </div>

                    <div className={`${range === 'custom' ? 'lg:col-span-4' : 'lg:col-span-1'}`}>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">Search</label>
                        <div className="relative">
                            <i className="ri-search-line absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"></i>
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Order #, customer, city…"
                                className="w-full pl-10 pr-3 py-2.5 border-2 border-gray-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-sm"
                            />
                        </div>
                    </div>
                </div>
            </div>

            <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden">
                {loading ? (
                    <div className="p-12 text-center text-gray-500">
                        <i className="ri-loader-4-line text-3xl animate-spin block mb-3"></i>
                        Loading international orders…
                    </div>
                ) : error ? (
                    <div className="p-12 text-center text-red-600">
                        <i className="ri-error-warning-line text-3xl block mb-3"></i>
                        {error}
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="p-12 text-center text-gray-500">
                        <i className="ri-earth-line text-4xl text-gray-300 block mb-3"></i>
                        <p className="font-semibold text-gray-700">No international orders match these filters</p>
                        <p className="text-sm mt-1">Try widening the date range or clearing filters.</p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100 text-left">
                                <tr>
                                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-600">Order</th>
                                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-600">Customer</th>
                                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-600">Destination</th>
                                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-600">Items</th>
                                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-600 text-right">Total</th>
                                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-600">Status</th>
                                    <th className="px-4 py-3"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {filtered.map((o) => {
                                    const addr = o.shipping_address || {};
                                    const dest = [addr.city, addr.region].filter(Boolean).join(', ');
                                    const country = getCountry(o);
                                    const units = (o.order_items || []).reduce((n, it) => n + Number(it.quantity || 0), 0);
                                    return (
                                        <tr key={o.id} className="hover:bg-gray-50">
                                            <td className="px-4 py-3 align-top">
                                                <p className="font-mono text-xs font-semibold text-gray-900">{o.order_number}</p>
                                                <p className="text-xs text-gray-500 mt-1">{formatDate(o.created_at)}</p>
                                            </td>
                                            <td className="px-4 py-3 align-top">
                                                <p className="font-semibold text-gray-900 text-sm">{getCustomerName(o)}</p>
                                                <p className="text-xs text-gray-500 break-all">{o.email}</p>
                                                {o.phone && <p className="text-xs text-gray-500">{o.phone}</p>}
                                            </td>
                                            <td className="px-4 py-3 align-top">
                                                <p className="text-sm font-semibold text-gray-900">{country}</p>
                                                {dest && <p className="text-xs text-gray-500">{dest}</p>}
                                                {addr.address && <p className="text-xs text-gray-500 mt-0.5 max-w-xs truncate" title={addr.address}>{addr.address}</p>}
                                            </td>
                                            <td className="px-4 py-3 align-top">
                                                <ul className="text-xs text-gray-700 space-y-0.5 max-w-xs">
                                                    {(o.order_items || []).slice(0, 3).map((it, idx) => (
                                                        <li key={idx} className="truncate">
                                                            <span className="font-semibold text-gray-900">{it.quantity}×</span> {it.product_name}{it.variant_name ? ` · ${it.variant_name}` : ''}
                                                        </li>
                                                    ))}
                                                    {(o.order_items?.length || 0) > 3 && (
                                                        <li className="text-gray-400">+{(o.order_items!.length - 3)} more</li>
                                                    )}
                                                </ul>
                                                <p className="text-xs text-gray-400 mt-1">{units} {units === 1 ? 'unit' : 'units'}</p>
                                            </td>
                                            <td className="px-4 py-3 align-top text-right">
                                                <p className="font-bold text-gray-900">GH₵ {Number(o.total).toFixed(2)}</p>
                                                {o.payment_status === 'partially_paid' && o.metadata?.balance_due && (
                                                    <p className="text-[11px] text-amber-700 font-semibold mt-0.5">Bal GH₵ {Number(o.metadata.balance_due).toFixed(2)}</p>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 align-top">
                                                <div className="flex flex-col gap-1.5">
                                                    <span className={`inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-semibold border w-fit capitalize ${statusBadge(o.status)}`}>
                                                        {o.status.replace(/_/g, ' ')}
                                                    </span>
                                                    <span className={`inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-semibold border w-fit capitalize ${paymentBadge(o.payment_status)}`}>
                                                        {o.payment_status === 'partially_paid' ? 'Deposit paid' : o.payment_status}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 align-top text-right">
                                                <Link
                                                    href={`/admin/orders/${o.id}`}
                                                    className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 text-sm font-semibold whitespace-nowrap"
                                                >
                                                    Open
                                                    <i className="ri-arrow-right-line"></i>
                                                </Link>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}
