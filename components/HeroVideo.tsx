'use client';

import { useEffect, useState } from 'react';

const SLIDES = [
  {
    src: '/hero-slide-1.jpg',
    alt: 'Koforidua Technical University main administration building',
  },
  {
    src: '/hero-slide-2.jpg',
    alt: 'Koforidua Technical University Central Classroom Block',
  },
  {
    src: '/hero-slide-3.jpg',
    alt: 'Green plaid flannel shirt on KTU MARKET',
  },
  {
    src: '/hero-slide-4.jpg',
    alt: 'Red plaid flannel shirt on KTU MARKET',
  },
  {
    src: '/hero-slide-5.jpg',
    alt: 'Black designer chunky derby shoes on KTU MARKET',
  },
];

export default function HeroVideo() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % SLIDES.length);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  const prev = () => setIndex((i) => (i - 1 + SLIDES.length) % SLIDES.length);
  const next = () => setIndex((i) => (i + 1) % SLIDES.length);

  return (
    <>
      {SLIDES.map((slide, i) => (
        <img
          key={slide.src}
          src={slide.src}
          alt={slide.alt}
          fetchPriority={i === 0 ? 'high' : 'low'}
          decoding="async"
          className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-700 ease-in-out ${
            i === index ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        />
      ))}

      {/* Previous / Next slide buttons */}
      <button
        type="button"
        onClick={prev}
        aria-label="Previous slide"
        className="hidden sm:grid place-items-center absolute left-4 md:left-6 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-brand-deep/60 hover:bg-brand-gold text-white border border-white/20 backdrop-blur-sm transition-colors cursor-pointer"
      >
        <i className="ri-arrow-left-s-line text-xl" />
      </button>
      <button
        type="button"
        onClick={next}
        aria-label="Next slide"
        className="hidden sm:grid place-items-center absolute right-4 md:right-6 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-brand-deep/60 hover:bg-brand-gold text-white border border-white/20 backdrop-blur-sm transition-colors cursor-pointer"
      >
        <i className="ri-arrow-right-s-line text-xl" />
      </button>

      {/* 5-slide indicator dots */}
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2">
        {SLIDES.map((slide, i) => (
          <button
            key={slide.src}
            type="button"
            onClick={() => setIndex(i)}
            aria-label={`Go to slide ${i + 1}`}
            className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
              i === index
                ? 'w-8 bg-brand-gold'
                : 'w-2.5 bg-white/55 hover:bg-white'
            }`}
          />
        ))}
      </div>
    </>
  );
}
