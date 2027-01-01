import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  CloudLightning,
  CloudRain,
  Globe,
  Grid3X3,
  Layers,
  List,
  Palette,
  PanelBottom,
  Radio,
  RadioTower,
  Tag,
  X,
} from 'lucide-react';
import { getAirportCategoryColor } from '../lib/airportWeather';
import type { TilesetSummary } from '../lib/api';
import type { TileCoord } from '../lib/mercator';
import { getAirspaceName } from '../lib/sectorNames';
import type {
  AirportStation,
  FlightSelectionStyle,
  OpsMode,
  TrackableAsset,
} from '../types/dispatch';
import type { BasemapTheme, ProjectionMode } from './MapCanvas';

export type SheetDetent = 'peek' | 'half' | 'full';
export type MobileSheetView = 'queue' | 'flight' | 'airport' | 'layers' | 'tile';

const THEMES: { id: BasemapTheme; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'grayscale', label: 'Grey' },
  { id: 'white', label: 'White' },
];

const SELECTION_STYLES: { id: FlightSelectionStyle; label: string }[] = [
  { id: 'box', label: 'Box' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'off', label: 'Off' },
];

interface MobileBottomSheetProps {
  view: MobileSheetView;
  detent: SheetDetent;
  isLandscape?: boolean;
  onDetentChange: (d: SheetDetent) => void;
  onViewChange: (v: MobileSheetView) => void;
  opsMode: OpsMode;
  flightsCount: number;
  alertCount: number;
  criticalCount: number;
  selectedTileFilter: TileCoord | null;
  selectedFlight: TrackableAsset | null;
  selectedAirport: AirportStation | null;
  onClearTileFilter: () => void;
  onCloseFlight: () => void;
  onCloseAirport: () => void;
  gridZoom: number;
  showGrid: boolean;
  onToggleGrid: () => void;
  showTileLabels: boolean;
  onToggleTileLabels: () => void;
  showTileCard: boolean;
  onToggleTileCard: () => void;
  showAltitudeLegend: boolean;
  onToggleAltitudeLegend: () => void;
  showSigmets: boolean;
  onToggleSigmets: () => void;
  showRadar: boolean;
  onToggleRadar: () => void;
  showAirports: boolean;
  onToggleAirports: () => void;
  flightSelectionStyle: FlightSelectionStyle;
  onFlightSelectionStyleChange: (style: FlightSelectionStyle) => void;
  theme: BasemapTheme;
  onThemeChange: (theme: BasemapTheme) => void;
  tilesets: TilesetSummary[];
  activeTilesetId: string;
  onTilesetChange: (id: string) => void;
  queueContent: ReactNode;
  flightContent: ReactNode;
  airportContent: ReactNode;
  tileContent: ReactNode;
}

function getDetentPx(detent: SheetDetent, viewportH: number, isLandscape: boolean): number {
  if (detent === 'peek') return isLandscape ? 52 : 68;
  if (detent === 'half') {
    return isLandscape
      ? Math.min(Math.round(viewportH * 0.62), 252)
      : Math.min(Math.round(viewportH * 0.48), 430);
  }
  return isLandscape ? Math.max(220, viewportH - 64) : Math.round(viewportH * 0.84);
}

export function MobileBottomSheet({
  view,
  detent,
  isLandscape = false,
  onDetentChange,
  onViewChange,
  opsMode,
  flightsCount,
  alertCount,
  criticalCount,
  selectedTileFilter,
  selectedFlight,
  selectedAirport,
  onClearTileFilter,
  onCloseFlight,
  onCloseAirport,
  gridZoom,
  showGrid,
  onToggleGrid,
  showTileLabels,
  onToggleTileLabels,
  showTileCard,
  onToggleTileCard,
  showAltitudeLegend,
  onToggleAltitudeLegend,
  showSigmets,
  onToggleSigmets,
  showRadar,
  onToggleRadar,
  showAirports,
  onToggleAirports,
  flightSelectionStyle,
  onFlightSelectionStyleChange,
  theme,
  onThemeChange,
  tilesets,
  activeTilesetId,
  onTilesetChange,
  queueContent,
  flightContent,
  airportContent,
  tileContent,
}: MobileBottomSheetProps) {
  const [dragHeightPx, setDragHeightPx] = useState<number | null>(null);
  const dragStateRef = useRef<{
    startY: number;
    startHeight: number;
    moved: boolean;
  } | null>(null);

  const airspace = selectedTileFilter ? getAirspaceName(selectedTileFilter) : null;
  const tilesPerAxis = Math.pow(2, gridZoom).toLocaleString();

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const viewportH = window.innerHeight || 844;
    dragStateRef.current = {
      startY: e.clientY,
      startHeight: getDetentPx(detent, viewportH, isLandscape),
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const deltaY = drag.startY - e.clientY;
    if (Math.abs(deltaY) > 6) {
      drag.moved = true;
    }
    const viewportH = window.innerHeight || 844;
    const minH = isLandscape ? 50 : 64;
    const maxH = isLandscape ? Math.max(220, viewportH - 58) : Math.round(viewportH * 0.88);
    const nextH = Math.max(minH, Math.min(maxH, drag.startHeight + deltaY));
    setDragHeightPx(nextH);
  };

  const finishDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    dragStateRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const viewportH = window.innerHeight || 844;
    if (!drag.moved) {
      setDragHeightPx(null);
      onDetentChange(detent === 'peek' ? 'half' : 'peek');
      return;
    }

    const finalH = dragHeightPx ?? drag.startHeight;
    setDragHeightPx(null);

    const peekH = getDetentPx('peek', viewportH, isLandscape);
    const halfH = getDetentPx('half', viewportH, isLandscape);
    const fullH = getDetentPx('full', viewportH, isLandscape);

    const dPeek = Math.abs(finalH - peekH);
    const dHalf = Math.abs(finalH - halfH);
    const dFull = Math.abs(finalH - fullH);

    if (dPeek <= dHalf && dPeek <= dFull) onDetentChange('peek');
    else if (dHalf <= dFull) onDetentChange('half');
    else onDetentChange('full');
  };

  const fl = selectedFlight
    ? Math.round(selectedFlight.altitudeFt / 100)
        .toString()
        .padStart(3, '0')
    : '';

  const showFlightView = view === 'flight' && Boolean(selectedFlight);
  const showAirportView = !showFlightView && view === 'airport' && Boolean(selectedAirport);
  const inlineStyle =
    dragHeightPx !== null ? { height: `${dragHeightPx}px` } : undefined;

  return (
    <section
      id="mobile-bottom-sheet"
      className={`panel mobile-sheet detent-${detent} ${dragHeightPx !== null ? 'dragging' : ''}`}
      style={inlineStyle}
      aria-label="Mobile dispatch drawer"
    >
      <div
        className="mobile-sheet-handle"
        role="slider"
        tabIndex={0}
        aria-label="Resize bottom drawer"
        aria-valuemin={0}
        aria-valuemax={2}
        aria-valuenow={detent === 'peek' ? 0 : detent === 'half' ? 1 : 2}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onDetentChange(detent === 'peek' ? 'half' : 'peek');
          }
        }}
      >
        <span className="mobile-grab-bar" aria-hidden="true" />
      </div>

      <div className="mobile-sheet-header">
        <div className="mobile-sheet-title-area">
          {showFlightView && selectedFlight ? (
            detent === 'peek' ? (
              <button
                type="button"
                className="mobile-peek-summary"
                onClick={() => onDetentChange('half')}
              >
                <span className={`sev-dot sev-${selectedFlight.severity}`} />
                <strong className="mobile-flight-callsign">
                  {selectedFlight.callsign}
                </strong>
                <span className="mobile-flight-sub">
                  {selectedFlight.origin && selectedFlight.destination
                    ? `${selectedFlight.origin.icao} → ${selectedFlight.destination.icao}`
                    : `FL${fl} · ${selectedFlight.groundSpeedKts}kt`}
                </span>
              </button>
            ) : (
              <>
                <button
                  id="mobile-back-to-queue-btn"
                  type="button"
                  className="mobile-back-btn"
                  onClick={() => {
                    onViewChange('queue');
                    onDetentChange('half');
                  }}
                >
                  <ArrowLeft size={14} />
                  <span>Queue</span>
                </button>
                <span className="mobile-sheet-badge">
                  <span className={`sev-dot sev-${selectedFlight.severity}`} />
                  {selectedFlight.callsign}
                </span>
              </>
            )
          ) : showAirportView && selectedAirport ? (
            detent === 'peek' ? (
              <button
                type="button"
                className="mobile-peek-summary"
                onClick={() => onDetentChange('half')}
              >
                <span
                  className="sev-dot"
                  style={{ background: getAirportCategoryColor(selectedAirport) }}
                />
                <strong className="mobile-flight-callsign">
                  {selectedAirport.icao}
                </strong>
                <span className="mobile-flight-sub">
                  {selectedAirport.metar?.fltCat && selectedAirport.metar.fltCat !== 'UNKNOWN'
                    ? selectedAirport.metar.fltCat
                    : selectedAirport.city || selectedAirport.name}
                </span>
              </button>
            ) : (
              <>
                <button
                  id="mobile-back-to-queue-btn"
                  type="button"
                  className="mobile-back-btn"
                  onClick={() => {
                    onViewChange('queue');
                    onDetentChange('half');
                  }}
                >
                  <ArrowLeft size={14} />
                  <span>Queue</span>
                </button>
                <span className="mobile-sheet-badge">
                  <span
                    className="sev-dot"
                    style={{ background: getAirportCategoryColor(selectedAirport) }}
                  />
                  {selectedAirport.icao}
                  {selectedAirport.iata ? ` (${selectedAirport.iata})` : ''}
                </span>
              </>
            )
          ) : view === 'layers' ? (
            <span className="mobile-sheet-heading">
              <Layers size={14} className="mobile-heading-icon" />
              <span>Map Layers &amp; Grid</span>
            </span>
          ) : view === 'tile' ? (
            <span className="mobile-sheet-heading">
              <Grid3X3 size={14} className="mobile-heading-icon" />
              <span>Sector Inspector</span>
            </span>
          ) : (
            <div className="mobile-queue-heading">
              <button
                type="button"
                className="mobile-peek-summary"
                onClick={() => onDetentChange(detent === 'peek' ? 'half' : 'peek')}
              >
                <Radio
                  size={13}
                  className={opsMode === 'live' ? 'pulse-green-icon' : 'pulse-amber-icon'}
                />
                <span className="mobile-queue-label">
                  {airspace
                    ? airspace.displayName
                    : opsMode === 'live'
                      ? 'Live Desk'
                      : 'Sim Desk'}
                </span>
                <span className="mobile-count-pill">{flightsCount}</span>
                {alertCount > 0 && (
                  <span
                    className={`alert-count-pill ${criticalCount > 0 ? 'critical' : 'warning'}`}
                  >
                    {alertCount}
                  </span>
                )}
              </button>
              {airspace && (
                <button
                  type="button"
                  className="mobile-chip-clear"
                  onClick={onClearTileFilter}
                  aria-label="Clear sector filter"
                  title="Clear sector filter"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="mobile-sheet-actions">
          {showFlightView ? (
            <>
              {detent !== 'full' && (
                <button
                  id="mobile-sheet-expand-btn"
                  type="button"
                  className="mobile-icon-btn"
                  onClick={() => onDetentChange(detent === 'peek' ? 'half' : 'full')}
                  aria-label="Expand drawer"
                  title="Expand drawer"
                >
                  <ChevronUp size={17} />
                </button>
              )}
              {detent !== 'peek' && (
                <button
                  id="mobile-sheet-minimize-btn"
                  type="button"
                  className="mobile-icon-btn"
                  onClick={() => onDetentChange('peek')}
                  aria-label="Minimize drawer"
                  title="Minimize drawer"
                >
                  <ChevronDown size={17} />
                </button>
              )}
              <button
                id="mobile-sheet-close-btn"
                type="button"
                className="mobile-icon-btn"
                onClick={onCloseFlight}
                aria-label="Close flight details"
                title="Close flight details"
              >
                <X size={16} />
              </button>
            </>
          ) : showAirportView ? (
            <>
              {detent !== 'full' && (
                <button
                  id="mobile-sheet-expand-btn"
                  type="button"
                  className="mobile-icon-btn"
                  onClick={() => onDetentChange(detent === 'peek' ? 'half' : 'full')}
                  aria-label="Expand drawer"
                  title="Expand drawer"
                >
                  <ChevronUp size={17} />
                </button>
              )}
              {detent !== 'peek' && (
                <button
                  id="mobile-sheet-minimize-btn"
                  type="button"
                  className="mobile-icon-btn"
                  onClick={() => onDetentChange('peek')}
                  aria-label="Minimize drawer"
                  title="Minimize drawer"
                >
                  <ChevronDown size={17} />
                </button>
              )}
              <button
                id="mobile-sheet-close-btn"
                type="button"
                className="mobile-icon-btn"
                onClick={onCloseAirport}
                aria-label="Close airport weather"
                title="Close airport weather"
              >
                <X size={16} />
              </button>
            </>
          ) : view === 'layers' || view === 'tile' ? (
            <>
              {detent !== 'peek' && (
                <button
                  id="mobile-sheet-minimize-btn"
                  type="button"
                  className="mobile-icon-btn"
                  onClick={() => onDetentChange('peek')}
                  aria-label="Minimize drawer"
                  title="Minimize drawer"
                >
                  <ChevronDown size={17} />
                </button>
              )}
              <button
                id="mobile-sheet-close-btn"
                type="button"
                className="mobile-icon-btn"
                onClick={() => {
                  onViewChange('queue');
                  onDetentChange('peek');
                }}
                aria-label="Close drawer"
                title="Close drawer"
              >
                <X size={16} />
              </button>
            </>
          ) : (
            <>
              {detent !== 'full' && (
                <button
                  id="mobile-sheet-expand-btn"
                  type="button"
                  className="mobile-icon-btn"
                  onClick={() => onDetentChange(detent === 'peek' ? 'half' : 'full')}
                  aria-label="Expand drawer"
                  title="Expand drawer"
                >
                  <ChevronUp size={17} />
                </button>
              )}
              {detent !== 'peek' && (
                <button
                  id="mobile-sheet-minimize-btn"
                  type="button"
                  className="mobile-icon-btn"
                  onClick={() => onDetentChange('peek')}
                  aria-label="Minimize drawer"
                  title="Minimize drawer"
                >
                  <ChevronDown size={17} />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {detent !== 'peek' && (
        <div className="mobile-sheet-body">
          {showFlightView ? (
            flightContent
          ) : showAirportView ? (
            airportContent
          ) : view === 'tile' ? (
            tileContent
          ) : view === 'layers' ? (
            <div id="mobile-layers-panel" className="mobile-layers-panel">
              <div className="drawer-toggle-row">
                <span className="control-label">Grid Level</span>
                <span className="control-meta zoom-auto-meta">
                  <span>
                    Z{gridZoom} · {tilesPerAxis}×{tilesPerAxis}
                  </span>
                  <span className="auto-badge">Auto</span>
                </span>
              </div>

              <div>
                <div className="control-header" style={{ marginBottom: 7 }}>
                  <span className="control-label">Map Overlays</span>
                </div>
                <div className="mobile-layers-grid">
                  <button
                    id="toggle-grid-btn"
                    type="button"
                    className={`tool-btn mobile-layer-btn ${showGrid ? 'active' : ''}`}
                    onClick={onToggleGrid}
                  >
                    <Grid3X3 size={15} />
                    <span>Grid</span>
                  </button>
                  <button
                    id="toggle-sigmets-btn"
                    type="button"
                    className={`tool-btn mobile-layer-btn ${showSigmets ? 'active' : ''}`}
                    onClick={onToggleSigmets}
                  >
                    <CloudLightning size={15} />
                    <span>SIGMET</span>
                  </button>
                  <button
                    id="toggle-radar-btn"
                    type="button"
                    className={`tool-btn mobile-layer-btn ${showRadar ? 'active' : ''}`}
                    onClick={onToggleRadar}
                  >
                    <CloudRain size={15} />
                    <span>Radar</span>
                  </button>
                  <button
                    id="toggle-airports-btn"
                    type="button"
                    className={`tool-btn mobile-layer-btn ${showAirports ? 'active' : ''}`}
                    onClick={onToggleAirports}
                  >
                    <RadioTower size={15} />
                    <span>METAR</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="control-header" style={{ marginBottom: 7 }}>
                  <span className="control-label">Protomaps Flavor</span>
                </div>
                <div className="theme-grid">
                  {THEMES.map((item) => (
                    <button
                      key={item.id}
                      id={`theme-btn-${item.id}`}
                      type="button"
                      className={`theme-btn ${theme === item.id ? 'active' : ''}`}
                      onClick={() => onThemeChange(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="drawer-toggle-row">
                <span className="control-label">Tile / Sector Labels</span>
                <button
                  id="toggle-labels-btn"
                  type="button"
                  className={`tool-btn ${showTileLabels && showGrid ? 'active' : ''}`}
                  onClick={onToggleTileLabels}
                  disabled={!showGrid}
                >
                  <Tag size={13} />
                  <span>{showTileLabels ? 'On' : 'Off'}</span>
                </button>
              </div>

              <div className="drawer-toggle-row">
                <span className="control-label">Tile Inspector Card</span>
                <button
                  id="toggle-tile-card-btn"
                  type="button"
                  className={`tool-btn ${showTileCard ? 'active' : ''}`}
                  onClick={onToggleTileCard}
                >
                  <PanelBottom size={13} />
                  <span>{showTileCard ? 'On' : 'Off'}</span>
                </button>
              </div>

              <div className="drawer-toggle-row">
                <span className="control-label">Map Legend</span>
                <button
                  id="toggle-altitude-legend-btn"
                  type="button"
                  className={`tool-btn ${showAltitudeLegend ? 'active' : ''}`}
                  onClick={onToggleAltitudeLegend}
                >
                  <Palette size={13} />
                  <span>{showAltitudeLegend ? 'On' : 'Off'}</span>
                </button>
              </div>

              <div>
                <div className="control-header" style={{ marginBottom: 7 }}>
                  <span className="control-label">Selected Flight</span>
                </div>
                <div
                  className="selection-style-grid"
                  role="group"
                  aria-label="Selected flight indicator style"
                >
                  {SELECTION_STYLES.map((item) => (
                    <button
                      key={item.id}
                      id={`selection-style-${item.id}`}
                      type="button"
                      aria-pressed={flightSelectionStyle === item.id}
                      className={`theme-btn ${flightSelectionStyle === item.id ? 'active' : ''}`}
                      onClick={() => onFlightSelectionStyleChange(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {tilesets.length > 0 && (
                <div>
                  <div className="control-header" style={{ marginBottom: 7 }}>
                    <span className="control-label">Local PMTiles Archive</span>
                    <span className="control-meta">{tilesets.length} found</span>
                  </div>
                  <select
                    id="tileset-select"
                    className="tileset-select"
                    value={activeTilesetId}
                    onChange={(e) => onTilesetChange(e.target.value)}
                    aria-label="Select local PMTiles basemap archive"
                  >
                    {tilesets.map((ts) => (
                      <option key={ts.id} value={ts.id}>
                        {ts.fileName} (z{ts.minZoom}–z{ts.maxZoom})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ) : (
            queueContent
          )}
        </div>
      )}
    </section>
  );
}

interface MobileMapActionsProps {
  sheetView: MobileSheetView;
  sheetDetent: SheetDetent;
  projectionMode: ProjectionMode;
  alertCount: number;
  criticalCount: number;
  onToggleLayers: () => void;
  onResetWorld: () => void;
  onToggleQueue: () => void;
}

export function MobileMapActions({
  sheetView,
  sheetDetent,
  projectionMode,
  alertCount,
  criticalCount,
  onToggleLayers,
  onResetWorld,
  onToggleQueue,
}: MobileMapActionsProps) {
  const layersActive = sheetView === 'layers' && sheetDetent !== 'peek';
  const queueActive = sheetView === 'queue' && sheetDetent !== 'peek';

  return (
    <div className="mobile-fab-stack" aria-label="Quick map actions">
      <button
        id="mobile-layers-btn"
        type="button"
        className={`panel mobile-fab-btn ${layersActive ? 'active' : ''}`}
        onClick={onToggleLayers}
        aria-label="Toggle map layers and grid settings"
        title="Map Layers & Grid"
      >
        <Layers size={18} />
      </button>

      <button
        id="mobile-globe-btn"
        type="button"
        className={`panel mobile-fab-btn ${projectionMode === 'globe' ? 'active' : ''}`}
        onClick={onResetWorld}
        aria-label="Return to 3D Globe view"
        title="3D Globe"
      >
        <Globe size={18} />
      </button>

      <button
        id="mobile-queue-btn"
        type="button"
        className={`panel mobile-fab-btn ${queueActive ? 'active' : ''}`}
        onClick={onToggleQueue}
        aria-label="Toggle dispatch queue drawer"
        title="Dispatch Queue"
      >
        <List size={18} />
        {alertCount > 0 && (
          <span
            className={`mobile-fab-dot ${criticalCount > 0 ? 'critical' : 'warning'}`}
            aria-hidden="true"
          />
        )}
      </button>
    </div>
  );
}
