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
