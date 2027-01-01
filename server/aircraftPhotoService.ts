import { getAircraftTypeInfo } from '../shared/aircraftTypes.js';
import type { AircraftMediaResponse } from '../shared/types.js';

const USER_AGENT = 'AeroDispatch/1.0 (+https://aerodispatch-tracker.cloud.run)';
const MEDIA_HIT_TTL_MS = 6 * 60 * 60 * 1000;
const MEDIA_MISS_TTL_MS = 30 * 60 * 1000;
const WIKI_HIT_TTL_MS = 24 * 60 * 60 * 1000;
const EVERYLIVERY_ORIGIN = 'https://everylivery.com';
const EVERYLIVERY_HIT_TTL_MS = 24 * 60 * 60 * 1000;
const EVERYLIVERY_MISS_TTL_MS = 6 * 60 * 60 * 1000;
const EVERYLIVERY_TIMEOUT_MS = 2500;
const EVERYLIVERY_CACHE_MAX = 4000;

interface CacheEntry<T> {
  value: T;
  fetchedAtMs: number;
  ttlMs: number;
}

export interface EveryLiveryLookupResult {
  imageUrl: string;
  pageUrl: string;
  liveryName: string | null;
}

const aircraftMediaCache = new Map<string, CacheEntry<AircraftMediaResponse>>();
const wikiThumbCache = new Map<string, CacheEntry<string | null>>();
const everyLiveryCache = new Map<string, CacheEntry<EveryLiveryLookupResult | null>>();
const everyLiveryInFlight = new Map<string, Promise<EveryLiveryLookupResult | null>>();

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

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&#39;|&#x27;|&rsquo;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—');
}

function validateEveryLiveryImageUrl(candidate: string): string | null {
  try {
    const parsed = new URL(candidate, EVERYLIVERY_ORIGIN);
    if (parsed.origin !== EVERYLIVERY_ORIGIN) return null;
    if (!parsed.pathname.startsWith('/img/')) return null;
    if (parsed.pathname.startsWith('/img/outline-')) return null;
    if (!parsed.pathname.toLowerCase().endsWith('.webp')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function parseEveryLiveryHtml(
  html: string,
  pageUrl: string,
): EveryLiveryLookupResult | null {
  const articleMatch = /<article\b([^>]*)>([\s\S]*?)<\/article>/i.exec(html);
  if (!articleMatch) return null;

  const [, articleAttrs, articleBody] = articleMatch;
  const classMatch = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(articleAttrs);
  const classTokens = (classMatch?.[1] ?? classMatch?.[2] ?? classMatch?.[3] ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!classTokens.includes('fiche') || classTokens.includes('absent')) {
    return null;
  }

  const pictureMatch = /<picture\b[^>]*>([\s\S]*?)<\/picture>/i.exec(articleBody);
  if (!pictureMatch) return null;
  const pictureBody = pictureMatch[1];

  const sourceMatch = /<source\b[^>]*\bsrcset\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(pictureBody);
  const sourceCandidate = (sourceMatch?.[1] ?? sourceMatch?.[2] ?? '').trim().split(/\s+/)[0] ?? '';

  const imgMatch = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(pictureBody);
  const imgCandidate = (imgMatch?.[1] ?? imgMatch?.[2] ?? '').trim();

  const imageUrl =
    (sourceCandidate ? validateEveryLiveryImageUrl(sourceCandidate) : null) ??
    (imgCandidate ? validateEveryLiveryImageUrl(imgCandidate) : null);
  if (!imageUrl) return null;

  let liveryName: string | null = null;
  const spanMatch =
    /<div\b[^>]*\bclass\s*=\s*(?:"[^"]*\bintitule\b[^"]*"|'[^']*\bintitule\b[^']*')[^>]*>[\s\S]*?<p\b[^>]*>[\s\S]*?<span\b[^>]*>([\s\S]*?)<\/span>/i.exec(
      articleBody,
    );
  if (spanMatch) {
    const rawText = decodeHtmlEntities(spanMatch[1].replace(/<[^>]*>/g, ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (/to be confirmed|not drawn/i.test(rawText)) {
      return null;
    }
    if (rawText && !/^(current|standard)\s+livery\.?$/i.test(rawText)) {
      const cleaned = rawText
        .replace(/\.\s*$/, '')
        .replace(/\s+livery$/i, '')
        .trim()
        .slice(0, 64)
        .trim();
      liveryName = cleaned || null;
    }
  }

  const safePageUrl = pageUrl.startsWith(`${EVERYLIVERY_ORIGIN}/`) ? pageUrl : EVERYLIVERY_ORIGIN;
  return {
    imageUrl,
    pageUrl: safePageUrl,
    liveryName,
  };
}

function setEveryLiveryCache(
  key: string,
  value: EveryLiveryLookupResult | null,
  ttlMs: number,
): void {
  if (!everyLiveryCache.has(key) && everyLiveryCache.size >= EVERYLIVERY_CACHE_MAX) {
    const oldestKey = everyLiveryCache.keys().next().value;
    if (oldestKey !== undefined) {
      everyLiveryCache.delete(oldestKey);
    }
  }
  everyLiveryCache.set(key, {
    value,
    fetchedAtMs: Date.now(),
    ttlMs,
  });
}

async function fetchEveryLivery(registration: string): Promise<EveryLiveryLookupResult | null> {
  const clean = registration.trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,12}$/.test(clean)) return null;

  const now = Date.now();
  const cached = everyLiveryCache.get(clean);
  if (cached && now - cached.fetchedAtMs < cached.ttlMs) {
    return cached.value;
  }

  const existing = everyLiveryInFlight.get(clean);
  if (existing) return existing;

  const requestUrl = `${EVERYLIVERY_ORIGIN}/${encodeURIComponent(clean.toLowerCase())}`;
  const promise = (async (): Promise<EveryLiveryLookupResult | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EVERYLIVERY_TIMEOUT_MS);
    try {
      const res = await fetch(requestUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
        redirect: 'follow',
        signal: controller.signal,
      });
      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok || !contentType.toLowerCase().includes('text/html')) {
        setEveryLiveryCache(clean, null, EVERYLIVERY_MISS_TTL_MS);
        return null;
      }
      const html = await res.text();
      const parsed = parseEveryLiveryHtml(html, res.url || requestUrl);
      setEveryLiveryCache(clean, parsed, parsed ? EVERYLIVERY_HIT_TTL_MS : EVERYLIVERY_MISS_TTL_MS);
      return parsed;
    } catch {
      setEveryLiveryCache(clean, null, EVERYLIVERY_MISS_TTL_MS);
      return null;
    } finally {
      clearTimeout(timer);
      everyLiveryInFlight.delete(clean);
    }
  })();

  everyLiveryInFlight.set(clean, promise);
  return promise;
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
  const hasInitialValidReg = Boolean(cleanReg && /^[A-Z0-9-]{3,12}$/.test(cleanReg));
  const initialLiveryPromise =
    hasInitialValidReg && cleanReg ? fetchEveryLivery(cleanReg) : Promise.resolve(null);

  let icaoType: string | null = cleanType || null;
  let modelName: string | null = null;
  let operatorName: string | null = null;
  let registration: string | null = cleanReg || null;
  let photoUrl: string | null = null;
  let photoPageUrl: string | null = null;
  let photographer: string | null = null;
  let matchKind: AircraftMediaResponse['matchKind'] = 'none';
  let livery: EveryLiveryLookupResult | null = null;

  if (isModeSHex) {
    const [psPhoto, adsbInfo, initialLivery] = await Promise.all([
      fetchPlanespottersPhoto('hex', cleanHex),
      fetchAdsbdbAircraft(cleanHex),
      initialLiveryPromise,
    ]);
    livery = initialLivery;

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
  } else {
    livery = await initialLiveryPromise;
  }

  const needsRegPhoto = !photoUrl && Boolean(registration && /^[A-Z0-9-]{3,10}$/.test(registration));
  const needsRegLivery =
    !hasInitialValidReg && Boolean(registration && /^[A-Z0-9-]{3,12}$/.test(registration));

  if (needsRegPhoto || needsRegLivery) {
    const [regPhoto, regLivery] = await Promise.all([
      needsRegPhoto && registration
        ? fetchPlanespottersPhoto('reg', registration)
        : Promise.resolve(null),
      needsRegLivery && registration ? fetchEveryLivery(registration) : Promise.resolve(null),
    ]);
    if (regPhoto) {
      photoUrl = regPhoto.src;
      photoPageUrl = regPhoto.link;
      photographer = regPhoto.photographer;
      matchKind = 'exact-livery';
    }
    if (regLivery) {
      livery = regLivery;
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
    liveryImageUrl: livery?.imageUrl ?? null,
    liveryPageUrl: livery?.pageUrl ?? null,
    liveryName: livery?.liveryName ?? null,
  };

  aircraftMediaCache.set(cacheKey, {
    value: result,
    fetchedAtMs: now,
    ttlMs: photoUrl || livery ? MEDIA_HIT_TTL_MS : MEDIA_MISS_TTL_MS,
  });

  return result;
}
