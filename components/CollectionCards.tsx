import Link from 'next/link';
import Image from 'next/image';

const COLLECTIONS = [
  {
    title: 'Textbooks & Study',
    description: 'Course books, past questions and study guides from students and staff across campus.',
    href: '/shop?search=textbook',
    thumb: 'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=800&auto=format&fit=crop&q=80',
    photo: 'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=800&auto=format&fit=crop&q=80',
    icon: 'ri-book-open-line',
  },
  {
    title: 'Electronics & Gadgets',
    description: 'Laptops, phones, chargers and accessories — new and fairly used from trusted sellers.',
    href: '/shop?search=electronics',
    thumb: 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=800&auto=format&fit=crop&q=80',
    photo: 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=800&auto=format&fit=crop&q=80',
    icon: 'ri-smartphone-line',
  },
  {
    title: 'Hostel Essentials',
    description: 'Bedding, fans, cooking and everyday items to make your room feel like home.',
    href: '/shop?search=hostel',
    thumb: 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=800&auto=format&fit=crop&q=80',
    photo: 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=800&auto=format&fit=crop&q=80',
    icon: 'ri-home-4-line',
  },
  {
    title: 'Fashion & More',
    description: 'Thrift, sneakers and everyday style from campus vendors — pickup or delivery.',
    href: '/shop?search=fashion',
    thumb: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800&auto=format&fit=crop&q=80',
    photo: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800&auto=format&fit=crop&q=80',
    icon: 'ri-t-shirt-line',
  },
];

export default function CollectionCards() {
  return (
    <section className="py-16 md:py-24 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-12 md:mb-16">
          <span className="inline-flex items-center gap-2 text-brand-mid text-xs tracking-[0.35em] uppercase font-semibold mb-3">
            <span className="w-5 h-[1px] bg-brand-gold" />
            Shop by category
            <span className="w-5 h-[1px] bg-brand-gold" />
          </span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-brand-ink">
            Everything for campus life
          </h2>
          <p className="mt-4 text-brand-mid text-sm md:text-base max-w-xl mx-auto">
            Textbooks, electronics, hostel essentials and fashion — all from students and staff on campus.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-5 lg:gap-6">
          {COLLECTIONS.map((item) => (
            <Link
              key={item.title}
              href={item.href}
              className="group relative flex items-center gap-4 sm:gap-5 bg-white rounded-[28px] p-5 sm:p-6 shadow-[0_10px_40px_-24px_rgba(41,37,36,0.25)] hover:shadow-[0_18px_50px_-20px_rgba(12,69,52,0.28)] transition-shadow"
            >
              <div className="relative w-16 h-16 sm:w-[4.5rem] sm:h-[4.5rem] rounded-full overflow-hidden flex-shrink-0 ring-2 ring-brand-cream">
                <Image
                  src={item.thumb}
                  alt=""
                  fill
                  className="object-cover object-center"
                  sizes="72px"
                />
              </div>

              <div className="min-w-0 flex-1 pr-2">
                <i className={`${item.icon} text-xl text-brand-forest mb-2 block`} aria-hidden />
                <h3 className="font-serif text-xl sm:text-2xl text-brand-ink leading-tight mb-1.5">
                  {item.title}
                </h3>
                <p className="text-brand-mid text-xs sm:text-sm leading-relaxed mb-3 max-w-xs">
                  {item.description}
                </p>
                <span className="inline-flex items-center gap-1.5 text-brand-forest text-sm font-medium">
                  Shop now
                  <i className="ri-arrow-right-line text-base transition-transform group-hover:translate-x-1" />
                </span>
              </div>

              <div className="relative hidden sm:block w-[38%] max-w-[200px] aspect-[4/5] rounded-[22px] overflow-hidden flex-shrink-0">
                <Image
                  src={item.photo}
                  alt={item.title}
                  fill
                  className="object-cover object-center group-hover:scale-105 transition-transform duration-700"
                  sizes="200px"
                />
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
