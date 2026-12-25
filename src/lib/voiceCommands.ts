import type { OpsMode, SimulatorScenarioId, TrackableAsset } from '../types/dispatch';

export type DispatchCommandIntent =
  | { type: 'focus-flight'; flight: TrackableAsset; summary: string }
  | { type: 'filter-carrier'; carrierIcao: string | 'ALL'; summary: string }
  | { type: 'toggle-alerts-only'; enabled: boolean; summary: string }
  | { type: 'toggle-overlay'; overlay: 'radar' | 'sigmets' | 'airports' | 'grid'; enabled: boolean; summary: string }
  | { type: 'switch-mode'; mode: OpsMode; scenarioId?: SimulatorScenarioId; summary: string }
  | { type: 'return-globe'; summary: string }
  | { type: 'action-reroute'; summary: string }
  | { type: 'action-divert'; summary: string }
  | { type: 'search-location'; query: string; summary: string };

const SPOKEN_AIRLINE_ALIASES: Record<string, string> = {
  united: 'UAL',
  delta: 'DAL',
  american: 'AAL',
  southwest: 'SWA',
  jetblue: 'JBU',
  'jet blue': 'JBU',
  alaska: 'ASA',
  british: 'BAW',
  'british airways': 'BAW',
  speedbird: 'BAW',
  lufthansa: 'DLH',
  'air france': 'AFR',
  klm: 'KLM',
  'air canada': 'ACA',
  emirates: 'UAE',
  qatar: 'QTR',
  singapore: 'SIA',
  qantas: 'QFA',
  fedex: 'FDX',
  ups: 'UPS',
};

function normalizeSpokenCallsign(input: string): string {
  let text = input.trim().toLowerCase();
  // Replace spoken airline names with ICAO prefixes ("united 418" -> "ual418")
  for (const [alias, icao] of Object.entries(SPOKEN_AIRLINE_ALIASES)) {
    const regex = new RegExp(`\\b${alias}\\b`, 'gi');
    text = text.replace(regex, icao);
  }
  return text.replace(/[^a-z0-9]/gi, '').toUpperCase();
}

function matchModeOrActionIntent(lower: string): DispatchCommandIntent | null {
  if (
    /\b(return|back|reset|go)\b.*\b(globe|world)\b/.test(lower) ||
    lower === 'globe' ||
    lower === '3d globe' ||
    lower === 'world view'
  ) {
    return { type: 'return-globe', summary: 'Returning to 3D Globe fleet view' };
  }
  if (/\b(storm|convective|thunderstorm|weather cell)\b.*\b(sim|scenario|mode)\b/.test(lower) || lower === 'storm scenario') {
    return {
      type: 'switch-mode',
      mode: 'simulator',
      scenarioId: 'convective-storm',
      summary: 'Launching Convective Storm & Reroute simulator',
    };
  }
  if (/\b(holding|fuel|ground stop)\b.*\b(sim|scenario|mode)\b/.test(lower) || lower === 'holding scenario') {
    return {
      type: 'switch-mode',
      mode: 'simulator',
      scenarioId: 'holding-fuel',
      summary: 'Launching Holding Pattern & Fuel Escalation simulator',
    };
  }
  if (/\b(start|open|switch to|enable)\b.*\bsimulator\b/.test(lower) || lower === 'simulator') {
    return { type: 'switch-mode', mode: 'simulator', summary: 'Switched to Scenario Simulator mode' };
  }
  if (/\b(live|ads-b|adsb)\b.*\b(mode|feed|flights)\b/.test(lower) || lower === 'live mode' || lower === 'live') {
    return { type: 'switch-mode', mode: 'live', summary: 'Switched to Live ADS-B mode' };
  }
  if (/^(suggest\s+)?reroute(\s+flight)?$/.test(lower)) {
    return { type: 'action-reroute', summary: 'Computing weather detour reroute' };
  }
  if (/^divert(\s+to\s+alternate)?$/.test(lower)) {
    return { type: 'action-divert', summary: 'Opening ranked diversion alternates' };
  }
  return null;
}

const OVERLAY_SPECS: Array<{
  match: (target: string) => boolean;
  overlay: 'radar' | 'sigmets' | 'airports' | 'grid';
  label: string;
}> = [
  { match: (t) => t === 'radar' || t === 'weather', overlay: 'radar', label: 'live precipitation radar' },
  { match: (t) => t.startsWith('sigmet') || t.startsWith('hazard'), overlay: 'sigmets', label: 'SIGMET hazard polygons' },
  { match: (t) => t.startsWith('airport') || t.startsWith('metar'), overlay: 'airports', label: 'airport METAR stations' },
  { match: (t) => t === 'grid', overlay: 'grid', label: 'Web Mercator sector grid' },
];

function matchOverlayIntent(lower: string): DispatchCommandIntent | null {
  const m = lower.match(/\b(show|hide|enable|disable|toggle)\s+(?:the\s+)?(radar|weather|sigmets?|hazards?|airports?|metars?|grid)\b/);
  if (!m) return null;
  const enabled = m[1] === 'show' || m[1] === 'enable';
  const spec = OVERLAY_SPECS.find((s) => s.match(m[2]));
  if (!spec) return null;
  return {
    type: 'toggle-overlay',
    overlay: spec.overlay,
    enabled,
    summary: `${enabled ? 'Enabled' : 'Hidden'} ${spec.label}`,
  };
}

const COMMON_AIRPORT_IATA = new Set(['jfk', 'lax', 'ord', 'lhr', 'sfo', 'bos', 'atl', 'dfw', 'hnd']);

function matchFilterIntent(lower: string): DispatchCommandIntent | null {
  if (/\b(show|only|filter)\b.*\b(alerts?|warnings?|critical|delayed|emergency)\b/.test(lower)) {
    return { type: 'toggle-alerts-only', enabled: true, summary: 'Filtering dispatch queue to active alerts' };
  }
  if (/\b(show|all)\b.*\b(all flights|all airborne|clear filter)\b/.test(lower) || lower === 'all flights') {
    return { type: 'filter-carrier', carrierIcao: 'ALL', summary: 'Showing all airborne flights' };
  }
  const m = lower.match(/\b(?:filter|only|show)\s+([a-z ]+?)(?:\s+flights|\s+airlines?)?$/);
  if (!m) return null;
  const candidate = m[1].trim();
  const aliasIcao = SPOKEN_AIRLINE_ALIASES[candidate];
  if (aliasIcao) {
    return { type: 'filter-carrier', carrierIcao: aliasIcao, summary: `Filtered desk to ${aliasIcao} flights` };
  }
  if (/^[a-z]{3}$/i.test(candidate) && !COMMON_AIRPORT_IATA.has(candidate)) {
    const icao = candidate.toUpperCase();
    return { type: 'filter-carrier', carrierIcao: icao, summary: `Filtered desk to ${icao} flights` };
  }
  return null;
}

function matchFlightCallsignIntent(
  trimmed: string,
  flights: TrackableAsset[],
): DispatchCommandIntent | null {
  const stripped = trimmed.replace(/^(focus|track|select|find|follow|zoom to|show)\s+(flight\s+)?/i, '');
  const normalizedTarget = normalizeSpokenCallsign(stripped);
  if (normalizedTarget.length < 4) return null;
  const match =
    flights.find((f) => f.callsign.toUpperCase() === normalizedTarget) ||
    flights.find((f) => f.callsign.toUpperCase().startsWith(normalizedTarget));
  return match ? { type: 'focus-flight', flight: match, summary: `Focusing flight ${match.callsign}` } : null;
}

/**
 * Instant, zero-latency structured parser for dispatcher voice & command-bar intents.
 */
export function parseDispatchCommand(
  rawInput: string,
  flights: TrackableAsset[],
): DispatchCommandIntent {
  const trimmed = rawInput.trim();
  const lower = trimmed.toLowerCase();

  const matched =
    matchModeOrActionIntent(lower) ||
    matchOverlayIntent(lower) ||
    matchFilterIntent(lower) ||
    matchFlightCallsignIntent(trimmed, flights);
  if (matched) return matched;

  const cleanedLocation = trimmed.replace(/^(show|go to|fly to|zoom to|locate|find)\s+/i, '').trim();
  return {
    type: 'search-location',
    query: cleanedLocation || trimmed,
    summary: `Locating "${cleanedLocation || trimmed}"`,
  };
}
