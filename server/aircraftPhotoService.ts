import { getAircraftTypeInfo } from '../shared/aircraftTypes.js';
import type { AircraftMediaResponse } from '../shared/types.js';

const USER_AGENT = 'AeroDispatch/1.0 (+https://aerodispatch-tracker.cloud.run)';
const MEDIA_HIT_TTL_MS = 6 * 60 * 60 * 1000;
const MEDIA_MISS_TTL_MS = 30 * 60 * 1000;
const WIKI_HIT_TTL_MS = 24 * 60 * 60 * 1000;

interface CacheEntry<T> {
  value: T;
  fetchedAtMs: number;
  ttlMs: number;
}

const aircraftMediaCache = new Map<string, CacheEntry<AircraftMediaResponse>>();
const wikiThumbCache = new Map<string, CacheEntry<string | null>>();

async function fetchJson<T>(url: string, timeoutMs = 4200): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface PlanespottersResponse {
  photos?: Array<{
    thumbnail_large?: { src?: string };
    thumbnail?: { src?: string };
    link?: string;
    photographer?: string;
  }>;
}

interface AdsbdbAircraftResponse {
  response?:
    | string
    | {
        aircraft?: {
          type?: string;
          icao_type?: string;
          manufacturer?: string;
          registration?: string;
          registered_owner?: string;
        };
      };
}

interface WikiPageImagesResponse {
  query?: {
    pages?: Record<
      string,
      {
        thumbnail?: { source?: string };
      }
    >;
  };
}

async function fetchPlanespottersPhoto(
  kind: 'hex' | 'reg',
  value: string,
): Promise<{ src: string; link: string | null; photographer: string | null } | null> {
  try {
    const data = await fetchJson<PlanespottersResponse>(
      `https://api.planespotters.net/pub/photos/${kind}/${encodeURIComponent(value)}`,
      3800,
    );
    const photo = data.photos?.[0];
    const src = photo?.thumbnail_large?.src || photo?.thumbnail?.src;
    if (!src) return null;
    return {
      src,
      link: photo?.link ?? null,
      photographer: photo?.photographer ?? null,
    };
  } catch {
    return null;
  }
}

async function fetchAdsbdbAircraft(hex: string): Promise<{
  icaoType: string | null;
  modelName: string | null;
  operatorName: string | null;
  registration: string | null;
} | null> {
  try {
    const data = await fetchJson<AdsbdbAircraftResponse>(
      `https://api.adsbdb.com/v0/aircraft/${encodeURIComponent(hex)}`,
      3800,
    );
    if (!data?.response || typeof data.response !== 'object' || !data.response.aircraft) {
      return null;
    }
    const ac = data.response.aircraft;
    const rawMfg = ac.manufacturer?.trim() || '';
    const rawType = ac.type?.trim() || '';
    const modelName =
      rawMfg && rawType
        ? rawType.toLowerCase().startsWith(rawMfg.toLowerCase())
          ? rawType
          : `${rawMfg} ${rawType}`
        : rawType || null;
    return {
      icaoType: ac.icao_type?.trim().toUpperCase() || null,
      modelName,
      operatorName: ac.registered_owner?.trim() || null,
      registration: ac.registration?.trim().toUpperCase() || null,
    };
  } catch {
    return null;
  }
}

async function fetchWikiTypeThumb(wikiTitle: string): Promise<string | null> {
  const now = Date.now();
  const cached = wikiThumbCache.get(wikiTitle);
  if (cached && now - cached.fetchedAtMs < cached.ttlMs) {
    return cached.value;
  }

  try {
    const data = await fetchJson<WikiPageImagesResponse>(
      `https://en.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages&piprop=thumbnail&pithumbsize=640&titles=${encodeURIComponent(wikiTitle)}`,
      4000,
    );
    const pages = data.query?.pages ? Object.values(data.query.pages) : [];
    const src = pages.find((p) => p.thumbnail?.source)?.thumbnail?.source ?? null;
    wikiThumbCache.set(wikiTitle, {
      value: src,
      fetchedAtMs: now,
      ttlMs: src ? WIKI_HIT_TTL_MS : MEDIA_MISS_TTL_MS,
    });
    return src;
  } catch {
    wikiThumbCache.set(wikiTitle, {
      value: null,
      fetchedAtMs: now,
      ttlMs: MEDIA_MISS_TTL_MS,
    });
    return null;
  }
}

export async function lookupAircraftMedia(options: {
  hex: string;
  reg?: string;
  type?: string;
}): Promise<AircraftMediaResponse> {
  const cleanHex = options.hex.trim().toLowerCase();
  const cleanReg = options.reg?.trim().toUpperCase();
  const cleanType = options.type?.trim().toUpperCase();
  const cacheKey = `${cleanHex}|${cleanReg ?? ''}|${cleanType ?? ''}`;
  const now = Date.now();

  const cached = aircraftMediaCache.get(cacheKey);
  if (cached && now - cached.fetchedAtMs < cached.ttlMs) {
    return cached.value;
  }

  const isModeSHex = /^[0-9a-f]{6}$/.test(cleanHex);
  let icaoType: string | null = cleanType || null;
  let modelName: string | null = null;
  let operatorName: string | null = null;
  let registration: string | null = cleanReg || null;
  let photoUrl: string | null = null;
  let photoPageUrl: string | null = null;
  let photographer: string | null = null;
  let matchKind: AircraftMediaResponse['matchKind'] = 'none';

  if (isModeSHex) {
    const [psPhoto, adsbInfo] = await Promise.all([
      fetchPlanespottersPhoto('hex', cleanHex),
      fetchAdsbdbAircraft(cleanHex),
    ]);

    if (adsbInfo) {
      icaoType = adsbInfo.icaoType || icaoType;
      modelName = adsbInfo.modelName;
      operatorName = adsbInfo.operatorName;
      registration = adsbInfo.registration || registration;
    }

    if (psPhoto) {
      photoUrl = psPhoto.src;
      photoPageUrl = psPhoto.link;
      photographer = psPhoto.photographer;
      matchKind = 'exact-livery';
    }
  }

  if (!photoUrl && registration && /^[A-Z0-9-]{3,10}$/.test(registration)) {
    const regPhoto = await fetchPlanespottersPhoto('reg', registration);
    if (regPhoto) {
      photoUrl = regPhoto.src;
      photoPageUrl = regPhoto.link;
      photographer = regPhoto.photographer;
      matchKind = 'exact-livery';
    }
  }

  const typeInfo = getAircraftTypeInfo(icaoType || undefined);
  if (!modelName && typeInfo) {
    modelName = typeInfo.name;
  }

  if (!photoUrl && typeInfo) {
    const wikiUrl = await fetchWikiTypeThumb(typeInfo.wikiTitle);
    if (wikiUrl) {
      photoUrl = wikiUrl;
      photoPageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(typeInfo.wikiTitle)}`;
      photographer = 'Wikimedia Commons';
      matchKind = 'aircraft-type';
    }
  }

  const result: AircraftMediaResponse = {
    hex: cleanHex,
    icaoType,
    modelName,
    operatorName,
    registration,
    photoUrl,
    photoPageUrl,
    photographer,
    matchKind,
  };

  aircraftMediaCache.set(cacheKey, {
    value: result,
    fetchedAtMs: now,
    ttlMs: photoUrl ? MEDIA_HIT_TTL_MS : MEDIA_MISS_TTL_MS,
  });

  return result;
}
