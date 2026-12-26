import { METAR_LEGEND_ITEMS, METAR_UNKNOWN_COLOR } from '../../lib/altitudeColors';
import type { AirportStation, MetarReport } from '../../types/dispatch';
import { escapeHtml } from './constants';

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

function getAirportCategoryDesc(airport: AirportStation): string {
  const cat = airport.metar?.fltCat;
  const item = METAR_LEGEND_ITEMS.find((i) => i.code === cat);
  return item ? item.description : 'No current METAR report available';
}

function formatWind(metar?: MetarReport): string {
  if (!metar) return '—';
  const kt = metar.windKt;
  if (typeof kt !== 'number' || !Number.isFinite(kt)) return '—';
  if (kt === 0) return 'Calm';
  const dir =
    typeof metar.windDir === 'number' && Number.isFinite(metar.windDir)
      ? `${String(Math.round(metar.windDir)).padStart(3, '0')}°`
      : 'VRB';
  const gust =
    typeof metar.windGustKt === 'number' && Number.isFinite(metar.windGustKt) && metar.windGustKt > kt
      ? `G${Math.round(metar.windGustKt)}`
      : '';
  return `${dir} ${Math.round(kt)}${gust} kt`;
}

function formatVisibility(metar?: MetarReport): string {
  if (!metar || typeof metar.visibSm !== 'number' || !Number.isFinite(metar.visibSm)) return '—';
  if (metar.visibSm >= 10) return '10+ SM';
  return `${Number.isInteger(metar.visibSm) ? metar.visibSm : metar.visibSm.toFixed(1)} SM`;
}

function formatTemp(metar?: MetarReport): string {
  if (!metar || typeof metar.tempC !== 'number' || !Number.isFinite(metar.tempC)) return '—';
  const c = Math.round(metar.tempC);
  const f = Math.round((metar.tempC * 9) / 5 + 32);
  return `${c}°C / ${f}°F`;
}

function formatUtcTime(reportTime?: string): string | null {
  if (!reportTime) return null;
  const d = new Date(reportTime);
  if (Number.isNaN(d.getTime())) return null;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}Z`;
}

export function buildAirportCalloutHtml(
  airport: AirportStation,
  loadingMetar = false,
): string {
  const color = getAirportCategoryColor(airport);
  const desc =
    !airport.metar && loadingMetar
      ? 'Fetching live METAR report'
      : getAirportCategoryDesc(airport);
  const catLabel =
    airport.metar?.fltCat && airport.metar.fltCat !== 'UNKNOWN'
      ? airport.metar.fltCat
      : loadingMetar
        ? 'LOADING'
        : 'NO METAR';
  const catBg = hexToRgba(color, 0.2);
  const catBorder = hexToRgba(color, 0.55);

  const iataHtml = airport.iata
    ? `<span class="airport-callout-iata">${escapeHtml(airport.iata)}</span>`
    : '';
  const coords = `${airport.lat.toFixed(2)}°, ${airport.lon.toFixed(2)}°`;
  const subText = [airport.city, airport.country].filter(Boolean).join(', ');
  const subLine = subText ? `${subText} · ${coords}` : coords;

  const wxHtml = airport.metar?.wxString?.trim()
    ? `<div class="airport-callout-wx">Wx: ${escapeHtml(airport.metar.wxString.trim())}</div>`
    : '';

  const utcTime = formatUtcTime(airport.metar?.reportTime);
  const metarHtml = airport.metar?.rawOb?.trim()
    ? `<div class="airport-callout-raw">
        <div class="airport-callout-raw-head">
          <span>METAR</span>
          ${utcTime ? `<span>${escapeHtml(utcTime)}</span>` : ''}
        </div>
        <div class="airport-callout-raw-code">${escapeHtml(airport.metar.rawOb.trim())}</div>
      </div>`
    : `<div class="airport-callout-empty">${loadingMetar ? 'Loading live METAR…' : 'No live METAR report available'}</div>`;

  const runwayDisplay =
    airport.runwayMaxFt > 0 ? `${airport.runwayMaxFt.toLocaleString()} ft` : '—';
  const dialogLabel = `${airport.icao} ${airport.name} airport details`;

  return `<div class="airport-callout" role="dialog" aria-label="${escapeHtml(dialogLabel)}">
    <div class="airport-callout-header">
      <div class="airport-callout-codes">
        <span class="airport-callout-icao">${escapeHtml(airport.icao)}</span>
        ${iataHtml}
        <span
          class="airport-callout-cat"
          style="background:${catBg};border-color:${catBorder};color:${color};"
          title="${escapeHtml(desc)}"
        >${escapeHtml(catLabel)}</span>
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
    <div class="airport-callout-grid">
      <div class="airport-callout-cell">
        <div class="airport-callout-key">Wind</div>
        <div class="airport-callout-val">${escapeHtml(formatWind(airport.metar))}</div>
      </div>
      <div class="airport-callout-cell">
        <div class="airport-callout-key">Visibility</div>
        <div class="airport-callout-val">${escapeHtml(formatVisibility(airport.metar))}</div>
      </div>
      <div class="airport-callout-cell">
        <div class="airport-callout-key">Temp</div>
        <div class="airport-callout-val">${escapeHtml(formatTemp(airport.metar))}</div>
      </div>
      <div class="airport-callout-cell">
        <div class="airport-callout-key">Max Runway</div>
        <div class="airport-callout-val">${escapeHtml(runwayDisplay)}</div>
      </div>
    </div>
    ${wxHtml}
    ${metarHtml}
  </div>`;
}
