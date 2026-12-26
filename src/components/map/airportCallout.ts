import { METAR_LEGEND_ITEMS, METAR_UNKNOWN_COLOR } from '../../lib/altitudeColors';
import type { AirportStation, MetarReport } from '../../types/dispatch';
import { escapeHtml } from './constants';

type FltCat = MetarReport['fltCat'];
type WeatherIconKind = 'clear' | 'partly' | 'cloudy' | 'rain' | 'storm' | 'fog' | 'snow';

const FLIGHT_RULE_INFO: Record<FltCat, { title: string; summary: string; color: string }> = {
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

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(148, 163, 184, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getAirportCategoryColor(airport: AirportStation): string {
  const cat = airport.metar?.fltCat;
  const item = METAR_LEGEND_ITEMS.find((i) => i.code === cat);
  return item ? item.color : METAR_UNKNOWN_COLOR;
}

function getDerivedCeilingFt(metar?: MetarReport): number | null | undefined {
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

function getDominantCover(metar?: MetarReport): string | undefined {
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

function describeCondition(metar?: MetarReport): { label: string; icon: WeatherIconKind } {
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

function renderWeatherIconSvg(kind: WeatherIconKind): string {
  switch (kind) {
    case 'clear':
      return `<svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
        <g stroke="#f59e0b" stroke-width="4.5" stroke-linecap="round">
          <line x1="32" y1="6" x2="32" y2="12"/><line x1="32" y1="52" x2="32" y2="58"/>
          <line x1="6" y1="32" x2="12" y2="32"/><line x1="52" y1="32" x2="58" y2="32"/>
          <line x1="13.6" y1="13.6" x2="17.9" y2="17.9"/><line x1="46.1" y1="46.1" x2="50.4" y2="50.4"/>
          <line x1="50.4" y1="13.6" x2="46.1" y2="17.9"/><line x1="17.9" y1="46.1" x2="13.6" y2="50.4"/>
        </g>
        <circle cx="32" cy="32" r="14" fill="#fbbf24"/>
      </svg>`;
    case 'partly':
      return `<svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
        <g stroke="#f59e0b" stroke-width="4" stroke-linecap="round">
          <line x1="28" y1="8" x2="28" y2="13"/><line x1="28" y1="51" x2="28" y2="56"/>
          <line x1="4" y1="32" x2="9" y2="32"/><line x1="11" y1="15" x2="14.5" y2="18.5"/>
          <line x1="11" y1="49" x2="14.5" y2="45.5"/><line x1="45" y1="49" x2="41.5" y2="45.5"/>
        </g>
        <circle cx="28" cy="32" r="13" fill="#fbbf24"/>
        <path d="M36 27a9 9 0 0 1 17 2h1a6.5 6.5 0 0 1 0 13H35a7 7 0 0 1 1-14z" fill="#cbd5e1"/>
      </svg>`;
    case 'cloudy':
      return `<svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
        <path d="M18 46h29a10 10 0 0 0 1-19.9A13 13 0 0 0 22.8 22 9.5 9.5 0 0 0 18 46z" fill="#94a3b8"/>
        <path d="M14 50h27a8 8 0 0 0 1-15.9A11 11 0 0 0 20.5 31 8 8 0 0 0 14 50z" fill="#cbd5e1"/>
      </svg>`;
    case 'rain':
      return `<svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
        <path d="M16 39h31a9.5 9.5 0 0 0 1-18.9A12.5 12.5 0 0 0 23.5 16 9 9 0 0 0 16 39z" fill="#94a3b8"/>
        <g stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round">
          <line x1="22" y1="45" x2="19" y2="54"/>
          <line x1="33" y1="45" x2="30" y2="54"/>
          <line x1="44" y1="45" x2="41" y2="54"/>
        </g>
      </svg>`;
    case 'storm':
      return `<svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
        <path d="M16 36h31a9.5 9.5 0 0 0 1-18.9A12.5 12.5 0 0 0 23.5 13 9 9 0 0 0 16 36z" fill="#64748b"/>
        <polygon points="34,34 25,47 32,47 29,58 41,43 34,43" fill="#facc15"/>
      </svg>`;
    case 'fog':
      return `<svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
        <path d="M18 33h28a8 8 0 0 0 .8-15.9A11 11 0 0 0 25 14a8 8 0 0 0-7 19z" fill="#94a3b8"/>
        <g stroke="#cbd5e1" stroke-width="3.5" stroke-linecap="round">
          <line x1="14" y1="41" x2="50" y2="41"/>
          <line x1="18" y1="48" x2="46" y2="48"/>
          <line x1="22" y1="55" x2="42" y2="55"/>
        </g>
      </svg>`;
    case 'snow':
      return `<svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
        <path d="M16 38h31a9.5 9.5 0 0 0 1-18.9A12.5 12.5 0 0 0 23.5 15 9 9 0 0 0 16 38z" fill="#94a3b8"/>
        <g fill="#e2e8f0">
          <circle cx="22" cy="47" r="3"/><circle cx="32" cy="52" r="3"/><circle cx="42" cy="47" r="3"/>
        </g>
      </svg>`;
  }
}

function getCeilingMetric(metar?: MetarReport): { label: string; cat: FltCat; pct: number } {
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

function getVisibilityMetric(metar?: MetarReport): { label: string; cat: FltCat; pct: number } {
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

function renderSegmentedMeter(title: string, metric: { label: string; cat: FltCat; pct: number }): string {
  const dotColor = FLIGHT_RULE_INFO[metric.cat].color;
  const catText = metric.cat === 'UNKNOWN' ? '—' : metric.cat;
  const dotHtml =
    metric.cat === 'UNKNOWN'
      ? ''
      : `<span class="awx-gauge-dot" style="left:${metric.pct.toFixed(1)}%;border-color:${dotColor};"></span>`;

  return `<div class="awx-meter">
    <div class="awx-meter-label">${escapeHtml(title)}</div>
    <div class="awx-meter-val">${escapeHtml(metric.label)}</div>
    <div class="awx-gauge-track">
      <span class="awx-seg lifr"></span>
      <span class="awx-seg ifr"></span>
      <span class="awx-seg mvfr"></span>
      <span class="awx-seg vfr"></span>
      ${dotHtml}
    </div>
    <div class="awx-meter-cat" style="color:${dotColor};">${escapeHtml(catText)}</div>
  </div>`;
}

function renderWindTicks(kt: number | undefined): string {
  const total = 22;
  const active =
    typeof kt === 'number' && Number.isFinite(kt) && kt > 0
      ? Math.max(1, Math.min(total, Math.round((kt / 44) * total)))
      : 0;
  const ticks: string[] = [];
  for (let i = 0; i < total; i++) {
    let cls = 'awx-tick';
    if (i < active) {
      if (i >= 15) cls += ' high';
      else if (i >= 9) cls += ' mod';
      else cls += ' low';
    }
    ticks.push(`<span class="${cls}"></span>`);
  }
  return `<div class="awx-ticks" aria-hidden="true">${ticks.join('')}</div>`;
}

function formatReportTime(reportTime?: string): string | null {
  if (!reportTime) return null;
  const d = new Date(reportTime);
  if (Number.isNaN(d.getTime())) return null;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}Z`;
}

function formatAltimeter(altimHpa?: number): string {
  if (typeof altimHpa !== 'number' || !Number.isFinite(altimHpa)) return '—';
  const inHg = (altimHpa * 0.029529983).toFixed(2);
  return `${inHg} inHg`;
}

function formatDewpoint(dewpC?: number): string {
  if (typeof dewpC !== 'number' || !Number.isFinite(dewpC)) return '—';
  const f = Math.round((dewpC * 9) / 5 + 32);
  return `${f}°F (${Math.round(dewpC)}°C)`;
}

export function buildAirportCalloutHtml(
  airport: AirportStation,
  loadingMetar = false,
): string {
  const metar = airport.metar;
  const fltCat: FltCat = metar?.fltCat ?? 'UNKNOWN';
  const rule = FLIGHT_RULE_INFO[fltCat];
  const color = loadingMetar && !metar ? METAR_UNKNOWN_COLOR : rule.color;
  const catLabel = loadingMetar && !metar ? 'LOADING' : fltCat === 'UNKNOWN' ? 'NO METAR' : fltCat;
  const catBg = hexToRgba(color, 0.2);
  const catBorder = hexToRgba(color, 0.5);

  const iataHtml = airport.iata
    ? `<span class="awx-code-pill">${escapeHtml(airport.iata)}</span>`
    : '';
  const utcTime = formatReportTime(metar?.reportTime);
  const timeHtml = utcTime
    ? `<span class="awx-code-pill awx-time-pill">${escapeHtml(utcTime)}</span>`
    : '';

  const locationText = [airport.city, airport.country].filter(Boolean).join(', ');
  const subLine = locationText || `${airport.lat.toFixed(2)}°, ${airport.lon.toFixed(2)}°`;
  const dialogLabel = `${airport.icao} ${airport.name} airport weather details`;

  // Hero weather section
  const cond = describeCondition(metar);
  const hasTemp = typeof metar?.tempC === 'number' && Number.isFinite(metar.tempC);
  const tempF = hasTemp ? Math.round((metar!.tempC! * 9) / 5 + 32) : null;
  const tempC = hasTemp ? Math.round(metar!.tempC!) : null;

  const heroHtml = metar
    ? `<div class="awx-hero">
        <div class="awx-hero-left">
          <div class="awx-temp-row">
            <span class="awx-temp">${tempF !== null ? `${tempF}°F` : '—'}</span>
            ${tempC !== null ? `<span class="awx-temp-c">${tempC}°C</span>` : ''}
          </div>
          <div class="awx-condition">${escapeHtml(cond.label)}</div>
        </div>
        <div class="awx-hero-icon">${renderWeatherIconSvg(cond.icon)}</div>
      </div>`
    : `<div class="awx-empty">${loadingMetar ? 'Fetching live airport weather…' : 'No live METAR report available'}</div>`;

  // Flight rules card with dual segmented meters
  const ceilingMetric = getCeilingMetric(metar);
  const visibMetric = getVisibilityMetric(metar);
  const rulesSummary =
    metar?.fltCat === 'VFR' && cond.label !== 'Clear Skies' && cond.label !== 'Clear & Calm'
      ? `${cond.label} with good visibility`
      : rule.summary;

  const rulesHtml = metar
    ? `<div class="awx-rules-card">
        <div class="awx-rules-head">
          <span class="awx-rules-badge" style="background:${color};">${escapeHtml(catLabel)}</span>
          <span class="awx-rules-title" style="color:${color};">${escapeHtml(rule.title)}</span>
        </div>
        <div class="awx-rules-desc">${escapeHtml(rulesSummary)}</div>
        <div class="awx-meters-grid">
          ${renderSegmentedMeter('Cloud Ceiling', ceilingMetric)}
          ${renderSegmentedMeter('Visibility', visibMetric)}
        </div>
      </div>`
    : '';

  // Wind & Gusts row
  const windKt = metar?.windKt;
  const windMph = typeof windKt === 'number' && Number.isFinite(windKt) ? Math.round(windKt * 1.15078) : null;
  const windDir = typeof metar?.windDir === 'number' && Number.isFinite(metar.windDir) ? Math.round(metar.windDir) : null;
  const gustKt =
    typeof metar?.windGustKt === 'number' && Number.isFinite(metar.windGustKt)
      ? Math.round(metar.windGustKt)
      : null;
  const gustMph = gustKt !== null ? Math.round(gustKt * 1.15078) : null;

  const windValText =
    typeof windKt !== 'number' || !Number.isFinite(windKt)
      ? '—'
      : windKt === 0
        ? 'Calm'
        : `${Math.round(windKt)} KT`;
  const windSubText =
    windMph !== null && windKt! > 0
      ? `${windMph} mph${windDir !== null ? ` · ${String(windDir).padStart(3, '0')}°` : ' · VRB'}`
      : '';
  const dirArrowHtml =
    windDir !== null && (windKt ?? 0) > 0
      ? `<span class="awx-wind-compass" title="Wind from ${String(windDir).padStart(3, '0')}°">
          <svg viewBox="0 0 24 24" width="16" height="16" style="transform:rotate(${windDir + 180}deg);" aria-hidden="true">
            <path d="M12 3l5 14-5-3-5 3 5-14z" fill="currentColor"/>
          </svg>
        </span>`
      : '';

  const gustValText = gustKt !== null ? `${gustKt} KT` : 'None';
  const gustSubText = gustMph !== null ? `${gustMph} mph` : 'Steady';

  const windHtml = metar
    ? `<div class="awx-wind-grid">
        <div class="awx-wind-cell">
          <div class="awx-wind-top">
            <div>
              <div class="awx-meter-label">Wind</div>
              <div class="awx-wind-val">${escapeHtml(windValText)}${windSubText ? ` <span class="awx-wind-sub">${escapeHtml(windSubText)}</span>` : ''}</div>
            </div>
            ${dirArrowHtml}
          </div>
          ${renderWindTicks(windKt)}
        </div>
        <div class="awx-wind-cell">
          <div class="awx-wind-top">
            <div>
              <div class="awx-meter-label">Gusts</div>
              <div class="awx-wind-val">${escapeHtml(gustValText)} <span class="awx-wind-sub">${escapeHtml(gustSubText)}</span></div>
            </div>
          </div>
          ${renderWindTicks(gustKt ?? 0)}
        </div>
      </div>`
    : '';

  // Compact footer stats
  const runwayDisplay =
    airport.runwayMaxFt > 0 ? `${airport.runwayMaxFt.toLocaleString()} ft` : '—';
  const metaHtml = `<div class="awx-meta-row">
    <div class="awx-meta-cell">
      <span class="awx-meta-k">Runway</span>
      <span class="awx-meta-v">${escapeHtml(runwayDisplay)}</span>
    </div>
    <div class="awx-meta-cell">
      <span class="awx-meta-k">Dewpoint</span>
      <span class="awx-meta-v">${escapeHtml(formatDewpoint(metar?.dewpC))}</span>
    </div>
    <div class="awx-meta-cell">
      <span class="awx-meta-k">Pressure</span>
      <span class="awx-meta-v">${escapeHtml(formatAltimeter(metar?.altimHpa))}</span>
    </div>
  </div>`;

  // Collapsible raw METAR string for dispatchers
  const rawHtml = metar?.rawOb?.trim()
    ? `<details class="awx-raw-details">
        <summary class="awx-raw-summary">
          <span>Raw METAR</span>
          <span class="awx-raw-hint">Show / Hide</span>
        </summary>
        <div class="airport-callout-raw-code">${escapeHtml(metar.rawOb.trim())}</div>
      </details>`
    : '';

  return `<div class="airport-callout" role="dialog" aria-label="${escapeHtml(dialogLabel)}">
    <div class="airport-callout-header">
      <div class="airport-callout-codes">
        ${iataHtml}
        <span class="awx-code-pill awx-code-icao">${escapeHtml(airport.icao)}</span>
        ${timeHtml}
        ${!metar ? `<span class="airport-callout-cat" style="background:${catBg};border-color:${catBorder};color:${color};">${escapeHtml(catLabel)}</span>` : ''}
      </div>
      <button
        type="button"
        class="airport-callout-close"
        aria-label="Close airport callout"
        title="Close"
      >×</button>
    </div>
    <div class="airport-callout-name">${escapeHtml(airport.name)}</div>
    <div class="airport-callout-sub">${escapeHtml(subLine)}</div>
    ${heroHtml}
    ${rulesHtml}
    ${windHtml}
    ${metaHtml}
    ${rawHtml}
  </div>`;
}
