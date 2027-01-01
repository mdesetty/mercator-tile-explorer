import * as THREE from 'three';
import type { AircraftModelSpec } from './aircraftModels';

export interface BuiltAircraftMesh {
  group: THREE.Group;
  propellers: THREE.Object3D[];
  dispose: () => void;
}

const TARGET_MAX_DIM = 4.4;

function createFuselageTexture(spec: AircraftModelSpec): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Base pearl-white top shading subtly to cool-grey belly.
  // UV convention after rotateX(+PI/2): u=0 & u=1 belly (-Y), u=0.25 stbd (+X), u=0.5 crown (+Y), u=0.75 port (-X).
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, '#c8d3e1');
  grad.addColorStop(0.14, '#dfe7f1');
  grad.addColorStop(0.28, '#f3f6fb');
  grad.addColorStop(0.5, '#fbfdff');
  grad.addColorStop(0.72, '#f3f6fb');
  grad.addColorStop(0.86, '#dfe7f1');
  grad.addColorStop(1.0, '#c8d3e1');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle fuselage seam lines
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.16)';
  ctx.lineWidth = 1.5;
  for (const t of [0.16, 0.34, 0.52, 0.7]) {
    const py = (1 - t) * h;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(w, py);
    ctx.stroke();
  }

  // Subtle belly panel band
  ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.fillRect(0, h * 0.28, w * 0.08, h * 0.44);
  ctx.fillRect(w * 0.92, h * 0.28, w * 0.08, h * 0.44);

  // Cabin doors
  ctx.fillStyle = 'rgba(71, 85, 105, 0.32)';
  const doorPositions = spec.fuselageLength > 5.8 ? [0.14, 0.36, 0.62, 0.78] : [0.17, 0.74];
  for (const uSide of [0.275, 0.725]) {
    const px = uSide * w;
    for (const dt of doorPositions) {
      const py = (1 - dt) * h;
      ctx.fillRect(px - 7, py - 5, 14, 10);
    }
  }

  // Helper to draw a strip of cabin windows on starboard and port sides
  const drawWindowRow = (uOffsetFromSide: number, tStart: number, tEnd: number, step: number, winW: number, winH: number) => {
    ctx.fillStyle = '#1e293b';
    for (const uCenter of [0.25 + uOffsetFromSide, 0.75 - uOffsetFromSide]) {
      const px = uCenter * w - winW / 2;
      for (let t = tStart; t <= tEnd; t += step) {
        // Leave narrow gaps at wing-exit/door zones on longer fuselages
        const py = (1 - t) * h - winH / 2;
        ctx.fillRect(px, py, winW, winH);
      }
    }
  };

  if (spec.doubleDeck) {
    drawWindowRow(0.015, 0.12, 0.81, 0.016, 10, 4);
    drawWindowRow(0.085, 0.15, 0.78, 0.016, 9, 3.8);
  } else if (spec.hasHump) {
    // 747 main deck windows (upper deck & cockpit live on the hump fairing)
    drawWindowRow(0.015, 0.095, 0.79, 0.017, 10, 4.2);
  } else {
    const density = spec.family === 'turboprop-high' ? 0.029 : spec.fuselageLength > 5.5 ? 0.017 : 0.022;
    drawWindowRow(0.032, 0.135, 0.76, density, 12, 4.6);
  }

  // Cockpit windshield band (skip main nose on 747 because cockpit is on the upper deck hump)
  if (!spec.hasHump) {
    ctx.fillStyle = '#0f172a';
    const panes = 6;
    const bandT = spec.doubleDeck ? 0.072 : 0.068;
    const bandPy = (1 - bandT) * h;
    const spanU = spec.doubleDeck ? 0.2 : 0.24;
    const startU = 0.5 - spanU / 2;
    const gap = 0.008;
    const paneU = (spanU - gap * (panes - 1)) / panes;
    for (let i = 0; i < panes; i++) {
      const distFromCenter = Math.abs((i + 0.5) / panes - 0.5) * 2;
      const pyOffset = distFromCenter * 8;
      const paneH = spec.doubleDeck ? 11 : 12;
      const u0 = startU + i * (paneU + gap);
      ctx.fillRect(u0 * w, bandPy + pyOffset - paneH / 2, paneU * w, paneH);
    }
  }

  // Subtle dark nose radome ring
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
  ctx.lineWidth = 2;
  const radomePy = (1 - 0.026) * h;
  ctx.beginPath();
  ctx.moveTo(0, radomePy);
  ctx.lineTo(w, radomePy);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createHumpTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);

  // Subtle side shading
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, '#e2e8f0');
  grad.addColorStop(0.28, '#f8fafc');
  grad.addColorStop(0.5, '#ffffff');
  grad.addColorStop(0.72, '#f8fafc');
  grad.addColorStop(1.0, '#e2e8f0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Upper deck cockpit windshield across crown (u=0.5) near front (t=0.22)
  ctx.fillStyle = '#0f172a';
  const panes = 6;
  const spanU = 0.28;
  const startU = 0.5 - spanU / 2;
  const gap = 0.01;
  const paneU = (spanU - gap * (panes - 1)) / panes;
  for (let i = 0; i < panes; i++) {
    const distFromCenter = Math.abs((i + 0.5) / panes - 0.5) * 2;
    ctx.fillRect((startU + i * (paneU + gap)) * w, h * 0.72 + distFromCenter * 8, paneU * w, 12);
  }

  // Upper deck passenger windows along sides
  for (const uSide of [0.27, 0.73]) {
    const px = uSide * w - 4;
    for (let t = 0.34; t <= 0.72; t += 0.04) {
      const py = (1 - t) * h;
      ctx.fillRect(px, py, 8, 4);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function buildFuselageGeometry(length: number, radius: number): THREE.LatheGeometry {
  const halfL = length * 0.5;
  const noseLen = Math.min(length * 0.16, radius * 2.5);
  const tailLen = Math.min(length * 0.24, radius * 3.9);
  const pts: THREE.Vector2[] = [];

  // Nose elliptical dome (t=0 at tip)
  const noseSteps = 10;
  for (let i = 0; i <= noseSteps; i++) {
    const frac = i / noseSteps; // 0 = tip, 1 = barrel start
    const angle = frac * (Math.PI / 2);
    const r = Math.max(0.002, radius * Math.sin(angle));
    const y = -halfL + noseLen * (1 - Math.cos(angle));
    pts.push(new THREE.Vector2(r, y));
  }

  // Constant-radius barrel
  const barrelSteps = 8;
  const barrelStart = -halfL + noseLen;
  const barrelEnd = halfL - tailLen;
  for (let i = 1; i <= barrelSteps; i++) {
    const frac = i / barrelSteps;
    pts.push(new THREE.Vector2(radius, barrelStart + (barrelEnd - barrelStart) * frac));
  }

  // Tapered tailcone
  const tailSteps = 10;
  for (let i = 1; i <= tailSteps; i++) {
    const frac = i / tailSteps;
    const r = Math.max(0.004, radius * Math.pow(1 - frac * 0.96, 1.15));
    const y = barrelEnd + tailLen * frac;
    pts.push(new THREE.Vector2(r, y));
  }

  const geom = new THREE.LatheGeometry(pts, 36);

  // Remap UV.v linearly by axial position so canvas windows align cleanly regardless of step spacing
  const pos = geom.attributes.position as THREE.BufferAttribute;
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const v = Math.min(1, Math.max(0, (y + halfL) / length));
    uv.setY(i, v);
  }
  uv.needsUpdate = true;

  // Rotate so nose (-halfL) points to -Z and tail (+halfL) points to +Z
  geom.rotateX(Math.PI / 2);

  // Gently upsweep the tailcone belly for an authentic airliner profile
  const rPos = geom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const z = rPos.getZ(i);
    if (z > barrelEnd) {
      const f = (z - barrelEnd) / tailLen;
      rPos.setY(i, rPos.getY(i) + f * f * radius * 0.42);
    }
  }
  rPos.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

function createExtrudedWing(
  side: 1 | -1,
  halfSpan: number,
  rootChord: number,
  tipChord: number,
  sweepZ: number,
  thickness: number,
  rakedTip: boolean,
): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const x0 = 0;
  const xTip = side * halfSpan;
  const rootLe = -rootChord * 0.42;
  const rootTe = rootChord * 0.58;
  const tipLe = rootLe + sweepZ;
  const tipTe = tipLe + tipChord;

  // In Shape space (rotated +PI/2 around X later), shape.y maps to world +Z (aft)
  if (side === 1) {
    s.moveTo(x0, rootLe);
    if (rakedTip) {
      const kinkX = halfSpan * 0.86;
      const kinkLe = rootLe + sweepZ * 0.82;
      const kinkTe = kinkLe + rootChord * 0.34;
      s.lineTo(kinkX, kinkLe);
      s.lineTo(xTip, tipLe + tipChord * 0.38);
      s.lineTo(xTip, tipTe + tipChord * 0.2);
      s.lineTo(kinkX, kinkTe);
    } else {
      s.lineTo(xTip, tipLe);
      s.lineTo(xTip, tipTe);
    }
    s.lineTo(x0, rootTe);
    s.closePath();
  } else {
    s.moveTo(x0, rootTe);
    if (rakedTip) {
      const kinkX = -halfSpan * 0.86;
      const kinkLe = rootLe + sweepZ * 0.82;
      const kinkTe = kinkLe + rootChord * 0.34;
      s.lineTo(kinkX, kinkTe);
      s.lineTo(xTip, tipTe + tipChord * 0.2);
      s.lineTo(xTip, tipLe + tipChord * 0.38);
      s.lineTo(kinkX, kinkLe);
    } else {
      s.lineTo(xTip, tipTe);
      s.lineTo(xTip, tipLe);
    }
    s.lineTo(x0, rootLe);
    s.closePath();
  }

  const geom = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.4,
    bevelSize: Math.min(0.025, thickness * 0.45),
    bevelSegments: 2,
    curveSegments: 1,
  });
  geom.translate(0, 0, -thickness * 0.5);
  geom.rotateX(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function createWingInlayPanel(
  side: 1 | -1,
  halfSpan: number,
  rootChord: number,
  tipChord: number,
  sweepZ: number,
  offsetY: number,
): THREE.BufferGeometry {
  const fStart = 0.08;
  const fEnd = 0.92;
  const x1 = side * halfSpan * fStart;
  const x2 = side * halfSpan * fEnd;
  const le1 = -rootChord * 0.42 + sweepZ * fStart + rootChord * 0.14;
  const te1 = -rootChord * 0.42 + sweepZ * fStart + (rootChord * (1 - fStart) + tipChord * fStart) * 0.72;
  const le2 = -rootChord * 0.42 + sweepZ * fEnd + tipChord * 0.22;
  const te2 = -rootChord * 0.42 + sweepZ * fEnd + (rootChord * (1 - fEnd) + tipChord * fEnd) * 0.78;

  const s = new THREE.Shape();
  if (side === 1) {
    s.moveTo(x1, le1);
    s.lineTo(x2, le2);
    s.lineTo(x2, te2);
    s.lineTo(x1, te1);
  } else {
    s.moveTo(x1, te1);
    s.lineTo(x2, te2);
    s.lineTo(x2, le2);
    s.lineTo(x1, le1);
  }
  s.closePath();
  const geom = new THREE.ShapeGeometry(s);
  geom.rotateX(Math.PI / 2);
  geom.translate(0, offsetY, 0);
  geom.computeVertexNormals();
  return geom;
}

function createVerticalFinGeometry(
  height: number,
  rootChord: number,
  tipChord: number,
  sweepBack: number,
  thickness: number,
): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const leRoot = -rootChord * 0.48;
  const teRoot = rootChord * 0.52;
  const leTip = leRoot + sweepBack;
  const teTip = leTip + tipChord;
  s.moveTo(leRoot, 0);
  s.lineTo(leTip, height);
  s.lineTo(teTip, height);
  s.lineTo(teRoot, 0);
  s.closePath();

  const geom = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.35,
    bevelSize: Math.min(0.02, thickness * 0.4),
    bevelSegments: 2,
  });
  geom.translate(0, 0, -thickness * 0.5);
  // rotateY(-PI/2): shapeX -> world +Z (aft), shapeY -> world +Y (up), shapeZ -> world -X (thickness)
  geom.rotateY(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function createJetNacelle(
  radius: number,
  length: number,
  bodyMat: THREE.Material,
  metalMat: THREE.Material,
  darkMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  // Outer cowling cylinder tapered gently
  const cowlGeom = new THREE.CylinderGeometry(radius * 0.94, radius, length, 20, 1, false);
  cowlGeom.rotateX(Math.PI / 2);
  const cowl = new THREE.Mesh(cowlGeom, bodyMat);
  g.add(cowl);

  // Silver intake lip
  const lipGeom = new THREE.TorusGeometry(radius * 0.9, radius * 0.09, 10, 20);
  const lip = new THREE.Mesh(lipGeom, metalMat);
  lip.position.z = -length * 0.49;
  g.add(lip);

  // Dark fan face recessed just inside intake
  const fanGeom = new THREE.CircleGeometry(radius * 0.85, 18);
  fanGeom.rotateY(Math.PI);
  const fan = new THREE.Mesh(fanGeom, darkMat);
  fan.position.z = -length * 0.46;
  g.add(fan);

  // Small center spinner cone
  const spinnerGeom = new THREE.ConeGeometry(radius * 0.24, radius * 0.42, 12);
  spinnerGeom.rotateX(-Math.PI / 2);
  const spinner = new THREE.Mesh(spinnerGeom, metalMat);
  spinner.position.z = -length * 0.5;
  g.add(spinner);

  // Tapered exhaust nozzle at rear (+Z)
  const exhaustGeom = new THREE.CylinderGeometry(radius * 0.72, radius * 0.46, length * 0.42, 16);
  exhaustGeom.rotateX(Math.PI / 2);
  const exhaust = new THREE.Mesh(exhaustGeom, darkMat);
  exhaust.position.z = length * 0.56;
  g.add(exhaust);

  return g;
}

function createWinglet(
  side: 1 | -1,
  tipChord: number,
  style: AircraftModelSpec['winglet'],
  bodyMat: THREE.Material,
  thickness: number,
): THREE.Group | null {
  if (style === 'none') return null;
  const g = new THREE.Group();

  if (style === 'blended' || style === 'split') {
    const h = tipChord * (style === 'split' ? 1.25 : 1.45);
    const geom = createVerticalFinGeometry(h, tipChord * 0.76, tipChord * 0.28, tipChord * 0.56, thickness * 0.72);
    const upper = new THREE.Mesh(geom, bodyMat);
    upper.rotation.z = side * -0.18;
    g.add(upper);

    if (style === 'split') {
      const lowerGeom = createVerticalFinGeometry(
        h * 0.46,
        tipChord * 0.44,
        tipChord * 0.16,
        tipChord * 0.26,
        thickness * 0.58,
      );
      const lower = new THREE.Mesh(lowerGeom, bodyMat);
      lower.rotation.x = Math.PI;
      lower.rotation.z = side * 0.26;
      lower.position.y = -0.01;
      g.add(lower);
    }
    return g;
  }

  if (style === 'fence') {
    const h = tipChord * 0.72;
    const geom = createVerticalFinGeometry(h, tipChord * 0.85, tipChord * 0.55, tipChord * 0.22, thickness * 0.65);
    const fence = new THREE.Mesh(geom, bodyMat);
    fence.position.y = -h * 0.42;
    g.add(fence);
    return g;
  }

  return null;
}

export function buildAircraftMesh(spec: AircraftModelSpec): BuiltAircraftMesh {
  const outer = new THREE.Group();
  const inner = new THREE.Group();
  const propellers: THREE.Object3D[] = [];

  const fuselageTex = createFuselageTexture(spec);
  const humpTex = spec.hasHump ? createHumpTexture() : null;

  const fuselageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    ...(fuselageTex ? { map: fuselageTex } : {}),
    roughness: 0.34,
    metalness: 0.08,
  });
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.36,
    metalness: 0.08,
  });
  const wingInlayMat = new THREE.MeshStandardMaterial({
    color: 0xb6c4d6,
    roughness: 0.48,
    metalness: 0.16,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.26,
    metalness: 0.68,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.52,
    metalness: 0.35,
  });
  const propDiscMat = new THREE.MeshBasicMaterial({
    color: 0xcbd5e1,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const redLightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const greenLightMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const whiteLightMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

  // 1. Fuselage
  const fuselageGeom = buildFuselageGeometry(spec.fuselageLength, spec.fuselageRadius);
  const fuselage = new THREE.Mesh(fuselageGeom, fuselageMat);
  if (spec.fuselageOvalY !== 1) {
    fuselage.scale.y = spec.fuselageOvalY;
  }
  inner.add(fuselage);

  // 2. Boeing 747 upper-deck hump
  if (spec.hasHump) {
    const humpLen = spec.fuselageLength * spec.humpLengthRatio;
    const humpGeom = buildFuselageGeometry(humpLen, spec.fuselageRadius * 0.78);
    const humpMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...(humpTex ? { map: humpTex } : {}),
      roughness: 0.34,
      metalness: 0.08,
    });
    const hump = new THREE.Mesh(humpGeom, humpMat);
    hump.scale.set(0.86, 0.76, 1.0);
    hump.position.set(
      0,
      spec.fuselageRadius * spec.fuselageOvalY * 0.72,
      -spec.fuselageLength * 0.5 + humpLen * 0.58 + spec.fuselageRadius * 0.75,
    );
    inner.add(hump);
  }

  // 3. Belly wing-box fairing
  const fairingGeom = new THREE.SphereGeometry(spec.fuselageRadius * 0.96, 18, 12);
  const fairing = new THREE.Mesh(fairingGeom, bodyMat);
  fairing.scale.set(
    spec.wingMount === 'high' ? 1.02 : 1.12,
    0.58,
    (spec.wingRootChord * 0.95) / Math.max(0.1, spec.fuselageRadius),
  );
  fairing.position.set(
    0,
    spec.wingMount === 'high'
      ? spec.fuselageRadius * spec.fuselageOvalY * 0.85
      : -spec.fuselageRadius * spec.fuselageOvalY * 0.62,
    spec.wingZOffset + spec.wingRootChord * 0.1,
  );
  inner.add(fairing);

  // 4. Swept wings, upper wing-box inlay panels, winglets & navigation lights
  const halfSpan = spec.wingspan * 0.5;
  const sweepZ = Math.tan((spec.wingSweepDeg * Math.PI) / 180) * halfSpan;
  const dihedralRad = (spec.wingDihedralDeg * Math.PI) / 180;
  const wingThick = Math.max(0.036, spec.wingRootChord * 0.048);
  const wingY =
    spec.wingMount === 'high'
      ? spec.fuselageRadius * spec.fuselageOvalY * 0.8
      : -spec.fuselageRadius * spec.fuselageOvalY * 0.34;

  const navGeom = new THREE.SphereGeometry(Math.max(0.03, spec.fuselageRadius * 0.14), 10, 10);

  for (const side of [-1, 1] as const) {
    const wingPivot = new THREE.Group();
    wingPivot.position.set(0, wingY, spec.wingZOffset);
    wingPivot.rotation.z = side * dihedralRad;

    const wingGeom = createExtrudedWing(
      side,
      halfSpan,
      spec.wingRootChord,
      spec.wingTipChord,
      sweepZ,
      wingThick,
      spec.winglet === 'raked',
    );
    const wingMesh = new THREE.Mesh(wingGeom, bodyMat);
    wingPivot.add(wingMesh);

    const inlayGeom = createWingInlayPanel(
      side,
      halfSpan,
      spec.wingRootChord,
      spec.wingTipChord,
      sweepZ,
      wingThick * 0.94,
    );
    wingPivot.add(new THREE.Mesh(inlayGeom, wingInlayMat));

    const tipX = side * halfSpan;
    const tipZ = -spec.wingRootChord * 0.42 + sweepZ + spec.wingTipChord * 0.35;

    const winglet = createWinglet(side, spec.wingTipChord, spec.winglet, bodyMat, wingThick);
    if (winglet) {
      winglet.position.set(tipX, 0, tipZ - spec.wingTipChord * 0.1);
      wingPivot.add(winglet);
    }

    // Port (-X) = RED, Starboard (+X) = GREEN
    const navLight = new THREE.Mesh(navGeom, side === -1 ? redLightMat : greenLightMat);
    navLight.position.set(
      tipX + side * 0.02,
      wingThick * 0.5,
      -spec.wingRootChord * 0.42 + sweepZ + spec.wingTipChord * (spec.winglet === 'raked' ? 0.5 : 0.15),
    );
    wingPivot.add(navLight);

    // 5. Underwing engines / turboprops attached inside the dihedral wing frame
    const attachUnderwingEngine = (spanFrac: number) => {
      const ex = side * halfSpan * spanFrac;
      const wingLeZ = -spec.wingRootChord * 0.42 + sweepZ * spanFrac;
      const localChord = spec.wingRootChord * (1 - spanFrac) + spec.wingTipChord * spanFrac;

      if (spec.engineMount === 'underwing-prop') {
        const nac = new THREE.Group();
        const nacGeom = new THREE.CylinderGeometry(spec.engineRadius * 0.85, spec.engineRadius, spec.engineLength, 16);
        nacGeom.rotateX(Math.PI / 2);
        nac.add(new THREE.Mesh(nacGeom, bodyMat));

        const spinGeom = new THREE.ConeGeometry(spec.engineRadius * 0.56, spec.engineRadius * 1.4, 12);
        spinGeom.rotateX(-Math.PI / 2);
        const spin = new THREE.Mesh(spinGeom, metalMat);
        spin.position.z = -spec.engineLength * 0.62;
        nac.add(spin);

        const propHub = new THREE.Group();
        propHub.position.z = -spec.engineLength * 0.62;
        const bladeLen = spec.engineRadius * 4.4;
        const bladeGeom = new THREE.BoxGeometry(bladeLen, 0.026, 0.012);
        const blade1 = new THREE.Mesh(bladeGeom, darkMat);
        const blade2 = new THREE.Mesh(bladeGeom, darkMat);
        blade2.rotation.z = Math.PI / 2;
        propHub.add(blade1, blade2);
        const disc = new THREE.Mesh(new THREE.CircleGeometry(bladeLen * 0.5, 24), propDiscMat);
        propHub.add(disc);
        nac.add(propHub);
        propellers.push(propHub);

        nac.position.set(ex, -spec.engineRadius * 0.45, wingLeZ + localChord * 0.25);
        wingPivot.add(nac);
      } else {
        const nacelle = createJetNacelle(spec.engineRadius, spec.engineLength, bodyMat, metalMat, darkMat);
        const ey = -spec.engineRadius * 1.15 - wingThick * 0.4;
        const ez = wingLeZ - spec.engineLength * 0.08;
        nacelle.position.set(ex, ey, ez);
        wingPivot.add(nacelle);

        // Swept pylon connecting nacelle to wing underside
        const pylonGeom = new THREE.BoxGeometry(
          spec.engineRadius * 0.28,
          Math.abs(ey) * 0.88,
          spec.engineLength * 0.72,
        );
        const pylon = new THREE.Mesh(pylonGeom, bodyMat);
        pylon.position.set(ex, ey * 0.45, ez + localChord * 0.22);
        wingPivot.add(pylon);
      }
    };

    if (spec.engineMount === 'underwing' || spec.engineMount === 'tri-tail' || spec.engineMount === 'underwing-prop') {
      if (spec.engineCount === 4) {
        attachUnderwingEngine(0.32);
        attachUnderwingEngine(0.62);
      } else {
        attachUnderwingEngine(spec.engineMount === 'underwing-prop' ? 0.3 : 0.34);
      }
    }

    inner.add(wingPivot);
  }

  // 6. Tail surfaces (vertical fin + horizontal stabilizers)
  const tailZ = spec.fuselageLength * 0.5 - spec.tailHeight * 0.62;
  const finRootChord = spec.tailHeight * (spec.tTail ? 0.86 : 0.92);
  const finTipChord = finRootChord * (spec.tTail ? 0.72 : 0.34);
  const finSweep = finRootChord * (spec.tTail ? 0.65 : 0.78);
  const finThick = Math.max(0.032, spec.fuselageRadius * 0.16);
  const finBaseY = spec.fuselageRadius * spec.fuselageOvalY * 0.62;

  const vFinGeom = createVerticalFinGeometry(spec.tailHeight, finRootChord, finTipChord, finSweep, finThick);
  const vFin = new THREE.Mesh(vFinGeom, bodyMat);
  vFin.position.set(0, finBaseY, tailZ);
  inner.add(vFin);

  // Horizontal stabilizers (low-mounted or T-tail)
  const halfTailSpan = spec.tailSpan * 0.5;
  const hTailRootChord = finRootChord * 0.54;
  const hTailTipChord = hTailRootChord * 0.38;
  const hTailSweep = Math.tan((30 * Math.PI) / 180) * halfTailSpan;
  const hTailThick = Math.max(0.024, finThick * 0.68);
  const hTailY = spec.tTail
    ? finBaseY + spec.tailHeight * 0.97
    : spec.fuselageRadius * spec.fuselageOvalY * 0.34;
  const hTailZ = spec.tTail
    ? tailZ + finSweep * 0.95 + hTailRootChord * 0.25
    : tailZ + finRootChord * 0.18;

  for (const side of [-1, 1] as const) {
    const hPivot = new THREE.Group();
    hPivot.position.set(0, hTailY, hTailZ);
    hPivot.rotation.z = side * (spec.tTail ? 0.02 : 0.11);
    const hGeom = createExtrudedWing(
      side,
      halfTailSpan,
      hTailRootChord,
      hTailTipChord,
      hTailSweep,
      hTailThick,
      false,
    );
    hPivot.add(new THREE.Mesh(hGeom, bodyMat));
    const hInlay = createWingInlayPanel(
      side,
      halfTailSpan,
      hTailRootChord,
      hTailTipChord,
      hTailSweep,
      hTailThick * 0.95,
    );
    hPivot.add(new THREE.Mesh(hInlay, wingInlayMat));
    inner.add(hPivot);
  }

  // 7. Rear-fuselage twin engines (CRJ, 717, MD-80, ERJ, bizjets)
  if (spec.engineMount === 'rear-fuselage') {
    const engZ = spec.fuselageLength * 0.5 - spec.tailHeight * 1.1;
    const engY = spec.fuselageRadius * spec.fuselageOvalY * 0.48;
    const engX = spec.fuselageRadius + spec.engineRadius * 1.18;
    for (const side of [-1, 1] as const) {
      const nacelle = createJetNacelle(spec.engineRadius, spec.engineLength, bodyMat, metalMat, darkMat);
      nacelle.position.set(side * engX, engY, engZ);
      inner.add(nacelle);

      const pylon = new THREE.Mesh(
        new THREE.BoxGeometry(spec.engineRadius * 0.95, spec.engineRadius * 0.34, spec.engineLength * 0.56),
        bodyMat,
      );
      pylon.position.set(side * (spec.fuselageRadius + spec.engineRadius * 0.42), engY, engZ);
      inner.add(pylon);
    }
  }

  // 8. Tri-jet tail #2 engine (MD-11 / DC-10)
  if (spec.engineMount === 'tri-tail') {
    const tailNacelle = createJetNacelle(
      spec.engineRadius * 0.96,
      spec.engineLength * 1.48,
      bodyMat,
      metalMat,
      darkMat,
    );
    tailNacelle.position.set(0, finBaseY + spec.engineRadius * 1.28, tailZ + finRootChord * 0.08);
    inner.add(tailNacelle);
  }

  // 9. Tailcone white navigation light
  const tailLight = new THREE.Mesh(
    new THREE.SphereGeometry(Math.max(0.025, spec.fuselageRadius * 0.1), 8, 8),
    whiteLightMat,
  );
  tailLight.position.set(0, spec.fuselageRadius * 0.42, spec.fuselageLength * 0.5 + 0.01);
  inner.add(tailLight);

  // Center and uniformly scale so every aircraft fills the 3D stage nicely
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const uniformScale = TARGET_MAX_DIM / maxDim;
  inner.scale.setScalar(uniformScale);
  inner.position.set(
    -center.x * uniformScale,
    -center.y * uniformScale,
    -center.z * uniformScale,
  );
  outer.add(inner);

  const dispose = () => {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();

    outer.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geometries.add(obj.geometry);
        const list = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of list) {
          materials.add(mat);
          if (mat instanceof THREE.MeshStandardMaterial && mat.map) {
            textures.add(mat.map);
          }
          if (mat instanceof THREE.MeshBasicMaterial && mat.map) {
            textures.add(mat.map);
          }
        }
      }
    });

    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
  };

  return { group: outer, propellers, dispose };
}
