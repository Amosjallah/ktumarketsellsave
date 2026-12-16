import Link from 'next/link';

type BrandLogoProps = {
  href?: string | null;
  className?: string;
  imgClassName?: string;
  onDark?: boolean;
  priority?: boolean;
};

export default function BrandLogo({
  href = '/',
  className = '',
  imgClassName = 'h-10 md:h-12 w-auto max-w-[220px] sm:max-w-[280px]',
  onDark = false,
  priority = false,
}: BrandLogoProps) {
  // Small WebP copies of /logo.png and /logo-light.png (which stay in place for
  // emails, search engines and the watermark). 132px tall covers the tallest
  // logo on a 3x phone screen. width/height hold the space while it loads.
  const image = (
    <img
      src={onDark ? '/logo-light.png' : '/logo.png'}
      alt="KTU MARKET — The campus marketplace"
      width={132}
      height={132}
      decoding="async"
      className={`object-contain ${onDark ? 'rounded-xl bg-white p-1' : 'object-left'} ${imgClassName}`}
      // The header logo loads first; the footer and menu copies wait their turn.
      fetchPriority={priority ? 'high' : 'low'}
    />
  );

  if (!href) {
    return <span className={`inline-flex items-center ${className}`}>{image}</span>;
  }

  return (
    <Link href={href} aria-label="KTU MARKET home" className={`inline-flex items-center ${className}`}>
      {image}
    </Link>
  );
}
