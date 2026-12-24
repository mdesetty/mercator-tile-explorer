import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Search,
  X,
} from 'lucide-react';
import { geocodeLocation, type GeocodeResult } from '../lib/api';
import { latLonToTile } from '../lib/mercator';
import { isSpeechSupported, startVoiceRecognition } from '../lib/speech';
import type { AnimationPhase, ProjectionMode } from './MapCanvas';

const QUICK_CITIES = [
  'Tokyo',
  'Paris',
  'New York',
  'Cairo',
  'Sydney',
  'Reykjavik',
  'São Paulo',
  'Mumbai',
];

interface SearchBarProps {
  gridZoom: number;
  activeTilesetId: string;
  projectionMode: ProjectionMode;
  phase: AnimationPhase;
  statusMessage: string | null;
  errorMessage: string | null;
  onSelectPlace: (place: GeocodeResult) => void;
  onSearchError: (message: string | null) => void;
}

export function SearchBar({
  gridZoom,
  activeTilesetId,
  projectionMode,
  phase,
  statusMessage,
  errorMessage,
  onSelectPlace,
  onSearchError,
}: SearchBarProps) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GeocodeResult[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isSearching, setIsSearching] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const stopVoiceRef = useRef<(() => void) | null>(null);
  const speechAvailable = isSpeechSupported();

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Debounced autocomplete search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2) {
      setSuggestions([]);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        setIsSearching(true);
        const results = await geocodeLocation(trimmed, 6, controller.signal);
        setSuggestions(results);
        setActiveIndex(results.length > 0 ? 0 : -1);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSuggestions([]);
        }
      } finally {
        setIsSearching(false);
      }
    }, 240);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  // Cleanup voice recognition on unmount
  useEffect(() => {
    return () => {
      stopVoiceRef.current?.();
    };
  }, []);

  const executeSearchText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;

    onSearchError(null);
    setVoiceNote(null);
    setIsSearching(true);

    try {
      const results = await geocodeLocation(trimmed, 6);
      if (results.length === 0) {
        onSearchError(`No location found for "${trimmed}". Try a city, country, or lat, lon.`);
        setIsOpen(false);
        return;
      }

      const best = results[0];
      setQuery(best.name);
      setSuggestions([]);
      setIsOpen(false);
      onSelectPlace(best);
    } catch (err) {
      onSearchError((err as Error).message || 'Could not geocode location.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isOpen && activeIndex >= 0 && suggestions[activeIndex]) {
      const chosen = suggestions[activeIndex];
      setQuery(chosen.name);
      setSuggestions([]);
      setIsOpen(false);
      onSearchError(null);
      onSelectPlace(chosen);
      return;
    }
    void executeSearchText(query);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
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
    setVoiceNote('Listening… say any city or location in the world');

    const stop = startVoiceRecognition({
      onStart: () => {
        setIsListening(true);
      },
      onInterim: (interim) => {
        setQuery(interim);
        setVoiceNote(`Heard: "${interim}"`);
      },
      onFinal: (transcript) => {
        setQuery(transcript);
        setIsListening(false);
        setVoiceNote(null);
        void executeSearchText(transcript);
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

    if (stop) {
      stopVoiceRef.current = stop;
    } else {
      setVoiceNote(null);
    }
  };

  const showQuickCities = isOpen && query.trim().length < 2;
  const showSuggestions = isOpen && suggestions.length > 0;
  const isAnimating =
    phase === 'world-overview' ||
    phase === 'rotating-globe' ||
    phase === 'highlighting' ||
    phase === 'zooming';

  return (
    <div ref={wrapperRef} className="search-overlay">
      <div className="brand-strip">
        <div className="brand-title">
          <span className="brand-dot" />
          <span>Mercator Tile Explorer</span>
          <span className="brand-sub">{activeTilesetId}</span>
          <span id="projection-mode-badge" className="projection-pill">
            {projectionMode === 'globe' ? '3D Globe' : '2D Map'}
          </span>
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
          onKeyDown={handleKeyDown}
          placeholder={
            isListening
              ? 'Speak a city or location…'
              : 'Say or type a city, place, or lat, lon…'
          }
          aria-label="Search for a location or city anywhere in the world"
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
            title="Clear search"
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
                ? 'Stop voice input'
                : 'Speak a location or city'
              : 'Voice input unavailable in this browser'
          }
          aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
        >
          {isListening ? <MicOff size={16} /> : <Mic size={16} />}
        </button>

        <button
          id="submit-search-btn"
          type="submit"
          className="icon-btn primary"
          disabled={!query.trim() || isSearching}
          title="Locate & highlight Web Mercator tile"
          aria-label="Locate and highlight Web Mercator tile"
        >
          <ArrowRight size={16} />
        </button>
      </form>

      {(showSuggestions || showQuickCities) && (
        <div className="suggestions-panel">
          {showSuggestions && (
            <ul className="suggestions-list" role="listbox" aria-label="Matching locations">
              {suggestions.map((place, idx) => {
                const tile = latLonToTile(place.lat, place.lon, gridZoom);
                return (
                  <li key={`${place.lat}-${place.lon}-${idx}`}>
                    <button
                      type="button"
                      className={`suggestion-item ${idx === activeIndex ? 'active' : ''}`}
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
                        {tile.z}/{tile.x}/{tile.y}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {showQuickCities && (
            <div className="quick-cities">
              <div className="quick-cities-label">Try a location worldwide</div>
              <div className="quick-cities-grid">
                {QUICK_CITIES.map((city) => (
                  <button
                    key={city}
                    id={`quick-city-${city.toLowerCase().replace(/[^a-z0-9]/g, '-')}`}
                    type="button"
                    className="chip-btn"
                    onClick={() => {
                      setQuery(city);
                      setIsOpen(false);
                      void executeSearchText(city);
                    }}
                  >
                    {city}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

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
    </div>
  );
}
