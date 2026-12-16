import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { sanitizeHtml, escapeHtml } from '@/lib/sanitize';
import { buildMetadata, breadcrumbJsonLd, jsonLdScript, plainText, SITE } from '@/lib/seo';
import { BRAND } from '@/lib/brand';
import '../journal.css';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Post = {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string;
  featured_image: string | null;
  published_at: string | null;
  updated_at: string | null;
  seo_title: string | null;
  seo_description: string | null;
  tags: string[] | null;
  author_name: string | null;
  category: string | null;
};

/** The route segment is the post's slug; old links that used the id still work. */
async function loadPost(key: string): Promise<Post | null> {
  try {
    let query = supabaseAdmin.from('blog_posts').select('*').eq('status', 'published');
    query = UUID.test(key) ? query.eq('id', key) : query.eq('slug', key);
    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    return (data as Post) || null;
  } catch (err) {
    console.error('[blog post] could not load', err);
    return null;
  }
}

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

/** Admin writes posts in a plain text box: keep HTML if they used it, else make paragraphs. */
function articleHtml(content: string): string {
  if (/<\/?(p|h[1-6]|ul|ol|li|br|strong|em|a|img|blockquote)\b/i.test(content)) {
    return sanitizeHtml(content);
  }
  return content
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br />')}</p>`)
    .join('');
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const post = await loadPost(id);
  if (!post) {
    return buildMetadata({ title: 'Article Not Found', path: `/blog/${id}`, noindex: true });
  }
  const text = plainText(post.excerpt || post.content || '');
  return buildMetadata({
    title: post.seo_title || post.title,
    description: post.seo_description || (text.length > 158 ? `${text.slice(0, 157).trimEnd()}…` : text),
    path: `/blog/${post.slug}`,
    image: post.featured_image || undefined,
    type: 'article',
    keywords: post.tags || [],
  });
}

export default async function BlogPostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const post = await loadPost(id);
  if (!post) notFound();

  const path = `/blog/${post.slug}`;
  const image = post.featured_image
    ? post.featured_image.startsWith('http')
      ? post.featured_image
      : `${SITE.url}${post.featured_image}`
    : undefined;

  const article = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: plainText(post.excerpt || post.content || '').slice(0, 300),
    ...(image ? { image: [image] } : {}),
    ...(post.published_at ? { datePublished: post.published_at } : {}),
    dateModified: post.updated_at || post.published_at || undefined,
    author: post.author_name
      ? { '@type': 'Person', name: post.author_name }
      : { '@id': `${SITE.url}/#organization` },
    publisher: { '@id': `${SITE.url}/#organization` },
    mainEntityOfPage: `${SITE.url}${path}`,
  };

  const breadcrumb = breadcrumbJsonLd([
    { name: 'Home', url: '/' },
    { name: 'Campus Journal', url: '/blog' },
    { name: post.title, url: path },
  ]);

  return (
    <div className="min-h-screen bg-white">
      <script {...jsonLdScript(article)} />
      <script {...jsonLdScript(breadcrumb)} />

      <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:py-16">
        <nav aria-label="Breadcrumb" className="text-sm text-brand-ink/70">
          <Link href="/blog" className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-brand-forest">
            <i className="ri-arrow-left-line" aria-hidden="true" /> Campus Journal
          </Link>
        </nav>

        <header className="mt-4">
          <h1 className="font-serif text-4xl italic leading-tight text-brand-ink sm:text-5xl">{post.title}</h1>
          <p className="mt-4 text-sm text-brand-ink/70">
            {[post.category, post.author_name ? `By ${post.author_name}` : '', formatDate(post.published_at)]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </header>

        {post.featured_image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={post.featured_image}
            alt=""
            className="mt-8 aspect-[3/2] w-full rounded-2xl object-cover"
          />
        ) : null}

        <div
          className="journal-body mt-10"
          dangerouslySetInnerHTML={{ __html: articleHtml(post.content || '') }}
        />

        <footer className="mt-14 rounded-2xl bg-brand-cream/50 p-6 sm:p-8">
          <h2 className="font-serif text-2xl italic text-brand-ink">Shop at {BRAND.name}</h2>
          <p className="mt-2 text-brand-ink/80">
            Textbooks, electronics, hostel essentials and more. Pick up on campus or get delivery across Ghana.
          </p>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/shop"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-brand-forest px-7 text-sm font-semibold text-brand-ivory"
            >
              Go to the shop <i className="ri-arrow-right-line" aria-hidden="true" />
            </Link>
            <a
              href={BRAND.contact.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-brand-forest/40 px-7 text-sm font-semibold text-brand-forest"
            >
              <i className="ri-whatsapp-line" aria-hidden="true" /> Ask on WhatsApp
            </a>
          </div>
        </footer>
      </article>
    </div>
  );
}
