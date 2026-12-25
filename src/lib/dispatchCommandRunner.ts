import { geocodeLocation, type GeocodeResult } from './api';
import type { OpsMode, SimulatorScenarioId, TrackableAsset } from '../types/dispatch';
import { parseDispatchCommand } from './voiceCommands';

export interface CommandRunnerDeps {
  activeFlights: TrackableAsset[];
  opsMode: OpsMode;
  selectedFlightId: string | null;
  flashCommandFeedback: (msg: string) => void;
  setErrorMessage: (msg: string | null) => void;
  onSelectFlight: (flight: TrackableAsset, animateFromWorld?: boolean) => void;
  onSelectPlace: (place: GeocodeResult) => void;
  onResetWorld: () => void;
  onOpsModeChange: (mode: OpsMode, scenarioId?: SimulatorScenarioId) => void;
  setIncludeAllCarriers: (v: boolean) => void;
  setSelectedCarriers: (v: string[]) => void;
  setAlertsOnly: (v: boolean) => void;
  setRailOpen: (v: boolean) => void;
  setShowRadar: (v: boolean) => void;
  setShowSigmets: (v: boolean) => void;
  setShowAirports: (v: boolean) => void;
  setShowGrid: (v: boolean) => void;
  applyReroute: (flightId: string) => void;
  setShowAlternatesDrawer: (v: boolean) => void;
}

export async function runDispatchCommand(rawText: string, deps: CommandRunnerDeps): Promise<void> {
  deps.setErrorMessage(null);
  const intent = parseDispatchCommand(rawText, deps.activeFlights);

  switch (intent.type) {
    case 'focus-flight':
      deps.flashCommandFeedback(intent.summary);
      deps.onSelectFlight(intent.flight, false);
      return;

    case 'return-globe':
      deps.flashCommandFeedback(intent.summary);
      deps.onResetWorld();
      return;

    case 'switch-mode':
      deps.flashCommandFeedback(intent.summary);
      deps.onOpsModeChange(intent.mode, intent.scenarioId);
      return;

    case 'filter-carrier':
      deps.flashCommandFeedback(intent.summary);
      if (intent.carrierIcao === 'ALL') {
        deps.setIncludeAllCarriers(true);
      } else {
        deps.setIncludeAllCarriers(false);
        deps.setSelectedCarriers([intent.carrierIcao]);
      }
      deps.setAlertsOnly(false);
      deps.setRailOpen(true);
      return;

    case 'toggle-alerts-only':
      deps.flashCommandFeedback(intent.summary);
      deps.setAlertsOnly(intent.enabled);
      deps.setRailOpen(true);
      return;

    case 'toggle-overlay': {
      deps.flashCommandFeedback(intent.summary);
      const setters = {
        radar: deps.setShowRadar,
        sigmets: deps.setShowSigmets,
        airports: deps.setShowAirports,
        grid: deps.setShowGrid,
      } as const;
      setters[intent.overlay](intent.enabled);
      return;
    }

    case 'action-reroute':
      if (deps.opsMode === 'simulator' && deps.selectedFlightId) {
        deps.applyReroute(deps.selectedFlightId);
        deps.flashCommandFeedback('Applied weather detour reroute');
      } else {
        deps.setErrorMessage('Select an alerted flight in Simulator mode to compute a weather reroute.');
      }
      return;

    case 'action-divert':
      if (deps.opsMode === 'simulator' && deps.selectedFlightId) {
        deps.setShowAlternatesDrawer(true);
        deps.flashCommandFeedback(intent.summary);
      } else {
        deps.setErrorMessage('Select a flight in Simulator mode to view ranked diversion alternates.');
      }
      return;

    case 'search-location':
      try {
        const results = await geocodeLocation(intent.query, 6);
        if (results.length === 0) {
          deps.setErrorMessage(
            `No flight, airport, or place found for "${intent.query}". Try a callsign (UAL418), ICAO code (KJFK), or city.`,
          );
          return;
        }
        deps.onSelectPlace(results[0]);
      } catch (err) {
        deps.setErrorMessage((err as Error).message || 'Could not locate target.');
      }
      return;
  }
}
