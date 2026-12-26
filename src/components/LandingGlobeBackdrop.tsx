import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import { buildGreatCircleArc, splitPolylineAtAntimeridian } from '../lib/geodesy';
import { buildProtomapsStyle } from './map/protomapsStyle';

const AMBIENT_ARCS: Array<{
  from: [number, number];
  to: [number, number];
  color: string;
}> = [
  { from: [-73.78, 40.64], to: [-0.45, 51.47], color: '#38bdf8' }, // NYC -> London
  { from: [-122.38, 37.62], to: [139.78, 35.55], color: '#06b6d4' }, // SFO -> Tokyo
  { from: [-80.29, 25.8], to: [-3.57, 40.5], color: '#8b5cf6' }, // Miami -> Madrid
  { from: [8.56, 50.04], to: [55.37, 25.25], color: '#22c55e' }, // Frankfurt -> Dubai
  { from: [103.99, 1.36], to: [151.18, -33.94], color: '#ec4899' }, // Singapore -> Sydney
  { from: [-46.47, -23.44], to: [2.55, 49.01], color: '#f59e0b' }, // Sao Paulo -> Paris
  { from: [-118.41, 33.94], to: [-73.78, 40.64], color: '#38bdf8' }, // LAX -> NYC
];

function buildAmbientGeoJson(): {
  lines: FeatureCollection<LineString>;
  nodes: FeatureCollection<Point>;
} {
  const lineFeatures: Feature<LineString>[] = [];
  const nodeFeatures: Feature<Point>[] = [];

  for (const arc of AMBIENT_ARCS) {
    const pts = buildGreatCircleArc(arc.from, arc.to, 36);
    for (const seg of splitPolylineAtAntimeridian(pts)) {
      lineFeatures.push({
        type: 'Feature',
        properties: { color: arc.color },
        geometry: { type: 'LineString', coordinates: seg },
      });
    }
    nodeFeatures.push(
      {
        type: 'Feature',
        properties: { color: arc.color },
        geometry: { type: 'Point', coordinates: arc.from },
      },
      {
        type: 'Feature',
        properties: { color: arc.color },
        geometry: { type: 'Point', coordinates: arc.to },
      },
    );
  }

  return {
    lines: { type: 'FeatureCollection', features: lineFeatures },
    nodes: { type: 'FeatureCollection', features: nodeFeatures },
  };
}

export function LandingGlobeBackdrop() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    maplibregl.setWorkerUrl(
      `${window.location.origin}/basemap-assets/maplibre-gl-worker.mjs`,
    );

    let map: maplibregl.Map | null = null;
    let rafId: number | null = null;

    try {
      const { lines, nodes } = buildAmbientGeoJson();
      const baseStyle = buildProtomapsStyle(
        'world-z6',
        'dark',
        4,
        false,
        false,
        false,
        null,
        false,
      );

      const style: maplibregl.StyleSpecification = {
        ...baseStyle,
        sources: {
          ...baseStyle.sources,
          'landing-ambient-arcs': { type: 'geojson', data: lines },
          'landing-ambient-nodes': { type: 'geojson', data: nodes },
        },
        layers: [
          ...baseStyle.layers,
          {
            id: 'landing-ambient-arcs-glow',
            type: 'line',
            source: 'landing-ambient-arcs',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': ['get', 'color'],
              'line-width': 6,
              'line-opacity': 0.28,
              'line-blur': 3,
            },
          },
          {
            id: 'landing-ambient-arcs-line',
            type: 'line',
            source: 'landing-ambient-arcs',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': ['get', 'color'],
              'line-width': 1.8,
              'line-opacity': 0.9,
              'line-dasharray': [2.5, 2.5],
            },
          },
          {
            id: 'landing-ambient-nodes-dot',
            type: 'circle',
            source: 'landing-ambient-nodes',
            paint: {
              'circle-radius': 4,
              'circle-color': ['get', 'color'],
              'circle-opacity': 0.95,
              'circle-stroke-color': '#070b14',
              'circle-stroke-width': 1,
            },
          },
        ],
      };

      map = new maplibregl.Map({
        container,
        style,
        center: [-38, 26],
        zoom: window.innerWidth < 640 ? 1.55 : 2.25,
        pitch: 0,
        bearing: 0,
        interactive: false,
        attributionControl: false,
      });

      const prefersReducedMotion =
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

      if (!prefersReducedMotion) {
        let lastTime = performance.now();
        let lon = -38;
        const degPerSecond = 2.6;

        const rotate = (now: number) => {
          const dt = Math.min(0.1, (now - lastTime) / 1000);
          lastTime = now;
          lon += degPerSecond * dt;
          if (lon > 180) lon -= 360;
          const lat = 24 + Math.sin((now / 1000) * 0.08) * 6;
          map?.jumpTo({ center: [lon, lat] });
          rafId = requestAnimationFrame(rotate);
        };

        rafId = requestAnimationFrame(rotate);
      }
    } catch {
      // Gracefully keep obsidian background if WebGL is unavailable
    }

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      map?.remove();
    };
  }, []);

  return (
    <div className="landing-live-globe-wrap" aria-hidden="true">
      <div ref={containerRef} className="landing-live-globe" />
      <div className="landing-globe-vignette" />
    </div>
  );
}
