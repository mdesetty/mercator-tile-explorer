import { Crosshair, Globe, Play, Compass, Loader2 } from 'lucide-react';
import type { GeocodeResult } from '../lib/api';
import {
  tileSpanKm,
  tileToBounds,
  tileToQuadkey,
  type TileCoord,
} from '../lib/mercator';
import { getAirspaceName } from '../lib/sectorNames';

interface TileInspectorProps {
  tile: TileCoord | null;
  place: GeocodeResult | null;
  isReverseGeocoding: boolean;
  embedded?: boolean;
  onReplayAnimation: () => void;
  onFitTile: () => void;
  onResetWorld: () => void;
}

function formatCoord(value: number, pos: string, neg: string): string {
  const dir = value >= 0 ? pos : neg;
  return `${Math.abs(value).toFixed(4)}° ${dir}`;
}

function formatKm(km: number): string {
  if (km >= 100) return `${Math.round(km).toLocaleString()} km`;
  return `${km.toFixed(1)} km`;
}

export function TileInspector({
  tile,
  place,
  isReverseGeocoding,
  embedded = false,
  onReplayAnimation,
  onFitTile,
  onResetWorld,
}: TileInspectorProps) {
  if (!tile) {
    const hint = (
      <div className={embedded ? 'inspector-hint-embedded' : 'panel inspector-hint'}>
        <Compass size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <span>
          Say or type a city to spin the 3D globe, highlight its Web Mercator tile in blue, and transition smoothly into the 2D map.
        </span>
      </div>
    );
    if (embedded) return hint;
    return (
      <section className="inspector-overlay" aria-label="Usage hint">
        {hint}
      </section>
    );
  }

  const bounds = tileToBounds(tile);
  const quadkey = tileToQuadkey(tile);
  const span = tileSpanKm(tile);
  const lat = place?.lat ?? (bounds.north + bounds.south) / 2;
  const lon = place?.lon ?? (bounds.east + bounds.west) / 2;

  const cardBody = (
    <>
        <div className="inspector-top">
          <div style={{ minWidth: 0 }}>
            <h2 className="inspector-place-name">
              {isReverseGeocoding ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} />
                  Reverse geocoding…
                </span>
              ) : (
                place?.name || getAirspaceName(tile).displayName
              )}
            </h2>
            <p className="inspector-address">
              {place?.displayName || 'Click Replay to animate from 3D globe'}
            </p>
          </div>

          {place && (
            <span className="source-pill">
              {place.source === 'nominatim' ? 'Nominatim' : 'Offline Atlas'}
            </span>
          )}
        </div>

        <div className="tile-badge-row">
          <div>
            <div className="tile-badge-label">Web Mercator Tile (Z / X / Y)</div>
            <div id="selected-tile-id" className="tile-badge-value">
              {tile.z} / {tile.x} / {tile.y}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="tile-badge-label">Quadkey</div>
            <div className="tile-badge-value" style={{ fontSize: 13.5 }}>
              {quadkey}
            </div>
          </div>
        </div>

        <div className="metrics-grid">
          <div className="metric-cell">
            <div className="metric-key">Coordinates</div>
            <div className="metric-val">
              <div>{formatCoord(lat, 'N', 'S')}</div>
              <div>{formatCoord(lon, 'E', 'W')}</div>
            </div>
          </div>

          <div className="metric-cell">
            <div className="metric-key">Tile Span</div>
            <div className="metric-val">
              {formatKm(span.widthKm)} × {formatKm(span.heightKm)}
            </div>
          </div>

          <div className="metric-cell" style={{ gridColumn: '1 / -1' }}>
            <div className="metric-key">Tile Bounds (W, S, E, N)</div>
            <div className="metric-val">
              {bounds.west.toFixed(2)}°, {bounds.south.toFixed(2)}° →{' '}
              {bounds.east.toFixed(2)}°, {bounds.north.toFixed(2)}°
            </div>
          </div>
        </div>

        <div className="inspector-actions">
          <button
            id="replay-animation-btn"
            type="button"
            className="action-btn primary"
            onClick={onReplayAnimation}
            title="Spin 3D globe, highlight blue tile, and transition to 2D map"
          >
            <Play size={13} />
            <span>Replay</span>
          </button>

          <button
            id="fit-tile-btn"
            type="button"
            className="action-btn"
            onClick={onFitTile}
            title="Fit 2D camera to this Web Mercator tile"
          >
            <Crosshair size={13} />
            <span>Fit Tile</span>
          </button>

          <button
            id="inspector-world-btn"
            type="button"
            className="action-btn"
            onClick={onResetWorld}
            title="Return to 3D Globe world view"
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
        id="tile-inspector-card"
        className="inspector-card-embedded"
        aria-label="Selected Web Mercator tile details"
      >
        {cardBody}
      </div>
    );
  }

  return (
    <section
      id="tile-inspector-card"
      className="inspector-overlay"
      aria-label="Selected Web Mercator tile details"
    >
      <div className="panel inspector-card">{cardBody}</div>
    </section>
  );
}
