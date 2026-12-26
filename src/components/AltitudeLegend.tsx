import { X } from 'lucide-react';
import {
  ALTITUDE_COLOR_STOPS,
  ALTITUDE_GRADIENT_CSS,
  GROUND_COLOR,
  METAR_LEGEND_ITEMS,
  METAR_UNKNOWN_COLOR,
} from '../lib/altitudeColors';

interface AltitudeLegendProps {
  onClose: () => void;
  showMetar?: boolean;
  compact?: boolean;
  raised?: boolean;
}

export function AltitudeLegend({
  onClose,
  showMetar = true,
  compact = false,
  raised = false,
}: AltitudeLegendProps) {
  return (
    <aside
      id="altitude-legend"
      className={`panel altitude-legend${compact ? ' is-compact' : ''}${raised ? ' is-raised' : ''}`}
      aria-label="Map altitude and airport METAR color legend"
    >
      <div className="altitude-legend-header">
        <span className="altitude-legend-title">ALTITUDE (FT)</span>
        <button
          id="close-altitude-legend-btn"
          type="button"
          className="altitude-legend-close"
          onClick={onClose}
          title="Hide map legend"
          aria-label="Hide map legend"
        >
          <X size={12} />
        </button>
      </div>

      <div className="altitude-legend-row">
        <div className="altitude-ground-chip">
          <span
            className="altitude-swatch"
            style={{ backgroundColor: GROUND_COLOR }}
            aria-hidden="true"
          />
          <span>Ground</span>
        </div>

        <div className="altitude-scale">
          <div
            className="altitude-gradient-bar"
            style={{ background: ALTITUDE_GRADIENT_CSS }}
            aria-hidden="true"
          />
          <div className="altitude-ticks" aria-hidden="true">
            {ALTITUDE_COLOR_STOPS.map((stop) => (
              <span key={stop.ft}>{stop.label}</span>
            ))}
          </div>
        </div>
      </div>

      {showMetar && (
        <>
          <div className="legend-divider" aria-hidden="true" />
          <div id="metar-legend" className="metar-legend-section">
            <div className="metar-legend-header">
              <span className="altitude-legend-title">AIRPORT METAR</span>
              <span
                className="metar-unknown-chip"
                title="No current METAR report available"
              >
                <span
                  className="metar-dot"
                  style={{ backgroundColor: METAR_UNKNOWN_COLOR }}
                  aria-hidden="true"
                />
                <span>No report</span>
              </span>
            </div>

            <div className="metar-legend-grid">
              {METAR_LEGEND_ITEMS.map((item) => (
                <div
                  key={item.code}
                  className="metar-legend-item"
                  title={item.description}
                >
                  <span
                    className="metar-dot"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  <span className="metar-code">{item.code}</span>
                  <span className="metar-desc">{item.shortMeaning}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
