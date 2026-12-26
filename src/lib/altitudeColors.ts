import type { ExpressionSpecification } from 'maplibre-gl';

export interface AltitudeColorStop {
  ft: number;
  label: string;
  color: string;
}

export const GROUND_COLOR = '#94a3b8';

export const ALTITUDE_COLOR_STOPS: AltitudeColorStop[] = [
  { ft: 0, label: '0', color: '#f97316' },
  { ft: 2000, label: '2k', color: '#facc15' },
  { ft: 6000, label: '6k', color: '#84cc16' },
  { ft: 10000, label: '10k', color: '#22c55e' },
  { ft: 20000, label: '20k', color: '#06b6d4' },
  { ft: 30000, label: '30k', color: '#3b82f6' },
  { ft: 40000, label: '40k', color: '#8b5cf6' },
  { ft: 45000, label: '45k+', color: '#ec4899' },
];

export const ALTITUDE_GRADIENT_CSS = `linear-gradient(to right, ${ALTITUDE_COLOR_STOPS.map(
  (s) => s.color,
).join(', ')})`;

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Returns the interpolated RGB hex color matching the map's altitude color scale.
 */
export function getAltitudeColor(altitudeFt: number): string {
  if (!Number.isFinite(altitudeFt) || altitudeFt < 100) return GROUND_COLOR;
  const first = ALTITUDE_COLOR_STOPS[0];
  const last = ALTITUDE_COLOR_STOPS[ALTITUDE_COLOR_STOPS.length - 1];
  if (altitudeFt <= first.ft) return first.color;
  if (altitudeFt >= last.ft) return last.color;

  for (let i = 0; i < ALTITUDE_COLOR_STOPS.length - 1; i++) {
    const a = ALTITUDE_COLOR_STOPS[i];
    const b = ALTITUDE_COLOR_STOPS[i + 1];
    if (altitudeFt >= a.ft && altitudeFt <= b.ft) {
      const t = (altitudeFt - a.ft) / (b.ft - a.ft);
      const [r1, g1, b1] = parseHexRgb(a.color);
      const [r2, g2, b2] = parseHexRgb(b.color);
      return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
    }
  }
  return last.color;
}

/**
 * Builds the MapLibre interpolate expression coloring aircraft icons by altitude in feet.
 */
export function buildAltitudeColorExpression(): ExpressionSpecification {
  return [
    'case',
    ['<', ['coalesce', ['get', 'altitudeFt'], 0], 100],
    GROUND_COLOR,
    [
      'interpolate',
      ['linear'],
      ['coalesce', ['get', 'altitudeFt'], 0],
      0,
      '#f97316',
      2000,
      '#facc15',
      6000,
      '#84cc16',
      10000,
      '#22c55e',
      20000,
      '#06b6d4',
      30000,
      '#3b82f6',
      40000,
      '#8b5cf6',
      45000,
      '#ec4899',
    ],
  ];
}

export interface MetarLegendItem {
  code: 'VFR' | 'MVFR' | 'IFR' | 'LIFR';
  color: string;
  shortMeaning: string;
  description: string;
}

export const METAR_UNKNOWN_COLOR = '#94a3b8';

export const METAR_LEGEND_ITEMS: MetarLegendItem[] = [
  {
    code: 'VFR',
    color: '#22c55e',
    shortMeaning: 'Clear (>3k ft)',
    description: 'Visual Flight Rules: ceiling > 3,000 ft and visibility > 5 SM',
  },
  {
    code: 'MVFR',
    color: '#38bdf8',
    shortMeaning: 'Marginal (1–3k)',
    description: 'Marginal VFR: ceiling 1,000–3,000 ft or visibility 3–5 SM',
  },
  {
    code: 'IFR',
    color: '#ef4444',
    shortMeaning: 'Low (<1k ft)',
    description: 'Instrument Flight Rules: ceiling 500–999 ft or visibility 1–3 SM',
  },
  {
    code: 'LIFR',
    color: '#e879f9',
    shortMeaning: 'Very low (<500)',
    description: 'Low IFR: ceiling < 500 ft or visibility < 1 SM',
  },
];
