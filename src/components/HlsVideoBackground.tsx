import React, { useEffect, useRef, useState } from 'react';
import { isHlsStreamUrl, resolveHlsPlaybackMode } from '../utils/hls';

interface HlsVideoBackgroundProps {
  /** Optional HLS (.m3u8) stream URL. Falls back seamlessly to static cinematic imagery if omitted or unavailable. */
  src?: string;
  /** High-resolution local static fallback backdrop rendered immediately and on reduced-motion / load failure. */
  fallbackImage: string;
}

export function HlsVideoBackground({ src, fallbackImage }: HlsVideoBackgroundProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [streamFailed, setStreamFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    setVideoReady(false);
    setStreamFailed(false);

    if (!src || reducedMotion || !isHlsStreamUrl(src)) {
      return;
    }

    let cancelled = false;
    let destroyHls: (() => void) | null = null;

    const tryPlay = () => {
      if (cancelled || !video) return;
      video.play().catch(() => {
        // Autoplay blocked — keep crisp static fallback visible
      });
    };

    const nativeSupported = Boolean(video.canPlayType('application/vnd.apple.mpegurl'));

    if (nativeSupported) {
      const mode = resolveHlsPlaybackMode({
        url: src,
        reducedMotion,
        nativeHlsSupported: true,
        hlsJsSupported: false,
      });
      if (mode === 'native') {
        video.src = src;
        video.load();
        tryPlay();
      }
    } else {
      // Dynamically load hls.js only when an .m3u8 stream is actually provided on non-Safari browsers
      import('hls.js')
        .then(({ default: Hls }) => {
          if (cancelled) return;
          const mode = resolveHlsPlaybackMode({
            url: src,
            reducedMotion,
            nativeHlsSupported: false,
            hlsJsSupported: Hls.isSupported(),
          });
          if (mode !== 'hls.js') return;

          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            capLevelToPlayerSize: true,
            maxBufferLength: 18,
            backBufferLength: 12,
          });

          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            tryPlay();
          });

          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal) {
              setStreamFailed(true);
              setVideoReady(false);
              hls.destroy();
            }
          });

          hls.loadSource(src);
          hls.attachMedia(video);
          destroyHls = () => hls.destroy();
        })
        .catch(() => {
          if (!cancelled) {
            setStreamFailed(true);
            setVideoReady(false);
          }
        });
    }

    return () => {
      cancelled = true;
      destroyHls?.();
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [src, reducedMotion]);

  const showVideo = Boolean(src) && !reducedMotion && !streamFailed;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#080D16]"
      aria-hidden="true"
    >
      {/* Instantaneous Static Architectural Fallback Backdrop */}
      <img
        src={fallbackImage}
        alt=""
        referrerPolicy="no-referrer"
        className="h-full w-full object-cover object-center opacity-80 select-none"
      />

      {/* Full-Viewport HLS Video Layer (Crossfades in smoothly once playing) */}
      {showVideo && (
        <video
          ref={videoRef}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          onPlaying={() => setVideoReady(true)}
          onError={() => {
            setStreamFailed(true);
            setVideoReady(false);
          }}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Measured Midnight Navy Readability Scrim */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(105deg, rgba(8, 13, 22, 0.58) 0%, rgba(8, 13, 22, 0.78) 48%, rgba(8, 13, 22, 0.94) 100%)',
        }}
      />

      {/* Subtle Bottom & Top Edge Vignette */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(18, 14, 12, 0.65) 0%, rgba(18, 14, 12, 0.14) 24%, rgba(18, 14, 12, 0.22) 76%, rgba(18, 14, 12, 0.8) 100%)',
        }}
      />
    </div>
  );
}
