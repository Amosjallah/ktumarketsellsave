import type { MetadataRoute } from 'next';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { SITE } from '@/lib/seo';
import { sortStorefrontMedia, resolveProductImageUrl } from '@/lib/product-image';

// Built on request, not at build time: the build has no database, so a
// prerendered copy would list no products or categories until it expired.
export const dynamic = 'force-dynamic';

type Entry = MetadataRoute.Sitemap[number];

const url = (path: string) => `${SITE.url}${path.startsWith('/') ? path : `/${path}`}`;

/** Absolute photo URLs for a product, skipping videos. Google reads up to a few per page. */
function productPhotos(images: any[] | null | undefined): string[] {
  return sortStorefrontMedia(images || [])
    .map((img: any) => resolveProductImageUrl(img.url))
    .filter((src: string) => src && !/\.(mp4|webm|mov)(\?|$)/i.test(src))
    .slice(0, 5)
    .map((src: string) => (src.startsWith('http') ? src : url(src)));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const staticPages: Entry[] = [
    { url: url('/'),          lastModified: now, changeFrequency: 'daily',   priority: 1.0 },
    { url: url('/shop'),      lastModified: now, changeFrequency: 'daily',   priority: 0.9 },
    { url: url('/categories'),lastModified: now, changeFrequency: 'weekly',  priority: 0.8 },
    { url: url('/about'),     lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
    { url: url('/contact'),   lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
    { url: url('/faqs'),      lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: url('/shipping'),  lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: url('/returns'),   lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: url('/terms'),     lastModified: now, changeFrequency: 'yearly',  priority: 0.3 },
    { url: url('/privacy'),   lastModified: now, changeFrequency: 'yearly',  priority: 0.3 },
  ];

  let productPages: Entry[] = [];
  let categoryPages: Entry[] = [];
  let blogPages: Entry[] = [];

  try {
    const supabase = supabaseAdmin;

    const [{ data: products }, { data: categories }, { data: posts }] = await Promise.all([
      supabase.from('products').select('slug, updated_at, product_images(url, position)').eq('status', 'active'),
      supabase.from('categories').select('slug, updated_at').eq('status', 'active'),
      supabase.from('blog_posts').select('slug, updated_at, published_at').eq('status', 'published'),
    ]);

    if (products?.length) {
      productPages = products.map((p: any) => {
        const images = productPhotos(p.product_images);
        return {
          url: url(`/product/${p.slug}`),
          lastModified: p.updated_at ? new Date(p.updated_at) : now,
          changeFrequency: 'weekly',
          priority: 0.7,
          ...(images.length ? { images } : {}),
        };
      });
    }

    if (categories?.length) {
      categoryPages = categories.map((c) => ({
        url: url(`/category/${c.slug}`),
        lastModified: c.updated_at ? new Date(c.updated_at) : now,
        changeFrequency: 'weekly',
        priority: 0.8,
      }));
    }

    // The journal only goes in once there is something published to read.
    if (posts?.length) {
      blogPages = [
        { url: url('/blog'), lastModified: now, changeFrequency: 'weekly', priority: 0.6 },
        ...posts.map((post: any): Entry => ({
          url: url(`/blog/${post.slug}`),
          lastModified: new Date(post.updated_at || post.published_at || now),
          changeFrequency: 'monthly',
          priority: 0.5,
        })),
      ];
    }
  } catch (err) {
    console.error('[sitemap] dynamic entries failed:', err);
  }

  return [...staticPages, ...categoryPages, ...productPages, ...blogPages];
}
