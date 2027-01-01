import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { resolveAircraftModelSpec } from '../lib/aircraftModels';
import { buildAircraftMesh, type BuiltAircraftMesh } from '../lib/buildAircraftMesh';

interface Aircraft3DViewerProps {
  icaoType?: string;
  modelLabel: string;
  resetNonce?: number;
}

// Hero 3/4 view matching reference: nose down-left, port wing (red) foreground right, stbd wing (green) back-left
const DEFAULT_THETA = -2.04;
const DEFAULT_PHI = 1.0;
const CAMERA_RADIUS = 6.2;
const MIN_PHI = 0.24;
const MAX_PHI = 1.48;

function detectWebGLSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

export default function Aircraft3DViewer({
  icaoType,
  modelLabel,
  resetNonce = 0,
}: Aircraft3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<boolean>(() => !detectWebGLSupport());

  const spec = useMemo(() => resolveAircraftModelSpec(icaoType), [icaoType]);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const currentMeshRef = useRef<BuiltAircraftMesh | null>(null);
  const propellersRef = useRef<THREE.Object3D[]>([]);
  const orbitRef = useRef({
    theta: DEFAULT_THETA,
    phi: DEFAULT_PHI,
    targetTheta: DEFAULT_THETA,
    targetPhi: DEFAULT_PHI,
    dragging: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    lastInteractMs: 0,
  });

  // Reset camera when parent clicks the "3D" reset badge
  useEffect(() => {
    if (resetNonce === 0) return;
    orbitRef.current.targetTheta = DEFAULT_THETA;
    orbitRef.current.targetPhi = DEFAULT_PHI;
    orbitRef.current.lastInteractMs = 0;
  }, [resetNonce]);

  // Mount a single WebGLRenderer + Scene + Camera and reuse across flight switches
  useEffect(() => {
    const container = containerRef.current;
    if (!container || webglError) return;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'default',
      });
    } catch {
      window.setTimeout(() => setWebglError(true), 0);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.domElement.className = 'fc-3d-canvas';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    const lookTarget = new THREE.Vector3(0, -0.05, 0);

    // Studio lighting: crisp white top-left key, cool rim, soft underside fill
    scene.add(new THREE.HemisphereLight(0xeef6ff, 0x0b1a30, 1.35));

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.55);
    keyLight.position.set(-5, 8, -4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.72);
    rimLight.position.set(6, 3, 6);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.25);
    fillLight.position.set(0, -5, 0);
    scene.add(fillLight);

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const updateCamera = (theta: number, phi: number) => {
      const sinPhi = Math.sin(phi);
      camera.position.set(
        CAMERA_RADIUS * sinPhi * Math.sin(theta),
        CAMERA_RADIUS * Math.cos(phi) + lookTarget.y,
        CAMERA_RADIUS * sinPhi * Math.cos(theta),
      );
      camera.lookAt(lookTarget);
    };

    const el = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.stopPropagation();
      orbitRef.current.dragging = true;
      orbitRef.current.pointerId = e.pointerId;
      orbitRef.current.lastX = e.clientX;
      orbitRef.current.lastY = e.clientY;
      orbitRef.current.lastInteractMs = performance.now();
      el.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      const o = orbitRef.current;
      if (!o.dragging || o.pointerId !== e.pointerId) return;
      e.stopPropagation();
      const dx = e.clientX - o.lastX;
      const dy = e.clientY - o.lastY;
      o.lastX = e.clientX;
      o.lastY = e.clientY;
      o.targetTheta -= dx * 0.011;
      o.targetPhi = Math.min(MAX_PHI, Math.max(MIN_PHI, o.targetPhi - dy * 0.009));
      o.lastInteractMs = performance.now();
    };

    const onPointerUp = (e: PointerEvent) => {
      const o = orbitRef.current;
      if (!o.dragging || o.pointerId !== e.pointerId) return;
      if (el.hasPointerCapture(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
      o.dragging = false;
      o.pointerId = -1;
      o.lastInteractMs = performance.now();
    };

    const onDoubleClick = (e: MouseEvent) => {
      e.stopPropagation();
      orbitRef.current.targetTheta = DEFAULT_THETA;
      orbitRef.current.targetPhi = DEFAULT_PHI;
      orbitRef.current.lastInteractMs = 0;
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);
    el.addEventListener('dblclick', onDoubleClick);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextW = Math.max(Math.round(entry.contentRect.width), 1);
      const nextH = Math.max(Math.round(entry.contentRect.height), 1);
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH);
    });
    resizeObserver.observe(container);

    let rafId: number | null = null;
    let lastTime = performance.now();
    const animate = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const o = orbitRef.current;
      const damp = Math.min(1, dt * 8.5);
      o.theta += (o.targetTheta - o.theta) * damp;
      o.phi += (o.targetPhi - o.phi) * damp;

      const idleBreath =
        !reducedMotion && !o.dragging && now - o.lastInteractMs > 1800
          ? Math.sin(now * 0.00075) * 0.06
          : 0;

      updateCamera(o.theta + idleBreath, o.phi);

      if (!reducedMotion && propellersRef.current.length > 0) {
        for (const prop of propellersRef.current) {
          prop.rotation.z += dt * 16;
        }
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
      el.removeEventListener('dblclick', onDoubleClick);

      if (currentMeshRef.current) {
        scene.remove(currentMeshRef.current.group);
        currentMeshRef.current.dispose();
        currentMeshRef.current = null;
      }
      propellersRef.current = [];
      sceneRef.current = null;
      renderer.dispose();
      if (el.parentNode === container) {
        container.removeChild(el);
      }
    };
  }, [webglError]);

  // Swap only the aircraft geometry group inside the existing scene when aircraft family changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || webglError) return;

    if (currentMeshRef.current) {
      scene.remove(currentMeshRef.current.group);
      currentMeshRef.current.dispose();
      currentMeshRef.current = null;
      propellersRef.current = [];
    }

    const built = buildAircraftMesh(spec);
    scene.add(built.group);
    currentMeshRef.current = built;
    propellersRef.current = built.propellers;

    return () => {
      if (currentMeshRef.current === built) {
        scene.remove(built.group);
        built.dispose();
        currentMeshRef.current = null;
        propellersRef.current = [];
      }
    };
  }, [spec, webglError]);

  if (webglError) {
    return (
      <div className="fc-3d-fallback" role="img" aria-label={`3D model preview for ${modelLabel}`}>
        <svg viewBox="0 0 120 60" width="96" height="48" fill="none" aria-hidden="true">
          <path
            d="M14 35c12-4 28-6 42-6l26-14 6 2-12 12 24 0 10-8 4 1-5 11-11 2-25 1-14 14-6-2 6-12c-16 0-32 1-42 3-4 1-5-3-3-4z"
            fill="rgba(241, 245, 249, 0.85)"
          />
          <circle cx="52" cy="48" r="2.2" fill="#ef4444" />
          <circle cx="66" cy="14" r="2.2" fill="#22c55e" />
        </svg>
        <span>3D preview unavailable on this device</span>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="fc-3d-mount"
      role="img"
      aria-label={`Interactive 3D model of ${modelLabel}. Drag to rotate, double-click to reset.`}
    />
  );
}
