'use client';

import Link from 'next/link';
import { useState } from 'react';
import PageHero from '@/components/PageHero';
import FounderSection from '@/components/FounderSection';
import { useCMS } from '@/context/CMSContext';
import WhatsAppButton from '@/components/WhatsAppButton';
import { BRAND } from '@/lib/brand';

export default function AboutPage() {
  const { getSetting } = useCMS();
  const [activeTab, setActiveTab] = useState('story');

  const siteName = getSetting('site_name') || BRAND.name;

  const values = [
    {
      icon: 'ri-price-tag-3-line',
      title: 'Affordability Without Compromise',
      description: 'Every student deserves quality campus essentials at prices that respect a student budget.',
    },
    {
      icon: 'ri-verified-badge-line',
      title: 'Quality You Can Trust',
      description: 'We are committed to genuine, well-described listings that meet a high standard every time.',
    },
    {
      icon: 'ri-customer-service-2-line',
      title: 'Community First',
      description: 'Our campus community is at the heart of everything we do. We listen, support, and deliver with care.',
    },
    {
      icon: 'ri-heart-line',
      title: 'Confidence & Empowerment',
      description: 'We exist to help students buy and sell with confidence, saving money and earning along the way.',
    },
    {
      icon: 'ri-eye-line',
      title: 'Transparency & Honesty',
      description: 'We build trust through clear communication, fair pricing, and honest listings.',
    },
    {
      icon: 'ri-user-star-line',
      title: 'Something for Everyone',
      description: 'We celebrate diversity by offering items that suit different tastes, courses, and lifestyles.',
    },
  ];

  return (
    <div className="min-h-screen bg-white">
      <PageHero
        image="/hero_about.jpg"
        imageAlt="KTU MARKET — our story since 2017"
        eyebrow="Who We Are"
        ghostLetter="K"
        minHeightClass="min-h-[58vh] md:min-h-[68vh]"
        breadcrumb={[
          { label: 'Home', href: '/' },
          { label: 'About' },
        ]}
        title={
          <h1 className="italic leading-[0.95] drop-shadow-xl">
            <span className="block text-brand-ivory" style={{ fontSize: 'clamp(2.5rem, 6vw, 4.5rem)' }}>Our</span>
            <span className="block text-brand-gold" style={{ fontSize: 'clamp(2.5rem, 6vw, 4.5rem)' }}>Story</span>
            <span className="block text-brand-cream mt-2 font-medium not-italic" style={{ fontSize: 'clamp(1.25rem, 3vw, 1.75rem)' }}>
              {BRAND.tagline}
            </span>
          </h1>
        }
        description="The university campus marketplace where students and staff buy and sell textbooks, electronics, hostel essentials and fashion since 2017."
      />

      <div className="relative z-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
          <div className="flex justify-center gap-4">
            {[
              { key: 'story', label: 'Our Story' },
              { key: 'mission', label: 'Mission & Values' },
            ].map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`px-6 py-4 text-[10px] font-black tracking-[0.35em] uppercase border-b-2 transition-all cursor-pointer ${
                  activeTab === tab.key
                    ? 'border-brand-forest text-brand-forest'
                    : 'border-transparent text-brand-taupe hover:text-brand-mid'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 lg:py-28">
        {activeTab === 'story' && (
          <div className="max-w-3xl mx-auto">
            <div>
              <p className="text-[9px] font-black tracking-[0.5em] uppercase text-brand-gold mb-5">Est. 2017</p>
              <h2 className="font-serif text-4xl sm:text-5xl lg:text-[3.5rem] text-brand-ink mb-10 leading-[1.05]">
                How It All <span className="font-serif italic font-light text-brand-mid">Started</span>
              </h2>
              <div className="space-y-6 text-brand-mid text-base font-light leading-[1.85] border-l-2 border-brand-gold pl-6">
                <p>
                  <strong className="text-brand-ink font-semibold">{siteName}</strong> was founded in 2017 with a simple but powerful vision: to give students and staff one trusted place to buy and sell the things they need on campus, without the burden of high prices.
                </p>
                <p>
                  What began as a passion-driven venture has grown into a trusted campus marketplace known for offering quality items at fair, student-friendly prices.
                </p>
                <p>
                  At KTU MARKET, we understand that campus life moves fast — textbooks, laptops, hostel essentials and everyday needs all come with a cost. That is why we connect buyers and sellers across campus, offering a wide range of items that cater to different courses, budgets, and lifestyles, so everyone can find what they need.
                </p>
              </div>
            </div>

          </div>
        )}

        {activeTab === 'mission' && (
          <div className="space-y-10">
            <div className="bg-brand-forest p-10 rounded-2xl relative overflow-hidden">
              <p className="text-[9px] font-black tracking-[0.5em] uppercase text-brand-gold mb-3">Our Mission</p>
              <h3 className="font-serif text-3xl italic text-brand-ivory mb-5">Make campus shopping simple and affordable</h3>
              <p className="text-brand-cream leading-relaxed text-sm max-w-3xl">
                KTU MARKET is committed to making quality campus essentials accessible and affordable for every student and staff member. We strive to connect buyers and sellers with a wide range of useful, fairly priced items while delivering exceptional customer service. Our mission is to make campus life easier by helping students buy and sell with confidence, without compromising on quality or budget.
              </p>
              <div className="grid sm:grid-cols-2 gap-3 mt-8 text-brand-ivory text-sm">
                {['Quality and Variety', 'Student-friendly pricing', 'Trusted community', 'Verified sellers'].map((item) => (
                  <p key={item} className="flex items-center gap-2">
                    <i className="ri-checkbox-circle-fill text-brand-gold" />
                    {item}
                  </p>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <FounderSection />

      <div className="bg-white py-24 border-t border-brand-gold/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-16">
            <p className="text-[9px] font-black tracking-[0.5em] uppercase text-brand-forest mb-3">The Foundation</p>
            <h2 className="font-serif text-4xl lg:text-5xl italic text-brand-ink leading-[1.05]">
              Our Core Values
            </h2>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-px bg-brand-gold/50">
            {values.map((value, i) => (
              <div key={i} className="bg-white p-8">
                <p className="text-[9px] font-black tracking-[0.5em] uppercase text-brand-forest/50 mb-6">
                  {String(i + 1).padStart(2, '0')}
                </p>
                <div className="w-10 h-10 rounded-lg bg-brand-forest flex items-center justify-center mb-6">
                  <i className={`${value.icon} text-xl text-brand-ivory`} />
                </div>
                <h3 className="font-serif text-xl italic text-brand-ink mb-3">{value.title}</h3>
                <p className="text-brand-forest text-xs leading-relaxed">{value.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white py-24 border-t border-brand-gold">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col lg:flex-row items-start lg:items-end justify-between gap-8">
            <div>
              <p className="text-[9px] font-black tracking-[0.5em] uppercase text-brand-gold mb-3">Ready?</p>
              <h2 className="font-serif text-4xl lg:text-5xl text-brand-ink italic leading-[1.05]">
                Shop smarter,<br />
                <span className="text-brand-mid">not harder.</span>
              </h2>
              <p className="text-brand-mid text-sm font-light mt-5 max-w-sm leading-relaxed">
                Browse textbooks, electronics, hostel essentials, fashion and more — or message us on WhatsApp.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <Link
                href="/shop"
                className="inline-flex items-center gap-3 bg-brand-forest hover:bg-brand-deep text-brand-ivory px-10 py-5 rounded-xl font-bold text-xs tracking-[0.25em] uppercase transition-colors"
              >
                Start Shopping <i className="ri-arrow-right-line" />
              </Link>
              <WhatsAppButton />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
