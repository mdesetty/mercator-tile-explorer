import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Box,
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
import {
  formatShortModelName,
  getAirlineBadgeStyle,
  resolveAircraftModelSpec,
} from '../lib/aircraftModels';
import { getAltitudeColor } from '../lib/altitudeColors';
import { fetchAircraftMedia, type AircraftMediaResponse } from '../lib/api';
import { latLonToTile } from '../lib/mercator';
import { getAirspaceName } from '../lib/sectorNames';
import { getRankedAlternates } from '../lib/simulator';
import { useFloatingCard } from '../lib/useFloatingCard';
import type { AirportStation, OpsMode, TrackableAsset } from '../types/dispatch';
import { AircraftStudioStage } from './AircraftStudioStage';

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
  const [failedLiveryUrl, setFailedLiveryUrl] = useState<string | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [slideState, setSlideState] = useState<{ flightId: string; slide: '3d' | 'photo' }>({
    flightId: flight.id,
    slide: '3d',
  });
  const [reset3dNonce, setReset3dNonce] = useState(0);

  const { overlayRef, pos, isDragging, dragHandlers } = useFloatingCard(embedded, minimized);
  const activeSlide = slideState.flightId === flight.id ? slideState.slide : '3d';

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
  const resolvedIcaoType = (media?.icaoType || flight.aircraftType || 'JET').toUpperCase();
  const typeInfo = getAircraftTypeInfo(resolvedIcaoType);
  const modelSpec = resolveAircraftModelSpec(resolvedIcaoType);
  const displayModel = media?.modelName || typeInfo?.name || resolvedIcaoType;
  const shortModel = formatShortModelName(displayModel, resolvedIcaoType);
  const displayOperator =
    media?.operatorName && media.operatorName !== flight.carrierIcao
      ? media.operatorName
      : flight.carrierName;
  const displayReg = media?.registration || flight.registration;
  const photoUrl = media?.photoUrl && media.photoUrl !== failedPhotoUrl ? media.photoUrl : null;
  const liveryUrl =
    media?.liveryImageUrl && media.liveryImageUrl !== failedLiveryUrl
      ? media.liveryImageUrl
      : null;
  const showingLivery = Boolean(liveryUrl);
  const stageImageUrl = liveryUrl ?? modelSpec.imageUrl;
  const liveryCaption = media?.liveryName
    ? `Livery · ${media.liveryName}`
    : displayReg
      ? `Livery · ${displayReg}`
      : 'Exact Livery';
  const altColor = getAltitudeColor(flight.altitudeFt);
  const badge = getAirlineBadgeStyle(flight.carrierIcao);

  const tile = latLonToTile(flight.lat, flight.lon, gridZoom);
  const airspaceName = getAirspaceName(tile).displayName;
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

  const originCode = flight.origin?.iata || flight.origin?.icao || '—';
  const destCode = flight.destination?.iata || flight.destination?.icao || '—';
  const originName =
    flight.origin?.name || (flight.source === 'adsb-live' ? 'Origin unverified' : '—');
  const destName =
    flight.destination?.name || (flight.source === 'adsb-live' ? 'Route unverified' : '—');
  const routeEtaText =
    flight.origin && flight.destination && (flight.remainingNm || flight.etaMinutes)
      ? `${flight.remainingNm ? `${flight.remainingNm} NM` : ''}${flight.remainingNm && flight.etaMinutes ? ' · ' : ''}${flight.etaMinutes ? `ETA ${flight.etaMinutes}m` : ''}`
      : null;

  const isMinimizedFloating = !embedded && minimized;
  const headerClassName = `flight-card-header fc-header${!embedded ? ' is-draggable' : ''}${isDragging ? ' is-dragging' : ''}`;

  const body = (
    <>
      <div
        className={headerClassName}
        title={!embedded ? 'Drag to move · Double-click to reset position' : undefined}
        {...(!embedded ? dragHandlers : {})}
      >
        <div className="flight-card-ident fc-ident">
          {!embedded && (
            <GripVertical size={14} className="flight-card-grip" aria-hidden="true" />
          )}
          <span
            className="fc-airline-badge"
            style={{
              backgroundColor: badge.bg,
              color: badge.fg,
              borderColor: badge.border,
            }}
            aria-hidden="true"
          >
            {badge.code}
          </span>
          <div className="fc-title-stack">
            <div className="fc-callsign-row">
              {flight.severity !== 'nominal' && (
                <span className={`sev-dot sev-${flight.severity}`} />
              )}
              <h2 id="flight-card-callsign" className="fc-callsign">
                {flight.callsign}
              </h2>
              {flight.phase !== 'cruise' && (
                <span className={`flight-phase-pill phase-${flight.phase}`}>
                  {flight.phase.toUpperCase()}
                </span>
              )}
            </div>
            <div className="fc-subtitle">
              {displayOperator} · {shortModel}
            </div>
          </div>
        </div>

        {!embedded && (
          <div className="flight-card-header-right">
            <button
              id="minimize-flight-card-btn"
              type="button"
              className="fc-circle-btn"
              onClick={() => setMinimized((prev) => !prev)}
              title={minimized ? 'Expand flight card' : 'Minimize flight card'}
              aria-label={minimized ? 'Expand flight card' : 'Minimize flight card'}
            >
              {minimized ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
            </button>
            <button
              id="close-flight-card-btn"
              type="button"
              className="fc-circle-btn"
              onClick={onClose}
              title="Close flight inspector"
              aria-label="Close flight inspector"
            >
              <X size={15} />
            </button>
          </div>
        )}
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
              {originCode} → {destCode}
            </span>
          )}
        </div>
      ) : (
        <>
          {/* Hero Route Row */}
          <div id="flight-route-full-names" className="fc-route">
            <div className="fc-endpoint fc-endpoint-left">
              <div className="fc-airport-code">{originCode}</div>
              <div className="fc-airport-name">{originName}</div>
            </div>

            <div className="fc-route-mid">
              <div className="fc-route-track" aria-hidden="true">
                <span className="fc-route-line" />
                <svg
                  className="fc-route-plane"
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="currentColor"
                >
                  <path d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" />
                </svg>
                <span className="fc-route-line" />
              </div>
              {routeEtaText && <div className="fc-route-eta">{routeEtaText}</div>}
            </div>

            <div className="fc-endpoint fc-endpoint-right">
              <div className="fc-airport-code">{destCode}</div>
              <div className="fc-airport-name">{destName}</div>
            </div>
          </div>

          {/* 3-Column Primary Telemetry Pill */}
          <div className="fc-telemetry-pill">
            <div className="fc-tel-item">
              <div className="fc-tel-label">Altitude</div>
              <div className="fc-tel-value">
                <span
                  className="altitude-swatch fc-alt-dot"
                  style={{ backgroundColor: altColor }}
                  aria-hidden="true"
                />
                <span>{flight.altitudeFt.toLocaleString()} ft</span>
                {flight.verticalRateFpm > 250 ? (
                  <ArrowUpRight size={12} className="trend-up" />
                ) : flight.verticalRateFpm < -250 ? (
                  <ArrowDownRight size={12} className="trend-down" />
                ) : null}
              </div>
            </div>

            <div className="fc-tel-item">
              <div className="fc-tel-label">Speed</div>
              <div className="fc-tel-value">{flight.groundSpeedKts} kt</div>
            </div>

            <div className="fc-tel-item">
              <div className="fc-tel-label">Track</div>
              <div className="fc-tel-value">
                {String(flight.headingDeg).padStart(3, '0')}°
              </div>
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

          {/* Grouped Key-Value Metadata Card */}
          <div className="fc-info-card">
            <div className="fc-info-row">
              <span className="fc-info-key">Operator</span>
              <span className="fc-info-val">{displayOperator}</span>
            </div>
            <div className="fc-info-row">
              <span className="fc-info-key">Type</span>
              <span className="fc-info-val">
                {modelSpec.category} · {resolvedIcaoType}
              </span>
            </div>
            <div className="fc-info-row">
              <span className="fc-info-key">Call sign</span>
              <span className="fc-info-val fc-mono">{flight.callsign}</span>
            </div>
            {flight.source === 'adsb-live' ? (
              <div className="fc-info-row">
                <span className="fc-info-key">ICAO address</span>
                <span className="fc-info-val fc-mono">{flight.id.toUpperCase()}</span>
              </div>
            ) : (
              <div className="fc-info-row">
                <span className="fc-info-key">Fuel / Source</span>
                <span className="fc-info-val">
                  {typeof flight.fuelMinutesRemaining === 'number'
                    ? `${Math.round(flight.fuelMinutesRemaining)}m · Simulator`
                    : 'Simulator'}
                </span>
              </div>
            )}
            <div className="fc-info-row">
              <span className="fc-info-key">Airspace</span>
              <span className="fc-info-val">
                {airspaceName}
                {flight.squawk ? ` · SQ ${flight.squawk}` : ''}
              </span>
            </div>
          </div>

          {/* Model Section + Interactive 3D / Photo Stage */}
          <div className="fc-model-section">
            <div className="fc-model-header">
              <span className="fc-model-title">{displayModel}</span>
              {displayReg && <span className="fc-model-reg">{displayReg}</span>}
            </div>

            <div className="fc-media-stage">
              {activeSlide === '3d' ? (
                <>
                  <AircraftStudioStage
                    imageUrl={stageImageUrl}
                    modelLabel={displayModel}
                    resetNonce={reset3dNonce}
                    variant={showingLivery ? 'livery' : 'studio'}
                    onImageError={liveryUrl ? () => setFailedLiveryUrl(liveryUrl) : undefined}
                  />
                  <div className="fc-stage-caption">
                    {showingLivery ? liveryCaption : `Model · ${displayModel}`}
                  </div>
                  <button
                    type="button"
                    className="fc-stage-3d-btn"
                    onClick={() => setReset3dNonce((n) => n + 1)}
                    title={showingLivery ? 'Reset livery tilt' : 'Reset model tilt'}
                    aria-label={showingLivery ? 'Reset livery tilt' : 'Reset model tilt'}
                  >
                    {showingLivery ? (
                      <>
                        <Plane size={14} />
                        <span>Livery</span>
                      </>
                    ) : (
                      <>
                        <Box size={15} />
                        <span>3D</span>
                      </>
                    )}
                  </button>
                </>
              ) : (
                <>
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
                        <div className="flight-photo-credit fc-photo-credit">
                          {media.matchKind === 'aircraft-type' ? 'Type photo · ' : ''}
                          {media.photoPageUrl ? (
                            <a href={media.photoPageUrl} target="_blank" rel="noreferrer">
                              © {media.photographer}
                            </a>
                          ) : (
                            <span>© {media.photographer}</span>
                          )}
                        </div>
                      )}
                    </>
                  ) : mediaLoaded ? (
                    <div className="fc-photo-placeholder">
                      <Plane size={22} />
                      <span>No live photo available</span>
                    </div>
                  ) : (
                    <div className="flight-photo-skeleton" aria-label="Loading aircraft photo" />
                  )}
                  <button
                    type="button"
                    className="fc-stage-3d-btn"
                    onClick={() => setSlideState({ flightId: flight.id, slide: '3d' })}
                    title={
                      showingLivery ? 'Switch back to livery view' : 'Switch back to 3D model'
                    }
                    aria-label={
                      showingLivery ? 'Switch back to livery view' : 'Switch back to 3D model'
                    }
                  >
                    {showingLivery ? (
                      <>
                        <Plane size={14} />
                        <span>Livery</span>
                      </>
                    ) : (
                      <>
                        <Box size={15} />
                        <span>3D</span>
                      </>
                    )}
                  </button>
                </>
              )}

              <div className="fc-media-dots" role="tablist" aria-label="Aircraft media view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSlide === '3d'}
                  aria-label={
                    showingLivery ? 'Aircraft livery illustration' : '3D aircraft model'
                  }
                  className={`fc-media-dot${activeSlide === '3d' ? ' is-active' : ''}`}
                  onClick={() => setSlideState({ flightId: flight.id, slide: '3d' })}
                />
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSlide === 'photo'}
                  aria-label="Live aircraft photo"
                  className={`fc-media-dot${activeSlide === 'photo' ? ' is-active' : ''}`}
                  onClick={() => setSlideState({ flightId: flight.id, slide: 'photo' })}
                />
              </div>
            </div>
            {activeSlide === '3d' && showingLivery && (
              <div className="fc-livery-credit">
                Aircraft image:{' '}
                <a
                  href={media?.liveryPageUrl || 'https://everylivery.com'}
                  target="_blank"
                  rel="noreferrer"
                >
                  everylivery.com
                </a>
              </div>
            )}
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
        className="flight-card-embedded fc-card-root"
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
      style={
        pos ? { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto', bottom: 'auto' } : undefined
      }
      aria-label={`Tactical telemetry for flight ${flight.callsign}`}
    >
      <div className="panel flight-card fc-card-root">{body}</div>
    </section>
  );
}
