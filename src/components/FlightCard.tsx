import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Compass,
  GitFork,
  Globe,
  Navigation,
  Play,
  X,
} from 'lucide-react';
import { latLonToTile } from '../lib/mercator';
import { getRankedAlternates } from '../lib/simulator';
import type { AirportStation, OpsMode, TrackableAsset } from '../types/dispatch';

interface FlightCardProps {
  flight: TrackableAsset;
  gridZoom: number;
  opsMode: OpsMode;
  airports: AirportStation[];
  showAlternatesDrawer: boolean;
  embedded?: boolean;
  onToggleAlternatesDrawer: (open: boolean) => void;
  onClose: () => void;
  onReplayAnimation: () => void;
  onResetGlobe: () => void;
  onSuggestReroute: (flightId: string) => void;
  onDivertToAlternate: (flightId: string, alternate: AirportStation) => void;
}

export function FlightCard({
  flight,
  gridZoom,
  opsMode,
  airports,
  showAlternatesDrawer,
  embedded = false,
  onToggleAlternatesDrawer,
  onClose,
  onReplayAnimation,
  onResetGlobe,
  onSuggestReroute,
  onDivertToAlternate,
}: FlightCardProps) {
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);

  const tile = latLonToTile(flight.lat, flight.lon, gridZoom);
  const fl = Math.round(flight.altitudeFt / 100)
    .toString()
    .padStart(3, '0');
  const hasStormAlert = flight.alerts.some((a) => a.code === 'CONVECTIVE_INTERSECT');
  const isHoldingOrFuel =
    flight.phase === 'holding' ||
    flight.alerts.some((a) => a.code === 'MINIMUM_FUEL' || a.code === 'FUEL_ADVISORY');

  const rankedAlternates = showAlternatesDrawer
    ? getRankedAlternates(flight, airports, 4)
    : [];

  const body = (
    <>
        <div className="flight-card-header">
          <div className="flight-card-ident">
            <span className={`sev-dot sev-${flight.severity}`} />
            <h2 id="flight-card-callsign" className="flight-card-callsign">
              {flight.callsign}
            </h2>
            <span className="flight-card-badge">{flight.aircraftType}</span>
            <span className={`flight-phase-pill phase-${flight.phase}`}>
              {flight.phase.toUpperCase()}
            </span>
          </div>

          <div className="flight-card-header-right">
            <span className="source-pill">
              {flight.source === 'adsb-live' ? 'Live ADS-B' : 'Simulator'}
            </span>
            {!embedded && (
              <button
                id="close-flight-card-btn"
                type="button"
                className="icon-btn-sm"
                onClick={onClose}
                title="Close flight inspector"
                aria-label="Close flight inspector"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="flight-route-bar">
          <div className="route-endpoints">
            <span className="route-icao">{flight.origin?.icao || '—'}</span>
            <ArrowRight size={13} className="route-arrow" />
            <span className="route-icao">{flight.destination?.icao || '—'}</span>
            <span className="route-carrier">{flight.carrierName}</span>
          </div>
          <div className="route-eta">
            {flight.origin && flight.destination ? (
              <>
                {flight.remainingNm ? `${flight.remainingNm} NM` : ''}
                {flight.remainingNm && flight.etaMinutes ? ' · ' : ''}
                {flight.etaMinutes ? `ETA ${flight.etaMinutes}m` : ''}
              </>
            ) : flight.source === 'adsb-live' ? (
              'Route unverified (ADS-B)'
            ) : null}
          </div>
        </div>

        {flight.alerts.length > 0 && (
          <div className="flight-alerts-stack">
            {flight.alerts.map((alert) => (
              <div key={alert.id} className={`flight-card-alert sev-${alert.severity}`}>
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <div className="flight-card-alert-title">{alert.title}</div>
                  <div className="flight-card-alert-detail">{alert.detail}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {flight.rerouteApplied && (
          <div className="flight-card-resolved">
            <CheckCircle2 size={14} />
            <span>
              Weather detour active: +{flight.rerouteApplied.extraNm} NM / +
              {flight.rerouteApplied.extraMin} min ETA · storm cleared
            </span>
          </div>
        )}

        {flight.diversionApplied && (
          <div className="flight-card-resolved">
            <CheckCircle2 size={14} />
            <span>
              Diverting to {flight.diversionApplied.alternateIcao} (
              {flight.diversionApplied.alternateName}) · {flight.diversionApplied.distanceNm} NM ·
              ETA {flight.diversionApplied.etaMinutes}m
            </span>
          </div>
        )}

        {confirmMessage && !flight.rerouteApplied && !flight.diversionApplied && (
          <div className="flight-card-resolved">
            <CheckCircle2 size={14} />
            <span>{confirmMessage}</span>
          </div>
        )}

        <div className="flight-telemetry-grid">
          <div className="telemetry-cell">
            <div className="metric-key">Altitude</div>
            <div className="metric-val telemetry-inline">
              <span>FL{fl}</span>
              {flight.verticalRateFpm > 250 ? (
                <ArrowUpRight size={13} className="trend-up" />
              ) : flight.verticalRateFpm < -250 ? (
                <ArrowDownRight size={13} className="trend-down" />
              ) : null}
            </div>
          </div>

          <div className="telemetry-cell">
            <div className="metric-key">Groundspeed</div>
            <div className="metric-val">{flight.groundSpeedKts} kt</div>
          </div>

          <div className="telemetry-cell">
            <div className="metric-key">Heading</div>
            <div className="metric-val">
              {String(flight.headingDeg).padStart(3, '0')}°
            </div>
          </div>

          <div className="telemetry-cell">
            <div className="metric-key">
              {typeof flight.fuelMinutesRemaining === 'number' ? 'Fuel / Sector' : 'Squawk / Sector'}
            </div>
            <div className="metric-val">
              {typeof flight.fuelMinutesRemaining === 'number'
                ? `${Math.round(flight.fuelMinutesRemaining)}m · ${tile.z}/${tile.x}/${tile.y}`
                : `${flight.squawk || '—'} · ${tile.z}/${tile.x}/${tile.y}`}
            </div>
          </div>
        </div>

        {showAlternatesDrawer && (
          <div id="alternates-picker" className="alternates-drawer">
            <div className="alternates-header">
              <Compass size={12} />
              <span>Ranked Suitable Alternates (≥ 9,000 ft runway)</span>
            </div>
            <div className="alternates-list">
              {rankedAlternates.map((alt) => (
                <button
                  key={alt.airport.icao}
                  id={`divert-alt-${alt.airport.icao.toLowerCase()}`}
                  type="button"
                  className="alternate-row"
                  onClick={() => {
                    onDivertToAlternate(flight.id, alt.airport);
                    onToggleAlternatesDrawer(false);
                    setConfirmMessage(`Diverted to ${alt.airport.icao}`);
                  }}
                >
                  <div>
                    <strong>{alt.airport.icao}</strong>{' '}
                    <span className="alt-city">{alt.airport.city}</span>
                    <div className="alt-reason">
                      {alt.reason} · {(alt.airport.runwayMaxFt / 1000).toFixed(1)}k ft rwy
                    </div>
                  </div>
                  <div className="alt-right">
                    <span className={`wx-cat-pill cat-${alt.weatherCat.toLowerCase()}`}>
                      {alt.weatherCat}
                    </span>
                    <span className="alt-dist">
                      {alt.distanceNm} NM · {alt.etaMinutes}m
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="inspector-actions">
          {opsMode === 'simulator' && hasStormAlert && flight.phase !== 'rerouted' && (
            <button
              id="suggest-reroute-btn"
              type="button"
              className="action-btn tactical-warn"
              onClick={() => onSuggestReroute(flight.id)}
            >
              <GitFork size={13} />
              <span>Suggest Reroute</span>
            </button>
          )}

          {opsMode === 'simulator' &&
            (isHoldingOrFuel || hasStormAlert) &&
            flight.phase !== 'diverting' && (
              <button
                id="divert-alternate-btn"
                type="button"
                className="action-btn tactical-danger"
                onClick={() => onToggleAlternatesDrawer(!showAlternatesDrawer)}
              >
                <Navigation size={13} />
                <span>{showAlternatesDrawer ? 'Hide Alternates' : 'Divert'}</span>
              </button>
            )}

          <button
            id="replay-flight-btn"
            type="button"
            className="action-btn primary"
            onClick={onReplayAnimation}
            title="Spin 3D globe, highlight sector in blue, and transition to 2D"
          >
            <Play size={13} />
            <span>Replay</span>
          </button>

          <button
            id="flight-globe-btn"
            type="button"
            className="action-btn"
            onClick={onResetGlobe}
            title="Return to 3D Globe view"
          >
            <Globe size={13} />
            <span>3D Globe</span>
          </button>
        </div>
    </>
  );

  if (embedded) {
    return (
      <div
        id="tactical-flight-card"
        className="flight-card-embedded"
        aria-label={`Tactical telemetry for flight ${flight.callsign}`}
      >
        {body}
      </div>
    );
  }

  return (
    <section
      id="tactical-flight-card"
      className="flight-card-overlay"
      aria-label={`Tactical telemetry for flight ${flight.callsign}`}
    >
      <div className="panel flight-card">{body}</div>
    </section>
  );
}
