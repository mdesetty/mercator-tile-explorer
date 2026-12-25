import type { AirportStation } from './types.js';

export const CARRIER_DIRECTORY: Record<string, string> = {
  UAL: 'United Airlines',
  DAL: 'Delta Air Lines',
  AAL: 'American Airlines',
  SWA: 'Southwest Airlines',
  JBU: 'JetBlue Airways',
  ASA: 'Alaska Airlines',
  BAW: 'British Airways',
  DLH: 'Lufthansa',
  AFR: 'Air France',
  KLM: 'KLM Royal Dutch',
  ACA: 'Air Canada',
  ANA: 'All Nippon Airways',
  JAL: 'Japan Airlines',
  UAE: 'Emirates',
  QTR: 'Qatar Airways',
  SIA: 'Singapore Airlines',
  QFA: 'Qantas',
  FDX: 'FedEx Express',
  UPS: 'UPS Airlines',
  NJE: 'NetJets Europe',
  EJA: 'NetJets Aviation',
};

export const MAJOR_AIRPORTS: AirportStation[] = [
  // US East & Northeast
  { icao: 'KJFK', iata: 'JFK', name: 'John F. Kennedy Intl', city: 'New York', country: 'US', lat: 40.6413, lon: -73.7781, runwayMaxFt: 14511 },
  { icao: 'KEWR', iata: 'EWR', name: 'Newark Liberty Intl', city: 'Newark', country: 'US', lat: 40.6895, lon: -74.1745, runwayMaxFt: 11000 },
  { icao: 'KLGA', iata: 'LGA', name: 'LaGuardia', city: 'New York', country: 'US', lat: 40.7769, lon: -73.874, runwayMaxFt: 7003 },
  { icao: 'KBOS', iata: 'BOS', name: 'Boston Logan Intl', city: 'Boston', country: 'US', lat: 42.3656, lon: -71.0096, runwayMaxFt: 10083 },
  { icao: 'KPHL', iata: 'PHL', name: 'Philadelphia Intl', city: 'Philadelphia', country: 'US', lat: 39.8744, lon: -75.2424, runwayMaxFt: 12000 },
  { icao: 'KIAD', iata: 'IAD', name: 'Washington Dulles Intl', city: 'Washington', country: 'US', lat: 38.9531, lon: -77.4565, runwayMaxFt: 11500 },
  { icao: 'KDCA', iata: 'DCA', name: 'Reagan National', city: 'Washington', country: 'US', lat: 38.8512, lon: -77.0402, runwayMaxFt: 7169 },
  { icao: 'KBWI', iata: 'BWI', name: 'Baltimore/Washington Intl', city: 'Baltimore', country: 'US', lat: 39.1774, lon: -76.6684, runwayMaxFt: 10503 },
  { icao: 'KBDL', iata: 'BDL', name: 'Bradley Intl', city: 'Hartford', country: 'US', lat: 41.9389, lon: -72.6832, runwayMaxFt: 9510 },
  { icao: 'KPIT', iata: 'PIT', name: 'Pittsburgh Intl', city: 'Pittsburgh', country: 'US', lat: 40.4915, lon: -80.2329, runwayMaxFt: 11500 },
  { icao: 'KCLT', iata: 'CLT', name: 'Charlotte Douglas Intl', city: 'Charlotte', country: 'US', lat: 35.2144, lon: -80.9473, runwayMaxFt: 10000 },
  { icao: 'KATL', iata: 'ATL', name: 'Hartsfield-Jackson Atlanta', city: 'Atlanta', country: 'US', lat: 33.6407, lon: -84.4277, runwayMaxFt: 12390 },
  { icao: 'KMIA', iata: 'MIA', name: 'Miami Intl', city: 'Miami', country: 'US', lat: 25.7959, lon: -80.287, runwayMaxFt: 13016 },
  { icao: 'KMCO', iata: 'MCO', name: 'Orlando Intl', city: 'Orlando', country: 'US', lat: 28.4312, lon: -81.3081, runwayMaxFt: 12005 },

  // US Midwest & South
  { icao: 'KORD', iata: 'ORD', name: 'Chicago O\'Hare Intl', city: 'Chicago', country: 'US', lat: 41.9742, lon: -87.9073, runwayMaxFt: 13000 },
  { icao: 'KDTW', iata: 'DTW', name: 'Detroit Metro Wayne County', city: 'Detroit', country: 'US', lat: 42.2162, lon: -83.3554, runwayMaxFt: 12003 },
  { icao: 'KMSP', iata: 'MSP', name: 'Minneapolis-Saint Paul Intl', city: 'Minneapolis', country: 'US', lat: 44.8848, lon: -93.2223, runwayMaxFt: 11006 },
  { icao: 'KCLE', iata: 'CLE', name: 'Cleveland Hopkins Intl', city: 'Cleveland', country: 'US', lat: 41.4117, lon: -81.8498, runwayMaxFt: 9953 },
  { icao: 'KCVG', iata: 'CVG', name: 'Cincinnati/Northern KY Intl', city: 'Cincinnati', country: 'US', lat: 39.0488, lon: -84.6678, runwayMaxFt: 12000 },
  { icao: 'KSTL', iata: 'STL', name: 'St. Louis Lambert Intl', city: 'St. Louis', country: 'US', lat: 38.7487, lon: -90.37, runwayMaxFt: 11019 },
  { icao: 'KDFW', iata: 'DFW', name: 'Dallas/Fort Worth Intl', city: 'Dallas', country: 'US', lat: 32.8998, lon: -97.0403, runwayMaxFt: 13401 },
  { icao: 'KIAH', iata: 'IAH', name: 'George Bush Intercontinental', city: 'Houston', country: 'US', lat: 29.9902, lon: -95.3368, runwayMaxFt: 12001 },
  { icao: 'KDEN', iata: 'DEN', name: 'Denver Intl', city: 'Denver', country: 'US', lat: 39.8561, lon: -104.6737, runwayMaxFt: 16000 },
  { icao: 'KSLC', iata: 'SLC', name: 'Salt Lake City Intl', city: 'Salt Lake City', country: 'US', lat: 40.7899, lon: -111.9791, runwayMaxFt: 12002 },

  // US West & Canada
  { icao: 'KLAX', iata: 'LAX', name: 'Los Angeles Intl', city: 'Los Angeles', country: 'US', lat: 33.9416, lon: -118.4085, runwayMaxFt: 12923 },
  { icao: 'KSFO', iata: 'SFO', name: 'San Francisco Intl', city: 'San Francisco', country: 'US', lat: 37.6213, lon: -122.379, runwayMaxFt: 11870 },
  { icao: 'KSEA', iata: 'SEA', name: 'Seattle-Tacoma Intl', city: 'Seattle', country: 'US', lat: 47.4502, lon: -122.3088, runwayMaxFt: 11901 },
  { icao: 'KLAS', iata: 'LAS', name: 'Harry Reid Intl', city: 'Las Vegas', country: 'US', lat: 36.084, lon: -115.1537, runwayMaxFt: 14515 },
  { icao: 'KPHX', iata: 'PHX', name: 'Phoenix Sky Harbor Intl', city: 'Phoenix', country: 'US', lat: 33.4373, lon: -112.0078, runwayMaxFt: 11489 },
  { icao: 'PANC', iata: 'ANC', name: 'Ted Stevens Anchorage Intl', city: 'Anchorage', country: 'US', lat: 61.1743, lon: -149.9962, runwayMaxFt: 12400 },
  { icao: 'PHNL', iata: 'HNL', name: 'Daniel K. Inouye Intl', city: 'Honolulu', country: 'US', lat: 21.3187, lon: -157.9225, runwayMaxFt: 12312 },
  { icao: 'CYYZ', iata: 'YYZ', name: 'Toronto Pearson Intl', city: 'Toronto', country: 'CA', lat: 43.6777, lon: -79.6248, runwayMaxFt: 11120 },
  { icao: 'CYUL', iata: 'YUL', name: 'Montréal-Trudeau Intl', city: 'Montreal', country: 'CA', lat: 45.4706, lon: -73.7408, runwayMaxFt: 11000 },
  { icao: 'CYVR', iata: 'YVR', name: 'Vancouver Intl', city: 'Vancouver', country: 'CA', lat: 49.1967, lon: -123.1815, runwayMaxFt: 11500 },
  { icao: 'MMMX', iata: 'MEX', name: 'Mexico City Intl', city: 'Mexico City', country: 'MX', lat: 19.4361, lon: -99.0719, runwayMaxFt: 12966 },

  // Europe
  { icao: 'EGLL', iata: 'LHR', name: 'London Heathrow', city: 'London', country: 'GB', lat: 51.47, lon: -0.4543, runwayMaxFt: 12802 },
  { icao: 'EGKK', iata: 'LGW', name: 'London Gatwick', city: 'London', country: 'GB', lat: 51.1537, lon: -0.1821, runwayMaxFt: 10879 },
  { icao: 'LFPG', iata: 'CDG', name: 'Paris Charles de Gaulle', city: 'Paris', country: 'FR', lat: 49.0097, lon: 2.5479, runwayMaxFt: 13829 },
  { icao: 'EHAM', iata: 'AMS', name: 'Amsterdam Schiphol', city: 'Amsterdam', country: 'NL', lat: 52.3105, lon: 4.7683, runwayMaxFt: 12467 },
  { icao: 'EDDF', iata: 'FRA', name: 'Frankfurt', city: 'Frankfurt', country: 'DE', lat: 50.0379, lon: 8.5622, runwayMaxFt: 13123 },
  { icao: 'EDDM', iata: 'MUC', name: 'Munich', city: 'Munich', country: 'DE', lat: 48.3537, lon: 11.775, runwayMaxFt: 13123 },
  { icao: 'LEMD', iata: 'MAD', name: 'Madrid Barajas', city: 'Madrid', country: 'ES', lat: 40.4983, lon: -3.5676, runwayMaxFt: 13704 },
  { icao: 'LIRF', iata: 'FCO', name: 'Rome Fiumicino', city: 'Rome', country: 'IT', lat: 41.8003, lon: 12.2389, runwayMaxFt: 12795 },
  { icao: 'LSZH', iata: 'ZRH', name: 'Zurich', city: 'Zurich', country: 'CH', lat: 47.4582, lon: 8.5555, runwayMaxFt: 12139 },
  { icao: 'EIDW', iata: 'DUB', name: 'Dublin', city: 'Dublin', country: 'IE', lat: 53.4264, lon: -6.2499, runwayMaxFt: 10203 },
  { icao: 'BIKF', iata: 'KEF', name: 'Keflavik Intl', city: 'Reykjavik', country: 'IS', lat: 63.985, lon: -22.6056, runwayMaxFt: 10056 },
  { icao: 'LTFM', iata: 'IST', name: 'Istanbul Airport', city: 'Istanbul', country: 'TR', lat: 41.2753, lon: 28.7519, runwayMaxFt: 13451 },

  // Middle East, Asia, Oceania & South America
  { icao: 'OMDB', iata: 'DXB', name: 'Dubai Intl', city: 'Dubai', country: 'AE', lat: 25.2532, lon: 55.3657, runwayMaxFt: 14590 },
  { icao: 'OTHH', iata: 'DOH', name: 'Hamad Intl', city: 'Doha', country: 'QA', lat: 25.2731, lon: 51.6081, runwayMaxFt: 15912 },
  { icao: 'VIDP', iata: 'DEL', name: 'Indira Gandhi Intl', city: 'New Delhi', country: 'IN', lat: 28.5562, lon: 77.1, runwayMaxFt: 14534 },
  { icao: 'VABB', iata: 'BOM', name: 'Chhatrapati Shivaji Intl', city: 'Mumbai', country: 'IN', lat: 19.0896, lon: 72.8656, runwayMaxFt: 11302 },
  { icao: 'WSSS', iata: 'SIN', name: 'Singapore Changi', city: 'Singapore', country: 'SG', lat: 1.3644, lon: 103.9915, runwayMaxFt: 13123 },
  { icao: 'VHHH', iata: 'HKG', name: 'Hong Kong Intl', city: 'Hong Kong', country: 'HK', lat: 22.308, lon: 113.9185, runwayMaxFt: 12467 },
  { icao: 'RJTT', iata: 'HND', name: 'Tokyo Haneda', city: 'Tokyo', country: 'JP', lat: 35.5494, lon: 139.7798, runwayMaxFt: 11024 },
  { icao: 'RJAA', iata: 'NRT', name: 'Tokyo Narita', city: 'Tokyo', country: 'JP', lat: 35.772, lon: 140.3929, runwayMaxFt: 13123 },
  { icao: 'RKSI', iata: 'ICN', name: 'Incheon Intl', city: 'Seoul', country: 'KR', lat: 37.4602, lon: 126.4407, runwayMaxFt: 13123 },
  { icao: 'YSSY', iata: 'SYD', name: 'Sydney Kingsford Smith', city: 'Sydney', country: 'AU', lat: -33.9399, lon: 151.1753, runwayMaxFt: 12999 },
  { icao: 'SBGR', iata: 'GRU', name: 'São Paulo Guarulhos', city: 'São Paulo', country: 'BR', lat: -23.4356, lon: -46.4731, runwayMaxFt: 12139 },
  { icao: 'HECA', iata: 'CAI', name: 'Cairo Intl', city: 'Cairo', country: 'EG', lat: 30.1219, lon: 31.4056, runwayMaxFt: 13120 },
  { icao: 'FAOR', iata: 'JNB', name: 'O. R. Tambo Intl', city: 'Johannesburg', country: 'ZA', lat: -26.1367, lon: 28.2411, runwayMaxFt: 14495 },
];

const byIcao = new Map<string, AirportStation>();
const byIata = new Map<string, AirportStation>();
for (const ap of MAJOR_AIRPORTS) {
  byIcao.set(ap.icao.toUpperCase(), ap);
  if (ap.iata) byIata.set(ap.iata.toUpperCase(), ap);
}

export function findAirportByCode(code: string): AirportStation | undefined {
  const clean = code.trim().toUpperCase();
  return byIcao.get(clean) || byIata.get(clean);
}
