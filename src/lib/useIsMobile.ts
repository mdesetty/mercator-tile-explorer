import { useEffect, useState } from 'react';

/**
 * Matches narrow viewports (portrait phones) OR short touch-first landscape
 * viewports (phones rotated horizontally, typically 844-956px x 375-440px).
 * Desktop windows and tablets in landscape stay on the desktop layout.
 */
export const MOBILE_MEDIA_QUERY =
  '(max-width: 860px), ((max-height: 500px) and (pointer: coarse) and (orientation: landscape))';

export const MOBILE_LANDSCAPE_QUERY =
  '(max-height: 500px) and (pointer: coarse) and (orientation: landscape)';

function matchesQuery(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(query).matches;
}

export function isMobileViewport(): boolean {
  return matchesQuery(MOBILE_MEDIA_QUERY);
}

export function isMobileLandscapeViewport(): boolean {
  return matchesQuery(MOBILE_LANDSCAPE_QUERY);
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => matchesQuery(query));

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia(query);
    const update = (event: MediaQueryListEvent | MediaQueryList) => {
      setMatches(event.matches);
    };

    update(mql);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', update);
      return () => mql.removeEventListener('change', update);
    }

    // Legacy Safari fallback
    mql.addListener(update);
    return () => mql.removeListener(update);
  }, [query]);

  return matches;
}

/**
 * Tracks whether the app should render the mobile bottom-sheet layout.
 */
export function useIsMobile(): boolean {
  return useMediaQuery(MOBILE_MEDIA_QUERY);
}

/**
 * Tracks whether the viewport is a short touch-first phone in landscape mode.
 */
export function useIsMobileLandscape(): boolean {
  return useMediaQuery(MOBILE_LANDSCAPE_QUERY);
}

