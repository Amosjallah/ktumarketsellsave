import Link from 'next/link';
import type { Metadata } from 'next';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { buildMetadata, plainText } from '@/lib/seo';

// Posts are written in Admin > Blog and show here once published.
export const dynamic = 'force-dynamic';

type Post = {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string | null;
  featured_image: string | null;
  published_at: string | null;
  author_name: string | null;
  category: string | null;
};

async function loadPosts(): Promise<Post[]> {
  try {
    const { data, error } = await supabaseAdmin
      .from('blog_posts')
      .select('id, title, slug, excerpt, content, featured_image, published_at, author_name, category')
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(60);
    if (error) throw error;
    return (data || []) as Post[];
  } catch (err) {
    console.error('[blog] could not load posts', err);
    return [];
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const posts = await loadPosts();
  return buildMetadata({
    title: 'Campus Journal: Student Tips, Buying Guides & New Arrivals',
    description:
      'Campus shopping advice, tips and news from KTU MARKET. Learn how to find, buy and look after textbooks, electronics, hostel essentials and more.',
    path: '/blog',
    keywords: ['campus shopping tips', 'student tips Ghana', 'buying guides', 'campus marketplace tips'],
    // Nothing to read yet, so keep the empty page out of search.
    noindex: posts.length === 0,
  });
}

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

const summary = (post: Post) => {
  const text = plainText(post.excerpt || post.content || '');
  return text.length > 170 ? `${text.slice(0, 169).trimEnd()}…` : text;
};

export default async function BlogPage() {
  const posts = await loadPosts();

  return (
    <div className="min-h-screen bg-white">
      <header className="bg-brand-deep px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-7xl">
          <h1 className="font-serif text-4xl italic text-brand-ivory sm:text-5xl">Campus Journal</h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-brand-cream">
            Campus shopping advice, tips and news from KTU MARKET at KTU Campus, Ghana.
          </p>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        {posts.length === 0 ? (
          <div className="mx-auto max-w-md py-12 text-center">
            <h2 className="font-serif text-3xl italic text-brand-ink">No articles yet</h2>
            <p className="mt-3 text-brand-ink/80">
              We are writing our first campus guides. Until then, have a look at what is new in the shop.
            </p>
            <Link
              href="/shop"
              className="mt-7 inline-flex min-h-[48px] items-center gap-2 rounded-full bg-brand-forest px-7 text-sm font-semibold text-brand-ivory"
            >
              Go to the shop <i className="ri-arrow-right-line" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <ul className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {posts.map((post) => (
              <li key={post.id}>
                <article>
                  <Link href={`/blog/${post.slug}`} className="group block">
                    <div className="aspect-[3/2] overflow-hidden rounded-2xl bg-brand-cream/60">
                      {post.featured_image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={post.featured_image}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                        />
                      ) : null}
                    </div>
                    <p className="mt-4 text-sm text-brand-ink/70">
                      {[post.category, formatDate(post.published_at)].filter(Boolean).join(' · ')}
                    </p>
                    <h2 className="mt-1.5 font-serif text-2xl italic leading-snug text-brand-ink group-hover:text-brand-forest">
                      {post.title}
                    </h2>
                    <p className="mt-2 text-[0.9375rem] leading-relaxed text-brand-ink/80">{summary(post)}</p>
                  </Link>
                </article>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
