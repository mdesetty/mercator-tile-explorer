import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Grid3x3,
  Plane,
  Radio,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { TileCoord } from '../lib/mercator';
import { getAirspaceName } from '../lib/sectorNames';
import type { OpsMode, TrackableAsset } from '../types/dispatch';

const CARRIER_PRESETS = ['UAL', 'DAL', 'AAL', 'SWA', 'BAW', 'JBU', 'DLH'];

interface DispatchRailProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  opsMode: OpsMode;
  flights: TrackableAsset[];
  unfilteredCount: number;
  totalTracked: number;
  sigmetCount: number;
  selectedFlightId: string | null;
  selectedTileFilter: TileCoord | null;
  selectedTilePlaceName: string | null;
  selectedCarriers: string[];
  includeAllCarriers: boolean;
  alertsOnly: boolean;
  upstreamNote?: string;
  embedded?: boolean;
  onToggleCarrier: (icao: string) => void;
  onSelectAllCarriers: () => void;
  onToggleAlertsOnly: () => void;
  onClearTileFilter: () => void;
  onSelectFlight: (flight: TrackableAsset) => void;
  onSwitchToSimulator: () => void;
}

export function DispatchRail({
  isOpen,
  onToggleOpen,
  opsMode,
  flights,
  unfilteredCount,
  totalTracked,
  sigmetCount,
  selectedFlightId,
  selectedTileFilter,
  selectedTilePlaceName,
  selectedCarriers,
  includeAllCarriers,
  alertsOnly,
  upstreamNote,
  embedded = false,
  onToggleCarrier,
  onSelectAllCarriers,
  onToggleAlertsOnly,
  onClearTileFilter,
  onSelectFlight,
  onSwitchToSimulator,
}: DispatchRailProps) {
  const alertCount = flights.filter((f) => f.severity !== 'nominal').length;
  const criticalCount = flights.filter((f) => f.severity === 'critical').length;
  const airspace = selectedTileFilter ? getAirspaceName(selectedTileFilter) : null;

  const visibleFlights = alertsOnly
    ? flights.filter((f) => f.severity !== 'nominal')
    : flights;

  if (!embedded && !isOpen) {
    return (
      <div className="dispatch-rail-collapsed">
        <button
          id="expand-dispatch-rail-btn"
          type="button"
          className="panel rail-reopen-btn"
          onClick={onToggleOpen}
          title="Open Dispatch Queue & Alert Rail"
        >
          <ChevronRight size={15} />
          <span>
            {airspace ? `${airspace.displayName} (${flights.length})` : `Queue (${flights.length})`}
          </span>
          {alertCount > 0 && (
            <span className={`alert-count-pill ${criticalCount > 0 ? 'critical' : 'warning'}`}>
              {alertCount}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <aside
      id="dispatch-queue-rail"
      className={embedded ? 'dispatch-rail-embedded' : 'panel dispatch-rail'}
      aria-label="Flight dispatch queue and alerts"
    >
      {!embedded && (
        <div className="rail-header">
          <div className="rail-title-row">
            <Radio size={14} className={opsMode === 'live' ? 'pulse-green-icon' : 'pulse-amber-icon'} />
            <span className="rail-title">
              {opsMode === 'live' ? 'Live Dispatch Desk' : 'Simulator Desk'}
            </span>
          </div>
          <button
            id="collapse-dispatch-rail-btn"
            type="button"
            className="icon-btn-sm"
            onClick={onToggleOpen}
            title="Collapse dispatch queue"
            aria-label="Collapse dispatch queue"
          >
            <ChevronLeft size={15} />
          </button>
        </div>
      )}

      <div className="rail-kpi-row">
        <div className="kpi-chip">
          <span className="kpi-label">{airspace ? 'In Sector' : 'Desk'}</span>
          <strong className="kpi-value">{flights.length}</strong>
        </div>
        <div className={`kpi-chip ${criticalCount > 0 ? 'kpi-critical' : alertCount > 0 ? 'kpi-warning' : ''}`}>
          <span className="kpi-label">Alerts</span>
          <strong className="kpi-value">{alertCount}</strong>
        </div>
        <div className="kpi-chip">
          <span className="kpi-label">SIGMETs</span>
          <strong className="kpi-value">{sigmetCount}</strong>
        </div>
      </div>

      {airspace && (
        <div id="active-cell-filter-banner" className="cell-filter-banner" role="status">
          <div className="cell-filter-meta">
            <Grid3x3 size={13} className="cell-filter-icon" />
            <div className="cell-filter-text">
              <span className="cell-filter-title">
                <strong>{airspace.displayName}</strong>
              </span>
              <span className="cell-filter-sub">
                Showing {flights.length} of {unfilteredCount} flights
                {selectedTilePlaceName &&
                !selectedTilePlaceName.toLowerCase().includes(airspace.displayName.toLowerCase())
                  ? ` · ${selectedTilePlaceName}`
                  : airspace.subtitle
                    ? ` · ${airspace.subtitle}`
                    : ''}
              </span>
            </div>
          </div>
          <button
            id="clear-tile-filter-btn"
            type="button"
            className="cell-filter-clear"
            onClick={onClearTileFilter}
            title="Clear sector filter and show all flights"
            aria-label="Clear sector filter"
          >
            <X size={13} />
            <span>Clear</span>
          </button>
        </div>
      )}

      <div className="rail-filters">
        <div className="carrier-chips" role="group" aria-label="Filter by airline ICAO prefix">
          <button
            id="carrier-filter-all"
            type="button"
            aria-pressed={includeAllCarriers}
            className={`carrier-pill ${includeAllCarriers ? 'active' : ''}`}
            onClick={onSelectAllCarriers}
          >
            All
          </button>
          {(includeAllCarriers
            ? CARRIER_PRESETS
            : [
                ...CARRIER_PRESETS,
                ...selectedCarriers.filter((code) => !CARRIER_PRESETS.includes(code)),
              ]
          ).map((code) => {
            const active = !includeAllCarriers && selectedCarriers.includes(code);
            return (
              <button
                key={code}
                id={`carrier-filter-${code.toLowerCase()}`}
                type="button"
                aria-pressed={active}
                className={`carrier-pill ${active ? 'active' : ''}`}
                onClick={() => onToggleCarrier(code)}
              >
                {code}
              </button>
            );
          })}
        </div>

        <button
          id="alerts-only-toggle"
          type="button"
          className={`alerts-filter-btn ${alertsOnly ? 'active' : ''}`}
          onClick={onToggleAlertsOnly}
        >
          <AlertTriangle size={12} />
          <span>Alerts Only ({alertCount})</span>
        </button>
      </div>

      <div className="rail-list" role="list">
        {visibleFlights.length === 0 ? (
          <div className="rail-empty">
            <p>
              {airspace
                ? `No matching flights currently in ${airspace.displayName}.`
                : alertsOnly
                  ? 'No active dispatch alerts in current desk filter.'
                  : opsMode === 'live'
                    ? `No airborne matches for selected carrier filter (${totalTracked} live worldwide).`
                    : 'No matching flights in current filter.'}
            </p>
            <div className="rail-empty-actions">
              {airspace && (
                <button
                  type="button"
                  className="action-btn primary"
                  onClick={onClearTileFilter}
                >
                  Clear Sector Filter
                </button>
              )}
              {!includeAllCarriers && (
                <button type="button" className="action-btn" onClick={onSelectAllCarriers}>
                  Show All Airborne
                </button>
              )}
              {opsMode === 'live' && !airspace && (
                <button type="button" className="action-btn primary" onClick={onSwitchToSimulator}>
                  Try Simulator
                </button>
              )}
            </div>
          </div>
        ) : (
          visibleFlights.slice(0, 80).map((f) => {
            const isSel = f.id === selectedFlightId;
            const fl = Math.round(f.altitudeFt / 100)
              .toString()
              .padStart(3, '0');
            const topAlert = f.alerts[0];
            return (
              <button
                key={f.id}
                id={`flight-row-${f.callsign.toLowerCase()}`}
                type="button"
                role="listitem"
                className={`flight-row ${isSel ? 'selected' : ''} sev-${f.severity}`}
                onClick={() => onSelectFlight(f)}
              >
                <div className="flight-row-top">
                  <div className="flight-row-id">
                    <span className={`sev-dot sev-${f.severity} ${f.phase === 'rerouted' || f.phase === 'diverting' ? 'phase-ok' : ''}`} />
                    <span className="flight-callsign">{f.callsign}</span>
                    <span className="flight-type">{f.aircraftType}</span>
                  </div>
                  <span className="flight-telemetry">
                    FL{fl} · {f.groundSpeedKts}kt
                  </span>
                </div>

                <div className="flight-row-sub">
                  <span className="flight-route">
                    {f.origin && f.destination
                      ? `${f.origin.icao} → ${f.destination.icao}`
                      : f.carrierName}
                  </span>
                  {typeof f.fuelMinutesRemaining === 'number' && f.phase === 'holding' ? (
                    <span className={`flight-tag ${f.severity}`}>
                      HOLD · {Math.round(f.fuelMinutesRemaining)}m fuel
                    </span>
                  ) : f.phase === 'rerouted' ? (
                    <span className="flight-tag resolved">REROUTED</span>
                  ) : f.phase === 'diverting' ? (
                    <span className="flight-tag resolved">DIVERTING</span>
                  ) : (
                    <span className="flight-hdg">
                      <Plane size={10} /> {String(f.headingDeg).padStart(3, '0')}°
                    </span>
                  )}
                </div>

                {topAlert && (
                  <div className={`flight-alert-strip sev-${topAlert.severity}`}>
                    <ShieldAlert size={11} />
                    <span>{topAlert.title}</span>
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>

      {upstreamNote && opsMode === 'live' && (
        <div className="rail-footer">{upstreamNote}</div>
      )}
    </aside>
  );
}
