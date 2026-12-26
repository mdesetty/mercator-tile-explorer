import { METAR_LEGEND_ITEMS, METAR_UNKNOWN_COLOR } from './altitudeColors';
import type { AirportStation, MetarReport } from '../types/dispatch';

export type FltCat = MetarReport['fltCat'];
export type WeatherIconKind = 'clear' | 'partly' | 'cloudy' | 'rain' | 'storm' | 'fog' | 'snow';
export type WindTickLevel = 'none' | 'low' | 'mod' | 'high';

export const FLIGHT_RULE_INFO: Record<FltCat, { title: string; summary: string; color: string }> = {
  VFR: {
    title: 'Visual Flight Rules',
    summary: 'Skies are clear with good visibility',
    color: '#22c55e',
  },
  MVFR: {
    title: 'Marginal Visual Flight Rules',
    summary: 'Lower clouds or reduced visibility nearby',
    color: '#3b82f6',
  },
  IFR: {
    title: 'Instrument Flight Rules',
    summary: 'Low ceiling or poor visibility reported',
    color: '#ef4444',
  },
  LIFR: {
    title: 'Low Instrument Flight Rules',
    summary: 'Very low ceiling or dense fog reported',
    color: '#d946ef',
  },
  UNKNOWN: {
    title: 'Weather Unavailable',
    summary: 'No current METAR report available',
    color: METAR_UNKNOWN_COLOR,
  },
};

const WX_CODE_LABELS: Record<string, string> = {
  TS: 'Thunderstorm',
  SH: 'Showers',
  FZ: 'Freezing',
  BL: 'Blowing',
  DR: 'Drifting',
  MI: 'Shallow',
  PR: 'Partial',
  BC: 'Patches',
  RA: 'Rain',
  DZ: 'Drizzle',
  SN: 'Snow',
  SG: 'Snow Grains',
  PL: 'Ice Pellets',
  GR: 'Hail',
  GS: 'Small Hail',
  BR: 'Mist',
  FG: 'Fog',
  HZ: 'Haze',
  FU: 'Smoke',
  DU: 'Dust',
  SA: 'Sand',
  SQ: 'Squall',
  VA: 'Volcanic Ash',
  FC: 'Funnel Cloud',
  UP: 'Precipitation',
};

const SKY_COVER_LABELS: Record<string, string> = {
  SKC: 'Clear Skies',
  CLR: 'Clear Skies',
  CAVOK: 'Clear & Calm',
  FEW: 'Few Clouds',
  SCT: 'Scattered Clouds',
  BKN: 'Mostly Cloudy',
  OVC: 'Overcast',
  VV: 'Obscured Sky',
};

const SKY_RANK: Record<string, number> = {
  SKC: 0,
  CLR: 0,
  CAVOK: 0,
  FEW: 1,
  SCT: 2,
  BKN: 3,
  OVC: 4,
  VV: 5,
};

export function getAirportCategoryColor(airport: AirportStation): string {
  const cat = airport.metar?.fltCat;
  const item = METAR_LEGEND_ITEMS.find((i) => i.code === cat);
  return item ? item.color : METAR_UNKNOWN_COLOR;
}

function getDerivedCeilingFt(metar?: MetarReport | null): number | null | undefined {
  if (!metar) return undefined;
  if (metar.ceilingFt !== undefined) return metar.ceilingFt;
  if (!metar.rawOb) return undefined;
  const matches = [...metar.rawOb.matchAll(/\b(?:BKN|OVC|VV)(\d{3})/g)];
  if (matches.length === 0) {
    if (/\b(?:CLR|SKC|CAVOK|FEW\d{3}|SCT\d{3})\b/.test(metar.rawOb)) return null;
    return undefined;
  }
  let lowest = Infinity;
  for (const m of matches) {
    const ft = Number.parseInt(m[1], 10) * 100;
    if (Number.isFinite(ft) && ft < lowest) lowest = ft;
  }
  return Number.isFinite(lowest) ? lowest : undefined;
}

function getDominantCover(metar?: MetarReport | null): string | undefined {
  if (!metar) return undefined;
  if (metar.cover) return metar.cover;
  if (Array.isArray(metar.clouds) && metar.clouds.length > 0) {
    let best: string | undefined;
    let bestRank = -1;
    for (const c of metar.clouds) {
      const rank = SKY_RANK[c.cover] ?? -1;
      if (rank > bestRank) {
        bestRank = rank;
        best = c.cover;
      }
    }
    if (best) return best;
  }
  if (!metar.rawOb) return undefined;
  const tokens = [...metar.rawOb.matchAll(/\b(SKC|CLR|CAVOK|FEW|SCT|BKN|OVC|VV)(?:\d{3})?\b/g)];
  let best: string | undefined;
  let bestRank = -1;
  for (const t of tokens) {
    const rank = SKY_RANK[t[1]] ?? -1;
    if (rank > bestRank) {
      bestRank = rank;
      best = t[1];
    }
  }
  return best;
}

function decodeWxToken(token: string): string {
  let s = token.trim().toUpperCase();
  if (!s) return '';
  let prefix = '';
  if (s.startsWith('VC')) {
    prefix = 'Nearby ';
    s = s.slice(2);
  } else if (s.startsWith('+')) {
    prefix = 'Heavy ';
    s = s.slice(1);
  } else if (s.startsWith('-')) {
    prefix = 'Light ';
    s = s.slice(1);
  }
  const parts: string[] = [];
  for (let i = 0; i < s.length; i += 2) {
    const code = s.slice(i, i + 2);
    if (WX_CODE_LABELS[code]) parts.push(WX_CODE_LABELS[code]);
  }
  if (parts.length === 0) return token;
  return `${prefix}${parts.join(' ')}`;
}

export function describeCondition(metar?: MetarReport | null): {
  label: string;
  icon: WeatherIconKind;
} {
  if (!metar) return { label: 'No Report', icon: 'cloudy' };
  const wxRaw = (metar.wxString || '').trim().toUpperCase();
  const cover = getDominantCover(metar);

  let icon: WeatherIconKind = 'clear';
  if (wxRaw.includes('TS')) icon = 'storm';
  else if (wxRaw.includes('SN') || wxRaw.includes('PL') || wxRaw.includes('SG')) icon = 'snow';
  else if (wxRaw.includes('RA') || wxRaw.includes('DZ') || wxRaw.includes('SH') || wxRaw.includes('GR')) icon = 'rain';
  else if (wxRaw.includes('FG') || wxRaw.includes('BR') || wxRaw.includes('HZ') || wxRaw.includes('FU')) icon = 'fog';
  else if (cover === 'OVC' || cover === 'BKN' || cover === 'VV') icon = 'cloudy';
  else if (cover === 'FEW' || cover === 'SCT') icon = 'partly';

  if (wxRaw) {
    const decoded = wxRaw
      .split(/\s+/)
      .slice(0, 2)
      .map(decodeWxToken)
      .filter(Boolean)
      .join(' & ');
    if (decoded) return { label: decoded, icon };
  }

  if (cover && SKY_COVER_LABELS[cover]) {
    return { label: SKY_COVER_LABELS[cover], icon };
  }

  return { label: 'Fair Weather', icon };
}

export function getCeilingMetric(metar?: MetarReport | null): {
  label: string;
  cat: FltCat;
  pct: number;
} {
  const ceilingFt = getDerivedCeilingFt(metar);
  if (ceilingFt === undefined) return { label: '—', cat: 'UNKNOWN', pct: 0 };
  if (ceilingFt === null) return { label: 'None', cat: 'VFR', pct: 96 };
  const label = `${Math.round(ceilingFt).toLocaleString()} FT`;
  if (ceilingFt < 500) {
    return { label, cat: 'LIFR', pct: Math.max(4, Math.min(23, (ceilingFt / 500) * 25)) };
  }
  if (ceilingFt < 1000) {
    return { label, cat: 'IFR', pct: 25 + ((ceilingFt - 500) / 500) * 23 };
  }
  if (ceilingFt <= 3000) {
    return { label, cat: 'MVFR', pct: 50 + ((ceilingFt - 1000) / 2000) * 23 };
  }
  const vfrRatio = Math.min(1, (ceilingFt - 3000) / 9000);
  return { label, cat: 'VFR', pct: 75 + vfrRatio * 22 };
}

export function getVisibilityMetric(metar?: MetarReport | null): {
  label: string;
  cat: FltCat;
  pct: number;
} {
  const v = metar?.visibSm;
  if (typeof v !== 'number' || !Number.isFinite(v)) return { label: '—', cat: 'UNKNOWN', pct: 0 };
  const label = v >= 10 ? '10+ MI' : `${Number.isInteger(v) ? v : v.toFixed(1)} MI`;
  if (v < 1) {
    return { label, cat: 'LIFR', pct: Math.max(4, Math.min(23, v * 25)) };
  }
  if (v < 3) {
    return { label, cat: 'IFR', pct: 25 + ((v - 1) / 2) * 23 };
  }
  if (v <= 5) {
    return { label, cat: 'MVFR', pct: 50 + ((v - 3) / 2) * 23 };
  }
  const vfrRatio = Math.min(1, (v - 5) / 5);
  return { label, cat: 'VFR', pct: 75 + vfrRatio * 22 };
}

export function getWindTickLevels(kt: number | undefined): WindTickLevel[] {
  const total = 22;
  const active =
    typeof kt === 'number' && Number.isFinite(kt) && kt > 0
      ? Math.max(1, Math.min(total, Math.round((kt / 44) * total)))
      : 0;
  const levels: WindTickLevel[] = [];
  for (let i = 0; i < total; i++) {
    if (i < active) {
      if (i >= 15) levels.push('high');
      else if (i >= 9) levels.push('mod');
      else levels.push('low');
    } else {
      levels.push('none');
    }
  }
  return levels;
}

export function formatReportTime(reportTime?: string): string | null {
  if (!reportTime) return null;
  const d = new Date(reportTime);
  if (Number.isNaN(d.getTime())) return null;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}Z`;
}

export function formatAltimeter(altimHpa?: number): string {
  if (typeof altimHpa !== 'number' || !Number.isFinite(altimHpa)) return '—';
  const inHg = (altimHpa * 0.029529983).toFixed(2);
  return `${inHg} inHg`;
}

export function formatDewpoint(dewpC?: number): string {
  if (typeof dewpC !== 'number' || !Number.isFinite(dewpC)) return '—';
  const f = Math.round((dewpC * 9) / 5 + 32);
  return `${f}°F (${Math.round(dewpC)}°C)`;
}
