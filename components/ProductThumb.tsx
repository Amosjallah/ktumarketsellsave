'use client';

import { useState } from 'react';
import Image from 'next/image';
import { isVideoUrl, resolveProductImageUrl, videoPosterUrl } from '@/lib/product-image';

/** Photos the image optimiser accepts: uploads with a plain address, and the built-in catalogue photos. */
function canResize(url: string): boolean {
  if (url.startsWith('/api/storage/')) return !url.includes('?');
  return url.startsWith('/products/');
}

/**
 * Small product picture for carts and order lists. Fills its parent, which
 * sets the size and corner radius. Shows a neutral icon when the product has
 * no photo or the photo fails to load, never a broken-image mark.
 *
 * Pass `sizes` (the width of the box, e.g. "80px") on shop pages so the phone
 * downloads a small copy instead of the full upload. The parent box must have
 * a set width and height. Without `sizes` (the admin screens) the original
 * file is loaded as before.
 */
export default function ProductThumb({
  src,
  alt = '',
  className = 'object-cover object-top',
  sizes,
}: {
  src?: string | null;
  alt?: string;
  className?: string;
  sizes?: string;
}) {
  const [failed, setFailed] = useState(false);
  // The small copy could not be made, so the original file is used instead.
  const [useOriginal, setUseOriginal] = useState(false);
  const resolved = resolveProductImageUrl(src || '');
  const still = resolved && isVideoUrl(resolved) ? videoPosterUrl(resolved) : resolved;

  if (!still || failed) {
    return (
      <span
        className="flex h-full w-full items-center justify-center bg-[#f7f3e9] text-[#5f5b58]"
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
      >
        <i className="ri-image-line text-xl" aria-hidden="true" />
      </span>
    );
  }

  if (sizes && !useOriginal && canResize(still)) {
    return (
      <span className="relative block h-full w-full">
        <Image
          src={still}
          alt={alt}
          fill
          sizes={sizes}
          quality={70}
          className={className}
          onError={() => setUseOriginal(true)}
        />
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={still}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={`h-full w-full ${className}`}
      onError={() => setFailed(true)}
    />
  );
}
