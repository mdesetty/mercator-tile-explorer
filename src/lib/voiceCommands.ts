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

/**
 * Instant, zero-latency structured parser for dispatcher voice & command-bar intents.
 */
export function parseDispatchCommand(
  rawInput: string,
  flights: TrackableAsset[],
): DispatchCommandIntent {
  const trimmed = rawInput.trim();
  const lower = trimmed.toLowerCase();

  // 1. Return to 3D Globe / World View
  if (
    /\b(return|back|reset|go)\b.*\b(globe|world)\b/.test(lower) ||
    lower === 'globe' ||
    lower === '3d globe' ||
    lower === 'world view'
  ) {
    return { type: 'return-globe', summary: 'Returning to 3D Globe fleet view' };
  }

  // 2. Mode & Scenario Switching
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
    return {
      type: 'switch-mode',
      mode: 'simulator',
      summary: 'Switched to Scenario Simulator mode',
    };
  }
  if (/\b(live|ads-b|adsb)\b.*\b(mode|feed|flights)\b/.test(lower) || lower === 'live mode' || lower === 'live') {
    return {
      type: 'switch-mode',
      mode: 'live',
      summary: 'Switched to Live ADS-B mode',
    };
  }

  // 3. Tactical Simulator Actions on focused flight
  if (/^(suggest\s+)?reroute(\s+flight)?$/.test(lower)) {
    return { type: 'action-reroute', summary: 'Computing weather detour reroute' };
  }
  if (/^divert(\s+to\s+alternate)?$/.test(lower)) {
    return { type: 'action-divert', summary: 'Opening ranked diversion alternates' };
  }

  // 4. Overlay Toggles ("show radar", "hide sigmets", "show airports", "hide grid")
  const overlayMatch = lower.match(/\b(show|hide|enable|disable|toggle)\s+(?:the\s+)?(radar|weather|sigmets?|hazards?|airports?|metars?|grid)\b/);
  if (overlayMatch) {
    const verb = overlayMatch[1];
    const target = overlayMatch[2];
    const enabled = verb === 'show' || verb === 'enable';
    if (target === 'radar' || target === 'weather') {
      return {
        type: 'toggle-overlay',
        overlay: 'radar',
        enabled,
        summary: `${enabled ? 'Enabled' : 'Hidden'} live precipitation radar`,
      };
    }
    if (target.startsWith('sigmet') || target.startsWith('hazard')) {
      return {
        type: 'toggle-overlay',
        overlay: 'sigmets',
        enabled,
        summary: `${enabled ? 'Enabled' : 'Hidden'} SIGMET hazard polygons`,
      };
    }
    if (target.startsWith('airport') || target.startsWith('metar')) {
      return {
        type: 'toggle-overlay',
        overlay: 'airports',
        enabled,
        summary: `${enabled ? 'Enabled' : 'Hidden'} airport METAR stations`,
      };
    }
    if (target === 'grid') {
      return {
        type: 'toggle-overlay',
        overlay: 'grid',
        enabled,
        summary: `${enabled ? 'Enabled' : 'Hidden'} Web Mercator sector grid`,
      };
    }
  }

  // 5. Alert Filtering ("show alerts", "show critical", "show all flights")
  if (/\b(show|only|filter)\b.*\b(alerts?|warnings?|critical|delayed|emergency)\b/.test(lower)) {
    return {
      type: 'toggle-alerts-only',
      enabled: true,
      summary: 'Filtering dispatch queue to active alerts',
    };
  }
  if (/\b(show|all)\b.*\b(all flights|all airborne|clear filter)\b/.test(lower) || lower === 'all flights') {
    return {
      type: 'filter-carrier',
      carrierIcao: 'ALL',
      summary: 'Showing all airborne flights',
    };
  }

  // 6. Carrier Filtering ("filter delta", "filter UAL", "show united flights")
  const filterCarrierMatch = lower.match(/\b(?:filter|only|show)\s+([a-z ]+?)(?:\s+flights|\s+airlines?)?$/);
  if (filterCarrierMatch) {
    const candidate = filterCarrierMatch[1].trim();
    const aliasIcao = SPOKEN_AIRLINE_ALIASES[candidate];
    if (aliasIcao) {
      return {
        type: 'filter-carrier',
        carrierIcao: aliasIcao,
        summary: `Filtered desk to ${aliasIcao} flights`,
      };
    }
    if (/^[a-z]{3}$/i.test(candidate) && !['jfk', 'lax', 'ord', 'lhr', 'sfo', 'bos', 'atl', 'dfw', 'hnd'].includes(candidate)) {
      const icao = candidate.toUpperCase();
      return {
        type: 'filter-carrier',
        carrierIcao: icao,
        summary: `Filtered desk to ${icao} flights`,
      };
    }
  }

  // 7. Match a specific flight callsign ("focus UAL 418", "track United 418", "DAL892")
  const strippedCmd = trimmed.replace(/^(focus|track|select|find|follow|zoom to|show)\s+(flight\s+)?/i, '');
  const normalizedTarget = normalizeSpokenCallsign(strippedCmd);
  if (normalizedTarget.length >= 4) {
    const exact = flights.find((f) => f.callsign.toUpperCase() === normalizedTarget);
    if (exact) {
      return {
        type: 'focus-flight',
        flight: exact,
        summary: `Focusing flight ${exact.callsign}`,
      };
    }
    const partial = flights.find((f) => f.callsign.toUpperCase().startsWith(normalizedTarget));
    if (partial) {
      return {
        type: 'focus-flight',
        flight: partial,
        summary: `Focusing flight ${partial.callsign}`,
      };
    }
  }

  // 8. Default: Airport ICAO/IATA, City, or Coordinate geocoding lookup
  const cleanedLocation = trimmed.replace(/^(show|go to|fly to|zoom to|locate|find)\s+/i, '').trim();
  return {
    type: 'search-location',
    query: cleanedLocation || trimmed,
    summary: `Locating "${cleanedLocation || trimmed}"`,
  };
}
