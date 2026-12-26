import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  GitFork,
  GripVertical,
  Navigation,
  Plane,
  X,
} from 'lucide-react';
import { getAircraftTypeInfo } from '../../shared/aircraftTypes';
import { getAltitudeColor } from '../lib/altitudeColors';
import { fetchAircraftMedia, type AircraftMediaResponse } from '../lib/api';
import { latLonToTile } from '../lib/mercator';
import { getAirspaceName } from '../lib/sectorNames';
import { getRankedAlternates } from '../lib/simulator';
import type { AirportStation, OpsMode, TrackableAsset } from '../types/dispatch';

const FLOATING_MARGIN = 12;
let savedFloatingPos: { x: number; y: number } | null = null;

function clampFloatingPos(
  x: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const maxX = Math.max(FLOATING_MARGIN, window.innerWidth - width - FLOATING_MARGIN);
  const maxY = Math.max(FLOATING_MARGIN, window.innerHeight - height - FLOATING_MARGIN);
  return {
    x: Math.min(Math.max(FLOATING_MARGIN, x), maxX),
    y: Math.min(Math.max(FLOATING_MARGIN, y), maxY),
  };
}

interface FlightCardProps {
  flight: TrackableAsset;
  gridZoom: number;
  opsMode: OpsMode;
  airports: AirportStation[];
  showAlternatesDrawer: boolean;
  embedded?: boolean;
  onToggleAlternatesDrawer: (open: boolean) => void;
  onClose: () => void;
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
  onSuggestReroute,
  onDivertToAlternate,
}: FlightCardProps) {
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => savedFloatingPos);
  const [isDragging, setIsDragging] = useState(false);
  const [minimized, setMinimized] = useState(false);

  const overlayRef = useRef<HTMLElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    if (embedded) return;

    const clampCurrent = () => {
      const el = overlayRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setPos((prev) => {
        if (!prev) return prev;
        const next = clampFloatingPos(prev.x, prev.y, rect.width, rect.height);
        if (next.x === prev.x && next.y === prev.y) return prev;
        savedFloatingPos = next;
        return next;
      });
    };

    clampCurrent();
    window.addEventListener('resize', clampCurrent);
    return () => window.removeEventListener('resize', clampCurrent);
  }, [embedded, minimized]);

  const handleHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (embedded || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, a, input')) return;
    const el = overlayRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width,
      height: rect.height,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleHeaderPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const next = clampFloatingPos(
      drag.originX + (e.clientX - drag.startX),
      drag.originY + (e.clientY - drag.startY),
      drag.width,
      drag.height,
    );
    savedFloatingPos = next;
    setPos(next);
  };

  const handleHeaderPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
    setIsDragging(false);
  };

  const handleHeaderDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (embedded) return;
    if ((e.target as HTMLElement).closest('button, a, input')) return;
    savedFloatingPos = null;
    setPos(null);
  };

  const mediaKey = `${flight.id}|${flight.registration ?? ''}|${flight.aircraftType}`;
  const [mediaState, setMediaState] = useState<{
    key: string;
    data: AircraftMediaResponse | null;
  }>({ key: '', data: null });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchAircraftMedia(
      flight.id,
      { reg: flight.registration, type: flight.aircraftType },
      controller.signal,
    )
      .then((data) => {
        if (!active) return;
        setMediaState({ key: mediaKey, data });
      })
      .catch(() => {
        if (!active) return;
        setMediaState({ key: mediaKey, data: null });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [flight.id, flight.registration, flight.aircraftType, mediaKey]);

  const mediaLoaded = mediaState.key === mediaKey;
  const media = mediaLoaded ? mediaState.data : null;
  const typeInfo = getAircraftTypeInfo(flight.aircraftType);
  const displayModel = media?.modelName || typeInfo?.name || flight.aircraftType;
  const displayOperator =
    media?.operatorName && media.operatorName !== flight.carrierIcao
      ? media.operatorName
      : flight.carrierName;
  const displayReg = media?.registration || flight.registration;
  const photoUrl = media?.photoUrl && media.photoUrl !== failedPhotoUrl ? media.photoUrl : null;
  const altColor = getAltitudeColor(flight.altitudeFt);

  const tile = latLonToTile(flight.lat, flight.lon, gridZoom);
  const fl = Math.round(flight.altitudeFt / 100)
    .toString()
    .padStart(3, '0');
  const hasStormAlert = flight.alerts.some((a) => a.code === 'CONVECTIVE_INTERSECT');
  const isHoldingOrFuel =
    flight.phase === 'holding' ||
    flight.alerts.some((a) => a.code === 'MINIMUM_FUEL' || a.code === 'FUEL_ADVISORY');
  const showSuggestReroute =
    opsMode === 'simulator' && hasStormAlert && flight.phase !== 'rerouted';
  const showDivert =
    opsMode === 'simulator' && (isHoldingOrFuel || hasStormAlert) && flight.phase !== 'diverting';

  const rankedAlternates = showAlternatesDrawer
    ? getRankedAlternates(flight, airports, 4)
    : [];

  const hasFullRouteNames = Boolean(flight.origin?.name && flight.destination?.name);

  const isMinimizedFloating = !embedded && minimized;
  const headerClassName = `flight-card-header${!embedded ? ' is-draggable' : ''}${isDragging ? ' is-dragging' : ''}`;

  const body = (
    <>
        <div
          className={headerClassName}
          title={!embedded ? 'Drag to move · Double-click to reset position' : undefined}
          onPointerDown={!embedded ? handleHeaderPointerDown : undefined}
          onPointerMove={!embedded ? handleHeaderPointerMove : undefined}
          onPointerUp={!embedded ? handleHeaderPointerUp : undefined}
          onPointerCancel={!embedded ? handleHeaderPointerUp : undefined}
          onDoubleClick={!embedded ? handleHeaderDoubleClick : undefined}
        >
          <div className="flight-card-ident">
            {!embedded && (
              <GripVertical size={14} className="flight-card-grip" aria-hidden="true" />
            )}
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
                id="minimize-flight-card-btn"
                type="button"
                className="icon-btn-sm"
                onClick={() => setMinimized((prev) => !prev)}
                title={minimized ? 'Expand flight card' : 'Minimize flight card'}
                aria-label={minimized ? 'Expand flight card' : 'Minimize flight card'}
              >
                {minimized ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </button>
            )}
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

        {isMinimizedFloating ? (
          <div className="flight-card-minimized-summary">
            <span
              className="altitude-swatch"
              style={{ backgroundColor: altColor }}
              aria-hidden="true"
            />
            <span>{flight.altitudeFt.toLocaleString()} ft</span>
            <span>{flight.groundSpeedKts} kt</span>
            {(flight.origin || flight.destination) && (
              <span>
                {flight.origin?.icao || '—'} → {flight.destination?.icao || '—'}
              </span>
            )}
          </div>
        ) : (
          <>
        <div className="flight-aircraft-meta">
          <div className="flight-aircraft-model">{displayModel}</div>
          <div className="flight-aircraft-operator">
            {displayOperator}
            {displayReg ? ` · ${displayReg}` : ''}
          </div>
        </div>

        <div className={`flight-photo-frame${!mediaLoaded ? ' is-loading' : ''}`}>
          {photoUrl ? (
            <>
              <img
                src={photoUrl}
                alt={`${displayModel} operated by ${displayOperator}`}
                className="flight-photo-img"
                referrerPolicy="no-referrer"
                onError={() => setFailedPhotoUrl(photoUrl)}
              />
              {media?.photographer && (
                <div className="flight-photo-credit">
                  {media.matchKind === 'aircraft-type' ? 'Type photo · ' : ''}
                  {media.photoPageUrl ? (
                    <a
                      href={media.photoPageUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      © {media.photographer}
                    </a>
                  ) : (
                    <span>© {media.photographer}</span>
                  )}
                </div>
              )}
            </>
          ) : mediaLoaded ? (
            <div className="flight-photo-placeholder">
              <Plane size={22} />
              <span>No aircraft photo available</span>
            </div>
          ) : (
            <div className="flight-photo-skeleton" aria-label="Loading aircraft photo" />
          )}
        </div>

        <div className="flight-route-bar">
          <div className="route-bar-top">
            <div className="route-endpoints">
              <span className="route-icao">{flight.origin?.icao || '—'}</span>
              <ArrowRight size={13} className="route-arrow" />
              <span className="route-icao">{flight.destination?.icao || '—'}</span>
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
          {hasFullRouteNames && (
            <div id="flight-route-full-names" className="route-full-names">
              {flight.origin?.name} to {flight.destination?.name}
            </div>
          )}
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
              <span
                className="altitude-swatch"
                style={{ backgroundColor: altColor }}
                aria-hidden="true"
              />
              <span>{flight.altitudeFt.toLocaleString()} ft</span>
              {flight.verticalRateFpm > 250 ? (
                <ArrowUpRight size={13} className="trend-up" />
              ) : flight.verticalRateFpm < -250 ? (
                <ArrowDownRight size={13} className="trend-down" />
              ) : null}
            </div>
            <div className="telemetry-subval">
              FL{fl}
              {flight.verticalRateFpm !== 0
                ? ` · ${flight.verticalRateFpm > 0 ? '+' : ''}${flight.verticalRateFpm.toLocaleString()} ft/min`
                : ''}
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
                ? `${Math.round(flight.fuelMinutesRemaining)}m · ${getAirspaceName(tile).displayName}`
                : `${flight.squawk || '—'} · ${getAirspaceName(tile).displayName}`}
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

        {(showSuggestReroute || showDivert) && (
          <div className="inspector-actions">
            {showSuggestReroute && (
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

            {showDivert && (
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
          </div>
        )}
          </>
        )}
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
      ref={overlayRef}
      id="tactical-flight-card"
      className={`flight-card-overlay${isDragging ? ' is-dragging' : ''}${minimized ? ' is-minimized' : ''}`}
      style={pos ? { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto', bottom: 'auto' } : undefined}
      aria-label={`Tactical telemetry for flight ${flight.callsign}`}
    >
      <div className="panel flight-card">{body}</div>
    </section>
  );
}
