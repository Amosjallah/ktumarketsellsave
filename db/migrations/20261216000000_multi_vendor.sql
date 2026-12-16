-- ============================================================================
-- MULTI-VENDOR MARKETPLACE FOUNDATION (KTU MARKET)
-- ============================================================================
-- Turns a single-seller store into a campus marketplace:
--   * a new 'vendor' account role
--   * a vendors table (one shop per account, admin-approved)
--   * products.vendor_id  — which vendor owns a listing
--   * order_items.vendor_id + vendor_orders — each order splits per vendor
--   * orders.customer_confirmed_at — "I received my order" confirmation
--
-- Safe to re-run. Apply with:  npm run db:migrate
-- ============================================================================

-- 1. New account role -------------------------------------------------------
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'vendor';

-- 2. Vendor approval status -------------------------------------------------
DO $$
BEGIN
  CREATE TYPE vendor_status AS ENUM ('pending', 'approved', 'suspended', 'rejected');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

DO $$
BEGIN
  CREATE TYPE vendor_order_status AS ENUM ('pending', 'processing', 'shipped', 'delivered', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

-- 3. Vendors ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendors (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  shop_name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  logo_url text,
  banner_url text,
  phone text,
  email text,
  faculty text,
  status vendor_status NOT NULL DEFAULT 'pending'::vendor_status,
  commission_rate numeric NOT NULL DEFAULT 0,
  rejection_reason text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vendors_user ON public.vendors USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_vendors_status ON public.vendors USING btree (status);
CREATE INDEX IF NOT EXISTS idx_vendors_slug ON public.vendors USING btree (slug);

-- 4. Which vendor owns a product --------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_products_vendor ON public.products USING btree (vendor_id);

-- 5. Per-vendor split of an order -------------------------------------------
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_items_vendor ON public.order_items USING btree (vendor_id);

CREATE TABLE IF NOT EXISTS public.vendor_orders (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  status vendor_order_status NOT NULL DEFAULT 'pending'::vendor_order_status,
  subtotal numeric NOT NULL DEFAULT 0,
  item_count integer NOT NULL DEFAULT 0,
  fulfilled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, vendor_id)
);

CREATE INDEX IF NOT EXISTS idx_vendor_orders_vendor ON public.vendor_orders USING btree (vendor_id);
CREATE INDEX IF NOT EXISTS idx_vendor_orders_order ON public.vendor_orders USING btree (order_id);

-- 6. Customer "order received" confirmation ---------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS customer_confirmed_at timestamptz;

COMMENT ON COLUMN public.orders.customer_confirmed_at IS
  'When the customer confirmed they received the order.';

-- 7. Keep vendor_orders in sync with order_items ----------------------------
-- Every order line that belongs to a vendor is rolled up into one vendor_orders
-- row per (order, vendor). The checkout only has to set order_items.vendor_id;
-- the roll-up happens here so the browser never writes vendor_orders directly.
CREATE OR REPLACE FUNCTION public.sync_vendor_order_from_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_vendor uuid;
BEGIN
  v_vendor := NEW.vendor_id;

  -- Fall back to the product's owner when the line did not carry one.
  IF v_vendor IS NULL AND NEW.product_id IS NOT NULL THEN
    SELECT vendor_id INTO v_vendor FROM products WHERE id = NEW.product_id;
  END IF;

  -- A platform/admin-owned line has no vendor, so there is nothing to split.
  IF v_vendor IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.vendor_id IS NULL THEN
    UPDATE order_items SET vendor_id = v_vendor WHERE id = NEW.id;
  END IF;

  INSERT INTO public.vendor_orders (order_id, vendor_id, subtotal, item_count)
  VALUES (NEW.order_id, v_vendor, COALESCE(NEW.total_price, 0), COALESCE(NEW.quantity, 0))
  ON CONFLICT (order_id, vendor_id) DO UPDATE
    SET subtotal   = vendor_orders.subtotal + COALESCE(EXCLUDED.subtotal, 0),
        item_count = vendor_orders.item_count + COALESCE(EXCLUDED.item_count, 0),
        updated_at = now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_vendor_order ON public.order_items;
CREATE TRIGGER trg_sync_vendor_order
  AFTER INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.sync_vendor_order_from_item();

-- When the customer confirms receipt, mark every vendor split as delivered.
CREATE OR REPLACE FUNCTION public.confirm_order_received(order_ref text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  target_order orders;
BEGIN
  SELECT * INTO target_order FROM orders WHERE order_number = order_ref;
  IF target_order.id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE orders
  SET customer_confirmed_at = COALESCE(customer_confirmed_at, now()),
      updated_at = now()
  WHERE id = target_order.id
  RETURNING * INTO target_order;

  UPDATE vendor_orders
  SET status = 'delivered'::vendor_order_status,
      fulfilled_at = COALESCE(fulfilled_at, now()),
      updated_at = now()
  WHERE order_id = target_order.id
    AND status <> 'cancelled'::vendor_order_status;

  RETURN to_jsonb(target_order);
END;
$$;

-- 8. updated_at triggers ----------------------------------------------------
DROP TRIGGER IF EXISTS update_vendors_updated_at ON public.vendors;
CREATE TRIGGER update_vendors_updated_at BEFORE UPDATE ON public.vendors
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_vendor_orders_updated_at ON public.vendor_orders;
CREATE TRIGGER update_vendor_orders_updated_at BEFORE UPDATE ON public.vendor_orders
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 9. Row-level security (defence in depth; the app authorises at the API) ----
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_orders ENABLE ROW LEVEL SECURITY;

-- Vendor helpers used by the policies below.
CREATE OR REPLACE FUNCTION public.current_vendor_id()
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT id FROM public.vendors WHERE user_id = auth.uid() LIMIT 1;
$$;

-- Approved vendors are publicly visible so their shop page can render.
DROP POLICY IF EXISTS "Public view approved vendors" ON public.vendors;
CREATE POLICY "Public view approved vendors" ON public.vendors
  FOR SELECT USING (status = 'approved'::vendor_status);

DROP POLICY IF EXISTS "Vendors view own record" ON public.vendors;
CREATE POLICY "Vendors view own record" ON public.vendors
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Staff manage vendors" ON public.vendors;
CREATE POLICY "Staff manage vendors" ON public.vendors
  FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

DROP POLICY IF EXISTS "Vendors update own record" ON public.vendors;
CREATE POLICY "Vendors update own record" ON public.vendors
  FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Vendors view own orders" ON public.vendor_orders;
CREATE POLICY "Vendors view own orders" ON public.vendor_orders
  FOR SELECT USING (vendor_id = public.current_vendor_id());

DROP POLICY IF EXISTS "Vendors update own orders" ON public.vendor_orders;
CREATE POLICY "Vendors update own orders" ON public.vendor_orders
  FOR UPDATE USING (vendor_id = public.current_vendor_id())
  WITH CHECK (vendor_id = public.current_vendor_id());

DROP POLICY IF EXISTS "Staff manage vendor orders" ON public.vendor_orders;
CREATE POLICY "Staff manage vendor orders" ON public.vendor_orders
  FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Vendors can see the order lines that belong to them.
DROP POLICY IF EXISTS "Vendors view own order items" ON public.order_items;
CREATE POLICY "Vendors view own order items" ON public.order_items
  FOR SELECT USING (vendor_id = public.current_vendor_id());
