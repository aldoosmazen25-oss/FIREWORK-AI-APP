import { useEffect, useState } from 'react';

export interface MobileViewportState {
  isMobile: boolean;
  isKeyboardOpen: boolean;
  viewportHeight: number;
}

const MOBILE_MEDIA_QUERY = '(max-width: 767px)';
const KEYBOARD_THRESHOLD_PX = 140;

/**
 * Tracks mobile breakpoint (< 768px) and soft-keyboard visibility via
 * `window.visualViewport` so fixed bottom navigation can yield cleanly
 * and chat composers stay positioned directly above the keyboard.
 */
export function useMobileKeyboard(): MobileViewportState {
  const [state, setState] = useState<MobileViewportState>(() => {
    if (typeof window === 'undefined') {
      return { isMobile: false, isKeyboardOpen: false, viewportHeight: 0 };
    }
    const vh = window.visualViewport?.height ?? window.innerHeight;
    return {
      isMobile: window.matchMedia(MOBILE_MEDIA_QUERY).matches,
      isKeyboardOpen: false,
      viewportHeight: Math.round(vh),
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia(MOBILE_MEDIA_QUERY);
    let baselineHeight = window.innerHeight;

    const update = () => {
      const isMobile = mq.matches;
      const layoutHeight = window.innerHeight;
      const vvHeight = window.visualViewport?.height ?? layoutHeight;
      // Refresh baseline when orientation changes or layout expands
      if (!isMobile || vvHeight > baselineHeight - 20 || Math.abs(layoutHeight - baselineHeight) > 220) {
        baselineHeight = Math.max(layoutHeight, vvHeight);
      }
      const delta = baselineHeight - vvHeight;
      const activeTag = document.activeElement?.tagName;
      const isInputFocused =
        activeTag === 'INPUT' ||
        activeTag === 'TEXTAREA' ||
        Boolean((document.activeElement as HTMLElement | null)?.isContentEditable);
      const isKeyboardOpen = isMobile && (delta > KEYBOARD_THRESHOLD_PX || (isInputFocused && delta > 80));

      setState((prev) => {
        const nextHeight = Math.round(vvHeight);
        if (
          prev.isMobile === isMobile &&
          prev.isKeyboardOpen === isKeyboardOpen &&
          Math.abs(prev.viewportHeight - nextHeight) < 2
        ) {
          return prev;
        }
        return {
          isMobile,
          isKeyboardOpen,
          viewportHeight: nextHeight,
        };
      });
    };

    update();
    const vv = window.visualViewport;
    mq.addEventListener('change', update);
    window.addEventListener('resize', update);
    window.addEventListener('focusin', update);
    window.addEventListener('focusout', update);
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);

    return () => {
      mq.removeEventListener('change', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('focusin', update);
      window.removeEventListener('focusout', update);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
    };
  }, []);

  return state;
}
