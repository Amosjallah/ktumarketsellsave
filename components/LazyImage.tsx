'use client';

import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import Image from 'next/image';
import { productCardImageUnoptimized, resolveProductImageUrl } from '@/lib/product-image';

const VIDEO_EXTENSIONS = ['.mov', '.mp4', '.webm', '.avi', '.m4v', '.ogg'];

export function isVideoUrl(url: string): boolean {
  if (!url) return false;
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    return VIDEO_EXTENSIONS.some((ext) => pathname.endsWith(ext));
  } catch {
    return VIDEO_EXTENSIONS.some((ext) => url.toLowerCase().endsWith(ext));
  }
}

interface LazyImageProps {
  src: string;
  alt: string;
  className?: string;
  width?: number;
  height?: number;
  priority?: boolean;
  onLoad?: () => void;
  sizes?: string;
  /** Show native video controls on hover/focus (storefront product hero usage) */
  videoControls?: boolean;
  /** Override autoplay (defaults to true for muted loop video). */
  autoPlay?: boolean;
  /**
   * A still photo of the same product. When `src` is a video, the photo is
   * shown first and the video is only fetched once the card is close to the
   * screen. Leave empty when the product has no photo.
   */
  poster?: string;
}

/** How long a card must stay close to the screen before its video is fetched (skips fast scrolling). */
const ATTACH_DELAY_MS = 150;
/** Fetch the video this far before the card reaches the screen. */
const NEAR_MARGIN = '200px 0px';
/** Let go of the video once the card is this far away (1.5 screens). */
const FAR_MARGIN = '150% 0px';

type NetworkInfo = {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (type: 'change', listener: () => void) => void;
  removeEventListener?: (type: 'change', listener: () => void) => void;
};

/** False on Data Saver, on a 2G connection, or when the phone is set to reduce motion. */
function motionAllowed(): boolean {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const connection = (navigator as Navigator & { connection?: NetworkInfo }).connection;
  if (!connection) return true;
  if (connection.saveData === true) return false;
  return connection.effectiveType !== 'slow-2g' && connection.effectiveType !== '2g';
}

/** Stops the download and frees the decoder of a video that is being removed. */
function releaseVideo(video: HTMLVideoElement) {
  video.pause();
  video.removeAttribute('src');
  video.load();
}

export default function LazyImage(props: LazyImageProps) {
  // A new picture or video starts from a clean slate (loading state, errors).
  return <LazyMedia key={`${props.src}|${props.poster || ''}`} {...props} />;
}

function LazyMedia({
  src,
  alt,
  className = '',
  width,
  height,
  priority = false,
  onLoad,
  sizes = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw',
  videoControls = false,
  autoPlay = true,
  poster,
}: LazyImageProps) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [autoplayFailed, setAutoplayFailed] = useState(false);
  // The optimiser refused the photo, so it is loaded straight from its address instead.
  const [loadDirect, setLoadDirect] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const [motionOk, setMotionOk] = useState(false);
  const [videoAttached, setVideoAttached] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const handleLoad = useCallback(() => {
    setIsLoaded(true);
    onLoad?.();
  }, [onLoad]);

  const handleError = useCallback(() => {
    setHasError(true);
    setIsLoaded(true);
    onLoad?.();
  }, [onLoad]);

  const resolvedSrc = useMemo(() => resolveProductImageUrl(src), [src]);
  const isVideo = resolvedSrc ? isVideoUrl(resolvedSrc) : false;

  const posterSrc = useMemo(() => {
    const resolved = resolveProductImageUrl(poster);
    return resolved && !isVideoUrl(resolved) ? resolved : '';
  }, [poster]);

  // The still shown by this component: the product photo itself, or the photo under a video.
  const stillSrc = isVideo ? posterSrc : resolvedSrc;
  const stillDirect = loadDirect || productCardImageUnoptimized(stillSrc);

  // Photo first, video when close. Needs a photo; cards without one keep the older behaviour below.
  const photoFirst = isVideo && !!posterSrc && !posterFailed && autoPlay && !videoControls;
  const showVideo = photoFirst && motionOk && videoAttached && !videoFailed;

  /** If the optimised photo fails, try the original file once before giving up. */
  const handleStillError = useCallback(() => {
    if (!stillDirect) {
      setLoadDirect(true);
      return;
    }
    if (isVideo) {
      setPosterFailed(true);
      return;
    }
    handleError();
  }, [stillDirect, isVideo, handleError]);

  // Stay on the photo for shoppers on Data Saver, 2G or reduced motion.
  useEffect(() => {
    if (!photoFirst) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const connection = (navigator as Navigator & { connection?: NetworkInfo }).connection;
    const update = () => setMotionOk(motionAllowed());
    update();
    reducedMotion.addEventListener?.('change', update);
    connection?.addEventListener?.('change', update);
    return () => {
      reducedMotion.removeEventListener?.('change', update);
      connection?.removeEventListener?.('change', update);
    };
  }, [photoFirst]);

  // Fetch the video only when the card is close to the screen, play it only
  // while it is on screen, and let go of it once it is far away again.
  useEffect(() => {
    const el = containerRef.current;
    if (!photoFirst || !motionOk || !el) return;

    let attachTimer: number | undefined;

    const near = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        window.clearTimeout(attachTimer);
        if (entry.isIntersecting) {
          attachTimer = window.setTimeout(() => setVideoAttached(true), priority ? 0 : ATTACH_DELAY_MS);
        }
      },
      { rootMargin: NEAR_MARGIN },
    );

    const far = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry.isIntersecting) {
          window.clearTimeout(attachTimer);
          setVideoAttached(false);
          setVideoPlaying(false);
        }
      },
      { rootMargin: FAR_MARGIN },
    );

    const visible = new IntersectionObserver(
      (entries) => setOnScreen(entries[entries.length - 1].isIntersecting),
      { threshold: 0.15 },
    );

    near.observe(el);
    far.observe(el);
    visible.observe(el);

    return () => {
      window.clearTimeout(attachTimer);
      near.disconnect();
      far.disconnect();
      visible.disconnect();
    };
  }, [photoFirst, motionOk, priority]);

  // Play while on screen, pause as soon as it is not.
  useEffect(() => {
    const video = videoRef.current;
    if (!showVideo || !video) return;
    if (onScreen) {
      // If the phone refuses to autoplay (for example in Low Power Mode) the photo simply stays.
      const playing = video.play();
      if (playing !== undefined) playing.catch(() => {});
    } else {
      video.pause();
    }
  }, [showVideo, onScreen]);

  // Stop the download when the video is taken away.
  useEffect(() => {
    if (!showVideo) return;
    const video = videoRef.current;
    return () => {
      if (video) releaseVideo(video);
      setVideoPlaying(false);
    };
  }, [showVideo]);

  // Older behaviour, for a video with no photo to show first:
  // lazy-mount the <video> only when it enters the viewport (with 200px lead).
  useEffect(() => {
    if (!isVideo || photoFirst || !containerRef.current) return;
    if (priority) {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [isVideo, photoFirst, priority]);

  // Autoplay (muted), with a fallback tap-to-play if the browser blocks it.
  useEffect(() => {
    const video = videoRef.current;
    if (photoFirst || !video || !isVisible || !autoPlay) return;

    const tryPlay = () => {
      const p = video.play();
      if (p !== undefined) {
        p.catch(() => setAutoplayFailed(true));
      }
    };

    if (video.readyState >= 2) {
      tryPlay();
    } else {
      video.addEventListener('canplay', tryPlay, { once: true });
      return () => video.removeEventListener('canplay', tryPlay);
    }
  }, [photoFirst, isVisible, resolvedSrc, autoPlay]);

  const handleTapPlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.play().then(() => setAutoplayFailed(false)).catch(() => {});
  }, []);

  if (!resolvedSrc || (hasError && !isVideo)) {
    return (
      <div
        className={`relative overflow-hidden bg-gray-200 flex items-center justify-center ${className}`}
        style={{ width, height }}
      >
        <span className="text-gray-400 text-xs">No Image</span>
      </div>
    );
  }

  if (hasError && isVideo) {
    return (
      <div
        className={`relative overflow-hidden bg-gray-100 flex flex-col items-center justify-center ${className}`}
        style={{ width, height }}
      >
        {/* Remix Icon "video-off-line", drawn inline because the self-hosted icon font (4.1.0) does not include it. */}
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className="mb-1 h-9 w-[1.875rem] flex-none text-gray-400"
        >
          <path d="M17 18.4142L21.1925 22.6067L22.6067 21.1925L2.80769 1.39349L1.39348 2.80771L2.58579 4.00001H2C1.44772 4.00001 1 4.44773 1 5.00001V19C1 19.5523 1.44772 20 2 20H16C16.5523 20 17 19.5523 17 19V18.4142ZM15 16.4142V18H3V6.00001H4.58579L15 16.4142ZM23 18.0397C23 18.2517 22.875 18.4176 22.7083 18.4943L21 16.786V8.84133L17 11.6413V12.786L15 10.786V6.00001H10.214L8.21402 4.00001H16C16.5523 4.00001 17 4.44773 17 5.00001V9.20001L22.2133 5.55073C22.5447 5.31876 23 5.55583 23 5.96034V18.0397Z" />
        </svg>
        <span className="text-gray-400 text-[10px]">Video unavailable</span>
      </div>
    );
  }

  if (photoFirst) {
    return (
      <div
        ref={containerRef}
        className={`relative overflow-hidden ${className}`}
        style={{ width, height }}
      >
        {!isLoaded && (
          <div className="absolute inset-0 bg-gray-200 animate-pulse z-10"></div>
        )}
        {/* The photo stays underneath the whole time, so the card is never empty. */}
        <Image
          src={posterSrc}
          alt={alt}
          fill
          sizes={sizes}
          unoptimized={stillDirect}
          className={`object-cover transition-opacity duration-300 ${
            isLoaded ? 'opacity-100' : 'opacity-0'
          }`}
          onLoad={handleLoad}
          onError={handleStillError}
          priority={priority}
          quality={75}
        />
        {showVideo && (
          <video
            ref={videoRef}
            src={resolvedSrc}
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden="true"
            tabIndex={-1}
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
              videoPlaying ? 'opacity-100' : 'opacity-0'
            }`}
            onPlaying={() => setVideoPlaying(true)}
            onError={() => setVideoFailed(true)}
          />
        )}
      </div>
    );
  }

  if (isVideo) {
    return (
      <div
        ref={containerRef}
        className={`relative overflow-hidden ${className}`}
        style={{ width, height }}
      >
        {!isLoaded && (
          <div className="absolute inset-0 bg-gray-200 animate-pulse z-10"></div>
        )}
        {isVisible && (
          <video
            ref={videoRef}
            src={resolvedSrc}
            muted
            autoPlay={autoPlay}
            loop
            playsInline
            controls={videoControls}
            preload="metadata"
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
              isLoaded ? 'opacity-100' : 'opacity-0'
            }`}
            onLoadedData={handleLoad}
            onError={handleError}
          />
        )}
        {isLoaded && autoplayFailed && (
          <button
            onClick={handleTapPlay}
            className="absolute inset-0 z-10 flex items-center justify-center bg-black/20"
            aria-label="Play video"
          >
            <span className="w-12 h-12 rounded-full bg-white/95 flex items-center justify-center shadow-lg">
              <i className="ri-play-fill text-slate-900 text-2xl"></i>
            </span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden ${className}`} style={{ width, height }}>
      {!isLoaded && (
        <div className="absolute inset-0 bg-gray-200 animate-pulse z-10"></div>
      )}
      <Image
        src={resolvedSrc}
        alt={alt}
        fill
        sizes={sizes}
        unoptimized={stillDirect}
        className={`object-cover transition-opacity duration-300 ${
          isLoaded ? 'opacity-100' : 'opacity-0'
        }`}
        onLoad={handleLoad}
        onError={handleStillError}
        priority={priority}
        quality={75}
      />
    </div>
  );
}
