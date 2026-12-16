'use client';

import Link from 'next/link';
import ProductThumb from '@/components/ProductThumb';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCart } from '@/context/CartContext';
import { useAffiliate } from '@/context/AffiliateContext';

interface MiniCartProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function MiniCart({ isOpen, onClose }: MiniCartProps) {
  const { cart, removeFromCart, updateQuantity } = useCart();
  const { mk } = useAffiliate();
  const subtotal = cart.reduce((sum, item) => sum + mk(item.price, item.id) * item.quantity, 0);
  const [mounted, setMounted] = useState(false);

  // Portal target is only available on the client
  useEffect(() => {
    setMounted(true);
  }, []);

  // Lock body scroll when cart is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen || !mounted) return null;

  // Render via portal to document.body so the fixed overlay/drawer are
  // positioned against the viewport, not the transformed (sticky) header.
  return createPortal(
    <>
      <div
        className="fixed inset-0 bg-gray-900 bg-opacity-50 z-40 transition-opacity"
        onClick={onClose}
      ></div>

      <div className="fixed top-0 right-0 bottom-0 w-full max-w-md bg-white shadow-2xl z-50 flex flex-col slide-in-right" style={{ backgroundColor: '#ffffff' }}>
        <div className="flex items-center justify-between p-6 border-b border-gray-200">
          <h2 className="text-xl font-bold text-gray-900">
            Shopping Cart ({cart.reduce((sum, i) => sum + i.quantity, 0)})
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="w-11 h-11 -mr-2 flex items-center justify-center rounded-full"
          >
            <i className="ri-close-line text-2xl text-gray-700"></i>
          </button>
        </div>

        {cart.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-24 h-24 flex items-center justify-center bg-gray-100 rounded-full mb-4">
              <i className="ri-shopping-cart-line text-5xl text-gray-400"></i>
            </div>
            <h3 className="text-xl font-semibold text-gray-900 mb-2">Your cart is empty</h3>
            <p className="text-gray-600 mb-6">Add items to get started</p>
            <Link
              href="/shop"
              onClick={onClose}
              className="px-6 py-3 bg-slate-700 text-white rounded-lg font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              Continue Shopping
            </Link>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-6">
              <div className="space-y-4">
                {cart.map((item) => (
                  <div key={`${item.id}-${item.variant}`} className="flex gap-3 bg-gray-50 rounded-xl p-3">
                    <div className="w-20 h-20 bg-white rounded-lg overflow-hidden flex-shrink-0 border border-gray-200">
                      <ProductThumb src={item.image} alt={item.name} sizes="80px" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <h3 className="font-semibold text-gray-900 line-clamp-2">{item.name}</h3>
                          {item.variant && <p className="text-sm text-gray-600 mt-0.5">{item.variant}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFromCart(item.id, item.variant)}
                          aria-label={`Remove ${item.name} from cart`}
                          className="-mr-2 -mt-2 w-11 h-11 flex items-center justify-center rounded-full flex-shrink-0 text-gray-600 active:scale-[0.95] transition-transform"
                        >
                          <i className="ri-delete-bin-line text-lg" aria-hidden="true"></i>
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-2">
                        <span className="font-bold text-slate-700">
                          GH₵{mk(item.price, item.id).toFixed(2)}
                        </span>

                        <div className="flex items-center border border-gray-300 rounded-lg bg-white">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, item.quantity - 1, item.variant)}
                            disabled={item.quantity <= (item.moq || 1)}
                            aria-label="Decrease quantity"
                            className="w-10 h-10 flex items-center justify-center text-gray-700 disabled:opacity-30"
                          >
                            <i className="ri-subtract-line" aria-hidden="true"></i>
                          </button>
                          <span className="w-7 text-center font-semibold text-gray-900" aria-label={`Quantity ${item.quantity}`}>
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, item.quantity + 1, item.variant)}
                            disabled={item.quantity >= item.maxStock}
                            aria-label="Increase quantity"
                            className="w-10 h-10 flex items-center justify-center text-gray-700 disabled:opacity-30"
                          >
                            <i className="ri-add-line" aria-hidden="true"></i>
                          </button>
                        </div>
                      </div>
                      {item.quantity >= item.maxStock && (
                        <p className="text-sm text-gray-600 mt-1">That is all we have in stock.</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-gray-200 px-4 py-3 bg-gray-50">
              <div className="flex items-baseline justify-between mb-1">
                <span className="text-sm text-gray-700 font-medium">Subtotal</span>
                <span className="text-lg font-bold text-gray-900">GH₵{subtotal.toFixed(2)}</span>
              </div>
              <p className="text-[11px] text-gray-500 mb-2.5">
                Delivery cost is confirmed after you order
              </p>
              <div className="flex gap-2">
                <Link
                  href="/cart"
                  onClick={onClose}
                  className="flex-1 py-2 border border-gray-900 text-gray-900 text-center rounded-md text-sm font-semibold hover:bg-gray-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  View Cart
                </Link>
                <Link
                  href="/checkout"
                  onClick={onClose}
                  className="flex-1 py-2 bg-slate-700 text-white text-center rounded-md text-sm font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Checkout
                </Link>
              </div>
            </div>
          </>
        )}
      </div>
    </>,
    document.body
  );
}
