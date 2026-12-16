-- Order alerts on staff phones (Web Push).
--
-- One row per browser or installed admin app that asked for alerts. The
-- endpoint is the address the browser's push service gave us; p256dh and auth
-- are that browser's public keys, used to encrypt each alert for it. Rows are
-- removed when the staff member turns alerts off, or when the push service
-- says the address no longer exists.

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  device_label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  last_sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS push_subscriptions_user_id_idx
  ON public.push_subscriptions (user_id);

COMMENT ON TABLE public.push_subscriptions IS
  'Browsers and installed admin apps that receive new-order alerts.';
