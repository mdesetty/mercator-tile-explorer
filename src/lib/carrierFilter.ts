export const DEFAULT_CARRIERS = ['UAL', 'DAL', 'AAL'] as const;

export interface CarrierFilterState {
  includeAll: boolean;
  carriers: string[];
}

export function normalizeCarrierCode(code: string): string {
  return code.trim().toUpperCase();
}

export function normalizeCarrierList(carriers?: readonly string[]): string[] {
  if (!carriers || carriers.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of carriers) {
    const code = normalizeCarrierCode(raw);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    result.push(code);
  }
  return result;
}

export function selectAllCarriersFilter(): CarrierFilterState {
  return { includeAll: true, carriers: [] };
}

export function selectOnlyCarrierFilter(icao: string): CarrierFilterState {
  const code = normalizeCarrierCode(icao);
  if (!code || code === 'ALL') {
    return selectAllCarriersFilter();
  }
  return { includeAll: false, carriers: [code] };
}

export function initCarrierFilter(prefs?: {
  carriers?: string[];
  includeAll?: boolean;
}): CarrierFilterState {
  if (prefs?.includeAll === true) {
    return selectAllCarriersFilter();
  }
  if (prefs?.carriers !== undefined) {
    const normalized = normalizeCarrierList(prefs.carriers);
    if (normalized.length === 0) {
      return selectAllCarriersFilter();
    }
    return { includeAll: false, carriers: normalized };
  }
  return { includeAll: false, carriers: [...DEFAULT_CARRIERS] };
}

export function toggleCarrierFilter(prev: CarrierFilterState, icao: string): CarrierFilterState {
  const code = normalizeCarrierCode(icao);
  if (!code) return prev;

  if (prev.includeAll) {
    return { includeAll: false, carriers: [code] };
  }

  const current = normalizeCarrierList(prev.carriers);
  if (current.includes(code)) {
    const next = current.filter((c) => c !== code);
    return next.length === 0 ? selectAllCarriersFilter() : { includeAll: false, carriers: next };
  }

  return { includeAll: false, carriers: [...current, code] };
}
