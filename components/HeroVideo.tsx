'use client';

import { useEffect, useRef } from 'react';

export default function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;

    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');

    const tryPlay = () => {
      const play = video.play();
      if (play) play.catch(() => {});
    };

    tryPlay();
    video.addEventListener('loadeddata', tryPlay);
    video.addEventListener('canplay', tryPlay);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tryPlay();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      video.removeEventListener('loadeddata', tryPlay);
      video.removeEventListener('canplay', tryPlay);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return (
    <>
      {/* The still picture sits under the video and shows until the first
          frame is ready. Phones get the 800px copy, wider screens the 1280px. */}
      <picture>
        <source media="(min-width: 768px)" srcSet="/hero-poster-1280.webp" type="image/webp" />
        <source srcSet="/hero-poster-800.webp" type="image/webp" />
        <img
          src="/hero_home_poster.jpg"
          alt=""
          aria-hidden="true"
          width={1280}
          height={720}
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
      </picture>
      <video
        ref={ref}
        className="absolute inset-0 h-full w-full object-cover object-center"
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        aria-label="Students shopping on the KTU MARKET campus marketplace"
      >
        {/* Order matters: the browser takes the first source that fits.
            Wide screens get the 720p file, phones fall through to the 480p one. */}
        <source media="(min-width: 768px)" src="/hero.mp4" type="video/mp4" />
        <source src="/hero-480.mp4" type="video/mp4" />
      </video>
    </>
  );
}
