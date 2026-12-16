import { BRAND } from '@/lib/brand';

/**
 * Questions shoppers ask, answered with the shop's real rules. The FAQ page,
 * its search-engine markup and /llms.txt all read this one list, so an answer
 * changed here changes everywhere.
 */
export const FAQ_CATEGORIES = [
  { id: 'all', name: 'All Questions', icon: 'ri-question-line' },
  { id: 'orders', name: 'Orders', icon: 'ri-shopping-bag-line' },
  { id: 'shipping', name: 'Delivery', icon: 'ri-truck-line' },
  { id: 'payment', name: 'Payment', icon: 'ri-bank-card-line' },
  { id: 'returns', name: 'Exchanges', icon: 'ri-arrow-go-back-line' },
  { id: 'shop', name: 'The Shop', icon: 'ri-store-2-line' },
] as const;

export type FaqCategory = (typeof FAQ_CATEGORIES)[number]['id'];

export type Faq = {
  category: Exclude<FaqCategory, 'all'>;
  question: string;
  answer: string;
};

export const FAQS: Faq[] = [
  {
    category: 'orders',
    question: `How do I order from ${BRAND.name}?`,
    answer:
      'Add what you want to your cart and go to checkout. Choose how you want to get your order, enter your name, phone number and email, then pay with Mobile Money or a card. It is all on one page.',
  },
  {
    category: 'orders',
    question: 'Do I need an account to order?',
    answer:
      'No. You can order without an account. An account only helps you see your past orders in one place.',
  },
  {
    category: 'orders',
    question: 'How do I track my order?',
    answer:
      'After you pay, we send your order number by SMS and email. Open the Track Order page, then enter that order number and the email you used when you ordered.',
  },
  {
    category: 'orders',
    question: 'Can I change my order after paying?',
    answer: `Call or WhatsApp ${BRAND.contact.whatsappDisplay} as soon as you can and tell us your order number. If the order has not been packed or sent yet, we can usually change it.`,
  },
  {
    category: 'shipping',
    question: 'How can I get my order?',
    answer: `There are three ways in Ghana: collect it free from our shop at ${BRAND.contact.store}, have it brought to your door in Accra, or have it sent to a bus station near you outside Accra. We also send orders to other countries.`,
  },
  {
    category: 'shipping',
    question: 'How much is delivery?',
    answer:
      'Pickup from the shop is free. For delivery, the cost depends on where you are. You do not pay for delivery at checkout. We call or message you after you order to confirm the delivery cost.',
  },
  {
    category: 'shipping',
    question: 'Do you deliver outside Accra?',
    answer:
      'Yes, we deliver across Ghana. Outside Accra, your order is sent to a bus station near you, such as VIP, OA or STC, and you collect it there.',
  },
  {
    category: 'shipping',
    question: 'Do you deliver outside Ghana?',
    answer:
      'Yes. At checkout, choose "Not in Ghana? Send to another country" and enter your address. We will contact you to confirm the delivery cost before we send it.',
  },
  {
    category: 'payment',
    question: 'How can I pay?',
    answer:
      'You can pay with Mobile Money (MTN, Telecel or AirtelTigo) or with a bank card (Visa or Mastercard). Zoe Pay, our payment partner, adds its own small processing fee on the payment page.',
  },
  {
    category: 'payment',
    question: 'Can I pay half now and the rest later?',
    answer:
      'Sometimes. When we are offering it, checkout shows a "Pay half now" choice. If you paid half, open the Pay Balance page and enter your order number to pay the rest.',
  },
  {
    category: 'payment',
    question: 'Is it safe to pay on the website?',
    answer:
      'Yes. You finish paying on the secure page of our payment partner. KTU MARKET never sees or keeps your card details or your Mobile Money PIN.',
  },
  {
    category: 'payment',
    question: 'Where do I enter a coupon code?',
    answer: 'Enter your coupon in your cart before you go to checkout. The discount then shows in your total.',
  },
  {
    category: 'returns',
    question: 'Can I return or exchange an item?',
    answer: BRAND.policies.returns,
  },
  {
    category: 'returns',
    question: 'What if I get the wrong item?',
    answer: `Tell us within 24 hours. Call or WhatsApp ${BRAND.contact.whatsappDisplay} with your order number and a photo of what you received, and keep the item unused in its pack.`,
  },
  {
    category: 'shop',
    question: `Where is ${BRAND.name} located?`,
    answer: `Our shop is at ${BRAND.contact.store}. You can call or WhatsApp ${BRAND.contact.whatsappDisplay} before you come.`,
  },
  {
    category: 'shop',
    question: `What does ${BRAND.name} sell?`,
    answer:
      'Students and vendors on KTU MARKET sell textbooks, electronics, hostel essentials, fashion and everyday campus needs — new and fairly used.',
  },
  {
    category: 'shop',
    question: 'Do you sell in bulk?',
    answer: `Yes. Vendors can sell single items or bulk quantities. For bulk pricing, message us on WhatsApp at ${BRAND.contact.whatsappDisplay}.`,
  },
  {
    category: 'shop',
    question: 'Where can I see the latest listings?',
    answer: `New listings go up on our Instagram (${BRAND.social.instagramHandle}), TikTok (${BRAND.social.tiktokHandle}) and Snapchat (${BRAND.social.snapchatHandle}), and on this website.`,
  },
];

/** Schema.org FAQPage JSON-LD payload built from the shared FAQ list. */
export function faqPageJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: { '@type': 'Answer', text: f.answer },
    })),
  };
}
