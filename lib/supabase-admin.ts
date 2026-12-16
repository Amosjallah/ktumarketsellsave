import 'server-only';

/**
 * Privileged data-access client for server code (API routes, server
 * components, server actions).
 *
 * It uses the Supabase service-role key, which bypasses row-level security —
 * the equivalent of the old admin client, with the same interface:
 *
 *   supabaseAdmin.from('orders').select('*').eq('id', id).single()
 *   supabaseAdmin.rpc('mark_order_paid', { order_ref })
 *   supabaseAdmin.auth.getUser(token)
 *   supabaseAdmin.auth.admin.createUser({ email, password })
 *   supabaseAdmin.storage.from('products').upload(path, file)
 *
 * The service-role key is secret: this module is server-only.
 */

import { createClient } from '@supabase/supabase-js';

export const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
    }
);
