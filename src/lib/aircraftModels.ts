export type AircraftRenderId =
  | 'b747'
  | 'a380'
  | 'a340'
  | 'b777'
  | 'b787'
  | 'a350'
  | 'b737'
  | 'a320'
  | 'md11'
  | 'ejet'
  | 'crj'
  | 'turboprop';

export type AircraftCategory =
  | 'Airliner'
  | 'Widebody'
  | 'Narrowbody'
  | 'Regional'
  | 'Turboprop'
  | 'Tri-jet'
  | 'Business Jet';

export interface AircraftModelSpec {
  renderId: AircraftRenderId;
  imageUrl: string;
  category: AircraftCategory;
}

function makeSpec(renderId: AircraftRenderId, category: AircraftCategory): AircraftModelSpec {
  return {
    renderId,
    imageUrl: `/aircraft-renders/${renderId}.webp`,
    category,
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
  if (!code) return makeSpec('a320', 'Airliner');

  // Quad-jet hump widebodies (Boeing 747 family)
  if (
    code === 'B744' ||
    code === 'B748' ||
    code === 'B742' ||
    code === 'B743' ||
    code === 'B74S'
  ) {
    return makeSpec('b747', 'Widebody');
  }

  // Double-deck quad-jet (Airbus A380)
  if (code === 'A388') {
    return makeSpec('a380', 'Widebody');
  }

  // Single-deck quad-jet (Airbus A340)
  if (code === 'A342' || code === 'A343' || code === 'A345' || code === 'A346') {
    return makeSpec('a340', 'Widebody');
  }

  // Boeing 777 family
  if (
    code === 'B772' ||
    code === 'B77L' ||
    code === 'B773' ||
    code === 'B77W' ||
    code === 'B778' ||
    code === 'B779'
  ) {
    return makeSpec('b777', 'Widebody');
  }

  // Boeing 787 Dreamliner family
  if (code === 'B788' || code === 'B789' || code === 'B78X') {
    return makeSpec('b787', 'Widebody');
  }

  // Other twin widebodies (A350, A330, A300/A310, 767)
  if (
    code === 'A359' ||
    code === 'A35K' ||
    code === 'A332' ||
    code === 'A333' ||
    code === 'A338' ||
    code === 'A339' ||
    code === 'A306' ||
    code === 'A310' ||
    code === 'B762' ||
    code === 'B763' ||
    code === 'B764'
  ) {
    return makeSpec('a350', 'Widebody');
  }

  // Boeing narrowbodies (737 / MAX / 757)
  if (
    code === 'B736' ||
    code === 'B737' ||
    code === 'B738' ||
    code === 'B739' ||
    code === 'B37M' ||
    code === 'B38M' ||
    code === 'B39M' ||
    code === 'B3XM' ||
    code === 'B752' ||
    code === 'B753'
  ) {
    return makeSpec('b737', 'Narrowbody');
  }

  // Airbus narrowbodies (A320 / neo / A220)
  if (
    code === 'A318' ||
    code === 'A319' ||
    code === 'A320' ||
    code === 'A321' ||
    code === 'A19N' ||
    code === 'A20N' ||
    code === 'A21N' ||
    code === 'BCS1' ||
    code === 'A221' ||
    code === 'BCS3' ||
    code === 'A223'
  ) {
    return makeSpec('a320', 'Narrowbody');
  }

  // Tri-jets (MD-11 / DC-10)
  if (code === 'MD11' || code === 'DC10') {
    return makeSpec('md11', 'Tri-jet');
  }

  // Low-wing regional twins (Embraer E-Jets)
  if (
    code === 'E170' ||
    code === 'E175' ||
    code === 'E75L' ||
    code === 'E75S' ||
    code === 'E190' ||
    code === 'E195' ||
    code === 'E290' ||
    code === 'E295'
  ) {
    return makeSpec('ejet', 'Regional');
  }

  // Rear-engined T-tail regional jets
  if (
    code === 'CRJ2' ||
    code === 'CRJ7' ||
    code === 'CRJ9' ||
    code === 'CRJX' ||
    code === 'B712' ||
    code === 'MD82' ||
    code === 'MD83' ||
    code === 'MD88' ||
    code === 'E135' ||
    code === 'E145'
  ) {
    return makeSpec('crj', 'Regional');
  }

  // High-wing twin turboprops (Dash 8 / ATR / Saab 340 / Brasilia)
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
    return makeSpec('turboprop', 'Turboprop');
  }

  // Business jets
  if (BIZJET_PREFIXES.some((prefix) => code.startsWith(prefix))) {
    return makeSpec('crj', 'Business Jet');
  }

  return makeSpec('a320', 'Airliner');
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
