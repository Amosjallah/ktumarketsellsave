-- SMS resend log and the partner (affiliate) program.
-- HairBudget uses public.users, not auth.users. The app talks to Postgres
-- through the query engine, so these tables do not enable row-level security.

CREATE TABLE IF NOT EXISTS public.sms_resend_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id text NOT NULL,
  phase text NOT NULL,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  phone text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'insufficient_balance', 'skipped')),
  moolre_code text,
  error_message text,
  attempts int NOT NULL DEFAULT 0,
  last_attempted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_resend_log_unique_orders
  ON public.sms_resend_log (batch_id, phase, order_id)
  WHERE phase = 'orders';

CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_resend_log_unique_apology
  ON public.sms_resend_log (batch_id, phase, phone)
  WHERE phase = 'apology';

CREATE INDEX IF NOT EXISTS idx_sms_resend_log_batch_status
  ON public.sms_resend_log (batch_id, status);

DO $$ BEGIN
  CREATE TYPE affiliate_status AS ENUM ('pending', 'active', 'suspended', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE affiliate_commission_status AS ENUM ('pending', 'matured', 'paid', 'clawed_back', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE affiliate_payout_status AS ENUM ('pending', 'processing', 'paid', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.affiliates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES public.users(id) ON DELETE SET NULL,
  code text NOT NULL UNIQUE,
  status affiliate_status NOT NULL DEFAULT 'pending',
  commission_pct numeric NOT NULL DEFAULT 10 CHECK (commission_pct >= 0 AND commission_pct <= 100),
  pending_commission_pct numeric CHECK (pending_commission_pct IS NULL OR (pending_commission_pct >= 0 AND pending_commission_pct <= 100)),
  commission_requested_at timestamptz,
  full_name text,
  email text,
  phone text,
  payout_method text DEFAULT 'momo',
  payout_number text,
  payout_provider text,
  payout_name text,
  total_earned numeric NOT NULL DEFAULT 0,
  total_paid numeric NOT NULL DEFAULT 0,
  balance_pending numeric NOT NULL DEFAULT 0,
  balance_available numeric NOT NULL DEFAULT 0,
  notes text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_affiliates_code ON public.affiliates (code);
CREATE INDEX IF NOT EXISTS idx_affiliates_status ON public.affiliates (status);

CREATE TABLE IF NOT EXISTS public.affiliate_clicks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_id uuid REFERENCES public.affiliates(id) ON DELETE CASCADE,
  code text NOT NULL,
  landing_path text,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  ip_hash text,
  user_agent text,
  referrer text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_affiliate_clicks_affiliate ON public.affiliate_clicks (affiliate_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.affiliate_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_id uuid NOT NULL REFERENCES public.affiliates(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  order_number text NOT NULL,
  base_amount numeric NOT NULL,
  commission_pct numeric NOT NULL,
  commission_amount numeric NOT NULL,
  status affiliate_commission_status NOT NULL DEFAULT 'pending',
  matures_at timestamptz,
  payout_id uuid,
  matured_at timestamptz,
  paid_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_affiliate_commissions_order UNIQUE (order_id)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_affiliate ON public.affiliate_commissions (affiliate_id, status);
CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_status ON public.affiliate_commissions (status, matures_at);

CREATE TABLE IF NOT EXISTS public.affiliate_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_id uuid NOT NULL REFERENCES public.affiliates(id) ON DELETE CASCADE,
  amount numeric NOT NULL,
  method text DEFAULT 'momo',
  destination text,
  provider text,
  status affiliate_payout_status NOT NULL DEFAULT 'pending',
  moolre_ref text,
  failure_reason text,
  processed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_affiliate_payouts_affiliate ON public.affiliate_payouts (affiliate_id, status);

DO $$ BEGIN
  ALTER TABLE public.affiliate_commissions
    ADD CONSTRAINT fk_affiliate_commissions_payout
    FOREIGN KEY (payout_id) REFERENCES public.affiliate_payouts(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.affiliate_product_markups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_id uuid NOT NULL REFERENCES public.affiliates(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  markup_type text NOT NULL DEFAULT 'pct' CHECK (markup_type IN ('pct', 'price')),
  markup_pct numeric NOT NULL DEFAULT 0 CHECK (markup_pct >= 0 AND markup_pct <= 100),
  fixed_price numeric,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_affiliate_product UNIQUE (affiliate_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_product_markups_affiliate
  ON public.affiliate_product_markups (affiliate_id);
CREATE INDEX IF NOT EXISTS idx_affiliate_product_markups_status
  ON public.affiliate_product_markups (status);

DO $$ BEGIN
  CREATE TRIGGER set_affiliates_updated_at BEFORE UPDATE ON public.affiliates
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
EXCEPTION WHEN undefined_function THEN NULL; WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_affiliate_commissions_updated_at BEFORE UPDATE ON public.affiliate_commissions
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
EXCEPTION WHEN undefined_function THEN NULL; WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_affiliate_product_markups_updated_at
    BEFORE UPDATE ON public.affiliate_product_markups
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
EXCEPTION WHEN undefined_function THEN NULL; WHEN duplicate_object THEN NULL; END $$;

INSERT INTO public.site_settings (key, value, category)
VALUES (
  'affiliate',
  jsonb_build_object(
    'enabled', true,
    'default_commission_pct', 10,
    'max_commission_pct', 50,
    'attribution_days', 30,
    'maturity_days', 7,
    'min_payout', 0,
    'cookie_name', 'hb_ref',
    'auto_disburse', false
  ),
  'affiliate'
)
ON CONFLICT (key) DO NOTHING;
