import { supabaseAdmin } from '@/lib/supabase-admin';
import { BRAND } from '@/lib/brand';
import { SITE, plainText } from '@/lib/seo';
import { FAQS } from '@/lib/faqs';

// A plain-text summary of the shop for AI assistants (see llmstxt.org).
// Built on request, not at build time: the build has no database, so a
// prerendered copy would list no products or categories until it expired.
export const dynamic = 'force-dynamic';

const link = (path: string) => `${SITE.url}${path}`;

export async function GET() {
  let categories: Array<{ name: string; slug: string; description: string | null }> = [];
  let products: Array<{ name: string; slug: string; price: number | string }> = [];

  try {
    const [cats, prods] = await Promise.all([
      supabaseAdmin
        .from('categories')
        .select('name, slug, description, position')
        .eq('status', 'active')
        .order('position', { ascending: true }),
      supabaseAdmin
        .from('products')
        .select('name, slug, price, featured, created_at')
        .eq('status', 'active')
        .order('featured', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(150),
    ]);
    categories = (cats.data || []) as typeof categories;
    products = (prods.data || []) as typeof products;
  } catch (err) {
    console.error('[llms.txt] catalogue lookup failed', err);
  }

  const lines: string[] = [
    `# ${BRAND.name}`,
    '',
    `> ${BRAND.name} (${BRAND.legalName}, also known as ${BRAND.shortName}) is a university campus marketplace in Ghana, open since ${BRAND.foundedYear}. Students and staff buy and sell textbooks, electronics, hostel essentials, fashion and everyday campus needs, on campus and online at ${SITE.url}.`,
    '',
    '## Shop facts',
    '',
    `- Address: ${BRAND.contact.store}`,
    `- Phone: ${BRAND.contact.phoneDisplay} (${BRAND.contact.phoneTel})`,
    `- WhatsApp: ${BRAND.contact.whatsappDisplay} (${BRAND.contact.whatsappUrl})`,
    `- Email: ${BRAND.contact.email}`,
    `- Prices are in Ghana cedis (${BRAND.currencySymbol}).`,
    '- Ways to get an order: free pickup on campus, doorstep delivery in Accra, delivery to a bus station outside Accra, and delivery to other countries. Delivery cost is confirmed with the customer after the order is placed.',
    '- Payment: Mobile Money (MTN, Telecel, AirtelTigo) or bank card. Customers pay in full at checkout. At times the shop also offers paying half now and the balance later; checkout shows the choice when it is on.',
    `- Returns: ${BRAND.policies.returns}`,
    '',
    '## Social accounts',
    '',
    `- Instagram: ${BRAND.social.instagram} (${BRAND.social.instagramHandle})`,
    `- TikTok: ${BRAND.social.tiktok} (${BRAND.social.tiktokHandle})`,
    `- Snapchat: ${BRAND.social.snapchat} (${BRAND.social.snapchatHandle})`,
    '',
    '## Main pages',
    '',
    `- [Shop all products](${link('/shop')})`,
    `- [Categories](${link('/categories')})`,
    `- [About ${BRAND.name}](${link('/about')})`,
    `- [Contact and location](${link('/contact')})`,
    `- [Delivery](${link('/shipping')})`,
    `- [Exchanges and returns](${link('/returns')})`,
    `- [Questions and answers](${link('/faqs')})`,
  ];

  if (categories.length) {
    lines.push('', '## Categories', '');
    for (const c of categories) {
      const about = plainText(c.description || '');
      lines.push(`- [${c.name}](${link(`/category/${c.slug}`)})${about ? `: ${about}` : ''}`);
    }
  }

  if (products.length) {
    lines.push('', '## Products', '');
    for (const p of products) {
      const price = Number(p.price);
      lines.push(
        `- [${p.name}](${link(`/product/${p.slug}`)})${price > 0 ? `: from ${BRAND.currencySymbol} ${price.toFixed(2)}` : ''}`
      );
    }
  }

  lines.push('', '## Common questions', '');
  for (const f of FAQS) {
    lines.push(`### ${f.question}`, '', f.answer, '');
  }

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
