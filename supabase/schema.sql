-- ============================================================================
-- KTU MARKET — COMPLETE SUPABASE SCHEMA
-- ============================================================================
-- Paste this ENTIRE file into the Supabase SQL Editor (SQL → New query) and
-- click "Run". It builds the whole database in one go:
--
--   * extensions, enum types and helper functions
--   * every table (storefront, orders, CMS, admin tools, vendors, affiliates)
--   * indexes and triggers
--   * row-level security — storefront reads anonymously, customers touch only
--     their own rows, staff/admin see everything, vendors see only their shop
--   * Supabase Storage buckets for uploaded files
--   * seed rows (KTU MARKET branding, campus categories)
--
-- Auth is Supabase Auth: sign-ups land in auth.users and a trigger mirrors them
-- into public.profiles. The service-role key (server routes) bypasses RLS.
--
-- Run it once against a fresh project.
-- ============================================================================


-- ============================================================================
-- 1. EXTENSIONS
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;


-- ============================================================================
-- 2. CUSTOM ENUM TYPES
-- ============================================================================
-- A marketplace account can also be a vendor, and an order can be part-paid,
-- so those values are part of the types from the start.
DO $$ BEGIN CREATE TYPE user_role AS ENUM ('admin', 'staff', 'customer', 'vendor'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE gender_type AS ENUM ('male', 'female', 'other', 'prefer_not_to_say'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE address_type AS ENUM ('shipping', 'billing', 'both'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE product_status AS ENUM ('active', 'draft', 'archived'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE category_status AS ENUM ('active', 'inactive'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE order_status AS ENUM ('pending', 'awaiting_payment', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE payment_status AS ENUM ('pending', 'paid', 'failed', 'refunded', 'partially_refunded', 'partially_paid'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE discount_type AS ENUM ('percentage', 'fixed_amount', 'free_shipping'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE review_status AS ENUM ('pending', 'approved', 'rejected'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE blog_status AS ENUM ('draft', 'published', 'archived'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE ticket_status AS ENUM ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE ticket_priority AS ENUM ('low', 'medium', 'high', 'urgent'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE return_status AS ENUM ('pending', 'approved', 'rejected', 'processing', 'completed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Marketplace additions ------------------------------------------------------

DO $$ BEGIN
  CREATE TYPE vendor_status AS ENUM ('pending', 'approved', 'suspended', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE vendor_order_status AS ENUM ('pending', 'processing', 'shipped', 'delivered', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE affiliate_status AS ENUM ('pending', 'active', 'suspended', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE affiliate_commission_status AS ENUM ('pending', 'matured', 'paid', 'clawed_back', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE affiliate_payout_status AS ENUM ('pending', 'processing', 'paid', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;


-- ============================================================================
-- 3. HELPER FUNCTIONS (needed before tables for RLS policies)
-- ============================================================================

-- Check if current user is admin or staff
CREATE OR REPLACE FUNCTION public.is_admin_or_staff()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
    AND role IN ('admin', 'staff')
  );
END;
$$;

-- Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Handle new auth user -> create profile (captures sign-up metadata)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_first_name text;
  v_last_name  text;
  v_phone      text;
  v_newsletter boolean;
  v_full_name  text;
BEGIN
  v_first_name := NULLIF(trim(coalesce(NEW.raw_user_meta_data->>'first_name', '')), '');
  v_last_name  := NULLIF(trim(coalesce(NEW.raw_user_meta_data->>'last_name', '')), '');
  v_phone      := NULLIF(trim(coalesce(NEW.raw_user_meta_data->>'phone', '')), '');
  v_newsletter := COALESCE((NEW.raw_user_meta_data->>'newsletter')::boolean, false);

  v_full_name := NULLIF(
    trim(BOTH ' ' FROM concat_ws(' ', v_first_name, v_last_name)),
    ''
  );

  INSERT INTO public.profiles (id, email, role, full_name, phone, preferences)
  VALUES (
    NEW.id,
    NEW.email,
    'customer',
    v_full_name,
    v_phone,
    jsonb_build_object('newsletter', v_newsletter)
  )
  ON CONFLICT (id) DO UPDATE
    SET full_name   = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
        phone       = COALESCE(EXCLUDED.phone, public.profiles.phone),
        preferences = public.profiles.preferences || EXCLUDED.preferences;

  RETURN NEW;
END;
$$;

-- Update product rating stats from reviews
CREATE OR REPLACE FUNCTION public.update_product_rating_stats()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE products
  SET rating_avg = (
    SELECT COALESCE(AVG(rating), 0)
    FROM reviews
    WHERE product_id = COALESCE(NEW.product_id, OLD.product_id)
    AND status = 'approved'
  ),
  review_count = (
    SELECT COUNT(*)
    FROM reviews
    WHERE product_id = COALESCE(NEW.product_id, OLD.product_id)
    AND status = 'approved'
  ),
  updated_at = now()
  WHERE id = COALESCE(NEW.product_id, OLD.product_id);
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Upsert customer from order (deduplication logic)
CREATE OR REPLACE FUNCTION public.upsert_customer_from_order(
  p_email text,
  p_phone text,
  p_full_name text,
  p_first_name text,
  p_last_name text,
  p_user_id uuid DEFAULT NULL,
  p_address jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_customer_id UUID;
  v_existing_email TEXT;
  v_existing_phone TEXT;
  v_existing_secondary_email TEXT;
  v_existing_secondary_phone TEXT;
BEGIN
  -- Try to find existing customer by email first (check both primary and secondary)
  SELECT id, email, phone, secondary_email, secondary_phone
  INTO v_customer_id, v_existing_email, v_existing_phone, v_existing_secondary_email, v_existing_secondary_phone
  FROM customers
  WHERE email = p_email OR secondary_email = p_email
  LIMIT 1;

  -- If not found by email, try to find by phone number (check both primary and secondary)
  IF v_customer_id IS NULL AND p_phone IS NOT NULL AND p_phone != '' THEN
    SELECT id, email, phone, secondary_email, secondary_phone
    INTO v_customer_id, v_existing_email, v_existing_phone, v_existing_secondary_email, v_existing_secondary_phone
    FROM customers
    WHERE phone = p_phone OR secondary_phone = p_phone
    LIMIT 1;
  END IF;

  IF v_customer_id IS NULL THEN
    -- Create new customer only if no match found
    INSERT INTO customers (email, phone, full_name, first_name, last_name, user_id, default_address)
    VALUES (p_email, p_phone, p_full_name, p_first_name, p_last_name, p_user_id, p_address)
    RETURNING id INTO v_customer_id;
  ELSE
    -- Update existing customer with latest info
    UPDATE customers SET
      secondary_email = CASE
        WHEN p_email IS NOT NULL
             AND p_email != ''
             AND p_email != v_existing_email
             AND (v_existing_secondary_email IS NULL OR v_existing_secondary_email = '' OR v_existing_secondary_email != p_email)
        THEN p_email
        ELSE secondary_email
      END,
      secondary_phone = CASE
        WHEN p_phone IS NOT NULL
             AND p_phone != ''
             AND p_phone != v_existing_phone
             AND (v_existing_secondary_phone IS NULL OR v_existing_secondary_phone = '' OR v_existing_secondary_phone != p_phone)
        THEN p_phone
        ELSE secondary_phone
      END,
      full_name = COALESCE(NULLIF(p_full_name, ''), full_name),
      first_name = COALESCE(NULLIF(p_first_name, ''), first_name),
      last_name = COALESCE(NULLIF(p_last_name, ''), last_name),
      user_id = COALESCE(p_user_id, user_id),
      default_address = COALESCE(p_address, default_address),
      updated_at = NOW()
    WHERE id = v_customer_id;
  END IF;

  RETURN v_customer_id;
END;
$$;

-- Update customer order stats
CREATE OR REPLACE FUNCTION public.update_customer_stats(p_customer_email text, p_order_total numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE customers
  SET total_orders = total_orders + 1,
      total_spent = total_spent + p_order_total,
      last_order_at = NOW(),
      updated_at = NOW()
  WHERE email = p_customer_email;
END;
$$;

-- Reduce stock on order (standalone function)
CREATE OR REPLACE FUNCTION public.reduce_stock_on_order(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Reduce main product stock
  UPDATE products p
  SET quantity = GREATEST(p.quantity - oi.quantity, 0),
      updated_at = now()
  FROM order_items oi
  WHERE oi.order_id = p_order_id
    AND oi.product_id = p.id;

  -- Reduce variant stock
  UPDATE product_variants pv
  SET quantity = GREATEST(pv.quantity - oi.quantity, 0),
      updated_at = now()
  FROM order_items oi
  WHERE oi.order_id = p_order_id
    AND oi.product_id = pv.product_id
    AND oi.variant_name IS NOT NULL
    AND oi.variant_name = pv.name;
END;
$$;

-- Get all customer emails (primary + secondary)
CREATE OR REPLACE FUNCTION public.get_all_customer_emails()
RETURNS TABLE(email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN QUERY
  SELECT DISTINCT e.email
  FROM (
    SELECT c.email FROM customers c WHERE c.email IS NOT NULL AND c.email != ''
    UNION
    SELECT c.secondary_email FROM customers c WHERE c.secondary_email IS NOT NULL AND c.secondary_email != ''
  ) e
  ORDER BY e.email;
END;
$$;

-- Get all customer phones (primary + secondary)
CREATE OR REPLACE FUNCTION public.get_all_customer_phones()
RETURNS TABLE(phone text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN QUERY
  SELECT DISTINCT p.phone
  FROM (
    SELECT c.phone FROM customers c WHERE c.phone IS NOT NULL AND c.phone != ''
    UNION
    SELECT c.secondary_phone FROM customers c WHERE c.secondary_phone IS NOT NULL AND c.secondary_phone != ''
  ) p
  ORDER BY p.phone;
END;
$$;


-- ============================================================================
-- 4. TABLES
-- ============================================================================

-- Profiles (extends auth.users)
CREATE TABLE public.profiles (
  id uuid NOT NULL PRIMARY KEY REFERENCES auth.users(id),
  email text UNIQUE,
  role user_role DEFAULT 'customer'::user_role,
  full_name text,
  phone text,
  avatar_url text,
  date_of_birth date,
  gender gender_type,
  preferences jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Addresses
CREATE TABLE public.addresses (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  user_id uuid REFERENCES auth.users(id),
  type address_type DEFAULT 'shipping'::address_type,
  is_default boolean DEFAULT false,
  label text,
  full_name text NOT NULL,
  phone text NOT NULL,
  address_line1 text NOT NULL,
  address_line2 text,
  city text NOT NULL,
  state text NOT NULL,
  postal_code text NOT NULL,
  country text NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Store Settings
CREATE TABLE public.store_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  description text,
  updated_at timestamptz DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);

-- Audit Logs
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  user_id uuid REFERENCES auth.users(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  details jsonb,
  ip_address text,
  created_at timestamptz DEFAULT now()
);

-- Categories
CREATE TABLE public.categories (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  parent_id uuid REFERENCES public.categories(id),
  image_url text,
  position integer DEFAULT 0,
  status category_status DEFAULT 'active'::category_status,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Products
CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  short_description text,
  price numeric NOT NULL,
  compare_at_price numeric,
  cost_per_item numeric,
  sku text UNIQUE,
  barcode text,
  quantity integer DEFAULT 0,
  track_quantity boolean DEFAULT true,
  continue_selling boolean DEFAULT false,
  weight numeric,
  weight_unit text DEFAULT 'kg'::text,
  category_id uuid REFERENCES public.categories(id),
  brand text,
  vendor text,
  tags text[],
  status product_status DEFAULT 'active'::product_status,
  featured boolean DEFAULT false,
  options jsonb DEFAULT '[]'::jsonb,
  external_id text,
  external_source text,
  seo_title text,
  seo_description text,
  rating_avg numeric DEFAULT 0,
  review_count integer DEFAULT 0,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  moq integer DEFAULT 1 CHECK (moq >= 1)
);
COMMENT ON COLUMN public.products.moq IS 'Minimum Order Quantity - the minimum number of units a customer must order';

-- Product Images
CREATE TABLE public.product_images (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  product_id uuid REFERENCES public.products(id),
  url text NOT NULL,
  alt_text text,
  position integer DEFAULT 0,
  width integer,
  height integer,
  created_at timestamptz DEFAULT now()
);

-- Product Variants
CREATE TABLE public.product_variants (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  product_id uuid REFERENCES public.products(id),
  name text NOT NULL,
  sku text UNIQUE,
  price numeric NOT NULL,
  compare_at_price numeric,
  cost_per_item numeric,
  quantity integer DEFAULT 0,
  weight numeric,
  option1 text,
  option2 text,
  option3 text,
  image_url text,
  barcode text,
  external_id text,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Coupons
CREATE TABLE public.coupons (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  code text NOT NULL UNIQUE,
  description text,
  type discount_type NOT NULL,
  value numeric NOT NULL,
  minimum_purchase numeric DEFAULT 0,
  maximum_discount numeric,
  usage_limit integer,
  usage_count integer DEFAULT 0,
  per_user_limit integer DEFAULT 1,
  start_date timestamptz,
  end_date timestamptz,
  is_active boolean DEFAULT true,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Orders
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_number text NOT NULL UNIQUE,
  user_id uuid REFERENCES auth.users(id),
  email text NOT NULL,
  phone text,
  status order_status DEFAULT 'pending'::order_status,
  payment_status payment_status DEFAULT 'pending'::payment_status,
  currency text DEFAULT 'USD'::text,
  subtotal numeric NOT NULL,
  tax_total numeric DEFAULT 0,
  shipping_total numeric DEFAULT 0,
  discount_total numeric DEFAULT 0,
  total numeric NOT NULL,
  shipping_method text,
  payment_method text,
  payment_provider text,
  payment_transaction_id text,
  notes text,
  cancel_reason text,
  shipping_address jsonb NOT NULL,
  billing_address jsonb NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  payment_reminder_sent boolean DEFAULT false,
  payment_reminder_sent_at timestamptz
);

-- Order Items
CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_id uuid REFERENCES public.orders(id),
  product_id uuid REFERENCES public.products(id),
  variant_id uuid REFERENCES public.product_variants(id),
  product_name text NOT NULL,
  variant_name text,
  sku text,
  quantity integer NOT NULL,
  unit_price numeric NOT NULL,
  total_price numeric NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);

-- Order Status History
CREATE TABLE public.order_status_history (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_id uuid REFERENCES public.orders(id),
  status order_status NOT NULL,
  notes text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz DEFAULT now()
);

-- Cart Items
CREATE TABLE public.cart_items (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  user_id uuid REFERENCES auth.users(id),
  product_id uuid REFERENCES public.products(id),
  variant_id uuid REFERENCES public.product_variants(id),
  quantity integer NOT NULL DEFAULT 1,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(user_id, product_id, variant_id)
);

-- Wishlist Items
CREATE TABLE public.wishlist_items (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  user_id uuid REFERENCES auth.users(id),
  product_id uuid REFERENCES public.products(id),
  created_at timestamptz DEFAULT now(),
  UNIQUE(user_id, product_id)
);

-- Reviews
CREATE TABLE public.reviews (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  product_id uuid REFERENCES public.products(id),
  user_id uuid REFERENCES auth.users(id),
  rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  title text,
  content text,
  status review_status DEFAULT 'pending'::review_status,
  verified_purchase boolean DEFAULT false,
  helpful_votes integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Review Images
CREATE TABLE public.review_images (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  review_id uuid REFERENCES public.reviews(id),
  url text NOT NULL,
  created_at timestamptz DEFAULT now()
);

-- Blog Posts
CREATE TABLE public.blog_posts (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  excerpt text,
  content text NOT NULL,
  featured_image text,
  author_id uuid REFERENCES auth.users(id),
  status blog_status DEFAULT 'draft'::blog_status,
  published_at timestamptz,
  seo_title text,
  seo_description text,
  tags text[],
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Support Tickets
CREATE SEQUENCE IF NOT EXISTS support_tickets_ticket_number_seq;

CREATE TABLE public.support_tickets (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  ticket_number integer NOT NULL DEFAULT nextval('support_tickets_ticket_number_seq'),
  user_id uuid REFERENCES auth.users(id),
  email text NOT NULL,
  subject text NOT NULL,
  description text,
  category text,
  status ticket_status DEFAULT 'open'::ticket_status,
  priority ticket_priority DEFAULT 'medium'::ticket_priority,
  assigned_to uuid REFERENCES auth.users(id),
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Support Messages
CREATE TABLE public.support_messages (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  ticket_id uuid REFERENCES public.support_tickets(id),
  user_id uuid REFERENCES auth.users(id),
  message text NOT NULL,
  attachments jsonb DEFAULT '[]'::jsonb,
  is_internal boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);

-- Return Requests
CREATE TABLE public.return_requests (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_id uuid REFERENCES public.orders(id),
  user_id uuid REFERENCES auth.users(id),
  status return_status DEFAULT 'pending'::return_status,
  reason text NOT NULL,
  description text,
  refund_amount numeric,
  refund_method text,
  admin_notes text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Return Items
CREATE TABLE public.return_items (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  return_request_id uuid REFERENCES public.return_requests(id),
  order_item_id uuid REFERENCES public.order_items(id),
  quantity integer NOT NULL,
  reason text,
  condition text,
  created_at timestamptz DEFAULT now()
);

-- Notifications
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  user_id uuid REFERENCES auth.users(id),
  type text NOT NULL,
  title text NOT NULL,
  message text,
  data jsonb,
  read_at timestamptz,
  created_at timestamptz DEFAULT now()
);

-- Pages (CMS)
CREATE TABLE public.pages (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  content text,
  status text DEFAULT 'draft'::text,
  seo_title text,
  seo_description text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Site Settings (key-value with category)
CREATE TABLE public.site_settings (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  key text NOT NULL UNIQUE,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  category text NOT NULL DEFAULT 'general'::text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- CMS Content blocks
CREATE TABLE public.cms_content (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  section text NOT NULL,
  block_key text NOT NULL,
  title text,
  subtitle text,
  content text,
  image_url text,
  button_text text,
  button_url text,
  metadata jsonb DEFAULT '{}'::jsonb,
  sort_order integer DEFAULT 0,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(section, block_key)
);

-- Banners
CREATE TABLE public.banners (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  name text NOT NULL,
  type text NOT NULL DEFAULT 'promotional'::text,
  title text,
  subtitle text,
  image_url text,
  background_color text DEFAULT '#000000'::text,
  text_color text DEFAULT '#FFFFFF'::text,
  button_text text,
  button_url text,
  start_date timestamptz,
  end_date timestamptz,
  is_active boolean DEFAULT true,
  position text DEFAULT 'top'::text,
  sort_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Navigation Menus
CREATE TABLE public.navigation_menus (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  name text NOT NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Navigation Items
CREATE TABLE public.navigation_items (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  menu_id uuid REFERENCES public.navigation_menus(id),
  parent_id uuid REFERENCES public.navigation_items(id),
  label text NOT NULL,
  url text NOT NULL,
  icon text,
  is_external boolean DEFAULT false,
  is_active boolean DEFAULT true,
  sort_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Store Modules (feature flags)
CREATE TABLE public.store_modules (
  id text PRIMARY KEY,
  enabled boolean DEFAULT false,
  updated_at timestamptz DEFAULT now()
);

-- Customers (CRM / POS)
CREATE TABLE public.customers (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  email text NOT NULL UNIQUE,
  phone text,
  full_name text,
  first_name text,
  last_name text,
  user_id uuid REFERENCES auth.users(id),
  default_address jsonb,
  notes text,
  tags text[],
  total_orders integer DEFAULT 0,
  total_spent numeric DEFAULT 0,
  last_order_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  secondary_phone text,
  secondary_email text
);

-- Contact form submissions (used by /contact page)
CREATE TABLE public.contact_submissions (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  subject text,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'new',
  handled_by uuid REFERENCES auth.users(id),
  handled_at timestamptz,
  created_at timestamptz DEFAULT now()
);


-- ============================================================================
-- 5. MARKETPLACE FEATURES (vendors, per-vendor orders, received confirmation)
-- ============================================================================

-- Vendors (one shop per account, admin-approved)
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

-- Which vendor owns a product / an order line
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL;

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL;

-- Per-vendor split of an order
CREATE TABLE IF NOT EXISTS public.vendor_orders (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  status vendor_order_status NOT NULL DEFAULT 'pending'::vendor_order_status,
  subtotal numeric NOT NULL DEFAULT 0,
  item_count integer NOT NULL DEFAULT 0,
  confirmation_code text,
  delivery_confirmed_at timestamptz,
  payout_status text NOT NULL DEFAULT 'held' CHECK (payout_status IN ('held', 'released')),
  payout_released_at timestamptz,
  fulfilled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, vendor_id)
);

ALTER TABLE public.vendor_orders
  ADD COLUMN IF NOT EXISTS confirmation_code text,
  ADD COLUMN IF NOT EXISTS delivery_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS payout_status text NOT NULL DEFAULT 'held',
  ADD COLUMN IF NOT EXISTS payout_released_at timestamptz;

-- Customer "order received" confirmation
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS customer_confirmed_at timestamptz;

COMMENT ON COLUMN public.orders.customer_confirmed_at IS
  'When the customer confirmed they received the order.';

-- The vendor helper used by the policies below
CREATE OR REPLACE FUNCTION public.current_vendor_id()
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT id FROM public.vendors WHERE user_id = auth.uid() LIMIT 1;
$$;


-- ============================================================================
-- 6. LATER FEATURE TABLES AND COLUMNS
-- ============================================================================

-- Sale pricing (site-wide sale mode)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS sale_price numeric;
ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS sale_price numeric;
COMMENT ON COLUMN public.products.sale_price IS 'Discounted price when site-wide sale mode is ON; NULL or 0 means use regular price';
COMMENT ON COLUMN public.product_variants.sale_price IS 'Variant sale price; falls back to product.sale_price then variant/product price';

-- Deals of the Day
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS deal_of_day boolean DEFAULT false;
COMMENT ON COLUMN public.products.deal_of_day IS
  'When true, the product appears in the "Deals of the Day" section on the homepage';

-- Allow null product_id / variant_id on order_items so products can be deleted
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_items' AND column_name = 'product_id' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.order_items ALTER COLUMN product_id DROP NOT NULL;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_items' AND column_name = 'variant_id' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.order_items ALTER COLUMN variant_id DROP NOT NULL;
  END IF;
END $$;

-- Blog display author + category
ALTER TABLE public.blog_posts
  ADD COLUMN IF NOT EXISTS author_name text,
  ADD COLUMN IF NOT EXISTS category text;

-- Half payment (deposit) ledger
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS amount_paid numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_plan text NOT NULL DEFAULT 'full';
COMMENT ON COLUMN public.orders.amount_paid IS
  'Total confirmed payments received for this order, across deposit and balance.';
COMMENT ON COLUMN public.orders.payment_plan IS
  'full = paid in one go; half = 50% deposit with the balance collected later.';

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_plan_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_plan_check CHECK (payment_plan IN ('full', 'half'));

ALTER TABLE public.orders DROP COLUMN IF EXISTS balance_due;
ALTER TABLE public.orders
  ADD COLUMN balance_due numeric
  GENERATED ALWAYS AS (GREATEST(total - amount_paid, 0)) STORED;

-- Sales hub: coupon code kept on the order
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS coupon_code text;

-- Newsletter subscribers
CREATE TABLE IF NOT EXISTS public.newsletter_subscribers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  source text,
  is_active boolean DEFAULT true,
  subscribed_at timestamp with time zone DEFAULT now(),
  unsubscribed_at timestamp with time zone,
  metadata jsonb DEFAULT '{}'::jsonb
);

-- One-time codes for verifying email addresses and phone numbers
CREATE TABLE IF NOT EXISTS public.verification_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('email', 'phone')),
  code_hash text NOT NULL,
  target text NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  used_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now()
);

-- First-party visitor analytics
CREATE TABLE IF NOT EXISTS public.page_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id text NOT NULL,
  session_id text NOT NULL,
  path text NOT NULL,
  title text,
  referrer text,
  referrer_host text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  device_type text CHECK (device_type IS NULL OR device_type IN ('mobile', 'tablet', 'desktop')),
  browser text,
  os text,
  country text,
  city text,
  duration_ms integer NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  is_exit boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.page_views IS 'Anonymous first-party page views for admin Visitors analytics';

-- Live shoppers (admin "who is on the site now")
CREATE TABLE IF NOT EXISTS public.live_sessions (
  visitor_id text PRIMARY KEY,
  page text NOT NULL,
  stage text NOT NULL,
  cart_items integer NOT NULL DEFAULT 0,
  cart_value numeric NOT NULL DEFAULT 0,
  last_seen timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.site_visits (
  id bigserial PRIMARY KEY,
  visitor_id text NOT NULL,
  visited_at timestamptz NOT NULL DEFAULT now()
);

-- Supplier costs (admin)
CREATE TABLE IF NOT EXISTS public.product_costs (
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  supplier_name text,
  cost_price numeric NOT NULL,
  notes text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Staff expense notes (admin)
CREATE TABLE IF NOT EXISTS public.staff_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  staff_name text,
  staff_email text,
  amount numeric NOT NULL CHECK (amount >= 0),
  description text NOT NULL,
  spent_on date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Closeable end-of-day sales report
CREATE TABLE IF NOT EXISTS public.end_of_day_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date date NOT NULL UNIQUE,
  opening_cash numeric NOT NULL DEFAULT 0,
  counted_cash numeric,
  expected_cash numeric NOT NULL DEFAULT 0,
  variance numeric,
  website_collected numeric NOT NULL DEFAULT 0,
  pos_collected numeric NOT NULL DEFAULT 0,
  cash_collected numeric NOT NULL DEFAULT 0,
  card_collected numeric NOT NULL DEFAULT 0,
  momo_collected numeric NOT NULL DEFAULT 0,
  paystack_collected numeric NOT NULL DEFAULT 0,
  other_collected numeric NOT NULL DEFAULT 0,
  orders_count integer NOT NULL DEFAULT 0,
  items_sold integer NOT NULL DEFAULT 0,
  order_total numeric NOT NULL DEFAULT 0,
  amount_paid_total numeric NOT NULL DEFAULT 0,
  outstanding_total numeric NOT NULL DEFAULT 0,
  notes text,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  closed_by uuid,
  closed_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Abandoned carts (incomplete checkouts captured for follow-up)
CREATE TABLE IF NOT EXISTS public.abandoned_carts (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  session_key text NOT NULL UNIQUE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  customer_name text,
  email text,
  phone text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  vendor_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  subtotal numeric NOT NULL DEFAULT 0,
  stage text NOT NULL DEFAULT 'checkout',
  status text NOT NULL DEFAULT 'abandoned' CHECK (status IN ('abandoned', 'contacted', 'recovered')),
  notes text,
  recovered_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_abandoned_carts_status ON public.abandoned_carts (status);
CREATE INDEX IF NOT EXISTS idx_abandoned_carts_last_activity ON public.abandoned_carts (last_activity_at DESC);
CREATE INDEX IF NOT EXISTS idx_abandoned_carts_user ON public.abandoned_carts (user_id);
CREATE INDEX IF NOT EXISTS idx_abandoned_carts_vendors ON public.abandoned_carts USING gin (vendor_ids);

-- Web-push subscriptions (staff phone alerts)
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
COMMENT ON TABLE public.push_subscriptions IS
  'Browsers and installed admin apps that receive new-order alerts.';

-- SMS resend log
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

-- Affiliate / partner program
CREATE TABLE IF NOT EXISTS public.affiliates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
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
  processed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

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


-- ============================================================================
-- 7. STORED FUNCTIONS THAT TOUCH TABLES
-- ============================================================================

-- Mark order as paid (partial-payment aware, idempotent per reference)
DROP FUNCTION IF EXISTS public.mark_order_paid(text, text);
CREATE OR REPLACE FUNCTION public.mark_order_paid(
  order_ref text,
  moolre_ref text DEFAULT NULL,
  paid_amount numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  target_order   orders;
  updated_order  orders;
  credit         numeric;
  new_paid       numeric;
  already_applied boolean;
  payment_key    text;
BEGIN
  SELECT * INTO target_order FROM orders WHERE order_number = order_ref;

  IF target_order.id IS NULL THEN
    RETURN NULL;
  END IF;

  credit := COALESCE(
    paid_amount,
    NULLIF((target_order.metadata->>'payable_now')::numeric, 0),
    target_order.total
  );
  IF credit IS NULL OR credit <= 0 THEN
    credit := target_order.total;
  END IF;

  payment_key := COALESCE(moolre_ref, 'no-ref');
  already_applied := EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(target_order.metadata->'payments', '[]'::jsonb)) AS p
    WHERE p->>'reference' = payment_key AND payment_key <> 'no-ref'
  );

  IF already_applied THEN
    RETURN to_jsonb(target_order);
  END IF;

  IF payment_key = 'no-ref' AND target_order.payment_status = 'paid' THEN
    RETURN to_jsonb(target_order);
  END IF;

  new_paid := COALESCE(target_order.amount_paid, 0) + credit;

  UPDATE orders
  SET
    amount_paid = new_paid,
    payment_status = CASE
        WHEN new_paid >= total - 0.005 THEN 'paid'::payment_status
        ELSE 'partially_paid'::payment_status
    END,
    status = CASE
        WHEN status = 'pending' THEN 'processing'::order_status
        WHEN status = 'awaiting_payment' THEN 'processing'::order_status
        ELSE status
    END,
    metadata = COALESCE(metadata, '{}'::jsonb)
               || jsonb_build_object(
                    'moolre_reference', moolre_ref,
                    'payment_verified_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                    'payments', COALESCE(metadata->'payments', '[]'::jsonb) || jsonb_build_array(
                       jsonb_build_object(
                         'reference', moolre_ref,
                         'amount', credit,
                         'at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                       )
                    )
                  ),
    updated_at = now()
  WHERE id = target_order.id
  RETURNING * INTO updated_order;

  IF (updated_order.metadata->>'stock_reduced') IS NULL THEN
      UPDATE products p
      SET quantity = GREATEST(0, p.quantity - oi.quantity)
      FROM order_items oi
      WHERE oi.order_id = updated_order.id
        AND oi.product_id = p.id;

      UPDATE product_variants pv
      SET quantity = GREATEST(0, pv.quantity - oi.quantity)
      FROM order_items oi
      WHERE oi.order_id = updated_order.id
        AND oi.product_id = pv.product_id
        AND oi.variant_name IS NOT NULL
        AND oi.variant_name = pv.name;

      UPDATE orders
      SET metadata = metadata || '{"stock_reduced": true}'::jsonb
      WHERE id = updated_order.id
      RETURNING * INTO updated_order;
  END IF;

  RETURN to_jsonb(updated_order);
END;
$$;

-- Record a balance payment taken off-platform (cash on delivery, POS)
CREATE OR REPLACE FUNCTION public.record_manual_payment(
  order_ref text,
  amount numeric,
  note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  target_order  orders;
  updated_order orders;
  new_paid      numeric;
BEGIN
  IF amount IS NULL OR amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  SELECT * INTO target_order FROM orders WHERE order_number = order_ref;
  IF target_order.id IS NULL THEN
    RETURN NULL;
  END IF;

  new_paid := COALESCE(target_order.amount_paid, 0) + amount;

  UPDATE orders
  SET
    amount_paid = new_paid,
    payment_status = CASE
        WHEN new_paid >= total - 0.005 THEN 'paid'::payment_status
        ELSE 'partially_paid'::payment_status
    END,
    metadata = COALESCE(metadata, '{}'::jsonb)
               || jsonb_build_object(
                    'payments', COALESCE(metadata->'payments', '[]'::jsonb) || jsonb_build_array(
                       jsonb_build_object(
                         'reference', 'manual-' || to_char(now(), 'YYYYMMDDHH24MISS'),
                         'amount', amount,
                         'method', 'manual',
                         'note', note,
                         'at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                       )
                    )
                  ),
    updated_at = now()
  WHERE id = target_order.id
  RETURNING * INTO updated_order;

  RETURN to_jsonb(updated_order);
END;
$$;

-- Redeem a coupon code (increments usage)
CREATE OR REPLACE FUNCTION public.redeem_coupon(p_code text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  updated integer;
BEGIN
  UPDATE public.coupons
  SET usage_count = COALESCE(usage_count, 0) + 1,
      updated_at = now()
  WHERE upper(btrim(code)) = upper(btrim(p_code))
    AND COALESCE(is_active, false) = true
    AND (usage_limit IS NULL OR COALESCE(usage_count, 0) < usage_limit)
    AND (start_date IS NULL OR start_date <= now())
    AND (end_date IS NULL OR end_date >= now());
  GET DIAGNOSTICS updated = ROW_COUNT;
  RETURN updated > 0;
END;
$$;

-- Roll an order line up into the vendor's per-order split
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

  INSERT INTO public.vendor_orders (order_id, vendor_id, subtotal, item_count, confirmation_code, payout_status)
  VALUES (
    NEW.order_id,
    v_vendor,
    COALESCE(NEW.total_price, 0),
    COALESCE(NEW.quantity, 0),
    lpad((floor(random() * 900000) + 100000)::int::text, 6, '0'),
    'held'
  )
  ON CONFLICT (order_id, vendor_id) DO UPDATE
    SET subtotal          = vendor_orders.subtotal + COALESCE(EXCLUDED.subtotal, 0),
        item_count        = vendor_orders.item_count + COALESCE(EXCLUDED.item_count, 0),
        confirmation_code = COALESCE(vendor_orders.confirmation_code, EXCLUDED.confirmation_code),
        updated_at        = now();

  RETURN NEW;
END;
$$;

-- Customer confirms receipt -> every vendor split is delivered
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


-- ============================================================================
-- 8. INDEXES
-- ============================================================================

-- Profiles
CREATE INDEX idx_profiles_email ON public.profiles USING btree (email);
CREATE INDEX idx_profiles_role ON public.profiles USING btree (role);

-- Addresses
CREATE INDEX idx_addresses_user_id ON public.addresses USING btree (user_id);

-- Audit Logs
CREATE INDEX idx_audit_logs_action ON public.audit_logs USING btree (action);
CREATE INDEX idx_audit_logs_user_id ON public.audit_logs USING btree (user_id);

-- Categories
CREATE INDEX idx_categories_parent ON public.categories USING btree (parent_id);
CREATE INDEX idx_categories_slug ON public.categories USING btree (slug);

-- Products
CREATE INDEX idx_products_category ON public.products USING btree (category_id);
CREATE INDEX idx_products_featured ON public.products USING btree (featured);
CREATE INDEX idx_products_slug ON public.products USING btree (slug);
CREATE INDEX idx_products_status ON public.products USING btree (status);
CREATE INDEX idx_products_tags ON public.products USING gin (tags);
CREATE INDEX IF NOT EXISTS idx_products_deal_of_day ON public.products USING btree (deal_of_day);
CREATE INDEX IF NOT EXISTS idx_products_vendor ON public.products USING btree (vendor_id);

-- Blog Posts
CREATE INDEX idx_blog_slug ON public.blog_posts USING btree (slug);
CREATE INDEX idx_blog_status ON public.blog_posts USING btree (status);

-- Coupons
CREATE INDEX idx_coupons_code ON public.coupons USING btree (code);

-- Orders
CREATE INDEX idx_orders_order_number ON public.orders USING btree (order_number);
CREATE INDEX idx_orders_status ON public.orders USING btree (status);
CREATE INDEX idx_orders_user ON public.orders USING btree (user_id);
CREATE INDEX idx_orders_pending_reminders ON public.orders USING btree (created_at)
  WHERE payment_status <> 'paid'::payment_status AND payment_reminder_sent = false;
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders (created_at);
CREATE INDEX IF NOT EXISTS idx_orders_coupon_code ON public.orders (coupon_code);
CREATE INDEX IF NOT EXISTS idx_orders_outstanding_balance ON public.orders (payment_status)
  WHERE balance_due > 0;

-- Order Items
CREATE INDEX idx_order_items_order ON public.order_items USING btree (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_vendor ON public.order_items USING btree (vendor_id);

-- Notifications
CREATE INDEX idx_notifications_user ON public.notifications USING btree (user_id);
CREATE INDEX idx_notifications_unread ON public.notifications USING btree (user_id) WHERE read_at IS NULL;

-- Reviews
CREATE INDEX idx_reviews_product ON public.reviews USING btree (product_id);
CREATE INDEX idx_reviews_status ON public.reviews USING btree (status);

-- Support Tickets
CREATE INDEX idx_tickets_status ON public.support_tickets USING btree (status);
CREATE INDEX idx_tickets_user ON public.support_tickets USING btree (user_id);

-- Customers
CREATE INDEX idx_customers_email ON public.customers USING btree (email);
CREATE INDEX idx_customers_user_id ON public.customers USING btree (user_id);
CREATE INDEX idx_customers_secondary_email ON public.customers USING btree (secondary_email);
CREATE INDEX idx_customers_secondary_phone ON public.customers USING btree (secondary_phone);

-- Contact submissions
CREATE INDEX IF NOT EXISTS idx_contact_submissions_status ON public.contact_submissions USING btree (status);
CREATE INDEX IF NOT EXISTS idx_contact_submissions_created ON public.contact_submissions USING btree (created_at DESC);

-- Vendors
CREATE INDEX IF NOT EXISTS idx_vendors_user ON public.vendors USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_vendors_status ON public.vendors USING btree (status);
CREATE INDEX IF NOT EXISTS idx_vendors_slug ON public.vendors USING btree (slug);
CREATE INDEX IF NOT EXISTS idx_vendor_orders_vendor ON public.vendor_orders USING btree (vendor_id);
CREATE INDEX IF NOT EXISTS idx_vendor_orders_order ON public.vendor_orders USING btree (order_id);

-- Newsletter
CREATE INDEX IF NOT EXISTS idx_newsletter_subscribers_active ON public.newsletter_subscribers USING btree (is_active);

-- Verification codes
CREATE INDEX IF NOT EXISTS idx_verification_codes_user ON public.verification_codes USING btree (user_id, channel);

-- Analytics
CREATE INDEX IF NOT EXISTS idx_page_views_created_at ON public.page_views (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_views_visitor_created ON public.page_views (visitor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_views_session_created ON public.page_views (session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_views_path_created ON public.page_views (path, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_views_referrer_host ON public.page_views (referrer_host, created_at DESC)
  WHERE referrer_host IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_page_views_device ON public.page_views (device_type, created_at DESC);
CREATE INDEX IF NOT EXISTS site_visits_day_idx ON public.site_visits (visited_at, visitor_id);

-- End of day
CREATE INDEX IF NOT EXISTS idx_eod_reports_date ON public.end_of_day_reports (report_date DESC);

-- Push subscriptions
CREATE INDEX IF NOT EXISTS push_subscriptions_user_id_idx ON public.push_subscriptions (user_id);

-- SMS resend log
CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_resend_log_unique_orders
  ON public.sms_resend_log (batch_id, phase, order_id) WHERE phase = 'orders';
CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_resend_log_unique_apology
  ON public.sms_resend_log (batch_id, phase, phone) WHERE phase = 'apology';
CREATE INDEX IF NOT EXISTS idx_sms_resend_log_batch_status ON public.sms_resend_log (batch_id, status);

-- Affiliates
CREATE INDEX IF NOT EXISTS idx_affiliates_code ON public.affiliates (code);
CREATE INDEX IF NOT EXISTS idx_affiliates_status ON public.affiliates (status);
CREATE INDEX IF NOT EXISTS idx_affiliate_clicks_affiliate ON public.affiliate_clicks (affiliate_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_affiliate ON public.affiliate_commissions (affiliate_id, status);
CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_status ON public.affiliate_commissions (status, matures_at);
CREATE INDEX IF NOT EXISTS idx_affiliate_payouts_affiliate ON public.affiliate_payouts (affiliate_id, status);
CREATE INDEX IF NOT EXISTS idx_affiliate_product_markups_affiliate ON public.affiliate_product_markups (affiliate_id);
CREATE INDEX IF NOT EXISTS idx_affiliate_product_markups_status ON public.affiliate_product_markups (status);


-- ============================================================================
-- 9. TRIGGERS
-- ============================================================================

-- updated_at triggers (base tables)
CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_addresses_updated_at BEFORE UPDATE ON public.addresses FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_categories_updated_at BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_products_updated_at BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_product_variants_updated_at BEFORE UPDATE ON public.product_variants FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_coupons_updated_at BEFORE UPDATE ON public.coupons FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_orders_updated_at BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_cart_items_updated_at BEFORE UPDATE ON public.cart_items FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_reviews_updated_at BEFORE UPDATE ON public.reviews FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_blog_posts_updated_at BEFORE UPDATE ON public.blog_posts FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_support_tickets_updated_at BEFORE UPDATE ON public.support_tickets FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_return_requests_updated_at BEFORE UPDATE ON public.return_requests FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_store_settings_updated_at BEFORE UPDATE ON public.store_settings FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_pages_updated_at BEFORE UPDATE ON public.pages FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Review rating stats trigger
CREATE TRIGGER tr_update_product_rating AFTER INSERT OR DELETE OR UPDATE ON public.reviews FOR EACH ROW EXECUTE FUNCTION update_product_rating_stats();

-- Auth trigger: auto-create profile on signup
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Marketplace triggers
DROP TRIGGER IF EXISTS trg_sync_vendor_order ON public.order_items;
CREATE TRIGGER trg_sync_vendor_order
  AFTER INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.sync_vendor_order_from_item();

DROP TRIGGER IF EXISTS update_vendors_updated_at ON public.vendors;
CREATE TRIGGER update_vendors_updated_at BEFORE UPDATE ON public.vendors
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_vendor_orders_updated_at ON public.vendor_orders;
CREATE TRIGGER update_vendor_orders_updated_at BEFORE UPDATE ON public.vendor_orders
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Affiliate updated_at triggers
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


-- ============================================================================
-- 10. ENABLE ROW LEVEL SECURITY
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wishlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.navigation_menus ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.navigation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_submissions ENABLE ROW LEVEL SECURITY;
-- Marketplace
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_orders ENABLE ROW LEVEL SECURITY;
-- Later features
ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.end_of_day_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_resend_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_clicks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_product_markups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.abandoned_carts ENABLE ROW LEVEL SECURITY;


-- ============================================================================
-- 11. ROW LEVEL SECURITY POLICIES
-- ============================================================================
-- anon (no login): public storefront reads + guest checkout writes
-- authenticated:  everything anon can do, plus own-row access
-- staff/admin:    full access (is_admin_or_staff())
-- vendors:        only their own shop, products and order splits
-- service_role:   bypasses RLS entirely (server routes)

-- Profiles
CREATE POLICY "Users view own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Staff view any profile" ON public.profiles FOR SELECT USING (is_admin_or_staff());

-- Addresses
CREATE POLICY "Users manage own addresses" ON public.addresses FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Staff manage all addresses" ON public.addresses FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Store Settings
CREATE POLICY "Staff view settings" ON public.store_settings FOR SELECT USING (true);
CREATE POLICY "Staff manage settings" ON public.store_settings FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Audit Logs
CREATE POLICY "Staff view audit logs" ON public.audit_logs FOR SELECT USING (is_admin_or_staff());
CREATE POLICY "Staff insert audit logs" ON public.audit_logs FOR INSERT WITH CHECK (is_admin_or_staff());

-- Categories
CREATE POLICY "Public view categories" ON public.categories FOR SELECT USING (true);
CREATE POLICY "Staff manage categories" ON public.categories FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Products
CREATE POLICY "Public view active products" ON public.products FOR SELECT USING (status = 'active'::product_status OR is_admin_or_staff());
CREATE POLICY "Staff manage products" ON public.products FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());
CREATE POLICY "Vendors view own products" ON public.products FOR SELECT USING (vendor_id = public.current_vendor_id());
CREATE POLICY "Vendors manage own products" ON public.products FOR ALL USING (vendor_id = public.current_vendor_id()) WITH CHECK (vendor_id = public.current_vendor_id());

-- Product Images
CREATE POLICY "Public view images" ON public.product_images FOR SELECT USING (true);
CREATE POLICY "Staff manage images" ON public.product_images FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Product Variants
CREATE POLICY "Public view variants" ON public.product_variants FOR SELECT USING (true);
CREATE POLICY "Staff manage variants" ON public.product_variants FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Coupons
CREATE POLICY "Allow anon read access to coupons" ON public.coupons FOR SELECT TO anon USING (true);
CREATE POLICY "Allow authenticated read access to coupons" ON public.coupons FOR SELECT TO authenticated USING (true);
CREATE POLICY "Allow admin insert on coupons" ON public.coupons FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff')));
CREATE POLICY "Allow admin update on coupons" ON public.coupons FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff')));
CREATE POLICY "Allow admin delete on coupons" ON public.coupons FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff')));

-- Orders
CREATE POLICY "Enable insert for all users" ON public.orders FOR INSERT WITH CHECK (((auth.uid() IS NOT NULL) AND (auth.uid() = user_id)) OR ((auth.uid() IS NULL) AND (user_id IS NULL)));
CREATE POLICY "Users view own orders" ON public.orders FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Enable select for guest orders" ON public.orders FOR SELECT USING (user_id IS NULL);
CREATE POLICY "Staff manage all orders" ON public.orders FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Order Items
CREATE POLICY "Users view own order items" ON public.order_items FOR SELECT USING (EXISTS (SELECT 1 FROM orders WHERE orders.id = order_items.order_id AND orders.user_id = auth.uid()));
CREATE POLICY "Enable select for guest order items" ON public.order_items FOR SELECT USING (EXISTS (SELECT 1 FROM orders WHERE orders.id = order_items.order_id AND orders.user_id IS NULL));
CREATE POLICY "Enable insert for order items" ON public.order_items FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM orders WHERE orders.id = order_items.order_id AND (orders.user_id = auth.uid() OR orders.user_id IS NULL)));
CREATE POLICY "Staff manage order items" ON public.order_items FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());
CREATE POLICY "Vendors view own order items" ON public.order_items FOR SELECT USING (vendor_id = public.current_vendor_id());

-- Order Status History
CREATE POLICY "Users view order history" ON public.order_status_history FOR SELECT USING (EXISTS (SELECT 1 FROM orders WHERE orders.id = order_status_history.order_id AND orders.user_id = auth.uid()));
CREATE POLICY "Staff manage order history" ON public.order_status_history FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Cart Items
CREATE POLICY "Users manage own cart" ON public.cart_items FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Wishlist Items
CREATE POLICY "Users manage own wishlist" ON public.wishlist_items FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Reviews
CREATE POLICY "Public view approved reviews" ON public.reviews FOR SELECT USING (status = 'approved'::review_status);
CREATE POLICY "Users view own reviews" ON public.reviews FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users create reviews" ON public.reviews FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own reviews" ON public.reviews FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Staff manage reviews" ON public.reviews FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Review Images
CREATE POLICY "Public view review images" ON public.review_images FOR SELECT USING (EXISTS (SELECT 1 FROM reviews WHERE reviews.id = review_images.review_id AND reviews.status = 'approved'::review_status));
CREATE POLICY "Users manage review images" ON public.review_images FOR ALL USING (EXISTS (SELECT 1 FROM reviews WHERE reviews.id = review_images.review_id AND reviews.user_id = auth.uid())) WITH CHECK (EXISTS (SELECT 1 FROM reviews WHERE reviews.id = review_images.review_id AND reviews.user_id = auth.uid()));

-- Blog Posts
CREATE POLICY "Public view published posts" ON public.blog_posts FOR SELECT USING (status = 'published'::blog_status OR is_admin_or_staff());
CREATE POLICY "Staff manage blog" ON public.blog_posts FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Support Tickets
CREATE POLICY "Users manage own tickets" ON public.support_tickets FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Staff manage tickets" ON public.support_tickets FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Support Messages
CREATE POLICY "Users view ticket messages" ON public.support_messages FOR SELECT USING (EXISTS (SELECT 1 FROM support_tickets WHERE support_tickets.id = support_messages.ticket_id AND support_tickets.user_id = auth.uid()));
CREATE POLICY "Users create messages" ON public.support_messages FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM support_tickets WHERE support_tickets.id = support_messages.ticket_id AND support_tickets.user_id = auth.uid()));
CREATE POLICY "Staff manage messages" ON public.support_messages FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Return Requests
CREATE POLICY "Users view own returns" ON public.return_requests FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users create returns" ON public.return_requests FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Staff manage returns" ON public.return_requests FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Return Items
CREATE POLICY "Users view return items" ON public.return_items FOR SELECT USING (EXISTS (SELECT 1 FROM return_requests WHERE return_requests.id = return_items.return_request_id AND return_requests.user_id = auth.uid()));
CREATE POLICY "Staff manage return items" ON public.return_items FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Notifications
CREATE POLICY "Users manage own notifications" ON public.notifications FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Pages
CREATE POLICY "Public can view pages" ON public.pages FOR SELECT USING (true);
CREATE POLICY "Staff can manage pages" ON public.pages FOR ALL USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff')));

-- Site Settings
CREATE POLICY "Allow public read on site_settings" ON public.site_settings FOR SELECT USING (true);
CREATE POLICY "Allow admin write on site_settings" ON public.site_settings FOR ALL USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'::user_role));

-- CMS Content
CREATE POLICY "Allow public read on cms_content" ON public.cms_content FOR SELECT USING (is_active = true);
CREATE POLICY "Allow admin all on cms_content" ON public.cms_content FOR ALL USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'::user_role));

-- Banners
CREATE POLICY "Allow public read on banners" ON public.banners FOR SELECT USING (is_active = true);
CREATE POLICY "Allow admin all on banners" ON public.banners FOR ALL USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'::user_role));

-- Navigation Menus
CREATE POLICY "Allow public read on navigation_menus" ON public.navigation_menus FOR SELECT USING (true);
CREATE POLICY "Allow admin all on navigation_menus" ON public.navigation_menus FOR ALL USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'::user_role));

-- Navigation Items
CREATE POLICY "Allow public read on navigation_items" ON public.navigation_items FOR SELECT USING (is_active = true);
CREATE POLICY "Allow admin all on navigation_items" ON public.navigation_items FOR ALL USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'::user_role));

-- Store Modules
CREATE POLICY "Allow public read access" ON public.store_modules FOR SELECT USING (true);
CREATE POLICY "Allow admin insert on store_modules" ON public.store_modules FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff')));
CREATE POLICY "Allow authenticated update" ON public.store_modules FOR UPDATE USING (auth.role() = 'authenticated' OR auth.role() = 'anon');

-- Customers
CREATE POLICY "Staff can view all customers" ON public.customers FOR SELECT USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff')));
CREATE POLICY "Staff can manage customers" ON public.customers FOR ALL USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff')));
CREATE POLICY "Service role full access to customers" ON public.customers FOR ALL USING (auth.role() = 'service_role');

-- Contact Submissions
CREATE POLICY "Anyone can submit contact form" ON public.contact_submissions FOR INSERT WITH CHECK (true);
CREATE POLICY "Staff manage contact submissions" ON public.contact_submissions FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Vendors
CREATE POLICY "Public view approved vendors" ON public.vendors FOR SELECT USING (status = 'approved'::vendor_status);
CREATE POLICY "Vendors view own record" ON public.vendors FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "Staff manage vendors" ON public.vendors FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());
CREATE POLICY "Vendors update own record" ON public.vendors FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Vendor Orders
CREATE POLICY "Vendors view own orders" ON public.vendor_orders FOR SELECT USING (vendor_id = public.current_vendor_id());
CREATE POLICY "Vendors update own orders" ON public.vendor_orders FOR UPDATE USING (vendor_id = public.current_vendor_id()) WITH CHECK (vendor_id = public.current_vendor_id());
CREATE POLICY "Staff manage vendor orders" ON public.vendor_orders FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Newsletter Subscribers
CREATE POLICY "Anyone can subscribe" ON public.newsletter_subscribers FOR INSERT WITH CHECK (true);
CREATE POLICY "Staff manage subscribers" ON public.newsletter_subscribers FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Verification Codes: service-role only (no browser policy)

-- Analytics
CREATE POLICY "Anyone can record page views" ON public.page_views FOR INSERT WITH CHECK (true);
CREATE POLICY "Staff view page views" ON public.page_views FOR SELECT USING (is_admin_or_staff());
CREATE POLICY "Anyone can record live session" ON public.live_sessions FOR INSERT WITH CHECK (true);
CREATE POLICY "Anyone can update live session" ON public.live_sessions FOR UPDATE USING (true) WITH CHECK (true);
CREATE POLICY "Staff view live sessions" ON public.live_sessions FOR SELECT USING (is_admin_or_staff());
CREATE POLICY "Anyone can record a visit" ON public.site_visits FOR INSERT WITH CHECK (true);
CREATE POLICY "Staff view visits" ON public.site_visits FOR SELECT USING (is_admin_or_staff());

-- Admin tools
CREATE POLICY "Staff manage product costs" ON public.product_costs FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());
CREATE POLICY "Staff manage expenses" ON public.staff_expenses FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());
CREATE POLICY "Staff manage end of day reports" ON public.end_of_day_reports FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());
CREATE POLICY "Staff manage sms resend log" ON public.sms_resend_log FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Push Subscriptions
CREATE POLICY "Users manage own push subscriptions" ON public.push_subscriptions FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "Staff manage push subscriptions" ON public.push_subscriptions FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Affiliates
CREATE POLICY "Affiliates view own record" ON public.affiliates FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "Users apply as affiliate" ON public.affiliates FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "Affiliates update own record" ON public.affiliates FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "Staff manage affiliates" ON public.affiliates FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

CREATE POLICY "Anyone can record affiliate clicks" ON public.affiliate_clicks FOR INSERT WITH CHECK (true);
CREATE POLICY "Affiliates view own clicks" ON public.affiliate_clicks FOR SELECT USING (affiliate_id IN (SELECT id FROM public.affiliates WHERE user_id = auth.uid()));
CREATE POLICY "Staff view affiliate clicks" ON public.affiliate_clicks FOR SELECT USING (is_admin_or_staff());

CREATE POLICY "Affiliates view own commissions" ON public.affiliate_commissions FOR SELECT USING (affiliate_id IN (SELECT id FROM public.affiliates WHERE user_id = auth.uid()));
CREATE POLICY "Staff manage commissions" ON public.affiliate_commissions FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

CREATE POLICY "Affiliates view own payouts" ON public.affiliate_payouts FOR SELECT USING (affiliate_id IN (SELECT id FROM public.affiliates WHERE user_id = auth.uid()));
CREATE POLICY "Staff manage payouts" ON public.affiliate_payouts FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

CREATE POLICY "Affiliates manage own markups" ON public.affiliate_product_markups FOR ALL
  USING (affiliate_id IN (SELECT id FROM public.affiliates WHERE user_id = auth.uid()))
  WITH CHECK (affiliate_id IN (SELECT id FROM public.affiliates WHERE user_id = auth.uid()));
CREATE POLICY "Staff manage markups" ON public.affiliate_product_markups FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());

-- Abandoned Carts
CREATE POLICY "Staff manage abandoned carts" ON public.abandoned_carts FOR ALL USING (is_admin_or_staff()) WITH CHECK (is_admin_or_staff());
CREATE POLICY "Vendors view own abandoned carts" ON public.abandoned_carts FOR SELECT USING (public.current_vendor_id() = ANY(vendor_ids));
CREATE POLICY "Users view own abandoned carts" ON public.abandoned_carts FOR SELECT USING (user_id = auth.uid());


-- ============================================================================
-- 12. STORAGE BUCKETS + POLICIES
-- ============================================================================
INSERT INTO storage.buckets (id, name, public) VALUES ('products', 'products', true) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('avatars', 'avatars', true) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('blog', 'blog', true) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('media', 'media', true) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('reviews', 'reviews', true) ON CONFLICT (id) DO NOTHING;

-- Products bucket
CREATE POLICY "Public read access for products" ON storage.objects FOR SELECT USING (bucket_id = 'products');
CREATE POLICY "Admin upload access for products" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'products' AND is_admin_or_staff() = true);
CREATE POLICY "Admin update access for products" ON storage.objects FOR UPDATE USING (bucket_id = 'products' AND is_admin_or_staff() = true);
CREATE POLICY "Admin delete access for products" ON storage.objects FOR DELETE USING (bucket_id = 'products' AND is_admin_or_staff() = true);

-- Media bucket
CREATE POLICY "Public read access for media" ON storage.objects FOR SELECT USING (bucket_id = 'media');
CREATE POLICY "Admin upload access for media" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'media' AND is_admin_or_staff() = true);
CREATE POLICY "Admin delete access for media" ON storage.objects FOR DELETE USING (bucket_id = 'media' AND is_admin_or_staff() = true);


-- ============================================================================
-- 13. SEED ROWS
-- ============================================================================

-- Site settings
INSERT INTO public.site_settings (key, value, category) VALUES
  ('store_pricing', '{"sales_active": false}'::jsonb, 'pricing'),
  ('site_identity', '{"site_name":"KTU MARKET","site_tagline":"Your campus marketplace","site_logo":"/logo.png"}'::jsonb, 'general'),
  ('contact_info', '{"email":"","phone":"","address":""}'::jsonb, 'contact'),
  ('social_links', '{"facebook":"","instagram":"","twitter":"","tiktok":"","snapchat":"","youtube":""}'::jsonb, 'social'),
  ('branding_colors', '{"primary_color":"#0B2D71","secondary_color":"#F4F7FC"}'::jsonb, 'branding'),
  ('seller_whatsapp_channel', '{"url":""}'::jsonb, 'marketplace'),
  ('affiliate', jsonb_build_object(
    'enabled', true,
    'default_commission_pct', 10,
    'max_commission_pct', 50,
    'attribution_days', 30,
    'maturity_days', 7,
    'min_payout', 0,
    'cookie_name', 'ktu_ref',
    'auto_disburse', false
  ), 'affiliate')
ON CONFLICT (key) DO NOTHING;

-- Feature flags
INSERT INTO public.store_modules (id, enabled) VALUES
  ('notifications', true),
  ('cms', true),
  ('homepage', true),
  ('blog', true),
  ('customer-insights', false),
  ('flash-sales', false),
  ('loyalty-program', false),
  ('pwa-settings', true)
ON CONFLICT (id) DO NOTHING;

-- Maintenance mode settings
INSERT INTO public.store_settings (key, value, description) VALUES
  ('maintenance_mode', 'false'::jsonb, 'When true, storefront redirects to /maintenance'),
  ('maintenance_countdown_minutes', '30'::jsonb, 'Countdown shown on the maintenance page')
ON CONFLICT (key) DO NOTHING;

-- CMS blocks
INSERT INTO public.cms_content (section, block_key, title, subtitle, content, is_active) VALUES
  ('contact','main','Contact KTU MARKET','We''re here to help','Have a question about an order or a listing? Send us a message and our team will get back to you as soon as possible.', true),
  ('home','hero','Your campus marketplace','Buy and sell on campus','Shop textbooks, electronics, stationery, fashion and services from student vendors — all in one place.', true),
  ('about','mission','Our Mission','Made by students, for students','KTU MARKET connects student vendors with the campus community so buying and selling on campus is simple and safe.', true)
ON CONFLICT (section, block_key) DO NOTHING;

-- Static pages
INSERT INTO public.pages (title, slug, content, status, seo_title, seo_description) VALUES
  ('Terms of Service','terms','<h1>Terms of Service</h1><p>Welcome to KTU MARKET.</p>','published','Terms of Service | KTU MARKET','Terms and conditions for using KTU MARKET.'),
  ('Privacy Policy','privacy','<h1>Privacy Policy</h1><p>Your privacy matters at KTU MARKET.</p>','published','Privacy Policy | KTU MARKET','How KTU MARKET handles your information.'),
  ('Shipping & Returns','shipping-returns','<h1>Shipping &amp; Returns</h1><p>Shipping and return policies.</p>','published','Shipping & Returns | KTU MARKET','Shipping and return policies for KTU MARKET.')
ON CONFLICT (slug) DO NOTHING;

-- Campus categories (10 categories with verified images)
INSERT INTO public.categories (name, slug, description, image_url, position, status, metadata)
VALUES
  ('Textbooks & Notes', 'textbooks-notes', 'Course textbooks, past questions, lecture notes and study guides for every programme.', 'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=800&auto=format&fit=crop&q=80', 1, 'active', '{"featured": true}'::jsonb),
  ('Electronics & Gadgets', 'electronics', 'Laptops, phones, chargers, calculators, USB drives and other study essentials.', 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=800&auto=format&fit=crop&q=80', 2, 'active', '{"featured": true}'::jsonb),
  ('Stationery', 'stationery', 'Notebooks, pens, printing, project materials and everything for the lecture hall.', 'https://images.unsplash.com/photo-1455390582262-044cdead277a?w=800&auto=format&fit=crop&q=80', 3, 'active', '{"featured": true}'::jsonb),
  ('Fashion & Apparel', 'fashion', 'Campus-ready clothing, footwear, bags and accessories from student vendors.', 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800&auto=format&fit=crop&q=80', 4, 'active', '{"featured": true}'::jsonb),
  ('Hostel & Room', 'hostel-room', 'Mattresses, fans, buckets, bedding and everything you need for your room.', 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=800&auto=format&fit=crop&q=80', 5, 'active', '{"featured": false}'::jsonb),
  ('Food & Snacks', 'food-snacks', 'Provisions, drinks and ready-to-eat meals delivered around campus.', 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=800&auto=format&fit=crop&q=80', 6, 'active', '{"featured": false}'::jsonb),
  ('Beauty & Personal Care', 'beauty-personal-care', 'Skincare, haircare and grooming products from student sellers.', 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&auto=format&fit=crop&q=80', 7, 'active', '{"featured": false}'::jsonb),
  ('Services', 'services', 'Printing, laundry, tutoring, design and other student services.', 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=800&auto=format&fit=crop&q=80', 8, 'active', '{"featured": false}'::jsonb),
  ('Sports & Fitness', 'sports-fitness', 'Gym gear, football boots, yoga mats, water bottles and campus sports equipment.', 'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=800&auto=format&fit=crop&q=80', 9, 'active', '{"featured": false}'::jsonb),
  ('Gaming & Entertainment', 'gaming-entertainment', 'Consoles, controllers, board games, speakers and dorm entertainment gear.', 'https://images.unsplash.com/photo-1612287230202-1ff1d85d1bdf?w=800&auto=format&fit=crop&q=80', 10, 'active', '{"featured": false}'::jsonb)
ON CONFLICT (slug) DO UPDATE SET
  name        = EXCLUDED.name,
  description = EXCLUDED.description,
  image_url   = EXCLUDED.image_url,
  position    = EXCLUDED.position,
  status      = EXCLUDED.status,
  metadata    = EXCLUDED.metadata,
  updated_at  = now();

-- Campus stores (5 approved stores)
INSERT INTO public.vendors (shop_name, slug, description, email, phone, faculty, status, approved_at)
VALUES
  ('Campus Bookshop & Print', 'campus-bookshop-print', 'Course textbooks, past questions, lecture notes, and stationery essentials for KTU students.', 'bookshop@ktumarket.com', '055 100 0001', 'Applied Sciences', 'approved'::vendor_status, now()),
  ('KTU Tech Hub', 'ktu-tech-hub', 'Calculators, power banks, accessories, and gaming gear for campus life.', 'techhub@ktumarket.com', '055 100 0002', 'Computing & Informatics', 'approved'::vendor_status, now()),
  ('Hostel & Living Co.', 'hostel-living-co', 'Hostel room essentials, lighting, kettles, bedding, and sports gear.', 'hostelliving@ktumarket.com', '055 100 0003', 'Engineering', 'approved'::vendor_status, now()),
  ('KTU Style & Glow', 'ktu-style-glow', 'Campus fashion, sneakers, backpacks, skincare, and personal care.', 'styleglow@ktumarket.com', '055 100 0004', 'Business', 'approved'::vendor_status, now()),
  ('Campus Bites & Services', 'campus-bites-services', 'Hot meals, student provisions, snacks, printing, laundry, and campus services.', 'bites@ktumarket.com', '055 100 0005', 'Arts & Social Sciences', 'approved'::vendor_status, now())
ON CONFLICT (slug) DO UPDATE SET
  shop_name   = EXCLUDED.shop_name,
  description = EXCLUDED.description,
  email       = EXCLUDED.email,
  phone       = EXCLUDED.phone,
  faculty     = EXCLUDED.faculty,
  status      = 'approved'::vendor_status,
  approved_at = COALESCE(public.vendors.approved_at, now()),
  updated_at  = now();

-- Campus products (100 products across 10 categories) + primary images
WITH seed_products (cat_slug, name, slug, short_desc, description, price, compare_at_price, sku, quantity, featured, deal_of_day, img_url) AS (
  VALUES
    ('textbooks-notes', 'Engineering Mathematics Vol. 1', 'engineering-mathematics-vol-1', 'Engineering Mathematics Vol. 1 — available on KTU MARKET from verified campus sellers.', 'Engineering Mathematics Vol. 1. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 85::numeric, 110::numeric, 'KTU-001', 24, true, false, 'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=800&auto=format&fit=crop&q=80'),
    ('textbooks-notes', 'Introduction to Algorithms (4th Ed.)', 'introduction-to-algorithms-4th-ed', 'Introduction to Algorithms (4th Ed.) — available on KTU MARKET from verified campus sellers.', 'Introduction to Algorithms (4th Ed.). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 140::numeric, 175::numeric, 'KTU-002', 15, true, false, 'https://images.unsplash.com/photo-1512820790803-83ca734da794?w=800&auto=format&fit=crop&q=80'),
    ('textbooks-notes', 'Financial Accounting Lecture Pack', 'financial-accounting-lecture-pack', 'Financial Accounting Lecture Pack — available on KTU MARKET from verified campus sellers.', 'Financial Accounting Lecture Pack. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 45::numeric, NULL::numeric, 'KTU-003', 40, false, false, 'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=800&auto=format&fit=crop&q=80'),
    ('textbooks-notes', 'Business Law & Ethics Compendium', 'business-law-ethics-compendium', 'Business Law & Ethics Compendium — available on KTU MARKET from verified campus sellers.', 'Business Law & Ethics Compendium. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 65::numeric, 80::numeric, 'KTU-004', 30, false, false, 'https://images.unsplash.com/photo-1532012197267-da84d127e765?w=800&auto=format&fit=crop&q=80'),
    ('textbooks-notes', 'Organic Chemistry Study Guide', 'organic-chemistry-study-guide', 'Organic Chemistry Study Guide — available on KTU MARKET from verified campus sellers.', 'Organic Chemistry Study Guide. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 70::numeric, 90::numeric, 'KTU-005', 22, false, false, 'https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?w=800&auto=format&fit=crop&q=80'),
    ('textbooks-notes', 'Past Questions Bundle (Level 100-400)', 'past-questions-bundle-level-100-400', 'Past Questions Bundle (Level 100-400) — available on KTU MARKET from verified campus sellers.', 'Past Questions Bundle (Level 100-400). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 35::numeric, 50::numeric, 'KTU-006', 60, false, true, 'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=800&auto=format&fit=crop&q=80'),
    ('textbooks-notes', 'Principles of Microeconomics', 'principles-of-microeconomics', 'Principles of Microeconomics — available on KTU MARKET from verified campus sellers.', 'Principles of Microeconomics. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 95::numeric, 120::numeric, 'KTU-007', 18, false, false, 'https://images.unsplash.com/photo-1512820790803-83ca734da794?w=800&auto=format&fit=crop&q=80'),
    ('textbooks-notes', 'Database Systems & SQL Workbook', 'database-systems-sql-workbook', 'Database Systems & SQL Workbook — available on KTU MARKET from verified campus sellers.', 'Database Systems & SQL Workbook. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 60::numeric, 75::numeric, 'KTU-008', 28, false, false, 'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=800&auto=format&fit=crop&q=80'),
    ('textbooks-notes', 'Communication Skills & Academic Writing', 'communication-skills-academic-writing', 'Communication Skills & Academic Writing — available on KTU MARKET from verified campus sellers.', 'Communication Skills & Academic Writing. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 40::numeric, NULL::numeric, 'KTU-009', 35, false, false, 'https://images.unsplash.com/photo-1532012197267-da84d127e765?w=800&auto=format&fit=crop&q=80'),
    ('textbooks-notes', 'Statistics & Probability Solved Notes', 'statistics-probability-solved-notes', 'Statistics & Probability Solved Notes — available on KTU MARKET from verified campus sellers.', 'Statistics & Probability Solved Notes. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 50::numeric, 65::numeric, 'KTU-010', 32, false, false, 'https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?w=800&auto=format&fit=crop&q=80'),
    ('electronics', 'Casio FX-991EX Scientific Calculator', 'casio-fx-991ex-scientific-calculator', 'Casio FX-991EX Scientific Calculator — available on KTU MARKET from verified campus sellers.', 'Casio FX-991EX Scientific Calculator. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 165::numeric, 200::numeric, 'KTU-011', 25, true, true, 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=800&auto=format&fit=crop&q=80'),
    ('electronics', '20000mAh Fast Charging Power Bank', '20000mah-fast-charging-power-bank', '20000mAh Fast Charging Power Bank — available on KTU MARKET from verified campus sellers.', '20000mAh Fast Charging Power Bank. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 180::numeric, 220::numeric, 'KTU-012', 30, true, false, 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&auto=format&fit=crop&q=80'),
    ('electronics', 'Wireless Bluetooth Over-Ear Headphones', 'wireless-bluetooth-over-ear-headphones', 'Wireless Bluetooth Over-Ear Headphones — available on KTU MARKET from verified campus sellers.', 'Wireless Bluetooth Over-Ear Headphones. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 240::numeric, 290::numeric, 'KTU-013', 18, false, false, 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=800&auto=format&fit=crop&q=80'),
    ('electronics', '64GB USB 3.2 Metal Flash Drive', '64gb-usb-3-2-metal-flash-drive', '64GB USB 3.2 Metal Flash Drive — available on KTU MARKET from verified campus sellers.', '64GB USB 3.2 Metal Flash Drive. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 55::numeric, 70::numeric, 'KTU-014', 50, false, false, 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?w=800&auto=format&fit=crop&q=80'),
    ('electronics', 'USB-C Multiport Hub (HDMI + 3x USB)', 'usb-c-multiport-hub-hdmi-3x-usb', 'USB-C Multiport Hub (HDMI + 3x USB) — available on KTU MARKET from verified campus sellers.', 'USB-C Multiport Hub (HDMI + 3x USB). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 120::numeric, 150::numeric, 'KTU-015', 20, false, false, 'https://images.unsplash.com/photo-1583394838336-acd977736f90?w=800&auto=format&fit=crop&q=80'),
    ('electronics', 'Ergonomic Wireless Silent Mouse', 'ergonomic-wireless-silent-mouse', 'Ergonomic Wireless Silent Mouse — available on KTU MARKET from verified campus sellers.', 'Ergonomic Wireless Silent Mouse. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 75::numeric, 95::numeric, 'KTU-016', 35, false, false, 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=800&auto=format&fit=crop&q=80'),
    ('electronics', 'Adjustable Aluminum Laptop Stand', 'adjustable-aluminum-laptop-stand', 'Adjustable Aluminum Laptop Stand — available on KTU MARKET from verified campus sellers.', 'Adjustable Aluminum Laptop Stand. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 130::numeric, 160::numeric, 'KTU-017', 22, false, false, 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&auto=format&fit=crop&q=80'),
    ('electronics', '65W GaN Type-C Laptop & Phone Charger', '65w-gan-type-c-laptop-phone-charger', '65W GaN Type-C Laptop & Phone Charger — available on KTU MARKET from verified campus sellers.', '65W GaN Type-C Laptop & Phone Charger. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 195::numeric, 230::numeric, 'KTU-018', 16, false, false, 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=800&auto=format&fit=crop&q=80'),
    ('electronics', '10-Inch Ring Light with Tripod Stand', '10-inch-ring-light-with-tripod-stand', '10-Inch Ring Light with Tripod Stand — available on KTU MARKET from verified campus sellers.', '10-Inch Ring Light with Tripod Stand. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 145::numeric, 180::numeric, 'KTU-019', 19, false, false, 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?w=800&auto=format&fit=crop&q=80'),
    ('electronics', 'Portable Mini Bluetooth Speaker', 'portable-mini-bluetooth-speaker', 'Portable Mini Bluetooth Speaker — available on KTU MARKET from verified campus sellers.', 'Portable Mini Bluetooth Speaker. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 110::numeric, 140::numeric, 'KTU-020', 27, false, false, 'https://images.unsplash.com/photo-1583394838336-acd977736f90?w=800&auto=format&fit=crop&q=80'),
    ('stationery', 'A4 Hardcover Spiral Notebook (5-Pack)', 'a4-hardcover-spiral-notebook-5-pack', 'A4 Hardcover Spiral Notebook (5-Pack) — available on KTU MARKET from verified campus sellers.', 'A4 Hardcover Spiral Notebook (5-Pack). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 65::numeric, 80::numeric, 'KTU-021', 55, true, false, 'https://images.unsplash.com/photo-1455390582262-044cdead277a?w=800&auto=format&fit=crop&q=80'),
    ('stationery', 'Fine-Tip Gel Pens Box (12 Colors)', 'fine-tip-gel-pens-box-12-colors', 'Fine-Tip Gel Pens Box (12 Colors) — available on KTU MARKET from verified campus sellers.', 'Fine-Tip Gel Pens Box (12 Colors). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 35::numeric, 45::numeric, 'KTU-022', 70, false, false, 'https://images.unsplash.com/photo-1513542789411-b6a5d4f31634?w=800&auto=format&fit=crop&q=80'),
    ('stationery', 'Engineering Graph & Drawing Pad A3', 'engineering-graph-drawing-pad-a3', 'Engineering Graph & Drawing Pad A3 — available on KTU MARKET from verified campus sellers.', 'Engineering Graph & Drawing Pad A3. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 40::numeric, NULL::numeric, 'KTU-023', 45, false, false, 'https://images.unsplash.com/photo-1531346878377-a5be20888e57?w=800&auto=format&fit=crop&q=80'),
    ('stationery', 'Pastel Highlighter Markers Set (6-Pack)', 'pastel-highlighter-markers-set-6-pack', 'Pastel Highlighter Markers Set (6-Pack) — available on KTU MARKET from verified campus sellers.', 'Pastel Highlighter Markers Set (6-Pack). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 28::numeric, 35::numeric, 'KTU-024', 65, false, false, 'https://images.unsplash.com/photo-1583485088034-697b5bc54ccd?w=800&auto=format&fit=crop&q=80'),
    ('stationery', 'Technical Drawing Compass & Geometry Set', 'technical-drawing-compass-geometry-set', 'Technical Drawing Compass & Geometry Set — available on KTU MARKET from verified campus sellers.', 'Technical Drawing Compass & Geometry Set. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 55::numeric, 70::numeric, 'KTU-025', 30, false, false, 'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?w=800&auto=format&fit=crop&q=80'),
    ('stationery', 'Sticky Notes & Index Tabs Combo', 'sticky-notes-index-tabs-combo', 'Sticky Notes & Index Tabs Combo — available on KTU MARKET from verified campus sellers.', 'Sticky Notes & Index Tabs Combo. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 22::numeric, NULL::numeric, 'KTU-026', 80, false, false, 'https://images.unsplash.com/photo-1455390582262-044cdead277a?w=800&auto=format&fit=crop&q=80'),
    ('stationery', 'Clear Zip Document Folder Set (10-Pack)', 'clear-zip-document-folder-set-10-pack', 'Clear Zip Document Folder Set (10-Pack) — available on KTU MARKET from verified campus sellers.', 'Clear Zip Document Folder Set (10-Pack). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 38::numeric, 48::numeric, 'KTU-027', 50, false, false, 'https://images.unsplash.com/photo-1513542789411-b6a5d4f31634?w=800&auto=format&fit=crop&q=80'),
    ('stationery', 'A4 Double-A Printing Paper Ream (500 Sheets)', 'a4-double-a-printing-paper-ream-500-sheets', 'A4 Double-A Printing Paper Ream (500 Sheets) — available on KTU MARKET from verified campus sellers.', 'A4 Double-A Printing Paper Ream (500 Sheets). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 85::numeric, 100::numeric, 'KTU-028', 40, false, false, 'https://images.unsplash.com/photo-1531346878377-a5be20888e57?w=800&auto=format&fit=crop&q=80'),
    ('stationery', 'Desk Organizer Mesh Caddy', 'desk-organizer-mesh-caddy', 'Desk Organizer Mesh Caddy — available on KTU MARKET from verified campus sellers.', 'Desk Organizer Mesh Caddy. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 60::numeric, 75::numeric, 'KTU-029', 25, false, false, 'https://images.unsplash.com/photo-1583485088034-697b5bc54ccd?w=800&auto=format&fit=crop&q=80'),
    ('stationery', 'Heavy-Duty Stapler with 1000 Staples', 'heavy-duty-stapler-with-1000-staples', 'Heavy-Duty Stapler with 1000 Staples — available on KTU MARKET from verified campus sellers.', 'Heavy-Duty Stapler with 1000 Staples. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 32::numeric, 40::numeric, 'KTU-030', 42, false, false, 'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?w=800&auto=format&fit=crop&q=80'),
    ('fashion', 'KTU Campus Heavyweight Cotton Hoodie', 'ktu-campus-heavyweight-cotton-hoodie', 'KTU Campus Heavyweight Cotton Hoodie — available on KTU MARKET from verified campus sellers.', 'KTU Campus Heavyweight Cotton Hoodie. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 160::numeric, 195::numeric, 'KTU-031', 28, true, true, 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800&auto=format&fit=crop&q=80'),
    ('fashion', 'Classic White Campus Sneakers', 'classic-white-campus-sneakers', 'Classic White Campus Sneakers — available on KTU MARKET from verified campus sellers.', 'Classic White Campus Sneakers. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 220::numeric, 270::numeric, 'KTU-032', 20, true, false, 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=800&auto=format&fit=crop&q=80'),
    ('fashion', 'Waterproof 15.6" Laptop Backpack', 'waterproof-15-6-laptop-backpack', 'Waterproof 15.6" Laptop Backpack — available on KTU MARKET from verified campus sellers.', 'Waterproof 15.6" Laptop Backpack. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 175::numeric, 210::numeric, 'KTU-033', 30, false, false, 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=800&auto=format&fit=crop&q=80'),
    ('fashion', 'Oversized Graphic Streetwear Tee', 'oversized-graphic-streetwear-tee', 'Oversized Graphic Streetwear Tee — available on KTU MARKET from verified campus sellers.', 'Oversized Graphic Streetwear Tee. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 75::numeric, 95::numeric, 'KTU-034', 45, false, false, 'https://images.unsplash.com/photo-1556821840-3a63f95609a7?w=800&auto=format&fit=crop&q=80'),
    ('fashion', 'Slim-Fit Chino Trousers (Navy)', 'slim-fit-chino-trousers-navy', 'Slim-Fit Chino Trousers (Navy) — available on KTU MARKET from verified campus sellers.', 'Slim-Fit Chino Trousers (Navy). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 135::numeric, 165::numeric, 'KTU-035', 24, false, false, 'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?w=800&auto=format&fit=crop&q=80'),
    ('fashion', 'Minimalist Canvas Tote Bag', 'minimalist-canvas-tote-bag', 'Minimalist Canvas Tote Bag — available on KTU MARKET from verified campus sellers.', 'Minimalist Canvas Tote Bag. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 45::numeric, 60::numeric, 'KTU-036', 50, false, false, 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800&auto=format&fit=crop&q=80'),
    ('fashion', 'Unisex Baseball Cap (Embroidered)', 'unisex-baseball-cap-embroidered', 'Unisex Baseball Cap (Embroidered) — available on KTU MARKET from verified campus sellers.', 'Unisex Baseball Cap (Embroidered). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 40::numeric, 55::numeric, 'KTU-037', 40, false, false, 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=800&auto=format&fit=crop&q=80'),
    ('fashion', 'Classic Analog Leather Strap Watch', 'classic-analog-leather-strap-watch', 'Classic Analog Leather Strap Watch — available on KTU MARKET from verified campus sellers.', 'Classic Analog Leather Strap Watch. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 125::numeric, 155::numeric, 'KTU-038', 18, false, false, 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=800&auto=format&fit=crop&q=80'),
    ('fashion', 'Polarized UV400 Campus Sunglasses', 'polarized-uv400-campus-sunglasses', 'Polarized UV400 Campus Sunglasses — available on KTU MARKET from verified campus sellers.', 'Polarized UV400 Campus Sunglasses. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 55::numeric, 70::numeric, 'KTU-039', 35, false, false, 'https://images.unsplash.com/photo-1556821840-3a63f95609a7?w=800&auto=format&fit=crop&q=80'),
    ('fashion', 'Cotton Crew Socks Bundle (5 Pairs)', 'cotton-crew-socks-bundle-5-pairs', 'Cotton Crew Socks Bundle (5 Pairs) — available on KTU MARKET from verified campus sellers.', 'Cotton Crew Socks Bundle (5 Pairs). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 38::numeric, 50::numeric, 'KTU-040', 60, false, false, 'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?w=800&auto=format&fit=crop&q=80'),
    ('hostel-room', 'Rechargeable LED Study Desk Lamp', 'rechargeable-led-study-desk-lamp', 'Rechargeable LED Study Desk Lamp — available on KTU MARKET from verified campus sellers.', 'Rechargeable LED Study Desk Lamp. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 85::numeric, 110::numeric, 'KTU-041', 35, true, false, 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=800&auto=format&fit=crop&q=80'),
    ('hostel-room', '4-Way Surge-Protected Extension Board (3m)', '4-way-surge-protected-extension-board-3m', '4-Way Surge-Protected Extension Board (3m) — available on KTU MARKET from verified campus sellers.', '4-Way Surge-Protected Extension Board (3m). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 70::numeric, 90::numeric, 'KTU-042', 45, false, false, 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=800&auto=format&fit=crop&q=80'),
    ('hostel-room', '1.8L Stainless Steel Electric Kettle', '1-8l-stainless-steel-electric-kettle', '1.8L Stainless Steel Electric Kettle — available on KTU MARKET from verified campus sellers.', '1.8L Stainless Steel Electric Kettle. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 135::numeric, 165::numeric, 'KTU-043', 25, false, false, 'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?w=800&auto=format&fit=crop&q=80'),
    ('hostel-room', 'Portable Rechargeable Clip-On Hostel Fan', 'portable-rechargeable-clip-on-hostel-fan', 'Portable Rechargeable Clip-On Hostel Fan — available on KTU MARKET from verified campus sellers.', 'Portable Rechargeable Clip-On Hostel Fan. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 115::numeric, 145::numeric, 'KTU-044', 28, false, false, 'https://images.unsplash.com/photo-1513694203232-719a280e022f?w=800&auto=format&fit=crop&q=80'),
    ('hostel-room', 'Cotton Fitted Bedsheet & 2 Pillowcases', 'cotton-fitted-bedsheet-2-pillowcases', 'Cotton Fitted Bedsheet & 2 Pillowcases — available on KTU MARKET from verified campus sellers.', 'Cotton Fitted Bedsheet & 2 Pillowcases. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 140::numeric, 170::numeric, 'KTU-045', 22, false, false, 'https://images.unsplash.com/photo-1540518614846-7eded433c457?w=800&auto=format&fit=crop&q=80'),
    ('hostel-room', 'Foldable Mesh Laundry Basket', 'foldable-mesh-laundry-basket', 'Foldable Mesh Laundry Basket — available on KTU MARKET from verified campus sellers.', 'Foldable Mesh Laundry Basket. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 45::numeric, 60::numeric, 'KTU-046', 40, false, false, 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=800&auto=format&fit=crop&q=80'),
    ('hostel-room', 'Non-Slip Velvet Clothes Hangers (12-Pack)', 'non-slip-velvet-clothes-hangers-12-pack', 'Non-Slip Velvet Clothes Hangers (12-Pack) — available on KTU MARKET from verified campus sellers.', 'Non-Slip Velvet Clothes Hangers (12-Pack). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 38::numeric, 48::numeric, 'KTU-047', 55, false, false, 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=800&auto=format&fit=crop&q=80'),
    ('hostel-room', 'Under-Bed Zippered Storage Bag', 'under-bed-zippered-storage-bag', 'Under-Bed Zippered Storage Bag — available on KTU MARKET from verified campus sellers.', 'Under-Bed Zippered Storage Bag. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 55::numeric, 70::numeric, 'KTU-048', 32, false, false, 'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?w=800&auto=format&fit=crop&q=80'),
    ('hostel-room', 'Insulated Thermal Flask 1L', 'insulated-thermal-flask-1l', 'Insulated Thermal Flask 1L — available on KTU MARKET from verified campus sellers.', 'Insulated Thermal Flask 1L. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 80::numeric, 100::numeric, 'KTU-049', 30, false, false, 'https://images.unsplash.com/photo-1513694203232-719a280e022f?w=800&auto=format&fit=crop&q=80'),
    ('hostel-room', '20L Heavy-Duty Hostel Water Bucket', '20l-heavy-duty-hostel-water-bucket', '20L Heavy-Duty Hostel Water Bucket — available on KTU MARKET from verified campus sellers.', '20L Heavy-Duty Hostel Water Bucket. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 35::numeric, NULL::numeric, 'KTU-050', 50, false, false, 'https://images.unsplash.com/photo-1540518614846-7eded433c457?w=800&auto=format&fit=crop&q=80'),
    ('food-snacks', 'Jollof Rice & Grilled Chicken Bowl', 'jollof-rice-grilled-chicken-bowl', 'Jollof Rice & Grilled Chicken Bowl — available on KTU MARKET from verified campus sellers.', 'Jollof Rice & Grilled Chicken Bowl. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 45::numeric, NULL::numeric, 'KTU-051', 40, true, false, 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=800&auto=format&fit=crop&q=80'),
    ('food-snacks', 'Student Provision Pack (Milo, Milk & Sugar)', 'student-provision-pack-milo-milk-sugar', 'Student Provision Pack (Milo, Milk & Sugar) — available on KTU MARKET from verified campus sellers.', 'Student Provision Pack (Milo, Milk & Sugar). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 125::numeric, 150::numeric, 'KTU-052', 30, false, false, 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=800&auto=format&fit=crop&q=80'),
    ('food-snacks', 'Crispy Plantain Chips Family Jar', 'crispy-plantain-chips-family-jar', 'Crispy Plantain Chips Family Jar — available on KTU MARKET from verified campus sellers.', 'Crispy Plantain Chips Family Jar. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 25::numeric, 32::numeric, 'KTU-053', 60, false, false, 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=800&auto=format&fit=crop&q=80'),
    ('food-snacks', 'Spicy Kelewele & Roasted Groundnuts', 'spicy-kelewele-roasted-groundnuts', 'Spicy Kelewele & Roasted Groundnuts — available on KTU MARKET from verified campus sellers.', 'Spicy Kelewele & Roasted Groundnuts. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 22::numeric, NULL::numeric, 'KTU-054', 50, false, false, 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=800&auto=format&fit=crop&q=80'),
    ('food-snacks', 'Instant Noodles Carton (24 Packs)', 'instant-noodles-carton-24-packs', 'Instant Noodles Carton (24 Packs) — available on KTU MARKET from verified campus sellers.', 'Instant Noodles Carton (24 Packs). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 110::numeric, 130::numeric, 'KTU-055', 35, false, false, 'https://images.unsplash.com/photo-1567620905732-2d1ec7ab7445?w=800&auto=format&fit=crop&q=80'),
    ('food-snacks', 'Chilled Sobolo Hibiscus Drink (6-Pack)', 'chilled-sobolo-hibiscus-drink-6-pack', 'Chilled Sobolo Hibiscus Drink (6-Pack) — available on KTU MARKET from verified campus sellers.', 'Chilled Sobolo Hibiscus Drink (6-Pack). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 36::numeric, 45::numeric, 'KTU-056', 45, false, false, 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=800&auto=format&fit=crop&q=80'),
    ('food-snacks', 'Freshly Baked Meat Pies (Box of 4)', 'freshly-baked-meat-pies-box-of-4', 'Freshly Baked Meat Pies (Box of 4) — available on KTU MARKET from verified campus sellers.', 'Freshly Baked Meat Pies (Box of 4). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 40::numeric, 50::numeric, 'KTU-057', 30, false, false, 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=800&auto=format&fit=crop&q=80'),
    ('food-snacks', 'Roasted Cashew & Peanut Trail Mix', 'roasted-cashew-peanut-trail-mix', 'Roasted Cashew & Peanut Trail Mix — available on KTU MARKET from verified campus sellers.', 'Roasted Cashew & Peanut Trail Mix. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 30::numeric, 38::numeric, 'KTU-058', 40, false, false, 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=800&auto=format&fit=crop&q=80'),
    ('food-snacks', '3-in-1 Instant Coffee Sachets (20-Pack)', '3-in-1-instant-coffee-sachets-20-pack', '3-in-1 Instant Coffee Sachets (20-Pack) — available on KTU MARKET from verified campus sellers.', '3-in-1 Instant Coffee Sachets (20-Pack). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 42::numeric, 52::numeric, 'KTU-059', 38, false, false, 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=800&auto=format&fit=crop&q=80'),
    ('food-snacks', 'Waffles & Maple Drizzle Breakfast Box', 'waffles-maple-drizzle-breakfast-box', 'Waffles & Maple Drizzle Breakfast Box — available on KTU MARKET from verified campus sellers.', 'Waffles & Maple Drizzle Breakfast Box. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 38::numeric, NULL::numeric, 'KTU-060', 28, false, false, 'https://images.unsplash.com/photo-1567620905732-2d1ec7ab7445?w=800&auto=format&fit=crop&q=80'),
    ('beauty-personal-care', 'Raw Whipped Shea Butter Body Cream (250g)', 'raw-whipped-shea-butter-body-cream-250g', 'Raw Whipped Shea Butter Body Cream (250g) — available on KTU MARKET from verified campus sellers.', 'Raw Whipped Shea Butter Body Cream (250g). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 45::numeric, 60::numeric, 'KTU-061', 45, true, false, 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&auto=format&fit=crop&q=80'),
    ('beauty-personal-care', 'Hydrating Vitamin C Facial Serum', 'hydrating-vitamin-c-facial-serum', 'Hydrating Vitamin C Facial Serum — available on KTU MARKET from verified campus sellers.', 'Hydrating Vitamin C Facial Serum. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 75::numeric, 95::numeric, 'KTU-062', 30, false, false, 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&auto=format&fit=crop&q=80'),
    ('beauty-personal-care', 'Daily Gentle Foaming Face Cleanser', 'daily-gentle-foaming-face-cleanser', 'Daily Gentle Foaming Face Cleanser — available on KTU MARKET from verified campus sellers.', 'Daily Gentle Foaming Face Cleanser. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 65::numeric, 80::numeric, 'KTU-063', 35, false, false, 'https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=800&auto=format&fit=crop&q=80'),
    ('beauty-personal-care', 'Deep Conditioning Curl & Hair Mask', 'deep-conditioning-curl-hair-mask', 'Deep Conditioning Curl & Hair Mask — available on KTU MARKET from verified campus sellers.', 'Deep Conditioning Curl & Hair Mask. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 55::numeric, 70::numeric, 'KTU-064', 28, false, false, 'https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?w=800&auto=format&fit=crop&q=80'),
    ('beauty-personal-care', 'Long-Lasting Campus Eau de Parfum (50ml)', 'long-lasting-campus-eau-de-parfum-50ml', 'Long-Lasting Campus Eau de Parfum (50ml) — available on KTU MARKET from verified campus sellers.', 'Long-Lasting Campus Eau de Parfum (50ml). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 120::numeric, 150::numeric, 'KTU-065', 22, false, false, 'https://images.unsplash.com/photo-1608248597279-f99d160bfcbc?w=800&auto=format&fit=crop&q=80'),
    ('beauty-personal-care', '48H Fresh Roll-On Deodorant Twin Pack', '48h-fresh-roll-on-deodorant-twin-pack', '48H Fresh Roll-On Deodorant Twin Pack — available on KTU MARKET from verified campus sellers.', '48H Fresh Roll-On Deodorant Twin Pack. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 42::numeric, 55::numeric, 'KTU-066', 50, false, false, 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&auto=format&fit=crop&q=80'),
    ('beauty-personal-care', 'SPF 50 Invisible Daily Sunscreen', 'spf-50-invisible-daily-sunscreen', 'SPF 50 Invisible Daily Sunscreen — available on KTU MARKET from verified campus sellers.', 'SPF 50 Invisible Daily Sunscreen. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 85::numeric, 105::numeric, 'KTU-067', 26, false, false, 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&auto=format&fit=crop&q=80'),
    ('beauty-personal-care', '5-Piece Makeup & Blending Brush Set', '5-piece-makeup-blending-brush-set', '5-Piece Makeup & Blending Brush Set — available on KTU MARKET from verified campus sellers.', '5-Piece Makeup & Blending Brush Set. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 50::numeric, 65::numeric, 'KTU-068', 32, false, false, 'https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=800&auto=format&fit=crop&q=80'),
    ('beauty-personal-care', 'Beard Grooming Oil & Boar Bristle Brush', 'beard-grooming-oil-boar-bristle-brush', 'Beard Grooming Oil & Boar Bristle Brush — available on KTU MARKET from verified campus sellers.', 'Beard Grooming Oil & Boar Bristle Brush. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 68::numeric, 85::numeric, 'KTU-069', 24, false, false, 'https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?w=800&auto=format&fit=crop&q=80'),
    ('beauty-personal-care', 'Nourishing Lip Balm Trio Pack', 'nourishing-lip-balm-trio-pack', 'Nourishing Lip Balm Trio Pack — available on KTU MARKET from verified campus sellers.', 'Nourishing Lip Balm Trio Pack. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 25::numeric, 32::numeric, 'KTU-070', 65, false, false, 'https://images.unsplash.com/photo-1608248597279-f99d160bfcbc?w=800&auto=format&fit=crop&q=80'),
    ('services', 'Thesis & Project Printing + Spiral Binding', 'thesis-project-printing-spiral-binding', 'Thesis & Project Printing + Spiral Binding — available on KTU MARKET from verified campus sellers.', 'Thesis & Project Printing + Spiral Binding. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 35::numeric, 45::numeric, 'KTU-071', 99, true, false, 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=800&auto=format&fit=crop&q=80'),
    ('services', 'Weekly Hostel Laundry & Ironing Bundle', 'weekly-hostel-laundry-ironing-bundle', 'Weekly Hostel Laundry & Ironing Bundle — available on KTU MARKET from verified campus sellers.', 'Weekly Hostel Laundry & Ironing Bundle. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 60::numeric, 75::numeric, 'KTU-072', 99, false, false, 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=800&auto=format&fit=crop&q=80'),
    ('services', '1-on-1 Math & Programming Tutoring (2 Hrs)', '1-on-1-math-programming-tutoring-2-hrs', '1-on-1 Math & Programming Tutoring (2 Hrs) — available on KTU MARKET from verified campus sellers.', '1-on-1 Math & Programming Tutoring (2 Hrs). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 80::numeric, 100::numeric, 'KTU-073', 99, false, false, 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?w=800&auto=format&fit=crop&q=80'),
    ('services', 'Custom Event Flyer & Poster Graphic Design', 'custom-event-flyer-poster-graphic-design', 'Custom Event Flyer & Poster Graphic Design — available on KTU MARKET from verified campus sellers.', 'Custom Event Flyer & Poster Graphic Design. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 70::numeric, 90::numeric, 'KTU-074', 99, false, false, 'https://images.unsplash.com/photo-1521791136064-7986c2920216?w=800&auto=format&fit=crop&q=80'),
    ('services', 'CV & Cover Letter Professional Revamp', 'cv-cover-letter-professional-revamp', 'CV & Cover Letter Professional Revamp — available on KTU MARKET from verified campus sellers.', 'CV & Cover Letter Professional Revamp. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 50::numeric, 65::numeric, 'KTU-075', 99, false, false, 'https://images.unsplash.com/photo-1542744173-8e7e53415bb0?w=800&auto=format&fit=crop&q=80'),
    ('services', 'Laptop OS Formatting & Software Setup', 'laptop-os-formatting-software-setup', 'Laptop OS Formatting & Software Setup — available on KTU MARKET from verified campus sellers.', 'Laptop OS Formatting & Software Setup. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 90::numeric, 120::numeric, 'KTU-076', 99, false, false, 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=800&auto=format&fit=crop&q=80'),
    ('services', 'Campus Graduation & Portrait Photoshoot', 'campus-graduation-portrait-photoshoot', 'Campus Graduation & Portrait Photoshoot — available on KTU MARKET from verified campus sellers.', 'Campus Graduation & Portrait Photoshoot. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 180::numeric, 230::numeric, 'KTU-077', 99, false, false, 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=800&auto=format&fit=crop&q=80'),
    ('services', 'Same-Day Campus Hostel Parcel Delivery', 'same-day-campus-hostel-parcel-delivery', 'Same-Day Campus Hostel Parcel Delivery — available on KTU MARKET from verified campus sellers.', 'Same-Day Campus Hostel Parcel Delivery. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 15::numeric, NULL::numeric, 'KTU-078', 99, false, false, 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?w=800&auto=format&fit=crop&q=80'),
    ('services', 'Academic Proofreading & Formatting (Per 20pg)', 'academic-proofreading-formatting-per-20pg', 'Academic Proofreading & Formatting (Per 20pg) — available on KTU MARKET from verified campus sellers.', 'Academic Proofreading & Formatting (Per 20pg). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 55::numeric, 70::numeric, 'KTU-079', 99, false, false, 'https://images.unsplash.com/photo-1521791136064-7986c2920216?w=800&auto=format&fit=crop&q=80'),
    ('services', 'Phone Screen Protector & Case Installation', 'phone-screen-protector-case-installation', 'Phone Screen Protector & Case Installation — available on KTU MARKET from verified campus sellers.', 'Phone Screen Protector & Case Installation. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 25::numeric, 35::numeric, 'KTU-080', 99, false, false, 'https://images.unsplash.com/photo-1542744173-8e7e53415bb0?w=800&auto=format&fit=crop&q=80'),
    ('sports-fitness', '6mm Non-Slip Yoga & Workout Mat', '6mm-non-slip-yoga-workout-mat', '6mm Non-Slip Yoga & Workout Mat — available on KTU MARKET from verified campus sellers.', '6mm Non-Slip Yoga & Workout Mat. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 95::numeric, 120::numeric, 'KTU-081', 25, true, false, 'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=800&auto=format&fit=crop&q=80'),
    ('sports-fitness', 'Adjustable Speed Jump Rope', 'adjustable-speed-jump-rope', 'Adjustable Speed Jump Rope — available on KTU MARKET from verified campus sellers.', 'Adjustable Speed Jump Rope. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 35::numeric, 45::numeric, 'KTU-082', 45, false, false, 'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=800&auto=format&fit=crop&q=80'),
    ('sports-fitness', 'Fabric Resistance Exercise Bands (Set of 3)', 'fabric-resistance-exercise-bands-set-of-3', 'Fabric Resistance Exercise Bands (Set of 3) — available on KTU MARKET from verified campus sellers.', 'Fabric Resistance Exercise Bands (Set of 3). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 65::numeric, 85::numeric, 'KTU-083', 35, false, false, 'https://images.unsplash.com/photo-1579952363873-27f3bade9f55?w=800&auto=format&fit=crop&q=80'),
    ('sports-fitness', 'FIFA-Size 5 Match Football', 'fifa-size-5-match-football', 'FIFA-Size 5 Match Football — available on KTU MARKET from verified campus sellers.', 'FIFA-Size 5 Match Football. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 110::numeric, 140::numeric, 'KTU-084', 20, false, false, 'https://images.unsplash.com/photo-1518611012118-696072aa579a?w=800&auto=format&fit=crop&q=80'),
    ('sports-fitness', '1.5L Motivational Gym Water Bottle', '1-5l-motivational-gym-water-bottle', '1.5L Motivational Gym Water Bottle — available on KTU MARKET from verified campus sellers.', '1.5L Motivational Gym Water Bottle. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 48::numeric, 60::numeric, 'KTU-085', 40, false, false, 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=800&auto=format&fit=crop&q=80'),
    ('sports-fitness', 'Padded Weightlifting & Gym Gloves', 'padded-weightlifting-gym-gloves', 'Padded Weightlifting & Gym Gloves — available on KTU MARKET from verified campus sellers.', 'Padded Weightlifting & Gym Gloves. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 45::numeric, 58::numeric, 'KTU-086', 30, false, false, 'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=800&auto=format&fit=crop&q=80'),
    ('sports-fitness', 'Compact Gym Duffel & Shoe Bag', 'compact-gym-duffel-shoe-bag', 'Compact Gym Duffel & Shoe Bag — available on KTU MARKET from verified campus sellers.', 'Compact Gym Duffel & Shoe Bag. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 125::numeric, 155::numeric, 'KTU-087', 22, false, false, 'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=800&auto=format&fit=crop&q=80'),
    ('sports-fitness', 'Pair of 5kg Hex Vinyl Dumbbells', 'pair-of-5kg-hex-vinyl-dumbbells', 'Pair of 5kg Hex Vinyl Dumbbells — available on KTU MARKET from verified campus sellers.', 'Pair of 5kg Hex Vinyl Dumbbells. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 160::numeric, 195::numeric, 'KTU-088', 15, false, false, 'https://images.unsplash.com/photo-1579952363873-27f3bade9f55?w=800&auto=format&fit=crop&q=80'),
    ('sports-fitness', 'Quick-Dry Microfiber Sports Towel', 'quick-dry-microfiber-sports-towel', 'Quick-Dry Microfiber Sports Towel — available on KTU MARKET from verified campus sellers.', 'Quick-Dry Microfiber Sports Towel. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 32::numeric, 42::numeric, 'KTU-089', 48, false, false, 'https://images.unsplash.com/photo-1518611012118-696072aa579a?w=800&auto=format&fit=crop&q=80'),
    ('sports-fitness', 'Breathable Football Jersey & Shorts Set', 'breathable-football-jersey-shorts-set', 'Breathable Football Jersey & Shorts Set — available on KTU MARKET from verified campus sellers.', 'Breathable Football Jersey & Shorts Set. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 90::numeric, 115::numeric, 'KTU-090', 28, false, false, 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=800&auto=format&fit=crop&q=80'),
    ('gaming-entertainment', 'Wireless Dual-Vibration Gamepad Controller', 'wireless-dual-vibration-gamepad-controller', 'Wireless Dual-Vibration Gamepad Controller — available on KTU MARKET from verified campus sellers.', 'Wireless Dual-Vibration Gamepad Controller. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 185::numeric, 230::numeric, 'KTU-091', 22, true, true, 'https://images.unsplash.com/photo-1612287230202-1ff1d85d1bdf?w=800&auto=format&fit=crop&q=80'),
    ('gaming-entertainment', 'RGB Mechanical Gaming Keyboard (TKL)', 'rgb-mechanical-gaming-keyboard-tkl', 'RGB Mechanical Gaming Keyboard (TKL) — available on KTU MARKET from verified campus sellers.', 'RGB Mechanical Gaming Keyboard (TKL). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 260::numeric, 320::numeric, 'KTU-092', 16, false, false, 'https://images.unsplash.com/photo-1593305841991-05c297ba4575?w=800&auto=format&fit=crop&q=80'),
    ('gaming-entertainment', 'Surround Sound Gaming Headset with Mic', 'surround-sound-gaming-headset-with-mic', 'Surround Sound Gaming Headset with Mic — available on KTU MARKET from verified campus sellers.', 'Surround Sound Gaming Headset with Mic. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 175::numeric, 215::numeric, 'KTU-093', 20, false, false, 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=800&auto=format&fit=crop&q=80'),
    ('gaming-entertainment', 'Extended XXL Desk & Gaming Mousepad', 'extended-xxl-desk-gaming-mousepad', 'Extended XXL Desk & Gaming Mousepad — available on KTU MARKET from verified campus sellers.', 'Extended XXL Desk & Gaming Mousepad. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 55::numeric, 70::numeric, 'KTU-094', 40, false, false, 'https://images.unsplash.com/photo-1511512578047-dfb367046420?w=800&auto=format&fit=crop&q=80'),
    ('gaming-entertainment', 'Classic Ludo, Chess & Draughts 3-in-1 Board', 'classic-ludo-chess-draughts-3-in-1-board', 'Classic Ludo, Chess & Draughts 3-in-1 Board — available on KTU MARKET from verified campus sellers.', 'Classic Ludo, Chess & Draughts 3-in-1 Board. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 65::numeric, 85::numeric, 'KTU-095', 30, false, false, 'https://images.unsplash.com/photo-1606144042614-b2417e99c4e3?w=800&auto=format&fit=crop&q=80'),
    ('gaming-entertainment', 'UNO & Waterproof Playing Cards Combo', 'uno-waterproof-playing-cards-combo', 'UNO & Waterproof Playing Cards Combo — available on KTU MARKET from verified campus sellers.', 'UNO & Waterproof Playing Cards Combo. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 30::numeric, 40::numeric, 'KTU-096', 55, false, false, 'https://images.unsplash.com/photo-1612287230202-1ff1d85d1bdf?w=800&auto=format&fit=crop&q=80'),
    ('gaming-entertainment', 'Smartphone Clip-On Gaming Triggers (Pair)', 'smartphone-clip-on-gaming-triggers-pair', 'Smartphone Clip-On Gaming Triggers (Pair) — available on KTU MARKET from verified campus sellers.', 'Smartphone Clip-On Gaming Triggers (Pair). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 35::numeric, 45::numeric, 'KTU-097', 45, false, false, 'https://images.unsplash.com/photo-1593305841991-05c297ba4575?w=800&auto=format&fit=crop&q=80'),
    ('gaming-entertainment', 'USB-Powered RGB Monitor Light Bar', 'usb-powered-rgb-monitor-light-bar', 'USB-Powered RGB Monitor Light Bar — available on KTU MARKET from verified campus sellers.', 'USB-Powered RGB Monitor Light Bar. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 110::numeric, 135::numeric, 'KTU-098', 18, false, false, 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=800&auto=format&fit=crop&q=80'),
    ('gaming-entertainment', 'Acoustic Guitar Capo & Picks Starter Kit', 'acoustic-guitar-capo-picks-starter-kit', 'Acoustic Guitar Capo & Picks Starter Kit — available on KTU MARKET from verified campus sellers.', 'Acoustic Guitar Capo & Picks Starter Kit. Reliable quality for KTU students with fast campus pickup or hostel delivery.', 42::numeric, 55::numeric, 'KTU-099', 35, false, false, 'https://images.unsplash.com/photo-1511512578047-dfb367046420?w=800&auto=format&fit=crop&q=80'),
    ('gaming-entertainment', 'Compact Portable Mini Projector (1080p)', 'compact-portable-mini-projector-1080p', 'Compact Portable Mini Projector (1080p) — available on KTU MARKET from verified campus sellers.', 'Compact Portable Mini Projector (1080p). Reliable quality for KTU students with fast campus pickup or hostel delivery.', 420::numeric, 520::numeric, 'KTU-100', 10, false, false, 'https://images.unsplash.com/photo-1606144042614-b2417e99c4e3?w=800&auto=format&fit=crop&q=80')
),
upserted_products AS (
  INSERT INTO public.products (
    category_id, vendor_id, vendor, name, slug, short_description, description,
    price, compare_at_price, sku, quantity, track_quantity,
    status, featured, deal_of_day, moq, rating_avg, review_count
  )
  SELECT
    c.id,
    v.id,
    v.shop_name,
    sp.name, sp.slug, sp.short_desc, sp.description,
    sp.price, sp.compare_at_price, sp.sku, sp.quantity, true,
    'active'::product_status, sp.featured, sp.deal_of_day, 1, 4.8, 12
  FROM seed_products sp
  JOIN public.categories c ON c.slug = sp.cat_slug
  JOIN public.vendors v ON v.slug = CASE
    WHEN sp.cat_slug IN ('textbooks-notes', 'stationery') THEN 'campus-bookshop-print'
    WHEN sp.cat_slug IN ('electronics', 'gaming-entertainment') THEN 'ktu-tech-hub'
    WHEN sp.cat_slug IN ('hostel-room', 'sports-fitness') THEN 'hostel-living-co'
    WHEN sp.cat_slug IN ('fashion', 'beauty-personal-care') THEN 'ktu-style-glow'
    ELSE 'campus-bites-services'
  END
  ON CONFLICT (slug) DO UPDATE SET
    category_id       = EXCLUDED.category_id,
    vendor_id         = EXCLUDED.vendor_id,
    vendor            = EXCLUDED.vendor,
    name              = EXCLUDED.name,
    short_description = EXCLUDED.short_description,
    description       = EXCLUDED.description,
    price             = EXCLUDED.price,
    compare_at_price  = EXCLUDED.compare_at_price,
    quantity          = EXCLUDED.quantity,
    status            = 'active'::product_status,
    featured          = EXCLUDED.featured,
    deal_of_day       = EXCLUDED.deal_of_day,
    updated_at        = now()
  RETURNING id, slug, name
)
INSERT INTO public.product_images (product_id, url, alt_text, position)
SELECT up.id, sp.img_url, up.name, 0
FROM upserted_products up
JOIN seed_products sp ON sp.slug = up.slug
WHERE NOT EXISTS (
  SELECT 1 FROM public.product_images pi WHERE pi.product_id = up.id AND pi.position = 0
);

-- Ensure any other existing active products are also divided equally across the 5 stores
WITH ranked_stores AS (
  SELECT id, shop_name, row_number() OVER (ORDER BY slug) - 1 AS store_idx
  FROM public.vendors
  WHERE slug IN (
    'campus-bookshop-print',
    'ktu-tech-hub',
    'hostel-living-co',
    'ktu-style-glow',
    'campus-bites-services'
  )
),
ranked_products AS (
  SELECT id, (row_number() OVER (ORDER BY created_at, id) - 1) % 5 AS store_idx
  FROM public.products
  WHERE status <> 'archived'::product_status
    AND vendor_id IS NULL
)
UPDATE public.products p
SET vendor_id  = rs.id,
    vendor     = rs.shop_name,
    updated_at = now()
FROM ranked_products rp
JOIN ranked_stores rs ON rs.store_idx = rp.store_idx
WHERE p.id = rp.id;

-- ============================================================================
-- DONE. The database is ready for the KTU MARKET app.
-- ============================================================================
