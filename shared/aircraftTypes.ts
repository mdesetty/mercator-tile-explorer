export interface AircraftTypeInfo {
  name: string;
  wikiTitle: string;
}

const AIRCRAFT_TYPE_DIRECTORY: Record<string, AircraftTypeInfo> = {
  // Airbus narrowbodies
  A318: { name: 'Airbus A318', wikiTitle: 'Airbus_A318' },
  A319: { name: 'Airbus A319', wikiTitle: 'Airbus_A319' },
  A19N: { name: 'Airbus A319neo', wikiTitle: 'Airbus_A320neo_family' },
  A320: { name: 'Airbus A320', wikiTitle: 'Airbus_A320_family' },
  A20N: { name: 'Airbus A320neo', wikiTitle: 'Airbus_A320neo_family' },
  A321: { name: 'Airbus A321', wikiTitle: 'Airbus_A321' },
  A21N: { name: 'Airbus A321neo', wikiTitle: 'Airbus_A321neo' },
  BCS1: { name: 'Airbus A220-100', wikiTitle: 'Airbus_A220' },
  A221: { name: 'Airbus A220-100', wikiTitle: 'Airbus_A220' },
  BCS3: { name: 'Airbus A220-300', wikiTitle: 'Airbus_A220' },
  A223: { name: 'Airbus A220-300', wikiTitle: 'Airbus_A220' },

  // Airbus widebodies & freighters
  A306: { name: 'Airbus A300-600', wikiTitle: 'Airbus_A300' },
  A332: { name: 'Airbus A330-200', wikiTitle: 'Airbus_A330' },
  A333: { name: 'Airbus A330-300', wikiTitle: 'Airbus_A330' },
  A338: { name: 'Airbus A330-800neo', wikiTitle: 'Airbus_A330neo' },
  A339: { name: 'Airbus A330-900neo', wikiTitle: 'Airbus_A330neo' },
  A342: { name: 'Airbus A340-200', wikiTitle: 'Airbus_A340' },
  A343: { name: 'Airbus A340-300', wikiTitle: 'Airbus_A340' },
  A346: { name: 'Airbus A340-600', wikiTitle: 'Airbus_A340' },
  A359: { name: 'Airbus A350-900', wikiTitle: 'Airbus_A350' },
  A35K: { name: 'Airbus A350-1000', wikiTitle: 'Airbus_A350' },
  A388: { name: 'Airbus A380-800', wikiTitle: 'Airbus_A380' },

  // Boeing narrowbodies
  B712: { name: 'Boeing 717-200', wikiTitle: 'Boeing_717' },
  B736: { name: 'Boeing 737-600', wikiTitle: 'Boeing_737_Next_Generation' },
  B737: { name: 'Boeing 737-700', wikiTitle: 'Boeing_737_Next_Generation' },
  B738: { name: 'Boeing 737-800', wikiTitle: 'Boeing_737_Next_Generation' },
  B739: { name: 'Boeing 737-900', wikiTitle: 'Boeing_737_Next_Generation' },
  B37M: { name: 'Boeing 737 MAX 7', wikiTitle: 'Boeing_737_MAX' },
  B38M: { name: 'Boeing 737 MAX 8', wikiTitle: 'Boeing_737_MAX' },
  B39M: { name: 'Boeing 737 MAX 9', wikiTitle: 'Boeing_737_MAX' },
  B3XM: { name: 'Boeing 737 MAX 10', wikiTitle: 'Boeing_737_MAX' },
  B752: { name: 'Boeing 757-200', wikiTitle: 'Boeing_757' },
  B753: { name: 'Boeing 757-300', wikiTitle: 'Boeing_757' },

  // Boeing widebodies & freighters
  B744: { name: 'Boeing 747-400', wikiTitle: 'Boeing_747-400' },
  B748: { name: 'Boeing 747-8', wikiTitle: 'Boeing_747-8' },
  B762: { name: 'Boeing 767-200', wikiTitle: 'Boeing_767' },
  B763: { name: 'Boeing 767-300', wikiTitle: 'Boeing_767' },
  B764: { name: 'Boeing 767-400ER', wikiTitle: 'Boeing_767' },
  B772: { name: 'Boeing 777-200', wikiTitle: 'Boeing_777' },
  B77L: { name: 'Boeing 777-200LR / F', wikiTitle: 'Boeing_777' },
  B773: { name: 'Boeing 777-300', wikiTitle: 'Boeing_777' },
  B77W: { name: 'Boeing 777-300ER', wikiTitle: 'Boeing_777' },
  B788: { name: 'Boeing 787-8 Dreamliner', wikiTitle: 'Boeing_787_Dreamliner' },
  B789: { name: 'Boeing 787-9 Dreamliner', wikiTitle: 'Boeing_787_Dreamliner' },
  B78X: { name: 'Boeing 787-10 Dreamliner', wikiTitle: 'Boeing_787_Dreamliner' },

  // Embraer, Bombardier, McDonnell Douglas, Turboprops
  E170: { name: 'Embraer E170', wikiTitle: 'Embraer_E-Jet_family' },
  E75L: { name: 'Embraer E175', wikiTitle: 'Embraer_E-Jet_family' },
  E75S: { name: 'Embraer E175', wikiTitle: 'Embraer_E-Jet_family' },
  E175: { name: 'Embraer E175', wikiTitle: 'Embraer_E-Jet_family' },
  E190: { name: 'Embraer E190', wikiTitle: 'Embraer_E-Jet_family' },
  E195: { name: 'Embraer E195', wikiTitle: 'Embraer_E-Jet_family' },
  E290: { name: 'Embraer E190-E2', wikiTitle: 'Embraer_E-Jet_E2_family' },
  E295: { name: 'Embraer E195-E2', wikiTitle: 'Embraer_E-Jet_E2_family' },
  CRJ2: { name: 'Bombardier CRJ-200', wikiTitle: 'Bombardier_CRJ200' },
  CRJ7: { name: 'Bombardier CRJ-700', wikiTitle: 'Bombardier_CRJ700_series' },
  CRJ9: { name: 'Bombardier CRJ-900', wikiTitle: 'Bombardier_CRJ700_series' },
  CRJX: { name: 'Bombardier CRJ-1000', wikiTitle: 'Bombardier_CRJ700_series' },
  MD11: { name: 'McDonnell Douglas MD-11', wikiTitle: 'McDonnell_Douglas_MD-11' },
  DH8D: { name: 'De Havilland Dash 8 Q400', wikiTitle: 'De_Havilland_Canada_Dash_8' },
  AT72: { name: 'ATR 72', wikiTitle: 'ATR_72' },
  AT76: { name: 'ATR 72-600', wikiTitle: 'ATR_72' },
};

export function getAircraftTypeInfo(code?: string): AircraftTypeInfo | null {
  if (!code) return null;
  const clean = code.trim().toUpperCase();
  return AIRCRAFT_TYPE_DIRECTORY[clean] ?? null;
}
