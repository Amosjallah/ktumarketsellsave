'use client';

import Image from 'next/image';
import { useState } from 'react';
import { productImageUnoptimized, resolveProductImageUrl } from '@/lib/product-image';
import { formatGhs } from '@/lib/payments';

interface OrderItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  image: string;
  variant?: string;
}

interface OrderSummaryProps {
  items: OrderItem[];
  subtotal: number;
  total: number;
  discount?: number;
  couponCode?: string;
  /** What to show against "Delivery", e.g. "Free" or "We'll confirm". */
  deliveryLabel: string;
  /** True when the delivery cost is quoted by staff after the order. */
  deliveryQuotedLater?: boolean;
  /** Set when the shopper opted to pay a deposit rather than the full total. */
  dueNow?: number;
  balanceDue?: number;
}

function ItemThumb({ item }: { item: OrderItem }) {
  const [failed, setFailed] = useState(false);
  const src = resolveProductImageUrl(item.image);

  return (
    <div className="relative h-16 w-16 flex-none overflow-hidden rounded-xl border border-[#e6dfcf] bg-[#f7f3e9]">
      {src && !failed ? (
        <Image
          src={src}
          alt=""
          fill
          sizes="64px"
          quality={60}
          unoptimized={productImageUnoptimized(item.image)}
          className="object-cover object-top"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-[#5f5b58]" aria-hidden="true">
          <i className="ri-image-line text-xl" />
        </div>
      )}
    </div>
  );
}

/**
 * Items and totals for checkout. Renders no card of its own so the page can
 * place it in the desktop side panel and in the collapsible strip on phones.
 */
export default function OrderSummary({
  items,
  subtotal,
  total,
  discount = 0,
  couponCode,
  deliveryLabel,
  deliveryQuotedLater = false,
  dueNow,
  balanceDue,
}: OrderSummaryProps) {
  const showDeposit =
    typeof dueNow === 'number' && typeof balanceDue === 'number' && balanceDue > 0.005;

  return (
    <div className="co-tabular">
      <ul className="space-y-4">
        {items.map((item) => (
          <li key={`${item.id}-${item.variant || 'novar'}`} className="flex items-center gap-3">
            <ItemThumb item={item} />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-[0.9375rem] font-medium leading-snug text-[#292524]">
                {item.name}
              </p>
              <p className="mt-0.5 text-[0.8125rem] text-[#5f5b58]">
                {item.variant ? `${item.variant} · ` : ''}Qty {item.quantity}
              </p>
            </div>
            <p className="flex-none text-[0.9375rem] font-semibold text-[#292524]">
              {formatGhs(item.price * item.quantity)}
            </p>
          </li>
        ))}
      </ul>

      <dl className="mt-5 space-y-2.5 border-t border-[#e6dfcf] pt-5 text-[0.9375rem]">
        <div className="flex justify-between gap-4">
          <dt className="text-[#5f5b58]">Subtotal</dt>
          <dd className="font-medium text-[#292524]">{formatGhs(subtotal)}</dd>
        </div>
        {discount > 0 && (
          <div className="flex justify-between gap-4">
            <dt className="text-[#5f5b58]">Discount{couponCode ? ` (${couponCode})` : ''}</dt>
            <dd className="font-medium text-[#0c4534]">−{formatGhs(discount)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-4">
          <dt className="text-[#5f5b58]">Delivery</dt>
          <dd className="text-right font-medium text-[#292524]">{deliveryLabel}</dd>
        </div>
      </dl>

      <div className="mt-5 border-t border-[#e6dfcf] pt-5">
        <div className="flex items-baseline justify-between gap-4">
          <span className="text-base font-semibold text-[#292524]">Total</span>
          <span className="text-2xl font-bold text-[#0c4534]">{formatGhs(total)}</span>
        </div>
        {deliveryQuotedLater && (
          <p className="mt-1.5 text-right text-[0.8125rem] text-[#5f5b58]">
            Delivery cost is added after we confirm it with you.
          </p>
        )}
      </div>

      {showDeposit && (
        <dl className="mt-5 space-y-2 border-t border-[#e6dfcf] pt-5 text-[0.9375rem]">
          <div className="flex justify-between gap-4">
            <dt className="font-semibold text-[#292524]">You pay today</dt>
            <dd className="font-bold text-[#0c4534]">{formatGhs(dueNow!)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-[#5f5b58]">Balance later</dt>
            <dd className="font-medium text-[#292524]">{formatGhs(balanceDue!)}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}
