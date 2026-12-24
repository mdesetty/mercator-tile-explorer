import { useState } from 'react';
import {
  Globe,
  Grid3X3,
  Layers,
  Minus,
  Plus,
  Tag,
} from 'lucide-react';
import type { TilesetSummary } from '../lib/api';
import type { BasemapTheme, ProjectionMode } from './MapCanvas';

const ZOOM_PRESETS = [3, 4, 5, 6];
const THEMES: { id: BasemapTheme; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'grayscale', label: 'Grey' },
  { id: 'white', label: 'White' },
  { id: 'dark', label: 'Dark' },
];

interface MapControlsProps {
  gridZoom: number;
  onGridZoomChange: (z: number) => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  showTileLabels: boolean;
  onToggleTileLabels: () => void;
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
  onGridZoomChange,
  showGrid,
  onToggleGrid,
  showTileLabels,
  onToggleTileLabels,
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

  const tilesPerAxis = Math.pow(2, gridZoom);
  const activeTileset = tilesets.find((t) => t.id === activeTilesetId);

  return (
    <aside className="controls-stack" aria-label="Map and Web Mercator grid controls">
      <div className="panel zoom-control-card">
        <div className="control-header">
          <span className="control-label">Mercator Grid Z</span>
          <span className="control-meta">
            Z{gridZoom} · {tilesPerAxis}×{tilesPerAxis}
          </span>
        </div>

        <div className="zoom-stepper">
          <button
            id="grid-zoom-minus"
            type="button"
            className="stepper-btn"
            disabled={gridZoom <= 2}
            onClick={() => onGridZoomChange(Math.max(2, gridZoom - 1))}
            title="Coarser tile grid (Z-1)"
            aria-label="Decrease grid zoom level"
          >
            <Minus size={14} />
          </button>

          <div className="zoom-presets">
            {ZOOM_PRESETS.map((z) => (
              <button
                key={z}
                id={`grid-zoom-preset-${z}`}
                type="button"
                className={`zoom-pill ${gridZoom === z ? 'active' : ''}`}
                onClick={() => onGridZoomChange(z)}
              >
                Z{z}
              </button>
            ))}
          </div>

          <button
            id="grid-zoom-plus"
            type="button"
            className="stepper-btn"
            disabled={gridZoom >= 10}
            onClick={() => onGridZoomChange(Math.min(10, gridZoom + 1))}
            title="Finer tile grid (Z+1)"
            aria-label="Increase grid zoom level"
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      <div className="panel toolbar-row">
        <button
          id="toggle-grid-btn"
          type="button"
          className={`tool-btn ${showGrid ? 'active' : ''}`}
          onClick={onToggleGrid}
          title="Toggle grey Web Mercator tile grid"
        >
          <Grid3X3 size={14} />
          <span>Grid</span>
        </button>

        <button
          id="toggle-labels-btn"
          type="button"
          className={`tool-btn ${showTileLabels && showGrid ? 'active' : ''}`}
          onClick={onToggleTileLabels}
          disabled={!showGrid}
          title="Toggle Z/X/Y tile labels"
        >
          <Tag size={14} />
          <span>Z/X/Y</span>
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
          title="Local Protomaps basemap settings"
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
