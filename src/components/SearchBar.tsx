import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Pause,
  Plane,
  Play,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { geocodeLocation, type GeocodeResult } from '../lib/api';
import { latLonToTile } from '../lib/mercator';
import { getAirspaceName } from '../lib/sectorNames';
import { isSpeechSupported, startVoiceRecognition } from '../lib/speech';
import type { OpsMode, SimulatorScenarioId, TrackableAsset } from '../types/dispatch';
import type { AnimationPhase, ProjectionMode } from './MapCanvas';
import { UserMenu } from './UserMenu';

const QUICK_COMMANDS = [
  'KJFK',
  'KORD',
  'EGLL',
  'Tokyo',
  'Show radar',
  'Return to globe',
];

interface SearchBarProps {
  gridZoom: number;
  activeTilesetId: string;
  projectionMode: ProjectionMode;
  opsMode: OpsMode;
  scenarioId: SimulatorScenarioId;
  simPlaying: boolean;
  simSpeed: 1 | 5 | 20;
  flights: TrackableAsset[];
  phase: AnimationPhase;
  statusMessage: string | null;
  commandFeedback: string | null;
  errorMessage: string | null;
  onOpsModeChange: (mode: OpsMode) => void;
  onScenarioChange: (scenario: SimulatorScenarioId) => void;
  onToggleSimPlay: () => void;
  onSimSpeedChange: (speed: 1 | 5 | 20) => void;
  onResetScenario: () => void;
  onSubmitCommand: (rawText: string) => void;
  onSelectPlace: (place: GeocodeResult) => void;
  onSelectFlight: (flight: TrackableAsset) => void;
  onSearchError: (message: string | null) => void;
}

export function SearchBar({
  gridZoom,
  activeTilesetId,
  projectionMode,
  opsMode,
  scenarioId,
  simPlaying,
  simSpeed,
  flights,
  phase,
  statusMessage,
  commandFeedback,
  errorMessage,
  onOpsModeChange,
  onScenarioChange,
  onToggleSimPlay,
  onSimSpeedChange,
  onResetScenario,
  onSubmitCommand,
  onSelectPlace,
  onSelectFlight,
  onSearchError,
}: SearchBarProps) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GeocodeResult[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const stopVoiceRef = useRef<(() => void) | null>(null);
  const speechAvailable = isSpeechSupported();

  // Instant matching flights from current desk
  const normalizedQ = query.trim().toUpperCase().replace(/\s+/g, '');
  const matchingFlights =
    normalizedQ.length >= 2
      ? flights
          .filter(
            (f) =>
              f.callsign.includes(normalizedQ) ||
              f.carrierName.toUpperCase().includes(query.trim().toUpperCase()) ||
              f.origin?.icao === normalizedQ ||
              f.destination?.icao === normalizedQ,
          )
          .slice(0, 4)
      : [];

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2) {
      setSuggestions([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        setIsSearching(true);
        const results = await geocodeLocation(trimmed, 5, controller.signal);
        setSuggestions(results);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSuggestions([]);
        }
      } finally {
        setIsSearching(false);
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    return () => {
      stopVoiceRef.current?.();
    };
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setIsOpen(false);
    setSuggestions([]);
    onSubmitCommand(trimmed);
  };

  const handleVoiceToggle = () => {
    if (isListening) {
      stopVoiceRef.current?.();
      stopVoiceRef.current = null;
      setIsListening(false);
      setVoiceNote(null);
      return;
    }

    onSearchError(null);
    setVoiceNote('Listening… say a callsign ("Focus UAL 418"), airport ("Show KJFK"), or command');

    const stop = startVoiceRecognition({
      onStart: () => setIsListening(true),
      onInterim: (interim) => {
        setQuery(interim);
        setVoiceNote(`Heard: "${interim}"`);
      },
      onFinal: (transcript) => {
        setQuery(transcript);
        setIsListening(false);
        setVoiceNote(null);
        setIsOpen(false);
        onSubmitCommand(transcript);
      },
      onError: (msg) => {
        setIsListening(false);
        setVoiceNote(null);
        onSearchError(msg);
      },
      onEnd: () => {
        setIsListening(false);
        stopVoiceRef.current = null;
      },
    });

    if (stop) stopVoiceRef.current = stop;
    else setVoiceNote(null);
  };

  const showQuick = isOpen && query.trim().length < 2;
  const showDropdown = isOpen && (matchingFlights.length > 0 || suggestions.length > 0);
  const isAnimating =
    phase === 'world-overview' ||
    phase === 'rotating-globe' ||
    phase === 'highlighting' ||
    phase === 'zooming';

  return (
    <div ref={wrapperRef} className="search-overlay">
      <div className="brand-strip">
        <div className="brand-title">
          <span className={`brand-dot ${opsMode === 'live' ? 'dot-live' : 'dot-sim'}`} />
          <span>AeroDispatch</span>
          <span className="brand-sub">{activeTilesetId}</span>
          <span id="projection-mode-badge" className="projection-pill">
            {projectionMode === 'globe' ? '3D Globe' : '2D Map'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, pointerEvents: 'auto' }}>
          <div className="mode-switch" role="tablist" aria-label="Operations data mode">
            <button
              id="mode-live-btn"
              type="button"
              role="tab"
              aria-selected={opsMode === 'live'}
              className={`mode-btn ${opsMode === 'live' ? 'active' : ''}`}
              onClick={() => onOpsModeChange('live')}
            >
              Live ADS-B
            </button>
            <button
              id="mode-simulator-btn"
              type="button"
              role="tab"
              aria-selected={opsMode === 'simulator'}
              className={`mode-btn ${opsMode === 'simulator' ? 'active sim' : ''}`}
              onClick={() => onOpsModeChange('simulator')}
            >
              Simulator
            </button>
          </div>
          <UserMenu />
        </div>
      </div>

      <form
        id="location-search-form"
        className={`search-box ${isListening ? 'listening' : ''}`}
        onSubmit={handleSubmit}
        role="search"
      >
        {isSearching ? (
          <Loader2 size={17} className="search-icon" style={{ animation: 'spin 1s linear infinite' }} />
        ) : (
          <Search size={17} className="search-icon" />
        )}

        <input
          id="location-search-input"
          ref={inputRef}
          type="text"
          className="search-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
            onSearchError(null);
          }}
          onFocus={() => setIsOpen(true)}
          placeholder={
            isListening
              ? 'Speak callsign, airport, or command…'
              : 'Callsign (UAL418), KJFK, city, or command…'
          }
          aria-label="Search flights, airports, cities, or speak a dispatch command"
          autoComplete="off"
        />

        {query && (
          <button
            id="clear-search-btn"
            type="button"
            className="icon-btn"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
              onSearchError(null);
              inputRef.current?.focus();
            }}
            title="Clear"
            aria-label="Clear search"
          >
            <X size={15} />
          </button>
        )}

        <button
          id="voice-search-btn"
          type="button"
          className={`icon-btn ${isListening ? 'mic-active' : ''}`}
          onClick={handleVoiceToggle}
          title={
            speechAvailable
              ? isListening
                ? 'Stop voice command'
                : 'Speak a flight callsign, airport, or dispatch command'
              : 'Voice input unavailable in this browser'
          }
          aria-label={isListening ? 'Stop voice command' : 'Start voice command'}
        >
          {isListening ? <MicOff size={16} /> : <Mic size={16} />}
        </button>

        <button
          id="submit-search-btn"
          type="submit"
          className="icon-btn primary"
          disabled={!query.trim()}
          title="Execute command or locate"
          aria-label="Execute command or locate"
        >
          <ArrowRight size={16} />
        </button>
      </form>

      {opsMode === 'simulator' && (
        <div id="simulator-controls-bar" className="panel sim-bar">
          <div className="sim-scenarios">
            <button
              id="sim-scenario-storm"
              type="button"
              className={`sim-pill ${scenarioId === 'convective-storm' ? 'active' : ''}`}
              onClick={() => onScenarioChange('convective-storm')}
            >
              Storm &amp; Reroute
            </button>
            <button
              id="sim-scenario-holding"
              type="button"
              className={`sim-pill ${scenarioId === 'holding-fuel' ? 'active' : ''}`}
              onClick={() => onScenarioChange('holding-fuel')}
            >
              Holding &amp; Fuel
            </button>
          </div>

          <div className="sim-playback">
            <button
              id="sim-play-pause-btn"
              type="button"
              className="icon-btn-sm"
              onClick={onToggleSimPlay}
              title={simPlaying ? 'Pause simulation' : 'Play simulation'}
              aria-label={simPlaying ? 'Pause simulation' : 'Play simulation'}
            >
              {simPlaying ? <Pause size={13} /> : <Play size={13} />}
            </button>

            {([1, 5, 20] as const).map((spd) => (
              <button
                key={spd}
                id={`sim-speed-${spd}x`}
                type="button"
                className={`speed-pill ${simSpeed === spd ? 'active' : ''}`}
                onClick={() => onSimSpeedChange(spd)}
              >
                {spd}x
              </button>
            ))}

            <button
              id="sim-reset-btn"
              type="button"
              className="icon-btn-sm"
              onClick={onResetScenario}
              title="Reset scenario"
              aria-label="Reset scenario"
            >
              <RotateCcw size={13} />
            </button>
          </div>
        </div>
      )}

      {(showDropdown || showQuick) && (
        <div className="suggestions-panel">
          {matchingFlights.length > 0 && (
            <ul className="suggestions-list" role="listbox" aria-label="Matching flights">
              {matchingFlights.map((flight) => {
                const tile = latLonToTile(flight.lat, flight.lon, gridZoom);
                return (
                  <li key={flight.id}>
                    <button
                      type="button"
                      className="suggestion-item"
                      onClick={() => {
                        setQuery(flight.callsign);
                        setIsOpen(false);
                        setSuggestions([]);
                        onSelectFlight(flight);
                      }}
                    >
                      <Plane size={15} className="suggestion-pin" />
                      <div className="suggestion-body">
                        <div className="suggestion-name">
                          {flight.callsign} · {flight.aircraftType}
                        </div>
                        <div className="suggestion-sub">
                          {flight.origin && flight.destination
                            ? `${flight.origin.icao} → ${flight.destination.icao} · `
                            : ''}
                          FL{Math.round(flight.altitudeFt / 100)} · {flight.groundSpeedKts} kt
                        </div>
                      </div>
                      <span className="suggestion-tile-tag">
                        {getAirspaceName(tile).shortLabel}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {suggestions.length > 0 && (
            <ul className="suggestions-list" role="listbox" aria-label="Matching locations">
              {suggestions.map((place, idx) => {
                const tile = latLonToTile(place.lat, place.lon, gridZoom);
                return (
                  <li key={`${place.lat}-${place.lon}-${idx}`}>
                    <button
                      type="button"
                      className="suggestion-item"
                      onClick={() => {
                        setQuery(place.name);
                        setSuggestions([]);
                        setIsOpen(false);
                        onSearchError(null);
                        onSelectPlace(place);
                      }}
                    >
                      <MapPin size={15} className="suggestion-pin" />
                      <div className="suggestion-body">
                        <div className="suggestion-name">{place.name}</div>
                        <div className="suggestion-sub">{place.displayName}</div>
                      </div>
                      <span className="suggestion-tile-tag">
                        {getAirspaceName(tile).shortLabel}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {showQuick && (
            <div className="quick-cities">
              <div className="quick-cities-label">Quick voice / command examples</div>
              <div className="quick-cities-grid">
                {QUICK_COMMANDS.map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    className="chip-btn"
                    onClick={() => {
                      setQuery(cmd);
                      setIsOpen(false);
                      onSubmitCommand(cmd);
                    }}
                  >
                    {cmd}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {(voiceNote || errorMessage || (statusMessage && isAnimating) || commandFeedback) && (
        <div className="hud-toast-anchor">
          {voiceNote && (
            <div className="status-banner" role="status">
              <span className="status-spinner" style={{ background: 'var(--danger)' }} />
              <span>{voiceNote}</span>
            </div>
          )}

          {!voiceNote && errorMessage && (
            <div className="status-banner error" role="alert">
              <span>{errorMessage}</span>
            </div>
          )}

          {!voiceNote && !errorMessage && statusMessage && isAnimating && (
            <div id="animation-status-banner" className="status-banner" role="status">
              <span className="status-spinner" />
              <span>{statusMessage}</span>
            </div>
          )}

          {!voiceNote && !errorMessage && !isAnimating && commandFeedback && (
            <div id="command-feedback-banner" className="status-banner" role="status">
              <span>{commandFeedback}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
