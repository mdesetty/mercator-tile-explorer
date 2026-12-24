import { useEffect, useState } from 'react';

/**
 * Tracks whether the viewport width is at or below `maxWidth` pixels
 * using `window.matchMedia` with safe SSR fallback.
 */
export function useIsMobile(maxWidth = 860): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(`(max-width: ${maxWidth}px)`).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia(`(max-width: ${maxWidth}px)`);
    const update = (event: MediaQueryListEvent | MediaQueryList) => {
      setIsMobile(event.matches);
    };

    update(mql);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', update);
      return () => mql.removeEventListener('change', update);
    }

    // Legacy Safari fallback
    mql.addListener(update);
    return () => mql.removeListener(update);
  }, [maxWidth]);

  return isMobile;
}
