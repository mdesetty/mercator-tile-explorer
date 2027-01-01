import type { BasemapTheme, FlightSelectionStyle } from '../types/dispatch';

const PREFS_KEY = 'aerodispatch.prefs.v1';

export interface SavedPrefs {
  theme?: BasemapTheme;
  carriers?: string[];
  includeAll?: boolean;
  showGrid?: boolean;
  showTileLabels?: boolean;
  showSigmets?: boolean;
  showRadar?: boolean;
  showAirports?: boolean;
  showTileCard?: boolean;
  showAltitudeLegend?: boolean;
  flightSelectionStyle?: FlightSelectionStyle;
}

export function loadPrefs(): SavedPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as SavedPrefs;
  } catch {
    return {};
  }
}

export function savePrefs(payload: SavedPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}
