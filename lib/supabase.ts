'use client';

/**
 * Data-access client for browser code.
 *
 * This is the real Supabase client. It talks straight to the Supabase
 * project's REST / Auth / Storage APIs using the public anon key, so every
 * query runs under row-level security as the signed-in user:
 *
 *   supabase.from('products').select('*').eq('status', 'active')
 *   supabase.auth.signInWithPassword({ email, password })
 *   supabase.storage.from('products').upload(path, file)
 *   supabase.rpc('mark_order_paid', { order_ref })
 *
 * `createBrowserClient` keeps the auth session in cookies so the server
 * (middleware, route handlers, server components) sees the same session.
 */

import { createBrowserClient } from '@supabase/ssr';
import type { Session } from '@supabase/supabase-js';

export type { Session };

export const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);
