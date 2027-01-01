export type AircraftFamily =
  | 'quad-hump'
  | 'double-deck'
  | 'quad-single'
  | 'widebody-twin'
  | 'narrowbody-twin'
  | 'tri-jet'
  | 'regional-low'
  | 'rear-t-tail'
  | 'turboprop-high'
  | 'generic-jet';

export type WingletStyle = 'blended' | 'raked' | 'fence' | 'split' | 'none';

export type AircraftCategory =
  | 'Airliner'
  | 'Widebody'
  | 'Narrowbody'
  | 'Regional'
  | 'Turboprop'
  | 'Tri-jet'
  | 'Business Jet';

export interface AircraftModelSpec {
  id: string;
  family: AircraftFamily;
  category: AircraftCategory;
  fuselageLength: number;
  fuselageRadius: number;
  fuselageOvalY: number;
  hasHump: boolean;
  humpLengthRatio: number;
  doubleDeck: boolean;
  wingspan: number;
  wingRootChord: number;
  wingTipChord: number;
  wingSweepDeg: number;
  wingDihedralDeg: number;
  wingZOffset: number;
  wingMount: 'low' | 'high';
  winglet: WingletStyle;
  engineCount: 2 | 3 | 4;
  engineMount: 'underwing' | 'rear-fuselage' | 'tri-tail' | 'underwing-prop';
  engineRadius: number;
  engineLength: number;
  tTail: boolean;
  tailHeight: number;
  tailSpan: number;
  windowRows: 1 | 2;
}

const BASE_SPECS: Record<string, AircraftModelSpec> = {
  // Quad-jet hump widebodies (Boeing 747 family)
  quadHump400: {
    id: 'quad-hump-400',
    family: 'quad-hump',
    category: 'Widebody',
    fuselageLength: 7.06,
    fuselageRadius: 0.34,
    fuselageOvalY: 1.04,
    hasHump: true,
    humpLengthRatio: 0.31,
    doubleDeck: false,
    wingspan: 6.44,
    wingRootChord: 1.56,
    wingTipChord: 0.34,
    wingSweepDeg: 37.5,
    wingDihedralDeg: 7.0,
    wingZOffset: -0.15,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 4,
    engineMount: 'underwing',
    engineRadius: 0.145,
    engineLength: 0.56,
    tTail: false,
    tailHeight: 1.38,
    tailSpan: 2.24,
    windowRows: 1,
  },
  quadHump8: {
    id: 'quad-hump-8',
    family: 'quad-hump',
    category: 'Widebody',
    fuselageLength: 7.62,
    fuselageRadius: 0.34,
    fuselageOvalY: 1.04,
    hasHump: true,
    humpLengthRatio: 0.38,
    doubleDeck: false,
    wingspan: 6.84,
    wingRootChord: 1.62,
    wingTipChord: 0.28,
    wingSweepDeg: 37.5,
    wingDihedralDeg: 7.0,
    wingZOffset: -0.1,
    wingMount: 'low',
    winglet: 'raked',
    engineCount: 4,
    engineMount: 'underwing',
    engineRadius: 0.155,
    engineLength: 0.6,
    tTail: false,
    tailHeight: 1.4,
    tailSpan: 2.28,
    windowRows: 1,
  },

  // Double-deck quad-jet (Airbus A380)
  doubleDeckA380: {
    id: 'double-deck-a380',
    family: 'double-deck',
    category: 'Widebody',
    fuselageLength: 7.27,
    fuselageRadius: 0.42,
    fuselageOvalY: 1.18,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: true,
    wingspan: 7.98,
    wingRootChord: 1.82,
    wingTipChord: 0.4,
    wingSweepDeg: 33.5,
    wingDihedralDeg: 6.0,
    wingZOffset: -0.05,
    wingMount: 'low',
    winglet: 'fence',
    engineCount: 4,
    engineMount: 'underwing',
    engineRadius: 0.175,
    engineLength: 0.62,
    tTail: false,
    tailHeight: 1.62,
    tailSpan: 3.0,
    windowRows: 2,
  },

  // Single-deck quad-jet (Airbus A340)
  quadSingleStd: {
    id: 'quad-single-std',
    family: 'quad-single',
    category: 'Widebody',
    fuselageLength: 6.36,
    fuselageRadius: 0.285,
    fuselageOvalY: 1.02,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 6.03,
    wingRootChord: 1.26,
    wingTipChord: 0.3,
    wingSweepDeg: 30,
    wingDihedralDeg: 5.5,
    wingZOffset: -0.1,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 4,
    engineMount: 'underwing',
    engineRadius: 0.12,
    engineLength: 0.48,
    tTail: false,
    tailHeight: 1.24,
    tailSpan: 1.94,
    windowRows: 1,
  },
  quadSingleStretch: {
    id: 'quad-single-stretch',
    family: 'quad-single',
    category: 'Widebody',
    fuselageLength: 7.53,
    fuselageRadius: 0.285,
    fuselageOvalY: 1.02,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 6.34,
    wingRootChord: 1.32,
    wingTipChord: 0.3,
    wingSweepDeg: 31,
    wingDihedralDeg: 5.5,
    wingZOffset: -0.05,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 4,
    engineMount: 'underwing',
    engineRadius: 0.132,
    engineLength: 0.54,
    tTail: false,
    tailHeight: 1.28,
    tailSpan: 2.02,
    windowRows: 1,
  },

  // Widebody twin jets (777, 787, A350, A330, A300, 767)
  widebodyB777Std: {
    id: 'widebody-b777-std',
    family: 'widebody-twin',
    category: 'Widebody',
    fuselageLength: 6.37,
    fuselageRadius: 0.315,
    fuselageOvalY: 1.02,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 6.09,
    wingRootChord: 1.4,
    wingTipChord: 0.3,
    wingSweepDeg: 31.6,
    wingDihedralDeg: 6.0,
    wingZOffset: -0.1,
    wingMount: 'low',
    winglet: 'none',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.185,
    engineLength: 0.66,
    tTail: false,
    tailHeight: 1.28,
    tailSpan: 2.15,
    windowRows: 1,
  },
  widebodyB777Raked: {
    id: 'widebody-b777-raked',
    family: 'widebody-twin',
    category: 'Widebody',
    fuselageLength: 7.38,
    fuselageRadius: 0.315,
    fuselageOvalY: 1.02,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 6.48,
    wingRootChord: 1.46,
    wingTipChord: 0.24,
    wingSweepDeg: 32,
    wingDihedralDeg: 6.2,
    wingZOffset: -0.1,
    wingMount: 'low',
    winglet: 'raked',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.2,
    engineLength: 0.7,
    tTail: false,
    tailHeight: 1.32,
    tailSpan: 2.2,
    windowRows: 1,
  },
  widebodyB787: {
    id: 'widebody-b787',
    family: 'widebody-twin',
    category: 'Widebody',
    fuselageLength: 6.28,
    fuselageRadius: 0.295,
    fuselageOvalY: 1.04,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 6.01,
    wingRootChord: 1.26,
    wingTipChord: 0.22,
    wingSweepDeg: 32.2,
    wingDihedralDeg: 8.5,
    wingZOffset: -0.12,
    wingMount: 'low',
    winglet: 'raked',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.165,
    engineLength: 0.58,
    tTail: false,
    tailHeight: 1.22,
    tailSpan: 1.98,
    windowRows: 1,
  },
  widebodyA350: {
    id: 'widebody-a350',
    family: 'widebody-twin',
    category: 'Widebody',
    fuselageLength: 6.68,
    fuselageRadius: 0.305,
    fuselageOvalY: 1.03,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 6.48,
    wingRootChord: 1.38,
    wingTipChord: 0.26,
    wingSweepDeg: 32,
    wingDihedralDeg: 6.8,
    wingZOffset: -0.1,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.17,
    engineLength: 0.62,
    tTail: false,
    tailHeight: 1.26,
    tailSpan: 2.02,
    windowRows: 1,
  },
  widebodyA330: {
    id: 'widebody-a330',
    family: 'widebody-twin',
    category: 'Widebody',
    fuselageLength: 6.12,
    fuselageRadius: 0.285,
    fuselageOvalY: 1.02,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 6.03,
    wingRootChord: 1.24,
    wingTipChord: 0.28,
    wingSweepDeg: 30,
    wingDihedralDeg: 5.5,
    wingZOffset: -0.08,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.155,
    engineLength: 0.56,
    tTail: false,
    tailHeight: 1.22,
    tailSpan: 1.94,
    windowRows: 1,
  },
  widebodyB767: {
    id: 'widebody-b767',
    family: 'widebody-twin',
    category: 'Widebody',
    fuselageLength: 5.49,
    fuselageRadius: 0.265,
    fuselageOvalY: 1.02,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 4.96,
    wingRootChord: 1.12,
    wingTipChord: 0.26,
    wingSweepDeg: 31.5,
    wingDihedralDeg: 6.0,
    wingZOffset: -0.06,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.145,
    engineLength: 0.52,
    tTail: false,
    tailHeight: 1.1,
    tailSpan: 1.82,
    windowRows: 1,
  },

  // Narrowbody twins (A320/neo, A220, 737/MAX, 757)
  narrowShortFence: {
    id: 'narrow-short-fence',
    family: 'narrowbody-twin',
    category: 'Narrowbody',
    fuselageLength: 3.9,
    fuselageRadius: 0.225,
    fuselageOvalY: 1.04,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 3.85,
    wingRootChord: 0.86,
    wingTipChord: 0.22,
    wingSweepDeg: 25,
    wingDihedralDeg: 5.0,
    wingZOffset: -0.04,
    wingMount: 'low',
    winglet: 'fence',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.115,
    engineLength: 0.42,
    tTail: false,
    tailHeight: 0.92,
    tailSpan: 1.38,
    windowRows: 1,
  },
  narrowStdFence: {
    id: 'narrow-std-fence',
    family: 'narrowbody-twin',
    category: 'Narrowbody',
    fuselageLength: 4.35,
    fuselageRadius: 0.225,
    fuselageOvalY: 1.04,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 3.95,
    wingRootChord: 0.88,
    wingTipChord: 0.22,
    wingSweepDeg: 25,
    wingDihedralDeg: 5.0,
    wingZOffset: -0.04,
    wingMount: 'low',
    winglet: 'fence',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.115,
    engineLength: 0.44,
    tTail: false,
    tailHeight: 0.94,
    tailSpan: 1.4,
    windowRows: 1,
  },
  narrowStretchFence: {
    id: 'narrow-stretch-fence',
    family: 'narrowbody-twin',
    category: 'Narrowbody',
    fuselageLength: 4.95,
    fuselageRadius: 0.225,
    fuselageOvalY: 1.04,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 4.02,
    wingRootChord: 0.9,
    wingTipChord: 0.22,
    wingSweepDeg: 25,
    wingDihedralDeg: 5.0,
    wingZOffset: -0.02,
    wingMount: 'low',
    winglet: 'fence',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.118,
    engineLength: 0.44,
    tTail: false,
    tailHeight: 0.96,
    tailSpan: 1.44,
    windowRows: 1,
  },
  narrowStdSharklet: {
    id: 'narrow-std-sharklet',
    family: 'narrowbody-twin',
    category: 'Narrowbody',
    fuselageLength: 4.38,
    fuselageRadius: 0.225,
    fuselageOvalY: 1.04,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 4.18,
    wingRootChord: 0.9,
    wingTipChord: 0.21,
    wingSweepDeg: 25,
    wingDihedralDeg: 5.5,
    wingZOffset: -0.04,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.128,
    engineLength: 0.48,
    tTail: false,
    tailHeight: 0.95,
    tailSpan: 1.42,
    windowRows: 1,
  },
  narrowStretchSharklet: {
    id: 'narrow-stretch-sharklet',
    family: 'narrowbody-twin',
    category: 'Narrowbody',
    fuselageLength: 5.02,
    fuselageRadius: 0.225,
    fuselageOvalY: 1.04,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 4.24,
    wingRootChord: 0.92,
    wingTipChord: 0.21,
    wingSweepDeg: 25,
    wingDihedralDeg: 5.5,
    wingZOffset: -0.02,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.132,
    engineLength: 0.49,
    tTail: false,
    tailHeight: 0.98,
    tailSpan: 1.46,
    windowRows: 1,
  },
  narrowB737NG: {
    id: 'narrow-b737-ng',
    family: 'narrowbody-twin',
    category: 'Narrowbody',
    fuselageLength: 4.5,
    fuselageRadius: 0.215,
    fuselageOvalY: 1.02,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 4.08,
    wingRootChord: 0.88,
    wingTipChord: 0.21,
    wingSweepDeg: 25,
    wingDihedralDeg: 6.0,
    wingZOffset: -0.06,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.118,
    engineLength: 0.44,
    tTail: false,
    tailHeight: 0.92,
    tailSpan: 1.48,
    windowRows: 1,
  },
  narrowB737Max: {
    id: 'narrow-b737-max',
    family: 'narrowbody-twin',
    category: 'Narrowbody',
    fuselageLength: 4.6,
    fuselageRadius: 0.215,
    fuselageOvalY: 1.02,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 4.2,
    wingRootChord: 0.9,
    wingTipChord: 0.2,
    wingSweepDeg: 25,
    wingDihedralDeg: 6.0,
    wingZOffset: -0.06,
    wingMount: 'low',
    winglet: 'split',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.132,
    engineLength: 0.49,
    tTail: false,
    tailHeight: 0.95,
    tailSpan: 1.5,
    windowRows: 1,
  },
  narrowB757: {
    id: 'narrow-b757',
    family: 'narrowbody-twin',
    category: 'Narrowbody',
    fuselageLength: 5.42,
    fuselageRadius: 0.218,
    fuselageOvalY: 1.02,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 4.46,
    wingRootChord: 0.94,
    wingTipChord: 0.22,
    wingSweepDeg: 25,
    wingDihedralDeg: 5.5,
    wingZOffset: -0.04,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.135,
    engineLength: 0.5,
    tTail: false,
    tailHeight: 1.04,
    tailSpan: 1.58,
    windowRows: 1,
  },

  // Tri-jet (MD-11 / DC-10)
  triJetMD11: {
    id: 'tri-jet-md11',
    family: 'tri-jet',
    category: 'Tri-jet',
    fuselageLength: 6.12,
    fuselageRadius: 0.3,
    fuselageOvalY: 1.02,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 5.18,
    wingRootChord: 1.24,
    wingTipChord: 0.28,
    wingSweepDeg: 35,
    wingDihedralDeg: 5.5,
    wingZOffset: 0.05,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 3,
    engineMount: 'tri-tail',
    engineRadius: 0.15,
    engineLength: 0.54,
    tTail: false,
    tailHeight: 1.38,
    tailSpan: 2.02,
    windowRows: 1,
  },

  // Low-wing regional twin (Embraer E-Jets)
  regionalLowEjet: {
    id: 'regional-low-ejet',
    family: 'regional-low',
    category: 'Regional',
    fuselageLength: 4.18,
    fuselageRadius: 0.19,
    fuselageOvalY: 1.08,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 3.62,
    wingRootChord: 0.78,
    wingTipChord: 0.2,
    wingSweepDeg: 22.5,
    wingDihedralDeg: 5.5,
    wingZOffset: -0.02,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.102,
    engineLength: 0.4,
    tTail: false,
    tailHeight: 0.88,
    tailSpan: 1.3,
    windowRows: 1,
  },

  // Rear-engined T-tail regional (CRJ / 717 / MD-80 / ERJ)
  rearTTailRegional: {
    id: 'rear-t-tail-regional',
    family: 'rear-t-tail',
    category: 'Regional',
    fuselageLength: 4.35,
    fuselageRadius: 0.175,
    fuselageOvalY: 1.0,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 3.22,
    wingRootChord: 0.68,
    wingTipChord: 0.18,
    wingSweepDeg: 24,
    wingDihedralDeg: 3.5,
    wingZOffset: 0.18,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 2,
    engineMount: 'rear-fuselage',
    engineRadius: 0.1,
    engineLength: 0.46,
    tTail: true,
    tailHeight: 0.86,
    tailSpan: 1.18,
    windowRows: 1,
  },

  // Rear-engined T-tail business jet
  rearTTailBizjet: {
    id: 'rear-t-tail-bizjet',
    family: 'rear-t-tail',
    category: 'Business Jet',
    fuselageLength: 3.58,
    fuselageRadius: 0.165,
    fuselageOvalY: 1.02,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 3.45,
    wingRootChord: 0.72,
    wingTipChord: 0.17,
    wingSweepDeg: 27,
    wingDihedralDeg: 3.8,
    wingZOffset: 0.14,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 2,
    engineMount: 'rear-fuselage',
    engineRadius: 0.105,
    engineLength: 0.46,
    tTail: true,
    tailHeight: 0.84,
    tailSpan: 1.16,
    windowRows: 1,
  },

  // High-wing twin turboprop (Dash 8 / ATR)
  turbopropHigh: {
    id: 'turboprop-high',
    family: 'turboprop-high',
    category: 'Turboprop',
    fuselageLength: 4.15,
    fuselageRadius: 0.195,
    fuselageOvalY: 1.05,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 4.1,
    wingRootChord: 0.56,
    wingTipChord: 0.24,
    wingSweepDeg: 3.5,
    wingDihedralDeg: 1.5,
    wingZOffset: -0.1,
    wingMount: 'high',
    winglet: 'none',
    engineCount: 2,
    engineMount: 'underwing-prop',
    engineRadius: 0.088,
    engineLength: 0.56,
    tTail: true,
    tailHeight: 1.06,
    tailSpan: 1.38,
    windowRows: 1,
  },

  // Generic twin-jet fallback
  genericJet: {
    id: 'generic-jet',
    family: 'generic-jet',
    category: 'Airliner',
    fuselageLength: 4.55,
    fuselageRadius: 0.23,
    fuselageOvalY: 1.03,
    hasHump: false,
    humpLengthRatio: 0,
    doubleDeck: false,
    wingspan: 4.2,
    wingRootChord: 0.9,
    wingTipChord: 0.22,
    wingSweepDeg: 26,
    wingDihedralDeg: 5.5,
    wingZOffset: -0.05,
    wingMount: 'low',
    winglet: 'blended',
    engineCount: 2,
    engineMount: 'underwing',
    engineRadius: 0.125,
    engineLength: 0.46,
    tTail: false,
    tailHeight: 0.96,
    tailSpan: 1.48,
    windowRows: 1,
  },
};

function scaleLength(spec: AircraftModelSpec, id: string, length: number, span?: number): AircraftModelSpec {
  return {
    ...spec,
    id,
    fuselageLength: length,
    wingspan: span ?? spec.wingspan,
  };
}

const BIZJET_PREFIXES = [
  'GLF',
  'GLEX',
  'GL5T',
  'GL7T',
  'G280',
  'G550',
  'G650',
  'CL30',
  'CL35',
  'CL60',
  'C25',
  'C51',
  'C52',
  'C55',
  'C56',
  'C68',
  'C70',
  'C75',
  'E50',
  'E55',
  'FA7',
  'FA8',
  'F900',
  'F2TH',
  'LJ',
  'H25B',
  'PC24',
];

export function resolveAircraftModelSpec(icaoType?: string): AircraftModelSpec {
  const code = (icaoType ?? '').trim().toUpperCase();
  if (!code) return BASE_SPECS.genericJet;

  // Boeing 747 quad-hump
  if (code === 'B748') return BASE_SPECS.quadHump8;
  if (code === 'B744' || code === 'B742' || code === 'B743' || code === 'B74S') {
    return BASE_SPECS.quadHump400;
  }

  // Airbus A380 double-deck
  if (code === 'A388') return BASE_SPECS.doubleDeckA380;

  // Airbus A340 quad-single
  if (code === 'A346') return BASE_SPECS.quadSingleStretch;
  if (code === 'A342' || code === 'A343' || code === 'A345') {
    return BASE_SPECS.quadSingleStd;
  }

  // Widebody twins
  if (code === 'B77W' || code === 'B779') return BASE_SPECS.widebodyB777Raked;
  if (code === 'B77L' || code === 'B778') {
    return scaleLength(BASE_SPECS.widebodyB777Raked, 'widebody-b777-lr', 6.37, 6.48);
  }
  if (code === 'B773') return scaleLength(BASE_SPECS.widebodyB777Std, 'widebody-b777-300', 7.38);
  if (code === 'B772') return BASE_SPECS.widebodyB777Std;

  if (code === 'B788') return scaleLength(BASE_SPECS.widebodyB787, 'widebody-b787-8', 5.67);
  if (code === 'B789') return BASE_SPECS.widebodyB787;
  if (code === 'B78X') return scaleLength(BASE_SPECS.widebodyB787, 'widebody-b787-10', 6.83);

  if (code === 'A359') return BASE_SPECS.widebodyA350;
  if (code === 'A35K') return scaleLength(BASE_SPECS.widebodyA350, 'widebody-a350-1000', 7.38);

  if (code === 'A332' || code === 'A338') {
    return scaleLength(BASE_SPECS.widebodyA330, 'widebody-a330-short', 5.88);
  }
  if (code === 'A333' || code === 'A339') return BASE_SPECS.widebodyA330;
  if (code === 'A306' || code === 'A310') {
    return scaleLength(BASE_SPECS.widebodyB767, 'widebody-a300', 5.4, 4.78);
  }
  if (code === 'B762') return scaleLength(BASE_SPECS.widebodyB767, 'widebody-b767-200', 4.85);
  if (code === 'B763') return BASE_SPECS.widebodyB767;
  if (code === 'B764') {
    return scaleLength(BASE_SPECS.widebodyB767, 'widebody-b767-400', 6.14, 5.26);
  }

  // Narrowbody twins
  if (code === 'A318') return scaleLength(BASE_SPECS.narrowShortFence, 'narrow-a318', 3.56);
  if (code === 'A319') return BASE_SPECS.narrowShortFence;
  if (code === 'A320') return BASE_SPECS.narrowStdFence;
  if (code === 'A321') return BASE_SPECS.narrowStretchFence;
  if (code === 'A19N') return scaleLength(BASE_SPECS.narrowStdSharklet, 'narrow-a319neo', 3.92);
  if (code === 'A20N') return BASE_SPECS.narrowStdSharklet;
  if (code === 'A21N') return BASE_SPECS.narrowStretchSharklet;
  if (code === 'BCS1' || code === 'A221') {
    return scaleLength(BASE_SPECS.narrowStdSharklet, 'narrow-a220-100', 3.92, 3.85);
  }
  if (code === 'BCS3' || code === 'A223') {
    return scaleLength(BASE_SPECS.narrowStdSharklet, 'narrow-a220-300', 4.3, 3.9);
  }

  if (code === 'B736') return scaleLength(BASE_SPECS.narrowB737NG, 'narrow-b737-600', 3.72);
  if (code === 'B737') return scaleLength(BASE_SPECS.narrowB737NG, 'narrow-b737-700', 4.02);
  if (code === 'B738') return BASE_SPECS.narrowB737NG;
  if (code === 'B739') return scaleLength(BASE_SPECS.narrowB737NG, 'narrow-b737-900', 4.86);
  if (code === 'B37M') return scaleLength(BASE_SPECS.narrowB737Max, 'narrow-b737-max7', 4.12);
  if (code === 'B38M') return BASE_SPECS.narrowB737Max;
  if (code === 'B39M') return scaleLength(BASE_SPECS.narrowB737Max, 'narrow-b737-max9', 4.92);
  if (code === 'B3XM') return scaleLength(BASE_SPECS.narrowB737Max, 'narrow-b737-max10', 5.18);
  if (code === 'B752') return BASE_SPECS.narrowB757;
  if (code === 'B753') return scaleLength(BASE_SPECS.narrowB757, 'narrow-b757-300', 6.18);

  // Tri-jets
  if (code === 'MD11' || code === 'DC10') return BASE_SPECS.triJetMD11;

  // Low-wing regional twins (Embraer E-Jets)
  if (code === 'E170' || code === 'E175' || code === 'E75L' || code === 'E75S') {
    return scaleLength(BASE_SPECS.regionalLowEjet, 'regional-e175', 3.92, 3.36);
  }
  if (code === 'E190' || code === 'E195' || code === 'E290' || code === 'E295') {
    return BASE_SPECS.regionalLowEjet;
  }

  // Rear-engined T-tail regional
  if (code === 'CRJ2') return scaleLength(BASE_SPECS.rearTTailRegional, 'regional-crj2', 3.45, 2.75);
  if (code === 'CRJ7') return scaleLength(BASE_SPECS.rearTTailRegional, 'regional-crj7', 4.05, 3.05);
  if (code === 'CRJ9' || code === 'CRJX') return BASE_SPECS.rearTTailRegional;
  if (code === 'B712' || code === 'MD82' || code === 'MD83' || code === 'MD88') {
    return scaleLength(BASE_SPECS.rearTTailRegional, 'regional-md', 4.82, 3.72);
  }
  if (code === 'E135' || code === 'E145') {
    return scaleLength(BASE_SPECS.rearTTailRegional, 'regional-erj', 3.75, 2.7);
  }

  // Turboprops
  if (
    code === 'DH8A' ||
    code === 'DH8B' ||
    code === 'DH8C' ||
    code === 'DH8D' ||
    code === 'AT43' ||
    code === 'AT45' ||
    code === 'AT72' ||
    code === 'AT76' ||
    code === 'SF34' ||
    code === 'E120'
  ) {
    return BASE_SPECS.turbopropHigh;
  }

  // Business jets
  if (BIZJET_PREFIXES.some((prefix) => code.startsWith(prefix))) {
    return BASE_SPECS.rearTTailBizjet;
  }

  return BASE_SPECS.genericJet;
}

const MANUFACTURER_PREFIXES = [
  'McDonnell Douglas ',
  'De Havilland Canada ',
  'De Havilland ',
  'Bombardier ',
  'Embraer ',
  'Boeing ',
  'Airbus ',
];

export function formatShortModelName(fullModel: string, icaoType: string): string {
  const trimmed = fullModel.trim();
  if (!trimmed) return icaoType;
  for (const prefix of MANUFACTURER_PREFIXES) {
    if (trimmed.toLowerCase().startsWith(prefix.toLowerCase())) {
      const stripped = trimmed.slice(prefix.length).trim();
      if (stripped) return stripped;
    }
  }
  return trimmed;
}

export interface AirlineBadgeStyle {
  code: string;
  bg: string;
  fg: string;
  border: string;
}

const CURATED_AIRLINE_BADGES: Record<string, AirlineBadgeStyle> = {
  UPS: { code: 'UPS', bg: '#472310', fg: '#f5b800', border: 'rgba(245, 184, 0, 0.55)' },
  UAL: { code: 'UA', bg: '#0b4ea2', fg: '#ffffff', border: 'rgba(125, 211, 252, 0.45)' },
  DAL: { code: 'DL', bg: '#0b2247', fg: '#f43f5e', border: 'rgba(227, 24, 55, 0.55)' },
  AAL: { code: 'AA', bg: '#1c4a8a', fg: '#f8fafc', border: 'rgba(248, 250, 252, 0.35)' },
  SWA: { code: 'WN', bg: '#1e3a8a', fg: '#facc15', border: 'rgba(250, 204, 21, 0.5)' },
  JBU: { code: 'B6', bg: '#00205b', fg: '#7dd3fc', border: 'rgba(125, 211, 252, 0.5)' },
  ASA: { code: 'AS', bg: '#01426a', fg: '#5eead4', border: 'rgba(94, 234, 212, 0.45)' },
  BAW: { code: 'BA', bg: '#072b61', fg: '#f8fafc', border: 'rgba(244, 63, 94, 0.5)' },
  DLH: { code: 'LH', bg: '#05164d', fg: '#facc15', border: 'rgba(250, 204, 21, 0.5)' },
  AFR: { code: 'AF', bg: '#002157', fg: '#f8fafc', border: 'rgba(239, 68, 68, 0.5)' },
  KLM: { code: 'KL', bg: '#00a1de', fg: '#ffffff', border: 'rgba(255, 255, 255, 0.4)' },
  ACA: { code: 'AC', bg: '#991b1b', fg: '#ffffff', border: 'rgba(255, 255, 255, 0.35)' },
  ANA: { code: 'NH', bg: '#112266', fg: '#38bdf8', border: 'rgba(56, 189, 248, 0.5)' },
  JAL: { code: 'JL', bg: '#b91c1c', fg: '#ffffff', border: 'rgba(255, 255, 255, 0.35)' },
  UAE: { code: 'EK', bg: '#b91c1c', fg: '#fde68a', border: 'rgba(253, 230, 138, 0.5)' },
  QTR: { code: 'QR', bg: '#5c0632', fg: '#f8fafc', border: 'rgba(248, 250, 252, 0.3)' },
  SIA: { code: 'SQ', bg: '#1e2a5a', fg: '#f59e0b', border: 'rgba(245, 158, 11, 0.5)' },
  QFA: { code: 'QF', bg: '#dc2626', fg: '#ffffff', border: 'rgba(255, 255, 255, 0.35)' },
  FDX: { code: 'FX', bg: '#4d148c', fg: '#ff6600', border: 'rgba(255, 102, 0, 0.5)' },
  NJE: { code: 'NJ', bg: '#1e293b', fg: '#e2e8f0', border: 'rgba(148, 163, 184, 0.45)' },
  EJA: { code: 'QS', bg: '#1e293b', fg: '#e2e8f0', border: 'rgba(148, 163, 184, 0.45)' },
};

export function getAirlineBadgeStyle(carrierIcao: string): AirlineBadgeStyle {
  const clean = carrierIcao.trim().toUpperCase();
  if (CURATED_AIRLINE_BADGES[clean]) return CURATED_AIRLINE_BADGES[clean];

  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  const hue = hash % 360;
  return {
    code: clean.slice(0, 3) || 'FLT',
    bg: `hsl(${hue}, 46%, 24%)`,
    fg: `hsl(${hue}, 78%, 88%)`,
    border: `hsla(${hue}, 70%, 64%, 0.45)`,
  };
}
