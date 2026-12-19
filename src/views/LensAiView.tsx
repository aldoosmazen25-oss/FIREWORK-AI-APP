import React from 'react';
import { LensPanel } from '../components/LensPanel';
import { useMobileKeyboard } from '../hooks/useMobileKeyboard';

export function LensAiView() {
  const { isMobile, isKeyboardOpen, viewportHeight } = useMobileKeyboard();

  // On mobile, size strictly to the live visualViewport so the composer
  // always stays above the soft keyboard and above the 60px bottom nav bar.
  const mobileStyle: React.CSSProperties | undefined = isMobile
    ? {
        height: isKeyboardOpen
          ? viewportHeight > 0
            ? `calc(${viewportHeight}px - 54px - env(safe-area-inset-top, 0px))`
            : 'calc(100dvh - 54px - env(safe-area-inset-top, 0px))'
          : 'calc(100dvh - 54px - env(safe-area-inset-top, 0px) - 60px - env(safe-area-inset-bottom, 0px))',
      }
    : undefined;

  return (
    <div
      style={mobileStyle}
      className="flex flex-col overflow-hidden bg-surface md:h-[calc(100vh-8.25rem)] md:min-h-[560px] md:rounded-lg md:border md:border-line"
    >
      <LensPanel />
    </div>
  );
}
