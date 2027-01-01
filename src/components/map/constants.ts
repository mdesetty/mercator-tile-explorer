import type * as maplibregl from 'maplibre-gl';
import type { ProjectionSpecification } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';

import type { BasemapTheme, ProjectionMode } from '../../types/dispatch';

export type { BasemapTheme, ProjectionMode };

export const EMPTY_FC: FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

export const SOURCE_GRID_LINES = 'mercator-grid-lines-src';
export const SOURCE_GRID_LABELS = 'mercator-grid-labels-src';
export const SOURCE_SECTOR_HEAT = 'mercator-sector-heat-src';
export const SOURCE_HOVER = 'mercator-hover-src';
export const SOURCE_SELECTED = 'mercator-selected-src';
export const SOURCE_SELECTED_LABEL = 'mercator-selected-label-src';
export const SOURCE_SIGMETS = 'aviation-sigmets-src';
export const SOURCE_SIGMET_LABELS = 'aviation-sigmet-labels-src';
export const SOURCE_ROUTES_ACTIVE = 'aviation-routes-active-src';
export const SOURCE_ROUTES_REMAINING = 'aviation-routes-remaining-src';
export const SOURCE_ROUTES_ORIGINAL = 'aviation-routes-original-src';
export const SOURCE_ROUTE_ENDPOINTS = 'aviation-route-endpoints-src';
export const SOURCE_AIRPORTS = 'aviation-airports-src';
export const SOURCE_SELECTED_BEACON = 'aviation-selected-beacon-src';
export const SOURCE_FLIGHTS = 'aviation-flights-src';
export const SOURCE_RADAR = 'aviation-radar-src';

export const AIRCRAFT_ICON_ID = 'aircraft-jet';
export const SELECTION_BOX_ICON_ID = 'aircraft-selection-box';

export const GLOBE_WORLD_ZOOM = 1.85;
export const GLOBE_FOCUS_ZOOM = 2.08;
export const GLOBE_TO_2D_START_ZOOM = 2.3;
export const GLOBE_TO_2D_END_ZOOM = 3.5;

export const SMOOTH_GLOBE_PROJECTION: ProjectionSpecification = {
  type: [
    'interpolate',
    ['linear'],
    ['zoom'],
    GLOBE_TO_2D_START_ZOOM,
    'vertical-perspective',
    GLOBE_TO_2D_END_ZOOM,
    'mercator',
  ],
};

export function registerAircraftIcon(map: maplibregl.Map): void {
  if (map.hasImage(AIRCRAFT_ICON_ID)) return;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  // Crisp swept-wing commercial jet silhouette pointing North (0 deg)
  ctx.moveTo(32, 5);
  ctx.lineTo(36, 15);
  ctx.lineTo(36, 25);
  ctx.lineTo(57, 36);
  ctx.lineTo(57, 42);
  ctx.lineTo(36, 36);
  ctx.lineTo(35, 49);
  ctx.lineTo(43, 55);
  ctx.lineTo(43, 59);
  ctx.lineTo(32, 55.5);
  ctx.lineTo(21, 59);
  ctx.lineTo(21, 55);
  ctx.lineTo(29, 49);
  ctx.lineTo(28, 36);
  ctx.lineTo(7, 42);
  ctx.lineTo(7, 36);
  ctx.lineTo(28, 25);
  ctx.lineTo(28, 15);
  ctx.closePath();
  ctx.fill();

  const imgData = ctx.getImageData(0, 0, size, size);
  map.addImage(
    AIRCRAFT_ICON_ID,
    {
      width: size,
      height: size,
      data: imgData.data,
    },
    { sdf: true, pixelRatio: 2 },
  );
}

export function registerSelectionBoxIcon(map: maplibregl.Map): void {
  if (map.hasImage(SELECTION_BOX_ICON_ID)) return;
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const pad = 12;
  const r = 10;
  const leg = 13;
  const max = size - pad;

  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Top-left corner bracket
  ctx.beginPath();
  ctx.moveTo(pad, pad + r + leg);
  ctx.lineTo(pad, pad + r);
  ctx.arcTo(pad, pad, pad + r, pad, r);
  ctx.lineTo(pad + r + leg, pad);
  ctx.stroke();

  // Top-right corner bracket
  ctx.beginPath();
  ctx.moveTo(max - r - leg, pad);
  ctx.lineTo(max - r, pad);
  ctx.arcTo(max, pad, max, pad + r, r);
  ctx.lineTo(max, pad + r + leg);
  ctx.stroke();

  // Bottom-right corner bracket
  ctx.beginPath();
  ctx.moveTo(max, max - r - leg);
  ctx.lineTo(max, max - r);
  ctx.arcTo(max, max, max - r, max, r);
  ctx.lineTo(max - r - leg, max);
  ctx.stroke();

  // Bottom-left corner bracket
  ctx.beginPath();
  ctx.moveTo(pad + r + leg, max);
  ctx.lineTo(pad + r, max);
  ctx.arcTo(pad, max, pad, max - r, r);
  ctx.lineTo(pad, max - r - leg);
  ctx.stroke();

  const imgData = ctx.getImageData(0, 0, size, size);
  map.addImage(
    SELECTION_BOX_ICON_ID,
    {
      width: size,
      height: size,
      data: imgData.data,
    },
    { sdf: true, pixelRatio: 2 },
  );
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
