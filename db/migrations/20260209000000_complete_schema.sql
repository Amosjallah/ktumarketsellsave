-- ============================================================================
-- KTU MARKET — COMBINED POSTGRESQL MIGRATION
-- Consolidated from all 19 migration files in db/migrations/
-- ============================================================================

-- >>> BEGIN: 20260209000000_complete_schema.sql
-- ============================================================================
-- COMPLETE DATABASE SCHEMA MIGRATION (plain PostgreSQL)
--
-- This single migration creates the entire database from scratch.
-- Run this on a fresh PostgreSQL 14+ database to get the full schema.
-- ============================================================================

-- ============================================================================
-- 1. EXTENSIONS
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 2. CUSTOM ENUM TYPES
-- ============================================================================
CREATE TYPE user_role AS ENUM ('admin', 'staff', 'customer');
CREATE TYPE gender_type AS ENUM ('male', 'female', 'other', 'prefer_not_to_say');
CREATE TYPE address_type AS ENUM ('shipping', 'billing', 'both');
CREATE TYPE product_status AS ENUM ('active', 'draft', 'archived');
CREATE TYPE category_status AS ENUM ('active', 'inactive');
CREATE TYPE order_status AS ENUM ('pending', 'awaiting_payment', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded');
CREATE TYPE payment_status AS ENUM ('pending', 'paid', 'failed', 'refunded', 'partially_refunded');
CREATE TYPE discount_type AS ENUM ('percentage', 'fixed_amount', 'free_shipping');
CREATE TYPE review_status AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE blog_status AS ENUM ('draft', 'published', 'archived');
CREATE TYPE ticket_status AS ENUM ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed');
CREATE TYPE ticket_priority AS ENUM ('low', 'medium', 'high', 'urgent');
CREATE TYPE return_status AS ENUM ('pending', 'approved', 'rejected', 'processing', 'completed');

-- ============================================================================
-- 3. HELPER FUNCTIONS
-- ============================================================================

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

-- Handle new auth user -> create profile
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, role)
  VALUES (NEW.id, NEW.email, 'customer')
  ON CONFLICT (id) DO NOTHING;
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

-- Users (application-managed authentication accounts)
CREATE TABLE public.users (
  id uuid NOT NULL PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  phone text,
  encrypted_password text NOT NULL,
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
  email_confirmed_at timestamptz DEFAULT now(),
  last_sign_in_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX idx_users_email_lower ON public.users (lower(email));

-- Profiles (extends public.users)
CREATE TABLE public.profiles (
  id uuid NOT NULL PRIMARY KEY REFERENCES public.users(id),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id),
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
  updated_by uuid REFERENCES public.users(id)
);

-- Audit Logs
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  details jsonb,
  ip_address text,
  created_at timestamptz DEFAULT now()
);

-- Categories
CREATE TABLE public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  user_id uuid REFERENCES public.users(id),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.orders(id),
  status order_status NOT NULL,
  notes text,
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz DEFAULT now()
);

-- Cart Items
CREATE TABLE public.cart_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id),
  product_id uuid REFERENCES public.products(id),
  variant_id uuid REFERENCES public.product_variants(id),
  quantity integer NOT NULL DEFAULT 1,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(user_id, product_id, variant_id)
);

-- Wishlist Items
CREATE TABLE public.wishlist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id),
  product_id uuid REFERENCES public.products(id),
  created_at timestamptz DEFAULT now(),
  UNIQUE(user_id, product_id)
);

-- Reviews
CREATE TABLE public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid REFERENCES public.products(id),
  user_id uuid REFERENCES public.users(id),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id uuid REFERENCES public.reviews(id),
  url text NOT NULL,
  created_at timestamptz DEFAULT now()
);

-- Blog Posts
CREATE TABLE public.blog_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  excerpt text,
  content text NOT NULL,
  featured_image text,
  author_id uuid REFERENCES public.users(id),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number integer NOT NULL DEFAULT nextval('support_tickets_ticket_number_seq'),
  user_id uuid REFERENCES public.users(id),
  email text NOT NULL,
  subject text NOT NULL,
  description text,
  category text,
  status ticket_status DEFAULT 'open'::ticket_status,
  priority ticket_priority DEFAULT 'medium'::ticket_priority,
  assigned_to uuid REFERENCES public.users(id),
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Support Messages
CREATE TABLE public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid REFERENCES public.support_tickets(id),
  user_id uuid REFERENCES public.users(id),
  message text NOT NULL,
  attachments jsonb DEFAULT '[]'::jsonb,
  is_internal boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);

-- Return Requests
CREATE TABLE public.return_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.orders(id),
  user_id uuid REFERENCES public.users(id),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_request_id uuid REFERENCES public.return_requests(id),
  order_item_id uuid REFERENCES public.order_items(id),
  quantity integer NOT NULL,
  reason text,
  condition text,
  created_at timestamptz DEFAULT now()
);

-- Notifications
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id),
  type text NOT NULL,
  title text NOT NULL,
  message text,
  data jsonb,
  read_at timestamptz,
  created_at timestamptz DEFAULT now()
);

-- Pages (CMS)
CREATE TABLE public.pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  category text NOT NULL DEFAULT 'general'::text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- CMS Content blocks
CREATE TABLE public.cms_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Navigation Items
CREATE TABLE public.navigation_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  phone text,
  full_name text,
  first_name text,
  last_name text,
  user_id uuid REFERENCES public.users(id),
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

-- Mark order as paid + reduce stock (must be after orders/order_items/products/product_variants exist)
CREATE OR REPLACE FUNCTION public.mark_order_paid(order_ref text, moolre_ref text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  updated_order orders;
BEGIN
  -- 1. Update the order to paid
  UPDATE orders
  SET 
    payment_status = 'paid',
    status = CASE 
        WHEN status = 'pending' THEN 'processing'::order_status
        WHEN status = 'awaiting_payment' THEN 'processing'::order_status
        ELSE status
    END,
    metadata = COALESCE(metadata, '{}'::jsonb) || 
               jsonb_build_object(
                   'moolre_reference', moolre_ref,
                   'payment_verified_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
               )
  WHERE order_number = order_ref
  RETURNING * INTO updated_order;

  -- 2. Reduce stock (only if we found the order and haven't reduced yet)
  IF updated_order.id IS NOT NULL THEN
      IF (updated_order.metadata->>'stock_reduced') IS NULL THEN
          
          -- Reduce main product stock
          UPDATE products p
          SET quantity = GREATEST(0, p.quantity - oi.quantity)
          FROM order_items oi
          WHERE oi.order_id = updated_order.id
            AND oi.product_id = p.id;

          -- Reduce variant stock (match by product_id + variant_name)
          UPDATE product_variants pv
          SET quantity = GREATEST(0, pv.quantity - oi.quantity)
          FROM order_items oi
          WHERE oi.order_id = updated_order.id
            AND oi.product_id = pv.product_id
            AND oi.variant_name IS NOT NULL
            AND oi.variant_name = pv.name;
            
          -- Flag as reduced
          UPDATE orders 
          SET metadata = metadata || '{"stock_reduced": true}'::jsonb
          WHERE id = updated_order.id;
          
      END IF;
  ELSE
      -- Fallback search
      SELECT * INTO updated_order FROM orders WHERE order_number = order_ref;
  END IF;

  RETURN to_jsonb(updated_order);
END;
$$;

-- ============================================================================
-- 5. INDEXES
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

-- Order Items
CREATE INDEX idx_order_items_order ON public.order_items USING btree (order_id);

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

-- ============================================================================
-- 6. TRIGGERS
-- ============================================================================

-- updated_at triggers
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
CREATE TRIGGER on_auth_user_created AFTER INSERT ON public.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================================
-- 7. FILE STORAGE (database-backed object store)
-- ============================================================================
CREATE TABLE public.storage_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket text NOT NULL,
  path text NOT NULL,
  content_type text,
  size integer NOT NULL DEFAULT 0,
  data bytea NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE (bucket, path)
);
CREATE INDEX idx_storage_objects_bucket_path ON public.storage_objects (bucket, path);
-- <<< END: 20260209000000_complete_schema.sql

-- >>> BEGIN: 20260218000000_allow_null_order_items_product_fks.sql
-- Allow null product_id and variant_id on order_items so products can be deleted.
-- Order rows keep product_name, sku, quantity, unit_price, etc. for history.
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
-- <<< END: 20260218000000_allow_null_order_items_product_fks.sql

-- >>> BEGIN: 20260331000000_sale_pricing.sql
-- Optional sale price (used when store_pricing.sales_active is true)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS sale_price numeric;

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS sale_price numeric;

COMMENT ON COLUMN public.products.sale_price IS 'Discounted price when site-wide sale mode is ON; NULL or 0 means use regular price';
COMMENT ON COLUMN public.product_variants.sale_price IS 'Variant sale price; falls back to product.sale_price then variant/product price';

INSERT INTO public.site_settings (key, value, category)
VALUES ('store_pricing', '{"sales_active": false}'::jsonb, 'pricing')
ON CONFLICT (key) DO NOTHING;
-- <<< END: 20260331000000_sale_pricing.sql

-- >>> BEGIN: 20260425000000_contact_submissions.sql
-- Contact form submissions (used by /contact page)
CREATE TABLE IF NOT EXISTS public.contact_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  subject text,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'new',
  handled_by uuid REFERENCES public.users(id),
  handled_at timestamptz,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contact_submissions_status ON public.contact_submissions USING btree (status);
CREATE INDEX IF NOT EXISTS idx_contact_submissions_created ON public.contact_submissions USING btree (created_at DESC);

-- Access control: anyone may insert; only staff may read/manage.
-- Enforced by the application's data-access layer (lib/db/rules.ts).
-- <<< END: 20260425000000_contact_submissions.sql

-- >>> BEGIN: 20260425000100_seed_defaults.sql
-- Seed baseline rows used by the app (HairBudget).
-- Safe to re-run: uses ON CONFLICT DO NOTHING.

INSERT INTO public.site_settings (key, value, category) VALUES
  ('store_pricing', '{"sales_active": false}'::jsonb, 'pricing'),
  ('site_identity', '{"site_name":"HairBudget","site_tagline":"Confidence in every strand","site_logo":"/logo.png"}'::jsonb, 'general'),
  ('contact_info', '{"email":"info@hairbudgetgh.com","phone":"059 892 8819","address":"1 Kwei-Fio St, Adenta Municipality, Ghana"}'::jsonb, 'contact'),
  ('social_links', '{"facebook":"","instagram":"https://www.instagram.com/hairbudget_yassi/","twitter":"","tiktok":"https://www.tiktok.com/@hairbudget22","snapchat":"https://www.snapchat.com/add/hairbudget","youtube":""}'::jsonb, 'social'),
  ('branding_colors', '{"primary_color":"#0C4534","secondary_color":"#FFF2CB"}'::jsonb, 'branding')
ON CONFLICT (key) DO NOTHING;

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

INSERT INTO public.cms_content (section, block_key, title, subtitle, content, is_active) VALUES
  ('contact','main','Contact HairBudget','We''re here to help','Have a question about our wigs, bundles, braiding hair or wholesale? Send us a message and we will get back to you as soon as possible.', true),
  ('home','hero','Confidence in every strand','Wigs, bundles and braiding hair','Stylish, quality hair at budget-friendly prices — retail and wholesale from Adenta.', true),
  ('about','mission','Our Mission','Help women look and feel their best','HairBudget is committed to making high-quality women''s hair accessible and affordable for every woman.', true)
ON CONFLICT (section, block_key) DO NOTHING;

INSERT INTO public.pages (title, slug, content, status, seo_title, seo_description) VALUES
  ('Terms of Service','terms','<h1>Terms of Service</h1><p>Welcome to HairBudget.</p>','published','Terms of Service | HairBudget','Terms and conditions for using HairBudget.'),
  ('Privacy Policy','privacy','<h1>Privacy Policy</h1><p>Your privacy matters at HairBudget.</p>','published','Privacy Policy | HairBudget','How HairBudget handles your information.'),
  ('Shipping & Returns','shipping-returns','<h1>Shipping &amp; Returns</h1><p>Pickup and delivery available. No refunds. Exchanges within 24 hours unused and in original condition.</p>','published','Shipping & Returns | HairBudget','Shipping and return policies for HairBudget.')
ON CONFLICT (slug) DO NOTHING;
-- <<< END: 20260425000100_seed_defaults.sql

-- >>> BEGIN: 20260427000000_handle_new_user_metadata.sql
-- Update handle_new_user so it captures the metadata sent from the
-- signup form (first_name, last_name, phone, newsletter) and stores
-- the relevant fields on the profiles row.
--
-- Existing trigger only inserted (id, email, 'customer') and discarded
-- everything else, so signed-up users had blank full_name/phone in
-- their profile and the welcome flow had no greeting name to use.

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

-- The trigger itself is unchanged; recreating it is harmless and
-- keeps this migration idempotent if it runs against a DB where the
-- trigger was dropped manually.
DROP TRIGGER IF EXISTS on_auth_user_created ON public.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
-- <<< END: 20260427000000_handle_new_user_metadata.sql

-- >>> BEGIN: 20260716000000_deal_of_day.sql
-- "Deals of the Day" flag: products marked here surface in the homepage
-- Deals of the Day section (independent of the general `featured` flag).
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS deal_of_day boolean DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_products_deal_of_day
  ON public.products USING btree (deal_of_day);

COMMENT ON COLUMN public.products.deal_of_day IS
  'When true, the product appears in the "Deals of the Day" section on the homepage';
-- <<< END: 20260716000000_deal_of_day.sql

-- >>> BEGIN: 20260716001000_newsletter_subscribers.sql
-- Newsletter subscribers captured from the storefront signup forms.
CREATE TABLE IF NOT EXISTS public.newsletter_subscribers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  source text,                -- which form captured the signup (homepage, blog, footer…)
  is_active boolean DEFAULT true,
  subscribed_at timestamp with time zone DEFAULT now(),
  unsubscribed_at timestamp with time zone,
  metadata jsonb DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_newsletter_subscribers_active
  ON public.newsletter_subscribers USING btree (is_active);
-- <<< END: 20260716001000_newsletter_subscribers.sql

-- >>> BEGIN: 20260716002000_blog_author_category.sql
-- Blog posts: display author name + category label for the storefront
-- (author_id references auth users, but posts are often bylined editorially).
ALTER TABLE public.blog_posts
  ADD COLUMN IF NOT EXISTS author_name text,
  ADD COLUMN IF NOT EXISTS category text;
-- <<< END: 20260716002000_blog_author_category.sql

-- >>> BEGIN: 20260716003000_verification_codes.sql
-- One-time codes for verifying email addresses and phone numbers.
CREATE TABLE IF NOT EXISTS public.verification_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('email', 'phone')),
  code_hash text NOT NULL,          -- sha256 of the 6-digit code
  target text NOT NULL,             -- the email / phone being verified
  expires_at timestamp with time zone NOT NULL,
  used_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_verification_codes_user
  ON public.verification_codes USING btree (user_id, channel);

-- Track phone verification on the auth user (email_confirmed_at already exists)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS phone_confirmed_at timestamp with time zone;
-- <<< END: 20260716003000_verification_codes.sql

-- >>> BEGIN: 20260803000000_maintenance_mode.sql
-- Maintenance mode settings (storefront gate + countdown page)
INSERT INTO public.store_settings (key, value, description) VALUES
  ('maintenance_mode', 'false'::jsonb, 'When true, storefront redirects to /maintenance'),
  ('maintenance_countdown_minutes', '30'::jsonb, 'Countdown shown on the maintenance page')
ON CONFLICT (key) DO NOTHING;
-- <<< END: 20260803000000_maintenance_mode.sql

-- >>> BEGIN: 20260807000000_page_views.sql
-- First-party visitor analytics (page views + sessions)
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

CREATE INDEX IF NOT EXISTS idx_page_views_created_at ON public.page_views (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_views_visitor_created ON public.page_views (visitor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_views_session_created ON public.page_views (session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_views_path_created ON public.page_views (path, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_views_referrer_host ON public.page_views (referrer_host, created_at DESC)
  WHERE referrer_host IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_page_views_device ON public.page_views (device_type, created_at DESC);

COMMENT ON TABLE public.page_views IS 'Anonymous first-party page views for admin Visitors analytics';
-- <<< END: 20260807000000_page_views.sql

-- >>> BEGIN: 20260918000000_half_payment.sql
-- Half payment (deposit) support.
--
-- Customers may pay 50% at checkout and settle the balance later. The amount
-- charged for any single attempt is always metadata.payable_now, which every
-- payment route already verifies against, so the gateway plumbing is unchanged.
-- What this migration adds is the ledger: how much has been received, how much
-- is still owed, and a payment_status that can express "partially paid".

-- 1. New payment_status value ------------------------------------------------
-- ALTER TYPE ... ADD VALUE cannot run inside a transaction block in older
-- servers, and IF NOT EXISTS keeps the migration re-runnable.
ALTER TYPE payment_status ADD VALUE IF NOT EXISTS 'partially_paid';

-- 2. Ledger columns ----------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS amount_paid numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_plan text NOT NULL DEFAULT 'full';

COMMENT ON COLUMN public.orders.amount_paid IS
  'Total confirmed payments received for this order, across deposit and balance.';
COMMENT ON COLUMN public.orders.payment_plan IS
  'full = paid in one go; half = 50% deposit with the balance collected later.';

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_payment_plan_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_plan_check CHECK (payment_plan IN ('full', 'half'));

-- balance_due is derived, so it can never drift from the ledger.
ALTER TABLE public.orders DROP COLUMN IF EXISTS balance_due;
ALTER TABLE public.orders
  ADD COLUMN balance_due numeric
  GENERATED ALWAYS AS (GREATEST(total - amount_paid, 0)) STORED;

CREATE INDEX IF NOT EXISTS idx_orders_outstanding_balance
  ON public.orders (payment_status)
  WHERE balance_due > 0;

-- Orders already settled before this migration are fully paid by definition.
UPDATE public.orders
SET amount_paid = total
WHERE payment_status = 'paid' AND amount_paid = 0;

-- 3. Partial-payment aware mark_order_paid -----------------------------------
-- Credits a single confirmed payment. Idempotent per transaction reference so
-- gateway retries and the callback/webhook/verify paths racing each other
-- cannot credit the same money twice.
--
-- The old two-argument signature must go: adding a third defaulted parameter
-- creates an overload rather than replacing it, which would leave the existing
-- two-argument calls in the payment routes ambiguous and failing.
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

  -- Amount for this attempt: explicit argument wins, else the amount the
  -- checkout/balance flow asked the gateway for, else the whole total.
  credit := COALESCE(
    paid_amount,
    NULLIF((target_order.metadata->>'payable_now')::numeric, 0),
    target_order.total
  );
  IF credit IS NULL OR credit <= 0 THEN
    credit := target_order.total;
  END IF;

  -- Idempotency: a reference is only ever credited once.
  payment_key := COALESCE(moolre_ref, 'no-ref');
  already_applied := EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(target_order.metadata->'payments', '[]'::jsonb)) AS p
    WHERE p->>'reference' = payment_key AND payment_key <> 'no-ref'
  );

  IF already_applied THEN
    RETURN to_jsonb(target_order);
  END IF;

  -- A reference-less call on an already settled order is a duplicate callback.
  IF payment_key = 'no-ref' AND target_order.payment_status = 'paid' THEN
    RETURN to_jsonb(target_order);
  END IF;

  new_paid := COALESCE(target_order.amount_paid, 0) + credit;

  UPDATE orders
  SET
    amount_paid = new_paid,
    -- Half a cent of tolerance keeps rounding at the gateway from leaving an
    -- order permanently one pesewa short of settled.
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

  -- Stock is reserved by the deposit, so this runs on the first confirmed
  -- payment rather than waiting for the balance.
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

-- 4. Record a balance payment taken off-platform (cash on delivery, POS) -----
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
-- <<< END: 20260918000000_half_payment.sql

-- >>> BEGIN: 20260919000000_sales_eod.sql
-- Sales hub: persist coupon codes on orders and keep a closeable end-of-day report.

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS coupon_code text;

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

CREATE INDEX IF NOT EXISTS idx_eod_reports_date ON public.end_of_day_reports (report_date DESC);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders (created_at);
CREATE INDEX IF NOT EXISTS idx_orders_coupon_code ON public.orders (coupon_code);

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

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'store_hairbudget') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.end_of_day_reports TO store_hairbudget;
    GRANT EXECUTE ON FUNCTION public.redeem_coupon(text) TO store_hairbudget;
  END IF;
END $$;
-- <<< END: 20260919000000_sales_eod.sql

-- >>> BEGIN: 20261019000000_admin_features.sql
-- Live shoppers, supplier costs, and staff expense notes for the admin tools.

CREATE TABLE IF NOT EXISTS public.product_costs (
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  supplier_name text,
  cost_price numeric NOT NULL,
  notes text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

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

CREATE INDEX IF NOT EXISTS site_visits_day_idx ON public.site_visits (visited_at, visitor_id);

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
-- <<< END: 20261019000000_admin_features.sql

-- >>> BEGIN: 20261019120000_sms_resend_and_affiliates.sql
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
-- <<< END: 20261019120000_sms_resend_and_affiliates.sql

-- >>> BEGIN: 20261215000000_push_subscriptions.sql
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
-- <<< END: 20261215000000_push_subscriptions.sql

-- >>> BEGIN: 20261216000000_multi_vendor.sql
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
-- <<< END: 20261216000000_multi_vendor.sql

-- >>> BEGIN: 20261216000100_school_catalogue.sql
-- ============================================================================
-- CAMPUS CATALOGUE — KTU MARKET
-- ============================================================================
-- The store is no longer a hair shop. This retires the old hair catalogue and
-- replaces the category tree with campus categories.
--
-- Products are archived rather than deleted so past order history (order_items)
-- stays intact; vendors build the new catalogue from their dashboards.
-- ============================================================================

-- 1. Retire the hair catalogue ----------------------------------------------
UPDATE public.products
SET status = 'archived'::product_status,
    category_id = NULL,
    featured = false,
    updated_at = now()
WHERE status <> 'archived'::product_status;

-- 2. Replace the category tree ----------------------------------------------
-- Self-referencing FK is satisfied because every row goes in one statement.
DELETE FROM public.categories;

INSERT INTO public.categories (name, slug, description, image_url, position, status, metadata)
VALUES
  ('Textbooks & Notes',
   'textbooks-notes',
   'Course textbooks, past questions, lecture notes and study guides for every programme.',
   '/no-image.png', 1, 'active', '{"featured": true}'::jsonb),

  ('Electronics & Gadgets',
   'electronics',
   'Laptops, phones, chargers, calculators, USB drives and other study essentials.',
   '/no-image.png', 2, 'active', '{"featured": true}'::jsonb),

  ('Stationery',
   'stationery',
   'Notebooks, pens, printing, project materials and everything for the lecture hall.',
   '/no-image.png', 3, 'active', '{"featured": true}'::jsonb),

  ('Fashion & Apparel',
   'fashion',
   'Campus-ready clothing, footwear, bags and accessories from student vendors.',
   '/no-image.png', 4, 'active', '{"featured": true}'::jsonb),

  ('Hostel & Room',
   'hostel-room',
   'Mattresses, fans, buckets, bedding and everything you need for your room.',
   '/no-image.png', 5, 'active', '{"featured": false}'::jsonb),

  ('Food & Snacks',
   'food-snacks',
   'Provisions, drinks and ready-to-eat meals delivered around campus.',
   '/no-image.png', 6, 'active', '{"featured": false}'::jsonb),

  ('Beauty & Personal Care',
   'beauty-personal-care',
   'Skincare, haircare and grooming products from student sellers.',
   '/no-image.png', 7, 'active', '{"featured": false}'::jsonb),

  ('Services',
   'services',
   'Printing, laundry, tutoring, design and other student services.',
   '/no-image.png', 8, 'active', '{"featured": false}'::jsonb)
ON CONFLICT (slug) DO UPDATE SET
  name        = EXCLUDED.name,
  description = EXCLUDED.description,
  image_url   = EXCLUDED.image_url,
  position    = EXCLUDED.position,
  status      = EXCLUDED.status,
  metadata    = EXCLUDED.metadata,
  updated_at  = now();
-- <<< END: 20261216000100_school_catalogue.sql
