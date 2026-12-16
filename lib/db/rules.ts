import type { QueryDescriptor } from './types';
import type { RowConstraint } from './engine';

/**
 * Authorization rules for queries arriving from the browser (/api/db).
 * These mirror the row-level security policies the store was designed with:
 *
 *  - anon:   public storefront reads, guest checkout writes
 *  - user:   everything anon can do, plus own-row access (uid-scoped)
 *  - staff:  full access (admin & staff roles)
 *
 * Server-side code (API routes, payment webhooks) uses the service-role
 * shim which bypasses these rules entirely — same model as before.
 */

export type CallerRole = 'anon' | 'user' | 'staff';

type Action = 'select' | 'insert' | 'update' | 'upsert' | 'delete';

interface TableRule {
    /** actions allowed per role; staff is implicitly allowed everything */
    anon?: Action[];
    user?: Action[];
    /** extra WHERE constraint applied to non-staff SELECTs */
    readConstraint?: string;
    /** extra WHERE constraint applied to non-staff UPDATE/DELETE */
    writeConstraint?: string;
    /** validate/adjust insert rows for non-staff callers; throw to reject */
    checkInsert?: (row: any, userId: string | null) => void;
    /**
     * Columns that act as a key a shopper must already hold (an order number,
     * a coupon code). A non-staff SELECT that does not pin one of them to an
     * exact value gets `listConstraint` instead of `readConstraint`, so the
     * table can be looked up but never listed.
     */
    lookupKeys?: string[];
    listConstraint?: string;
}

const OWN_ROW = '{t}.user_id = $UID';
const OWN_OR_GUEST_ORDER =
    'EXISTS (SELECT 1 FROM orders _o WHERE _o.id = {t}.order_id AND (_o.user_id IS NULL OR _o.user_id = $UID))';
const OWN_ORDER_ONLY =
    'EXISTS (SELECT 1 FROM orders _o WHERE _o.id = {t}.order_id AND _o.user_id = $UID)';
/** Matches no rows: `x = NULL` is never true, and no column is compared to itself here. */
const NO_ROWS = 'FALSE';

const RULES: Record<string, TableRule> = {
    profiles: {
        user: ['select', 'update'],
        readConstraint: '{t}.id = $UID',
        writeConstraint: '{t}.id = $UID',
    },
    addresses: {
        user: ['select', 'insert', 'update', 'delete', 'upsert'],
        readConstraint: OWN_ROW,
        writeConstraint: OWN_ROW,
        checkInsert: (row, uid) => {
            if (!uid || row.user_id !== uid) throw new Error('Addresses must belong to the signed-in user');
        },
    },
    categories: { anon: ['select'], user: ['select'] },
    products: {
        anon: ['select'],
        user: ['select'],
        readConstraint: "{t}.status = 'active'",
    },
    product_images: { anon: ['select'], user: ['select'] },
    product_variants: { anon: ['select'], user: ['select'] },
    // A coupon is found by typing its code; the list of codes is for staff.
    coupons: {
        anon: ['select'],
        user: ['select'],
        lookupKeys: ['code', 'id'],
        listConstraint: NO_ROWS,
    },
    // A guest order is opened with its order number (the shopper gets it by SMS
    // and email). Without one, a signed-in shopper sees only their own orders
    // and a guest sees none.
    orders: {
        anon: ['select', 'insert'],
        user: ['select', 'insert'],
        readConstraint: '({t}.user_id IS NULL OR {t}.user_id = $UID)',
        lookupKeys: ['order_number', 'id'],
        listConstraint: OWN_ROW,
        checkInsert: (row, uid) => {
            const target = row.user_id ?? null;
            if (uid ? target !== null && target !== uid : target !== null) {
                throw new Error('Order user_id must match the caller');
            }
            // A shopper's order always starts unpaid. Only Zoe Pay's confirmation
            // (lib/zoepay-confirm.ts) or staff can record money against it.
            const unpaid = (v: unknown) => v === undefined || v === null || v === 'pending';
            if (!unpaid(row.payment_status) || !unpaid(row.status) || Number(row.amount_paid || 0) !== 0) {
                throw new Error('A new order must start unpaid');
            }
        },
    },
    order_items: {
        anon: ['select', 'insert'],
        user: ['select', 'insert'],
        readConstraint: OWN_OR_GUEST_ORDER,
        lookupKeys: ['order_id', 'id'],
        listConstraint: OWN_ORDER_ONLY,
    },
    order_status_history: {
        user: ['select'],
        readConstraint: 'EXISTS (SELECT 1 FROM orders _o WHERE _o.id = {t}.order_id AND _o.user_id = $UID)',
    },
    cart_items: {
        user: ['select', 'insert', 'update', 'delete', 'upsert'],
        readConstraint: OWN_ROW,
        writeConstraint: OWN_ROW,
        checkInsert: (row, uid) => {
            if (!uid || row.user_id !== uid) throw new Error('Cart items must belong to the signed-in user');
        },
    },
    wishlist_items: {
        user: ['select', 'insert', 'delete', 'upsert'],
        readConstraint: OWN_ROW,
        writeConstraint: OWN_ROW,
        checkInsert: (row, uid) => {
            if (!uid || row.user_id !== uid) throw new Error('Wishlist items must belong to the signed-in user');
        },
    },
    reviews: {
        anon: ['select'],
        user: ['select', 'insert', 'update'],
        readConstraint: "({t}.status = 'approved' OR {t}.user_id = $UID)",
        writeConstraint: OWN_ROW,
        checkInsert: (row, uid) => {
            if (!uid || row.user_id !== uid) throw new Error('Reviews must belong to the signed-in user');
        },
    },
    review_images: {
        anon: ['select'],
        user: ['select'],
        readConstraint:
            "EXISTS (SELECT 1 FROM reviews _r WHERE _r.id = {t}.review_id AND (_r.status = 'approved' OR _r.user_id = $UID))",
    },
    blog_posts: {
        anon: ['select'],
        user: ['select'],
        readConstraint: "{t}.status = 'published'",
    },
    support_tickets: {
        user: ['select', 'insert', 'update'],
        readConstraint: OWN_ROW,
        writeConstraint: OWN_ROW,
        checkInsert: (row, uid) => {
            if (!uid || row.user_id !== uid) throw new Error('Tickets must belong to the signed-in user');
        },
    },
    support_messages: {
        user: ['select', 'insert'],
        readConstraint:
            'EXISTS (SELECT 1 FROM support_tickets _t WHERE _t.id = {t}.ticket_id AND _t.user_id = $UID)',
    },
    return_requests: {
        user: ['select', 'insert'],
        readConstraint: OWN_ROW,
        checkInsert: (row, uid) => {
            if (!uid || row.user_id !== uid) throw new Error('Returns must belong to the signed-in user');
        },
    },
    return_items: {
        user: ['select'],
        readConstraint:
            'EXISTS (SELECT 1 FROM return_requests _r WHERE _r.id = {t}.return_request_id AND _r.user_id = $UID)',
    },
    notifications: {
        user: ['select', 'insert', 'update', 'delete'],
        readConstraint: OWN_ROW,
        writeConstraint: OWN_ROW,
        checkInsert: (row, uid) => {
            if (!uid || row.user_id !== uid) throw new Error('Notifications must belong to the signed-in user');
        },
    },
    pages: { anon: ['select'], user: ['select'] },
    site_settings: { anon: ['select'], user: ['select'] },
    cms_content: {
        anon: ['select'],
        user: ['select'],
        readConstraint: '{t}.is_active = true',
    },
    banners: {
        anon: ['select'],
        user: ['select'],
        readConstraint: '{t}.is_active = true',
    },
    navigation_menus: { anon: ['select'], user: ['select'] },
    navigation_items: {
        anon: ['select'],
        user: ['select'],
        readConstraint: '{t}.is_active = true',
    },
    store_modules: { anon: ['select'], user: ['select'] },
    store_settings: { anon: ['select'], user: ['select'] },
    contact_submissions: {
        anon: ['insert'],
        user: ['insert'],
    },
    // staff-only tables: customers, audit_logs, storage_objects, users
};

/** Stored functions callable from the browser, per role. */
const RPC_RULES: Record<string, CallerRole[]> = {
    upsert_customer_from_order: ['anon', 'user', 'staff'],
    mark_order_paid: ['staff'],
    record_manual_payment: ['staff'],
    get_all_customer_emails: ['staff'],
    get_all_customer_phones: ['staff'],
    reduce_stock_on_order: ['staff'],
    update_customer_stats: ['staff'],
    redeem_coupon: ['anon', 'user', 'staff'],
};

export interface AuthorizedPlan {
    constraints: RowConstraint[];
}

/** True when the query pins one of `keys` to an exact, non-empty value. */
function pinsLookupKey(q: QueryDescriptor, keys: string[]): boolean {
    const exact = (value: unknown) =>
        (typeof value === 'string' && value.trim().length >= 3 && !/[%*]/.test(value)) ||
        typeof value === 'number';

    for (const f of q.filters || []) {
        if (!f) continue;
        if (f.op === 'eq' && f.column && keys.includes(f.column) && exact(f.value)) return true;
        // A case-insensitive match counts only when it carries no wildcard.
        if ((f.op === 'ilike' || f.op === 'like') && f.column && keys.includes(f.column)) {
            if (exact(f.value) && !String(f.value).includes('_')) return true;
        }
        if (f.op === 'match' && f.value && typeof f.value === 'object') {
            if (keys.some((k) => exact((f.value as Record<string, unknown>)[k]))) return true;
        }
        // or(id.eq.X,order_number.eq.X): every branch must be an exact key match.
        if (f.op === 'or' && typeof f.expression === 'string') {
            const branches = f.expression.split(',').map((b) => b.trim()).filter(Boolean);
            const allKeyed =
                branches.length > 0 &&
                branches.every((b) => {
                    const m = b.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\.eq\.(.+)$/);
                    return !!m && keys.includes(m[1]) && exact(m[2]);
                });
            if (allKeyed) return true;
        }
    }
    return false;
}

/**
 * Guard for tables reached through embedded selects and embedded filters.
 * Without it a public table could be used as a doorway to a private one
 * (`products` → `order_items` → `orders` → `users`).
 */
export function embedGuardFor(role: CallerRole): ((parent: string, table: string) => string | null) | undefined {
    if (role === 'staff') return undefined;
    return (parent, table) => {
        const rule = RULES[table];
        const allowed = (rule && (role === 'user' ? rule.user : rule.anon)) || [];
        if (!rule || !allowed.includes('select')) {
            throw new Error(`Access to table "${table}" is not allowed`);
        }
        // Rows hanging off an order the caller was allowed to open are fine;
        // reached any other way, key-protected tables show only the caller's own rows.
        if (rule.lookupKeys) {
            const viaOwner = table === 'order_items' && parent === 'orders';
            return viaOwner ? rule.readConstraint || null : rule.listConstraint || NO_ROWS;
        }
        return rule.readConstraint || null;
    };
}

export function authorizeQuery(
    q: QueryDescriptor,
    role: CallerRole,
    userId: string | null
): AuthorizedPlan {
    if (role === 'staff') return { constraints: [] };

    const rule = RULES[q.table];
    if (!rule) throw new Error(`Access to table "${q.table}" is not allowed`);

    const allowed = (role === 'user' ? rule.user : rule.anon) || [];
    if (!allowed.includes(q.action)) {
        throw new Error(`"${q.action}" on "${q.table}" is not allowed`);
    }

    if ((q.action === 'insert' || q.action === 'upsert') && rule.checkInsert) {
        const rows = Array.isArray(q.values) ? q.values : [q.values];
        for (const row of rows) rule.checkInsert(row || {}, userId);
    }

    const constraints: RowConstraint[] = [];
    if (q.action === 'select') {
        const lookup = !rule.lookupKeys || pinsLookupKey(q, rule.lookupKeys);
        const sql = lookup ? rule.readConstraint : rule.listConstraint || NO_ROWS;
        if (sql) constraints.push({ sql });
    }
    if ((q.action === 'update' || q.action === 'delete') && rule.writeConstraint) {
        constraints.push({ sql: rule.writeConstraint });
    }
    return { constraints };
}

export function authorizeRpc(fn: string, role: CallerRole): void {
    const allowed = RPC_RULES[fn];
    if (!allowed || !allowed.includes(role)) {
        throw new Error(`Function "${fn}" is not callable`);
    }
}
