'use client';

import Link from 'next/link';
import { useState } from 'react';
import PageHero from '@/components/PageHero';
import AdvancedCouponSystem from '@/components/AdvancedCouponSystem';
import ProductThumb from '@/components/ProductThumb';
import { useCart } from '@/context/CartContext';
import { useAffiliate } from '@/context/AffiliateContext';
import {
  computeCouponDiscount,
  readStoredCoupon,
  storeCoupon,
  type AppliedCoupon,
} from '@/lib/coupons';

export default function CartPage() {
  const { cart: cartItems, removeFromCart, updateQuantity, addToCart } = useCart();
  const { mk } = useAffiliate();
  const subtotal = cartItems.reduce((sum, item) => sum + mk(item.price, item.id) * item.quantity, 0);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(() => readStoredCoupon());
  const [savedItems, setSavedItems] = useState<any[]>([]);

  const saveForLater = (id: string) => {
    const item = cartItems.find(item => item.id === id);
    if (item) {
      setSavedItems([...savedItems, item]);
      removeFromCart(item.id, item.variant);
    }
  };

  const moveToCart = (id: string) => {
    const item = savedItems.find(item => item.id === id);
    if (item) {
      addToCart(item);
      setSavedItems(savedItems.filter(item => item.id !== id));
    }
  };

  const applyCoupon = (coupon: AppliedCoupon) => {
    setAppliedCoupon(coupon);
    storeCoupon(coupon);
  };
  const removeCoupon = () => {
    setAppliedCoupon(null);
    storeCoupon(null);
  };

  const savings = 0;

  // Delivery is not charged online: staff confirm the cost after the order (see checkout).
  // Keeping this at zero makes the cart total match what checkout charges.
  const shipping = 0;
  const couponResult = appliedCoupon
    ? computeCouponDiscount(appliedCoupon, subtotal, shipping)
    : null;
  const couponDiscount = couponResult?.ok ? couponResult.discount : 0;
  const total = Math.max(0, subtotal - couponDiscount + shipping);

  return (
    <div className="min-h-screen bg-white">

      <PageHero
        image="/hero_cart.jpg"
        imageAlt="Your KTU MARKET shopping cart"
        eyebrow="Your Bag"
        ghostLetter="C"
        minHeightClass="min-h-[32vh] md:min-h-[38vh]"
        breadcrumb={[
          { label: 'Home', href: '/' },
          { label: 'Cart' },
        ]}
        title={
          <h1 className="italic leading-[0.9]" style={{ fontSize: 'clamp(2.25rem, 6vw, 4.5rem)' }}>
            Shopping
            <br />
            <span className="text-brand-gold">Cart</span>
          </h1>
        }
      />

      {/* ── MAIN CONTENT ─────────────────────────────────── */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">


        {cartItems.length === 0 && savedItems.length === 0 ? (

          /* ── EMPTY STATE ── */
          <div className="min-h-[50vh] flex flex-col items-center justify-center text-center py-24">
            <div className="w-20 h-20 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-center mb-6">
              <i className="ri-shopping-cart-line text-3xl text-slate-400" />
            </div>
            <h2 className="font-serif text-3xl italic text-slate-900 mb-3">Your cart is empty</h2>
            <p className="text-slate-400 text-sm max-w-xs mb-8 leading-relaxed">
              Looks like you haven&apos;t added anything yet. Discover something you&apos;ll love.
            </p>
            <Link
              href="/shop"
              className="inline-flex items-center gap-3 bg-slate-900 hover:bg-slate-700 text-white px-8 py-4 rounded-xl font-bold text-xs tracking-[0.25em] uppercase transition-colors"
            >
              Continue Shopping <i className="ri-arrow-right-line" />
            </Link>
          </div>

        ) : (

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 lg:gap-12">

            {/* ── CART ITEMS ─────────────────────────────── */}
            <div className="lg:col-span-2 space-y-6">

              {/* Header row */}
              <div className="flex items-center justify-between pb-5 border-b border-slate-100">
                <div>
                  <p className="text-[9px] font-black tracking-[0.5em] uppercase text-slate-400 mb-1">Review</p>
                  <h2 className="font-serif text-2xl italic text-slate-900">
                    Cart Items <span className="text-slate-400 font-light">({cartItems.length})</span>
                  </h2>
                </div>
                {savings > 0 && (
                  <span className="text-xs font-bold text-blue-600 bg-blue-50 px-3 py-1.5 rounded-full">
                    You save GH₵{savings.toFixed(2)}
                  </span>
                )}
              </div>

              {/* Items list */}
              <div className="divide-y divide-slate-100">
                {cartItems.map((item) => (
                  <div key={`${item.id}-${item.variant || ''}`} className="flex flex-col sm:flex-row gap-5 py-7 group">

                    {/* Image */}
                    <Link
                      href={`/product/${item.slug || item.id}`}
                      className="relative w-full sm:w-28 h-40 sm:h-28 flex-shrink-0 bg-slate-50 overflow-hidden rounded-xl"
                    >
                      <ProductThumb
                        src={item.image}
                        alt={item.name}
                        sizes="(max-width: 639px) 100vw, 112px"
                        className="object-cover object-top group-hover:scale-105 transition-transform duration-500"
                      />
                    </Link>

                    {/* Details */}
                    <div className="flex-1 flex flex-col justify-between min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link
                            href={`/product/${item.slug || item.id}`}
                            className="font-semibold text-slate-900 hover:text-slate-600 transition-colors line-clamp-2 text-base leading-snug"
                          >
                            {item.name}
                          </Link>
                          <div className="flex items-center gap-3 mt-1.5">
                            {item.variant && (
                              <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400 bg-slate-50 px-2 py-0.5 rounded-full">
                                {item.variant}
                              </span>
                            )}
                            <span className="text-[10px] font-bold tracking-wider uppercase text-emerald-600">In Stock</span>
                          </div>
                        </div>
                        <button
                          onClick={() => removeFromCart(item.id, item.variant)}
                          aria-label={`Remove ${item.name} from cart`}
                          className="flex-shrink-0 w-11 h-11 -mr-2 -mt-2 flex items-center justify-center rounded-lg text-slate-500 hover:text-red-500 hover:bg-red-50 transition-colors"
                        >
                          <i className="ri-close-line text-lg" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between flex-wrap gap-4 mt-4">
                        <span className="text-xl font-black text-slate-900">GH₵{mk(item.price, item.id).toFixed(2)}</span>

                        <div className="flex flex-col items-end gap-1">
                          <div className="flex items-center border border-slate-200 rounded-xl overflow-hidden">
                            <button
                              onClick={() => updateQuantity(item.id, item.quantity - 1, item.variant)}
                              className="w-11 h-11 flex items-center justify-center text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                              aria-label={item.quantity <= (item.moq || 1) ? `Remove ${item.name} from cart` : 'Decrease quantity'}
                            >
                              {item.quantity <= (item.moq || 1) ? (
                                <i className="ri-delete-bin-line text-red-400 text-sm" />
                              ) : (
                                <i className="ri-subtract-line text-sm" />
                              )}
                            </button>
                            <input
                              type="number"
                              value={item.quantity}
                              onChange={(e) => updateQuantity(item.id, parseInt(e.target.value) || (item.moq || 1), item.variant)}
                              aria-label={`Quantity of ${item.name}`}
                              inputMode="numeric"
                              className="w-12 h-11 text-center text-base font-bold text-slate-900 border-x border-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-forest bg-white"
                              min={item.moq || 1}
                              max={item.maxStock}
                            />
                            <button
                              onClick={() => updateQuantity(item.id, item.quantity + 1, item.variant)}
                              aria-label="Increase quantity"
                              className="w-11 h-11 flex items-center justify-center text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                            >
                              <i className="ri-add-line text-sm" />
                            </button>
                          </div>
                          {(item.moq || 1) > 1 && (
                            <span className="text-[9px] font-bold uppercase tracking-wider text-blue-600">
                              Min. {item.moq} units
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Saved for later */}
              {savedItems.length > 0 && (
                <div className="pt-6 border-t border-slate-100">
                  <p className="text-[9px] font-black tracking-[0.5em] uppercase text-slate-400 mb-5">Saved for Later</p>
                  <div className="divide-y divide-slate-100">
                    {savedItems.map((item) => (
                      <div key={item.id} className="flex gap-4 py-5">
                        <div className="relative w-16 h-16 flex-shrink-0 bg-slate-50 rounded-xl overflow-hidden">
                          <ProductThumb src={item.image} alt={item.name} sizes="64px" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-slate-900 text-sm line-clamp-1">{item.name}</p>
                          <p className="text-base font-black text-slate-900 mt-0.5">GH₵{mk(item.price, item.id).toFixed(2)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* ── ORDER SUMMARY ──────────────────────────── */}
            <div>
              <div className="bg-slate-950 rounded-2xl p-7 sticky top-24 relative overflow-hidden">

                {/* Ghost text */}
                <div
                  aria-hidden="true"
                  className="absolute -right-3 -bottom-6 font-serif italic text-white/[0.04] leading-none pointer-events-none select-none"
                  style={{ fontSize: '7rem' }}
                >₵</div>

                <h3 className="font-serif text-2xl italic text-white mb-7">Order Summary</h3>

                <div className="space-y-4 mb-6">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-brand-cream/80">Subtotal</span>
                    <span className="text-sm font-semibold text-white">GH₵{subtotal.toFixed(2)}</span>
                  </div>

                  {appliedCoupon && (
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-blue-400">Coupon ({appliedCoupon.code})</span>
                      <span className="text-sm font-semibold text-blue-400">−GH₵{couponDiscount.toFixed(2)}</span>
                    </div>
                  )}

                  <div className="flex justify-between items-center">
                    <span className="text-sm text-brand-cream/80">Delivery</span>
                    <span className="text-sm font-semibold text-white text-right pl-4">
                      Free pickup, or we confirm the cost
                    </span>
                  </div>
                </div>

                <div className="border-t border-white/15 pt-5 mb-6">
                  <div className="flex justify-between items-center">
                    <span className="text-sm font-bold text-white">Total</span>
                    <span className="text-2xl font-black text-white">GH₵{total.toFixed(2)}</span>
                  </div>
                </div>

                <AdvancedCouponSystem
                  subtotal={subtotal}
                  onApply={applyCoupon}
                  onRemove={removeCoupon}
                  appliedCoupon={appliedCoupon}
                />

                <Link
                  href="/checkout"
                  className="flex items-center justify-center gap-3 w-full bg-white hover:bg-blue-400 text-slate-900 py-4 rounded-xl font-bold text-xs tracking-[0.25em] uppercase transition-colors mt-6 mb-3"
                >
                  Proceed to Checkout <i className="ri-arrow-right-line" />
                </Link>

                <Link
                  href="/shop"
                  className="flex items-center justify-center gap-2 w-full text-center text-brand-cream/80 hover:text-white text-xs font-bold tracking-[0.2em] uppercase min-h-[44px] transition-colors"
                >
                  <i className="ri-arrow-left-line" /> Continue Shopping
                </Link>

                {/* Trust signals */}
                <div className="mt-7 pt-6 border-t border-white/15 grid grid-cols-3 gap-3">
                  {[
                    { icon: 'ri-shield-check-line', label: 'Secure' },
                    { icon: 'ri-arrow-left-right-line', label: '24-hour exchange' },
                    { icon: 'ri-whatsapp-line', label: 'WhatsApp help' },
                  ].map(t => (
                    <div key={t.label} className="flex flex-col items-center gap-1.5 text-center">
                      <i className={`${t.icon} text-blue-400 text-lg`} />
                      <span className="text-[11px] font-semibold text-brand-cream/80 leading-tight">{t.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

          </div>
        )}
      </div>
    </div>
  );
}
