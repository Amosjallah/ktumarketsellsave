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
