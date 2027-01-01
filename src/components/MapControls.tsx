import { useState } from 'react';
import {
  CloudLightning,
  CloudRain,
  Globe,
  Grid3X3,
  Layers,
  Palette,
  PanelBottom,
  RadioTower,
  Tag,
} from 'lucide-react';
import type { TilesetSummary } from '../lib/api';
import type { FlightSelectionStyle } from '../types/dispatch';
import type { BasemapTheme, ProjectionMode } from './MapCanvas';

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

interface MapControlsProps {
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
  tilesDir: string;
  onTilesetChange: (id: string) => void;
  projectionMode: ProjectionMode;
  onResetWorld: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MapControls({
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
  tilesDir,
  onTilesetChange,
  projectionMode,
  onResetWorld,
}: MapControlsProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const tilesPerAxis = Math.pow(2, gridZoom).toLocaleString();
  const activeTileset = tilesets.find((t) => t.id === activeTilesetId);

  return (
    <aside className="controls-stack" aria-label="Map, sector grid, and aviation weather controls">
      <div
        className={`panel zoom-control-card${showGrid ? '' : ' is-off'}`}
        title="Tile grid zoom automatically matches the map zoom level as you zoom in or out"
      >
        <div className="control-header">
          <span className="control-label">Grid Level</span>
          <span className="control-meta zoom-auto-meta">
            <span>
              Z{gridZoom} · {tilesPerAxis}×{tilesPerAxis}
            </span>
            <span className="auto-badge">Auto</span>
          </span>
        </div>
      </div>

      <div className="panel toolbar-row">
        <button
          id="toggle-grid-btn"
          type="button"
          className={`tool-btn ${showGrid ? 'active' : ''}`}
          onClick={onToggleGrid}
          title="Toggle Web Mercator sector grid & traffic heat"
        >
          <Grid3X3 size={14} />
          <span>Grid</span>
        </button>

        <button
          id="toggle-sigmets-btn"
          type="button"
          className={`tool-btn ${showSigmets ? 'active' : ''}`}
          onClick={onToggleSigmets}
          title="Toggle live SIGMET / Convective hazard polygons"
        >
          <CloudLightning size={14} />
          <span>SIGMET</span>
        </button>

        <button
          id="toggle-radar-btn"
          type="button"
          className={`tool-btn ${showRadar ? 'active' : ''}`}
          onClick={onToggleRadar}
          title="Toggle RainViewer live global precipitation radar"
        >
          <CloudRain size={14} />
          <span>Radar</span>
        </button>

        <button
          id="toggle-airports-btn"
          type="button"
          className={`tool-btn ${showAirports ? 'active' : ''}`}
          onClick={onToggleAirports}
          title="Toggle airport METAR flight-category dots"
        >
          <RadioTower size={14} />
          <span>METAR</span>
        </button>

        <button
          id="world-view-btn"
          type="button"
          className={`tool-btn ${projectionMode === 'globe' ? 'active' : ''}`}
          onClick={onResetWorld}
          title="Return to 3D Globe world view"
        >
          <Globe size={14} />
          <span>3D Globe</span>
        </button>

        <button
          id="basemap-drawer-btn"
          type="button"
          className={`tool-btn ${drawerOpen ? 'active' : ''}`}
          onClick={() => setDrawerOpen((prev) => !prev)}
          title="Protomaps basemap & display settings"
          aria-expanded={drawerOpen}
        >
          <Layers size={14} />
        </button>
      </div>

      {drawerOpen && (
        <div id="basemap-settings-drawer" className="panel basemap-drawer">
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
            <div className="selection-style-grid" role="group" aria-label="Selected flight indicator style">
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

          {activeTileset && (
            <div className="tileset-meta">
              <div>
                <strong>{activeTileset.name}</strong> v{activeTileset.version} ·{' '}
                {formatBytes(activeTileset.sizeBytes)}
              </div>
              <div style={{ marginTop: 4 }}>
                Drop any <code>.pmtiles</code> archive into{' '}
                <code>{tilesDir || './tiles'}</code> to serve it locally.
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
