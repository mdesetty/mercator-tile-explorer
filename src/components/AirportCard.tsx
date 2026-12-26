import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, GripVertical, X } from 'lucide-react';
import {
  FLIGHT_RULE_INFO,
  describeCondition,
  formatAltimeter,
  formatDewpoint,
  formatReportTime,
  getCeilingMetric,
  getVisibilityMetric,
  getWindTickLevels,
  type FltCat,
  type WeatherIconKind,
} from '../lib/airportWeather';
import { METAR_UNKNOWN_COLOR } from '../lib/altitudeColors';
import { fetchAirportMetar } from '../lib/api';
import { useFloatingCard } from '../lib/useFloatingCard';
import type { AirportStation, MetarReport } from '../types/dispatch';

interface AirportCardProps {
  airport: AirportStation;
  embedded?: boolean;
  onClose: () => void;
}

function WeatherIcon({ kind }: { kind: WeatherIconKind }) {
  switch (kind) {
    case 'clear':
      return (
        <svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
          <g stroke="#f59e0b" strokeWidth="4.5" strokeLinecap="round">
            <line x1="32" y1="6" x2="32" y2="12" />
            <line x1="32" y1="52" x2="32" y2="58" />
            <line x1="6" y1="32" x2="12" y2="32" />
            <line x1="52" y1="32" x2="58" y2="32" />
            <line x1="13.6" y1="13.6" x2="17.9" y2="17.9" />
            <line x1="46.1" y1="46.1" x2="50.4" y2="50.4" />
            <line x1="50.4" y1="13.6" x2="46.1" y2="17.9" />
            <line x1="17.9" y1="46.1" x2="13.6" y2="50.4" />
          </g>
          <circle cx="32" cy="32" r="14" fill="#fbbf24" />
        </svg>
      );
    case 'partly':
      return (
        <svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
          <g stroke="#f59e0b" strokeWidth="4" strokeLinecap="round">
            <line x1="28" y1="8" x2="28" y2="13" />
            <line x1="28" y1="51" x2="28" y2="56" />
            <line x1="4" y1="32" x2="9" y2="32" />
            <line x1="11" y1="15" x2="14.5" y2="18.5" />
            <line x1="11" y1="49" x2="14.5" y2="45.5" />
            <line x1="45" y1="49" x2="41.5" y2="45.5" />
          </g>
          <circle cx="28" cy="32" r="13" fill="#fbbf24" />
          <path
            d="M36 27a9 9 0 0 1 17 2h1a6.5 6.5 0 0 1 0 13H35a7 7 0 0 1 1-14z"
            fill="#cbd5e1"
          />
        </svg>
      );
    case 'cloudy':
      return (
        <svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
          <path
            d="M18 46h29a10 10 0 0 0 1-19.9A13 13 0 0 0 22.8 22 9.5 9.5 0 0 0 18 46z"
            fill="#94a3b8"
          />
          <path
            d="M14 50h27a8 8 0 0 0 1-15.9A11 11 0 0 0 20.5 31 8 8 0 0 0 14 50z"
            fill="#cbd5e1"
          />
        </svg>
      );
    case 'rain':
      return (
        <svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
          <path
            d="M16 39h31a9.5 9.5 0 0 0 1-18.9A12.5 12.5 0 0 0 23.5 16 9 9 0 0 0 16 39z"
            fill="#94a3b8"
          />
          <g stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round">
            <line x1="22" y1="45" x2="19" y2="54" />
            <line x1="33" y1="45" x2="30" y2="54" />
            <line x1="44" y1="45" x2="41" y2="54" />
          </g>
        </svg>
      );
    case 'storm':
      return (
        <svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
          <path
            d="M16 36h31a9.5 9.5 0 0 0 1-18.9A12.5 12.5 0 0 0 23.5 13 9 9 0 0 0 16 36z"
            fill="#64748b"
          />
          <polygon points="34,34 25,47 32,47 29,58 41,43 34,43" fill="#facc15" />
        </svg>
      );
    case 'fog':
      return (
        <svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
          <path
            d="M18 33h28a8 8 0 0 0 .8-15.9A11 11 0 0 0 25 14a8 8 0 0 0-7 19z"
            fill="#94a3b8"
          />
          <g stroke="#cbd5e1" strokeWidth="3.5" strokeLinecap="round">
            <line x1="14" y1="41" x2="50" y2="41" />
            <line x1="18" y1="48" x2="46" y2="48" />
            <line x1="22" y1="55" x2="42" y2="55" />
          </g>
        </svg>
      );
    case 'snow':
      return (
        <svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
          <path
            d="M16 38h31a9.5 9.5 0 0 0 1-18.9A12.5 12.5 0 0 0 23.5 15 9 9 0 0 0 16 38z"
            fill="#94a3b8"
          />
          <g fill="#e2e8f0">
            <circle cx="22" cy="47" r="3" />
            <circle cx="32" cy="52" r="3" />
            <circle cx="42" cy="47" r="3" />
          </g>
        </svg>
      );
  }
}

function SegmentedMeter({
  title,
  metric,
}: {
  title: string;
  metric: { label: string; cat: FltCat; pct: number };
}) {
  const dotColor = FLIGHT_RULE_INFO[metric.cat].color;
  const catText = metric.cat === 'UNKNOWN' ? '—' : metric.cat;

  return (
    <div className="awx-meter">
      <div className="awx-meter-label">{title}</div>
      <div className="awx-meter-val">{metric.label}</div>
      <div className="awx-gauge-track">
        <span className="awx-seg lifr" />
        <span className="awx-seg ifr" />
        <span className="awx-seg mvfr" />
        <span className="awx-seg vfr" />
        {metric.cat !== 'UNKNOWN' && (
          <span
            className="awx-gauge-dot"
            style={{ left: `${metric.pct.toFixed(1)}%`, borderColor: dotColor }}
          />
        )}
      </div>
      <div className="awx-meter-cat" style={{ color: dotColor }}>
        {catText}
      </div>
    </div>
  );
}

function WindTicks({ kt }: { kt: number | undefined }) {
  const levels = getWindTickLevels(kt);
  return (
    <div className="awx-ticks" aria-hidden="true">
      {levels.map((lvl, idx) => (
        <span key={idx} className={lvl === 'none' ? 'awx-tick' : `awx-tick ${lvl}`} />
      ))}
    </div>
  );
}

export function AirportCard({ airport, embedded = false, onClose }: AirportCardProps) {
  const [minimized, setMinimized] = useState(false);
  const { overlayRef, pos, isDragging, dragHandlers } = useFloatingCard(embedded, minimized);

  const hasInitialMetar = Boolean(airport.metar);
  const [fetched, setFetched] = useState<{ icao: string; metar: MetarReport | null }>({
    icao: '',
    metar: null,
  });

  useEffect(() => {
    if (hasInitialMetar) return;
    const controller = new AbortController();
    let active = true;
    fetchAirportMetar(airport.icao, controller.signal)
      .then((metar) => {
        if (!active) return;
        setFetched({ icao: airport.icao, metar });
      })
      .catch(() => {
        if (!active) return;
        setFetched({ icao: airport.icao, metar: null });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [airport.icao, hasInitialMetar]);

  const activeMetar = airport.metar ?? (fetched.icao === airport.icao ? fetched.metar : null);
  const loadingMetar = !airport.metar && fetched.icao !== airport.icao;

  const fltCat: FltCat = activeMetar?.fltCat ?? 'UNKNOWN';
  const rule = FLIGHT_RULE_INFO[fltCat];
  const color = loadingMetar && !activeMetar ? METAR_UNKNOWN_COLOR : rule.color;
  const catLabel = loadingMetar && !activeMetar ? 'LOADING' : fltCat === 'UNKNOWN' ? 'NO METAR' : fltCat;

  const utcTime = formatReportTime(activeMetar?.reportTime);
  const locationText = [airport.city, airport.country].filter(Boolean).join(', ');
  const subLine = locationText || `${airport.lat.toFixed(2)}°, ${airport.lon.toFixed(2)}°`;

  const cond = describeCondition(activeMetar);
  const hasTemp = typeof activeMetar?.tempC === 'number' && Number.isFinite(activeMetar.tempC);
  const tempF = hasTemp ? Math.round((activeMetar!.tempC! * 9) / 5 + 32) : null;
  const tempC = hasTemp ? Math.round(activeMetar!.tempC!) : null;

  const ceilingMetric = getCeilingMetric(activeMetar);
  const visibMetric = getVisibilityMetric(activeMetar);
  const rulesSummary =
    activeMetar?.fltCat === 'VFR' && cond.label !== 'Clear Skies' && cond.label !== 'Clear & Calm'
      ? `${cond.label} with good visibility`
      : rule.summary;

  const windKt = activeMetar?.windKt;
  const windMph =
    typeof windKt === 'number' && Number.isFinite(windKt) ? Math.round(windKt * 1.15078) : null;
  const windDir =
    typeof activeMetar?.windDir === 'number' && Number.isFinite(activeMetar.windDir)
      ? Math.round(activeMetar.windDir)
      : null;
  const gustKt =
    typeof activeMetar?.windGustKt === 'number' && Number.isFinite(activeMetar.windGustKt)
      ? Math.round(activeMetar.windGustKt)
      : null;
  const gustMph = gustKt !== null ? Math.round(gustKt * 1.15078) : null;

  const windValText =
    typeof windKt !== 'number' || !Number.isFinite(windKt)
      ? '—'
      : windKt === 0
        ? 'Calm'
        : `${Math.round(windKt)} KT`;
  const windSubText =
    windMph !== null && typeof windKt === 'number' && windKt > 0
      ? `${windMph} mph${windDir !== null ? ` · ${String(windDir).padStart(3, '0')}°` : ' · VRB'}`
      : '';

  const runwayDisplay =
    airport.runwayMaxFt > 0 ? `${airport.runwayMaxFt.toLocaleString()} ft` : '—';

  const isMinimizedFloating = !embedded && minimized;
  const headerClassName = `flight-card-header${!embedded ? ' is-draggable' : ''}${isDragging ? ' is-dragging' : ''}`;

  const body = (
    <>
      <div
        className={headerClassName}
        title={!embedded ? 'Drag to move · Double-click to reset position' : undefined}
        {...(!embedded ? dragHandlers : {})}
      >
        <div className="flight-card-ident">
          {!embedded && <GripVertical size={14} className="flight-card-grip" aria-hidden="true" />}
          {airport.iata && <span className="awx-code-pill">{airport.iata}</span>}
          <span className="awx-code-pill awx-code-icao">{airport.icao}</span>
          {utcTime && <span className="awx-code-pill awx-time-pill">{utcTime}</span>}
        </div>

        {!embedded && (
          <div className="flight-card-header-right">
            <button
              id="minimize-airport-card-btn"
              type="button"
              className="icon-btn-sm"
              onClick={() => setMinimized((prev) => !prev)}
              title={minimized ? 'Expand airport card' : 'Minimize airport card'}
              aria-label={minimized ? 'Expand airport card' : 'Minimize airport card'}
            >
              {minimized ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            </button>
            <button
              id="close-airport-card-btn"
              type="button"
              className="icon-btn-sm"
              onClick={onClose}
              title="Close airport weather card"
              aria-label="Close airport weather card"
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>

      {isMinimizedFloating ? (
        <div className="flight-card-minimized-summary">
          <span className="awx-rules-badge" style={{ background: color }}>
            {catLabel}
          </span>
          {tempF !== null && <span>{tempF}°F</span>}
          <span>{activeMetar ? cond.label : loadingMetar ? 'Loading…' : 'No METAR'}</span>
          {activeMetar && windValText !== '—' && <span>{windValText}</span>}
        </div>
      ) : (
        <>
          <div>
            <h2 className="awx-airport-name">{airport.name}</h2>
            <div className="awx-airport-sub">{subLine}</div>
          </div>

          {activeMetar ? (
            <>
              <div className="awx-hero">
                <div className="awx-hero-left">
                  <div className="awx-temp-row">
                    <span className="awx-temp">{tempF !== null ? `${tempF}°F` : '—'}</span>
                    {tempC !== null && <span className="awx-temp-c">{tempC}°C</span>}
                  </div>
                  <div className="awx-condition">{cond.label}</div>
                </div>
                <div className="awx-hero-icon">
                  <WeatherIcon kind={cond.icon} />
                </div>
              </div>

              <div className="awx-rules-card">
                <div className="awx-rules-head">
                  <span className="awx-rules-badge" style={{ background: color }}>
                    {catLabel}
                  </span>
                  <span className="awx-rules-title" style={{ color }}>
                    {rule.title}
                  </span>
                </div>
                <div className="awx-rules-desc">{rulesSummary}</div>
                <div className="awx-meters-grid">
                  <SegmentedMeter title="Cloud Ceiling" metric={ceilingMetric} />
                  <SegmentedMeter title="Visibility" metric={visibMetric} />
                </div>
              </div>

              <div className="awx-wind-grid">
                <div className="awx-wind-cell">
                  <div className="awx-wind-top">
                    <div>
                      <div className="awx-meter-label">Wind</div>
                      <div className="awx-wind-val">
                        {windValText}
                        {windSubText && <span className="awx-wind-sub"> {windSubText}</span>}
                      </div>
                    </div>
                    {windDir !== null && (windKt ?? 0) > 0 && (
                      <span
                        className="awx-wind-compass"
                        title={`Wind from ${String(windDir).padStart(3, '0')}°`}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          width="16"
                          height="16"
                          style={{ transform: `rotate(${windDir + 180}deg)` }}
                          aria-hidden="true"
                        >
                          <path d="M12 3l5 14-5-3-5 3 5-14z" fill="currentColor" />
                        </svg>
                      </span>
                    )}
                  </div>
                  <WindTicks kt={windKt} />
                </div>
                <div className="awx-wind-cell">
                  <div className="awx-wind-top">
                    <div>
                      <div className="awx-meter-label">Gusts</div>
                      <div className="awx-wind-val">
                        {gustKt !== null ? `${gustKt} KT` : 'None'}{' '}
                        <span className="awx-wind-sub">
                          {gustMph !== null ? `${gustMph} mph` : 'Steady'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <WindTicks kt={gustKt ?? 0} />
                </div>
              </div>
            </>
          ) : (
            <div className="awx-empty">
              {loadingMetar ? 'Fetching live airport weather…' : 'No live METAR report available'}
            </div>
          )}

          <div className="awx-meta-row">
            <div className="awx-meta-cell">
              <span className="awx-meta-k">Runway</span>
              <span className="awx-meta-v">{runwayDisplay}</span>
            </div>
            <div className="awx-meta-cell">
              <span className="awx-meta-k">Dewpoint</span>
              <span className="awx-meta-v">{formatDewpoint(activeMetar?.dewpC)}</span>
            </div>
            <div className="awx-meta-cell">
              <span className="awx-meta-k">Pressure</span>
              <span className="awx-meta-v">{formatAltimeter(activeMetar?.altimHpa)}</span>
            </div>
          </div>

          {activeMetar?.rawOb?.trim() && (
            <details className="awx-raw-details">
              <summary className="awx-raw-summary">
                <span>Raw METAR</span>
                <span className="awx-raw-hint">Show / Hide</span>
              </summary>
              <div className="airport-callout-raw-code">{activeMetar.rawOb.trim()}</div>
            </details>
          )}
        </>
      )}
    </>
  );

  if (embedded) {
    return (
      <div
        id="tactical-airport-card"
        className="airport-card-embedded"
        aria-label={`${airport.icao} ${airport.name} airport weather details`}
      >
        {body}
      </div>
    );
  }

  return (
    <section
      ref={overlayRef}
      id="tactical-airport-card"
      className={`flight-card-overlay airport-card-overlay${isDragging ? ' is-dragging' : ''}${minimized ? ' is-minimized' : ''}`}
      style={pos ? { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto', bottom: 'auto' } : undefined}
      aria-label={`${airport.icao} ${airport.name} airport weather details`}
    >
      <div className="panel flight-card airport-card">{body}</div>
    </section>
  );
}
