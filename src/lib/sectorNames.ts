import { MAJOR_AIRPORTS } from '../../shared/airports';
import { WORLD_PLACES } from '../../shared/worldCities';
import { tileSpanKm, tileToBounds, tileToCenter, type TileCoord } from './mercator';

export interface AirspaceName {
  shortLabel: string;
  displayName: string;
  subtitle: string;
}

interface AirspaceHub {
  code: string;
  name: string;
  city: string;
  lat: number;
  lon: number;
  priority: 1 | 2 | 3;
}

const TIER1_CODES = new Set([
  'JFK', 'EWR', 'ATL', 'ORD', 'DFW', 'LAX', 'SFO', 'DEN', 'MIA', 'SEA',
  'BOS', 'CLT', 'LAS', 'PHX', 'IAH', 'YYZ', 'LHR', 'CDG', 'AMS', 'FRA',
  'MAD', 'FCO', 'IST', 'DXB', 'DOH', 'DEL', 'BOM', 'SIN', 'HKG', 'HND',
  'NRT', 'ICN', 'SYD', 'GRU', 'MEX',
]);

const SECONDARY_HUBS: Array<{
  code: string;
  name: string;
  city: string;
  lat: number;
  lon: number;
}> = [
  // US & Canada secondary / regional gateways
  { code: 'BNA', name: 'Nashville Intl', city: 'Nashville', lat: 36.1263, lon: -86.6774 },
  { code: 'SAV', name: 'Savannah/Hilton Head Intl', city: 'Savannah', lat: 32.1276, lon: -81.2021 },
  { code: 'RDU', name: 'Raleigh-Durham Intl', city: 'Raleigh', lat: 35.8776, lon: -78.7875 },
  { code: 'TPA', name: 'Tampa Intl', city: 'Tampa', lat: 27.9755, lon: -82.5332 },
  { code: 'AUS', name: 'Austin-Bergstrom Intl', city: 'Austin', lat: 30.1975, lon: -97.6664 },
  { code: 'SAN', name: 'San Diego Intl', city: 'San Diego', lat: 32.7336, lon: -117.1897 },
  { code: 'PDX', name: 'Portland Intl', city: 'Portland', lat: 45.5898, lon: -122.5951 },
  { code: 'IND', name: 'Indianapolis Intl', city: 'Indianapolis', lat: 39.7173, lon: -86.2944 },
  { code: 'MCI', name: 'Kansas City Intl', city: 'Kansas City', lat: 39.2976, lon: -94.7139 },
  { code: 'MSY', name: 'Louis Armstrong New Orleans', city: 'New Orleans', lat: 29.9934, lon: -90.258 },
  { code: 'MEM', name: 'Memphis Intl', city: 'Memphis', lat: 35.0424, lon: -89.9767 },
  { code: 'JAX', name: 'Jacksonville Intl', city: 'Jacksonville', lat: 30.4941, lon: -81.6879 },
  { code: 'RSW', name: 'Southwest Florida Intl', city: 'Fort Myers', lat: 26.5362, lon: -81.7552 },
  { code: 'SAT', name: 'San Antonio Intl', city: 'San Antonio', lat: 29.5337, lon: -98.4698 },
  { code: 'ABQ', name: 'Albuquerque Intl Sunport', city: 'Albuquerque', lat: 35.0402, lon: -106.609 },
  { code: 'OMA', name: 'Eppley Airfield', city: 'Omaha', lat: 41.3032, lon: -95.8941 },
  { code: 'BOI', name: 'Boise Airport', city: 'Boise', lat: 43.5644, lon: -116.2228 },
  { code: 'GEG', name: 'Spokane Intl', city: 'Spokane', lat: 47.6199, lon: -117.5338 },
  { code: 'YQX', name: 'Gander Intl', city: 'Gander', lat: 48.9369, lon: -54.5681 },
  { code: 'YHZ', name: 'Halifax Stanfield Intl', city: 'Halifax', lat: 44.8808, lon: -63.5086 },
  { code: 'YYC', name: 'Calgary Intl', city: 'Calgary', lat: 51.1215, lon: -114.0076 },
  { code: 'YEG', name: 'Edmonton Intl', city: 'Edmonton', lat: 53.3097, lon: -113.5792 },
  { code: 'YOW', name: 'Ottawa Macdonald-Cartier', city: 'Ottawa', lat: 45.3225, lon: -75.6692 },
  // Latin America & Caribbean
  { code: 'CUN', name: 'Cancún Intl', city: 'Cancún', lat: 21.0365, lon: -86.8771 },
  { code: 'GDL', name: 'Guadalajara Intl', city: 'Guadalajara', lat: 20.5218, lon: -103.3112 },
  { code: 'SJU', name: 'Luis Muñoz Marín Intl', city: 'San Juan', lat: 18.4394, lon: -66.0018 },
  { code: 'NAS', name: 'Lynden Pindling Intl', city: 'Nassau', lat: 25.039, lon: -77.4662 },
  { code: 'PTY', name: 'Tocumen Intl', city: 'Panama City', lat: 9.0714, lon: -79.3835 },
  { code: 'BOG', name: 'El Dorado Intl', city: 'Bogotá', lat: 4.7016, lon: -74.1469 },
  { code: 'LIM', name: 'Jorge Chávez Intl', city: 'Lima', lat: -12.0219, lon: -77.1143 },
  { code: 'SCL', name: 'Arturo Merino Benítez', city: 'Santiago', lat: -33.393, lon: -70.7858 },
  { code: 'EZE', name: 'Ezeiza Intl', city: 'Buenos Aires', lat: -34.8222, lon: -58.5358 },
  { code: 'GIG', name: 'Rio de Janeiro Galeão', city: 'Rio de Janeiro', lat: -22.809, lon: -43.2506 },
  // Europe & Atlantic islands
  { code: 'MAN', name: 'Manchester Airport', city: 'Manchester', lat: 53.3537, lon: -2.275 },
  { code: 'EDI', name: 'Edinburgh Airport', city: 'Edinburgh', lat: 55.95, lon: -3.3725 },
  { code: 'BCN', name: 'Barcelona-El Prat', city: 'Barcelona', lat: 41.2971, lon: 2.0785 },
  { code: 'LIS', name: 'Lisbon Humberto Delgado', city: 'Lisbon', lat: 38.7742, lon: -9.1342 },
  { code: 'MXP', name: 'Milan Malpensa', city: 'Milan', lat: 45.6301, lon: 8.7231 },
  { code: 'VCE', name: 'Venice Marco Polo', city: 'Venice', lat: 45.5053, lon: 12.3519 },
  { code: 'VIE', name: 'Vienna Intl', city: 'Vienna', lat: 48.1103, lon: 16.5697 },
  { code: 'PRG', name: 'Václav Havel Prague', city: 'Prague', lat: 50.1008, lon: 14.26 },
  { code: 'WAW', name: 'Warsaw Chopin', city: 'Warsaw', lat: 52.1657, lon: 20.9671 },
  { code: 'ARN', name: 'Stockholm Arlanda', city: 'Stockholm', lat: 59.6519, lon: 17.9186 },
  { code: 'CPH', name: 'Copenhagen Airport', city: 'Copenhagen', lat: 55.618, lon: 12.656 },
  { code: 'OSL', name: 'Oslo Gardermoen', city: 'Oslo', lat: 60.1939, lon: 11.1004 },
  { code: 'HEL', name: 'Helsinki-Vantaa', city: 'Helsinki', lat: 60.3172, lon: 24.9633 },
  { code: 'ATH', name: 'Athens Intl', city: 'Athens', lat: 37.9364, lon: 23.9445 },
  { code: 'BRU', name: 'Brussels Airport', city: 'Brussels', lat: 50.9014, lon: 4.4844 },
  { code: 'GVA', name: 'Geneva Airport', city: 'Geneva', lat: 46.2381, lon: 6.109 },
  { code: 'NCE', name: 'Nice Côte d\'Azur', city: 'Nice', lat: 43.6584, lon: 7.2159 },
  { code: 'BER', name: 'Berlin Brandenburg', city: 'Berlin', lat: 52.3667, lon: 13.5033 },
  { code: 'PMI', name: 'Palma de Mallorca', city: 'Palma', lat: 39.5517, lon: 2.7388 },
  { code: 'LPA', name: 'Gran Canaria', city: 'Las Palmas', lat: 27.9319, lon: -15.3866 },
  { code: 'PDL', name: 'Ponta Delgada', city: 'Azores', lat: 37.7412, lon: -25.6979 },
  // Middle East, Asia, Oceania & Africa
  { code: 'RUH', name: 'King Khalid Intl', city: 'Riyadh', lat: 24.9576, lon: 46.6988 },
  { code: 'JED', name: 'King Abdulaziz Intl', city: 'Jeddah', lat: 21.6796, lon: 39.1565 },
  { code: 'AUH', name: 'Zayed Intl', city: 'Abu Dhabi', lat: 24.433, lon: 54.6511 },
  { code: 'TLV', name: 'Ben Gurion Intl', city: 'Tel Aviv', lat: 32.0055, lon: 34.8854 },
  { code: 'BLR', name: 'Kempegowda Intl', city: 'Bengaluru', lat: 13.1986, lon: 77.7066 },
  { code: 'MAA', name: 'Chennai Intl', city: 'Chennai', lat: 12.9941, lon: 80.1709 },
  { code: 'HYD', name: 'Rajiv Gandhi Intl', city: 'Hyderabad', lat: 17.2403, lon: 78.4294 },
  { code: 'BKK', name: 'Suvarnabhumi Intl', city: 'Bangkok', lat: 13.69, lon: 100.7501 },
  { code: 'KUL', name: 'Kuala Lumpur Intl', city: 'Kuala Lumpur', lat: 2.7456, lon: 101.7099 },
  { code: 'CGK', name: 'Soekarno-Hatta Intl', city: 'Jakarta', lat: -6.1256, lon: 106.6559 },
  { code: 'MNL', name: 'Ninoy Aquino Intl', city: 'Manila', lat: 14.5086, lon: 121.0198 },
  { code: 'TPE', name: 'Taiwan Taoyuan Intl', city: 'Taipei', lat: 25.0777, lon: 121.2328 },
  { code: 'PEK', name: 'Beijing Capital Intl', city: 'Beijing', lat: 40.0799, lon: 116.6031 },
  { code: 'PVG', name: 'Shanghai Pudong Intl', city: 'Shanghai', lat: 31.1443, lon: 121.8083 },
  { code: 'CAN', name: 'Guangzhou Baiyun Intl', city: 'Guangzhou', lat: 23.3924, lon: 113.2988 },
  { code: 'KIX', name: 'Kansai Intl', city: 'Osaka', lat: 34.4347, lon: 135.244 },
  { code: 'MEL', name: 'Melbourne Airport', city: 'Melbourne', lat: -37.6733, lon: 144.8433 },
  { code: 'BNE', name: 'Brisbane Airport', city: 'Brisbane', lat: -27.3842, lon: 153.1175 },
  { code: 'PER', name: 'Perth Airport', city: 'Perth', lat: -31.9403, lon: 115.9669 },
  { code: 'AKL', name: 'Auckland Airport', city: 'Auckland', lat: -37.0082, lon: 174.785 },
  { code: 'CPT', name: 'Cape Town Intl', city: 'Cape Town', lat: -33.9715, lon: 18.6021 },
  { code: 'NBO', name: 'Jomo Kenyatta Intl', city: 'Nairobi', lat: -1.3192, lon: 36.9278 },
  { code: 'ADD', name: 'Bole Intl', city: 'Addis Ababa', lat: 8.9779, lon: 38.7993 },
  { code: 'LOS', name: 'Murtala Muhammed Intl', city: 'Lagos', lat: 6.5774, lon: 3.3212 },
  { code: 'CMN', name: 'Mohammed V Intl', city: 'Casablanca', lat: 33.3675, lon: -7.5899 },
];

const AIRSPACE_HUBS: AirspaceHub[] = (() => {
  const seen = new Set<string>();
  const list: AirspaceHub[] = [];

  for (const ap of MAJOR_AIRPORTS) {
    const code = (ap.iata || ap.icao).trim().toUpperCase();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    list.push({
      code,
      name: ap.name,
      city: ap.city,
      lat: ap.lat,
      lon: ap.lon,
      priority: TIER1_CODES.has(code) ? 3 : 2,
    });
  }

  for (const hub of SECONDARY_HUBS) {
    const code = hub.code.trim().toUpperCase();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    list.push({
      code,
      name: hub.name,
      city: hub.city,
      lat: hub.lat,
      lon: hub.lon,
      priority: 1,
    });
  }

  return list;
})();

const OCEANIC_AIRSPACES: Array<{
  shortLabel: string;
  displayName: string;
  subtitle: string;
  match: (lat: number, lon: number) => boolean;
}> = [
  { shortLabel: 'Polar Track', displayName: 'Polar Track', subtitle: 'Arctic Airspace', match: (lat) => lat >= 64 },
  { shortLabel: 'Southern Oceanic', displayName: 'Southern Oceanic', subtitle: 'Antarctic Airspace', match: (lat) => lat <= -55 },
  { shortLabel: 'NAT Track', displayName: 'NAT Track', subtitle: 'North Atlantic', match: (lat, lon) => lat >= 34 && lat < 64 && lon >= -58 && lon <= -10 },
  { shortLabel: 'WATRS', displayName: 'WATRS', subtitle: 'West Atlantic', match: (lat, lon) => lat >= 18 && lat < 38 && lon >= -77 && lon <= -55 },
  { shortLabel: 'CAR Airspace', displayName: 'CAR Airspace', subtitle: 'Caribbean', match: (lat, lon) => lat >= 10 && lat < 24 && lon >= -86 && lon <= -58 },
  { shortLabel: 'Gulf Airspace', displayName: 'Gulf Airspace', subtitle: 'Gulf of Mexico', match: (lat, lon) => lat >= 18 && lat < 30 && lon >= -98 && lon <= -81 },
  { shortLabel: 'NOPAC Track', displayName: 'NOPAC Track', subtitle: 'North Pacific', match: (lat, lon) => lat >= 32 && lat < 62 && (lon >= 142 || lon <= -124) },
  { shortLabel: 'CEPAC Track', displayName: 'CEPAC Track', subtitle: 'Central Pacific', match: (lat, lon) => lat >= 8 && lat < 32 && (lon >= 136 || lon <= -114) },
  { shortLabel: 'SOPAC Oceanic', displayName: 'SOPAC Oceanic', subtitle: 'South Pacific', match: (lat, lon) => lat > -55 && lat < 8 && (lon >= 150 || lon <= -75) },
  { shortLabel: 'SAT Oceanic', displayName: 'SAT Oceanic', subtitle: 'South Atlantic', match: (lat, lon) => lat > -55 && lat < 10 && lon >= -55 && lon <= 18 },
  { shortLabel: 'IND Oceanic', displayName: 'IND Oceanic', subtitle: 'Indian Ocean', match: (lat, lon) => lat > -55 && lat < 22 && lon >= 38 && lon <= 120 },
];

const COMPASS_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function compassDir8(fromLat: number, fromLon: number, toLat: number, toLon: number): string {
  const lat1 = (fromLat * Math.PI) / 180;
  const lat2 = (toLat * Math.PI) / 180;
  const dLon = ((toLon - fromLon) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const brng = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return COMPASS_8[Math.round(brng / 45) % 8];
}

function getContinentalFallback(lat: number, lon: number): AirspaceName {
  if (lon < -30) {
    if (lat >= 12) return { shortLabel: 'N. America', displayName: 'North America Sector', subtitle: 'North America' };
    return { shortLabel: 'S. America', displayName: 'South America Sector', subtitle: 'South America' };
  }
  if (lon >= -30 && lon < 60) {
    if (lat >= 36) return { shortLabel: 'Europe', displayName: 'Europe Sector', subtitle: 'Europe' };
    if (lat >= 12 && lon >= 32) return { shortLabel: 'Middle East', displayName: 'Middle East Sector', subtitle: 'Middle East' };
    return { shortLabel: 'Africa', displayName: 'Africa Sector', subtitle: 'Africa' };
  }
  if (lat < -10) return { shortLabel: 'Oceania', displayName: 'Oceania Sector', subtitle: 'Oceania' };
  return { shortLabel: 'Asia', displayName: 'Asia Sector', subtitle: 'Asia' };
}

const nameCache = new Map<string, AirspaceName>();

function computeAirspaceName(tile: TileCoord): AirspaceName {
  const bounds = tileToBounds(tile);
  const center = tileToCenter(tile);
  const spanKm = tileSpanKm(tile);

  // 1. Hubs physically inside this tile
  const insideHubs = AIRSPACE_HUBS.filter(
    (h) =>
      h.lon >= bounds.west &&
      h.lon <= bounds.east &&
      h.lat >= bounds.south &&
      h.lat <= bounds.north,
  );

  if (insideHubs.length > 0) {
    insideHubs.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return (
        haversineKm(center.lat, center.lon, a.lat, a.lon) -
        haversineKm(center.lat, center.lon, b.lat, b.lon)
      );
    });

    const h1 = insideHubs[0];
    if (tile.z <= 4) {
      const h2 = insideHubs.find(
        (h) => h.code !== h1.code && h.city !== h1.city && h.priority >= 2,
      );
      if (h2) {
        return {
          shortLabel: `${h1.code}/${h2.code}`,
          displayName: `${h1.code} / ${h2.code} Airspace`,
          subtitle: `${h1.city} · ${h2.city}`,
        };
      }
    }

    return {
      shortLabel: h1.code,
      displayName: `${h1.code} Airspace`,
      subtitle: h1.name,
    };
  }

  // 2. Nearest hub within approach/center range
  const maxHubKm = Math.max(220, Math.min(850, spanKm.widthKm * 0.95));
  let nearestHub: AirspaceHub | null = null;
  let nearestHubDist = Infinity;

  for (const hub of AIRSPACE_HUBS) {
    const dist = haversineKm(center.lat, center.lon, hub.lat, hub.lon);
    if (dist < nearestHubDist) {
      nearestHubDist = dist;
      nearestHub = hub;
    }
  }

  if (nearestHub && nearestHubDist <= maxHubKm) {
    if (nearestHubDist < Math.max(85, spanKm.widthKm * 0.35)) {
      return {
        shortLabel: nearestHub.code,
        displayName: `${nearestHub.code} Airspace`,
        subtitle: nearestHub.name,
      };
    }
    const dir = compassDir8(nearestHub.lat, nearestHub.lon, center.lat, center.lon);
    return {
      shortLabel: `${nearestHub.code}-${dir}`,
      displayName: `${nearestHub.code} ${dir} Sector`,
      subtitle: `Near ${nearestHub.city}`,
    };
  }

  // 3. Nearest world city within range
  const maxCityKm = Math.max(280, Math.min(1000, spanKm.widthKm * 1.1));
  let nearestCity: (typeof WORLD_PLACES)[number] | null = null;
  let nearestCityDist = Infinity;

  for (const place of WORLD_PLACES) {
    const dist = haversineKm(center.lat, center.lon, place.lat, place.lon);
    if (dist < nearestCityDist) {
      nearestCityDist = dist;
      nearestCity = place;
    }
  }

  if (nearestCity && nearestCityDist <= maxCityKm) {
    return {
      shortLabel: nearestCity.name,
      displayName: `${nearestCity.name} Sector`,
      subtitle: nearestCity.country,
    };
  }

  // 4. Oceanic / Polar / Continental corridor fallback
  for (const zone of OCEANIC_AIRSPACES) {
    if (zone.match(center.lat, center.lon)) {
      return {
        shortLabel: zone.shortLabel,
        displayName: zone.displayName,
        subtitle: zone.subtitle,
      };
    }
  }

  return getContinentalFallback(center.lat, center.lon);
}

/**
 * Returns a human-friendly Option B (Aviation Hub / Airspace) name for a tile
 * without exposing raw Z/X/Y coordinates to end users.
 */
export function getAirspaceName(tile: TileCoord): AirspaceName {
  const key = `${tile.z}/${tile.x}/${tile.y}`;
  const cached = nameCache.get(key);
  if (cached) return cached;

  if (nameCache.size > 4000) {
    nameCache.clear();
  }

  const result = computeAirspaceName(tile);
  nameCache.set(key, result);
  return result;
}
