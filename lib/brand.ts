/** KTU MARKET brand — the university campus marketplace. */
export const BRAND_COLORS = {
  forest: '#0B2D71',
  deep: '#071E4D',
  mid: '#143F96',
  cream: '#F4F7FC',
  ivory: '#FFF5F0',
  gold: '#F94E00',
  champagne: '#FF7A3D',
  taupe: '#94A3B8',
  ink: '#0F172A',
  white: '#FCFCFC',
} as const;

export const BRAND = {
  name: 'KTU MARKET',
  legalName: 'KTU Market',
  shortName: 'KTU Market',
  tagline: 'The campus marketplace',
  description:
    'KTU MARKET is the university marketplace where students and staff buy and sell textbooks, electronics, hostel essentials, fashion and everyday campus needs — all in one place.',
  url: (() => {
    const env = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '');
    return env && !env.includes('localhost') ? env : 'https://ktumarket.com';
  })(),
  foundedYear: 2026,
  skuPrefix: 'KTU',
  smsSenderId: 'KTUMarket',
  currency: 'GHS',
  currencySymbol: 'GH₵',
  locale: 'en_GH',
  countryCode: 'GH',
  themeColor: BRAND_COLORS.forest,
  colors: BRAND_COLORS,
  logo: '/logo.png',
  ogImage: '/og-image.png',
  icons: {
    favicon: '/favicon.ico',
    apple: '/apple-touch-icon.png',
    pwa192: '/icon-192.png',
    pwa512: '/icon-512.png',
  },
  contact: {
    phoneDisplay: '055 000 0000',
    phoneTel: '+233550000000',
    whatsappDisplay: '055 000 0000',
    whatsappE164: '233550000000',
    whatsappUrl: 'https://wa.me/233550000000',
    email: 'support@ktumarket.com',
    store: 'KTU Campus, Ghana',
    website: 'https://ktumarket.com',
  },
  social: {
    instagram: 'https://www.instagram.com/ktumarket/',
    instagramHandle: '@ktumarket',
    snapchat: 'https://www.snapchat.com/add/ktumarket',
    snapchatHandle: '@ktumarket',
    tiktok: 'https://www.tiktok.com/@ktumarket',
    tiktokHandle: '@ktumarket',
  },
  policies: {
    delivery: 'Campus pickup and delivery available across the university and beyond.',
    returns: 'No refunds. Exchanges are accepted within 24 hours of purchase, unused and in original condition.',
  },
} as const;

export const WHATSAPP_PREFILL =
  'Hi KTU MARKET! I would like to ask about a product on the marketplace.';

export function whatsappHref(message = WHATSAPP_PREFILL) {
  return `${BRAND.contact.whatsappUrl}?text=${encodeURIComponent(message)}`;
}
