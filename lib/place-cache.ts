import {
  catalogArchivedPlaces,
  entryFromArchivedPlace,
  entryFromStarterPlace,
  loadArchiveIndex,
  searchArchivedPlaces,
} from "@/lib/archive-index";
import { sql } from "@/lib/db";
import { catalogPlaces } from "@/lib/roblox";
import { loadStarterPlaces } from "@/lib/starters";
import type { CatalogEntry, CatalogStatus } from "@/lib/types";

export type BrowseSort = "id" | "visits";

export type BrowseFilters = {
  query: string;
  creator: string;
  status: "" | CatalogStatus;
  year: string;
  era: "" | "original";
  starters: boolean;
  sort: BrowseSort;
  cursor: number;
  limit: number;
};

type CacheSummary = {
  place_id: string;
  name: string | null;
  archived_name: string | null;
  current_name: string | null;
  creator_name: string | null;
  status: string | null;
  visits: number | null;
  created_year: number | null;
  checked_at: string | Date;
  payload: CatalogEntry;
};

type BrowseSource = {
  placeId: string;
  name: string;
  creatorName: string | null;
  starter: boolean;
};

const PAGE_LIMIT = 24;
const STALE_MS = 7 * 24 * 60 * 60 * 1000;

const warmer = globalThis as unknown as {
  catalogWarmRunning?: boolean;
};

function includesText(value: string | null | undefined, query: string): boolean {
  return (value ?? "").toLowerCase().includes(query);
}

export async function readCachedEntries(
  placeIds: string[],
): Promise<Map<string, CatalogEntry>> {
  const found = new Map<string, CatalogEntry>();
  if (placeIds.length === 0) return found;
  const rows = await sql<CacheSummary>(
    `select place_id, payload from place_cache where place_id = any($1::text[])`,
    [placeIds],
  );
  for (const row of rows) {
    if (row.payload?.placeId) found.set(row.place_id, row.payload);
  }
  return found;
}

export async function saveCachedEntries(entries: CatalogEntry[]): Promise<void> {
  for (const entry of entries) {
    await sql(
      `insert into place_cache (
         place_id, name, archived_name, current_name, creator_name, status, visits, created_year, checked_at, payload
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,now(),$9::jsonb)
       on conflict (place_id) do update set
         name = excluded.name,
         archived_name = excluded.archived_name,
         current_name = excluded.current_name,
         creator_name = excluded.creator_name,
         status = excluded.status,
         visits = excluded.visits,
         created_year = excluded.created_year,
         checked_at = now(),
         payload = excluded.payload
       where not (excluded.status = 'missing' and place_cache.status <> 'missing')`,
      [
        entry.placeId,
        entry.name,
        entry.archivedName,
        entry.currentName,
        entry.creatorName,
        entry.status,
        entry.visits,
        entry.createdYear,
        JSON.stringify(entry),
      ],
    );
  }
}

function likeNeedle(query: string): string {
  return `%${query.replace(/[\\%_]/g, "\\$&")}%`;
}

async function loadCacheSummaries(): Promise<Map<string, CacheSummary>> {
  const rows = await sql<CacheSummary>(
    `select place_id, name, archived_name, current_name, creator_name, status, visits, created_year, checked_at
     from place_cache`,
  );
  return new Map(rows.map((row) => [row.place_id, row]));
}

async function browseSources(): Promise<BrowseSource[]> {
  const [index, starters] = await Promise.all([loadArchiveIndex(), loadStarterPlaces()]);
  const starterIds = new Set(starters.map((place) => place.placeId));
  const sources = new Map<string, BrowseSource>();
  for (const place of index.places.values()) {
    sources.set(place.placeId, {
      placeId: place.placeId,
      name: place.name,
      creatorName: place.creatorName || null,
      starter: starterIds.has(place.placeId),
    });
  }
  for (const place of starters) {
    if (sources.has(place.placeId)) continue;
    sources.set(place.placeId, {
      placeId: place.placeId,
      name: place.name,
      creatorName: place.creatorName,
      starter: true,
    });
  }
  return [...sources.values()];
}

function overlayStarterName(
  entry: CatalogEntry,
  starter: { name: string; creatorName: string | null; source: "live" | "archive" } | undefined,
): CatalogEntry {
  if (!starter) return entry;
  const liveName = entry.currentName ?? entry.name;
  const renamed =
    Boolean(liveName) && liveName?.trim().toLowerCase() !== starter.name.trim().toLowerCase();
  return {
    ...entry,
    name: starter.name,
    currentName: entry.currentName ?? liveName,
    archivedName:
      renamed || starter.source === "archive" ? starter.name : entry.archivedName,
    creatorName: entry.creatorName ?? starter.creatorName,
  };
}

function matchesFilters(
  source: BrowseSource,
  cached: CacheSummary | undefined,
  filters: BrowseFilters,
): boolean {
  if (filters.creator) {
    const creator = cached?.creator_name ?? source.creatorName;
    if (!includesText(creator, filters.creator)) return false;
  }
  if (filters.query) {
    const haystack = [
      source.placeId,
      source.name,
      source.creatorName,
      cached?.name,
      cached?.archived_name,
      cached?.current_name,
      cached?.creator_name,
    ];
    if (!haystack.some((value) => includesText(value, filters.query))) return false;
  }
  if (filters.status) {
    if (!cached || cached.status !== filters.status) return false;
  }
  if (filters.year) {
    if (!cached || String(cached.created_year ?? "") !== filters.year) return false;
  }
  if (filters.era === "original") {
    const year = cached?.created_year;
    if (year == null || year < 2006 || year > 2009) return false;
  }
  if (filters.starters && !source.starter) return false;
  return true;
}

function isStale(entry: CatalogEntry): boolean {
  const checked = Date.parse(entry.checkedAt);
  return Number.isNaN(checked) || Date.now() - checked > STALE_MS;
}

export async function hydratePlaces(
  placeIds: string[],
  refreshStale = false,
): Promise<CatalogEntry[]> {
  if (placeIds.length === 0) return [];
  const cached = await readCachedEntries(placeIds).catch(() => new Map<string, CatalogEntry>());
  const missing = placeIds.filter((placeId) => {
    const entry = cached.get(placeId);
    return !entry || entry.status === "missing" || (refreshStale && isStale(entry));
  });
  if (missing.length > 0) {
    const [index, startersList] = await Promise.all([
      loadArchiveIndex(),
      loadStarterPlaces(),
    ]);
    const starterById = new Map(startersList.map((place) => [place.placeId, place]));
    const archived = missing
      .map((placeId) => index.places.get(placeId))
      .filter((place): place is NonNullable<typeof place> => Boolean(place));
    const archivedIds = new Set(archived.map((place) => place.placeId));
    const liveIds = missing.filter((placeId) => !archivedIds.has(placeId));
    const archivedEntries = archived.length
      ? await catalogArchivedPlaces(archived)
      : [];
    let liveEntries: CatalogEntry[] = [];
    if (liveIds.length > 0) {
      try {
        liveEntries = await catalogPlaces(liveIds);
      } catch {
        const checkedAt = new Date().toISOString();
        liveEntries = liveIds
          .map((placeId) => {
            const starter = starterById.get(placeId);
            return starter ? entryFromStarterPlace(starter, checkedAt) : null;
          })
          .filter((entry): entry is CatalogEntry => Boolean(entry));
      }
    }
    const fresh = [...archivedEntries, ...liveEntries];
    await saveCachedEntries(fresh).catch(() => undefined);
    for (const entry of fresh) cached.set(entry.placeId, entry);
    const checkedAt = new Date().toISOString();
    for (const placeId of missing) {
      if (cached.has(placeId)) continue;
      const archivedPlace = index.places.get(placeId);
      if (archivedPlace) {
        cached.set(placeId, entryFromArchivedPlace(archivedPlace, checkedAt));
        continue;
      }
      const starter = starterById.get(placeId);
      if (starter) cached.set(placeId, entryFromStarterPlace(starter, checkedAt));
    }
  }
  const starters = new Map(
    (await loadStarterPlaces()).map((place) => [place.placeId, place]),
  );
  return placeIds
    .map((placeId) => {
      const entry = cached.get(placeId);
      return entry ? overlayStarterName(entry, starters.get(placeId)) : null;
    })
    .filter((entry): entry is CatalogEntry => Boolean(entry));
}

export async function browsePlaces(filters: BrowseFilters): Promise<{
  entries: CatalogEntry[];
  total: number;
  nextCursor: number | null;
  cached: number;
  catalogSize: number;
}> {
  startCacheWarmer();
  const [sources, summaries] = await Promise.all([
    browseSources(),
    loadCacheSummaries().catch(() => new Map<string, CacheSummary>()),
  ]);
  const matched = sources.filter((source) =>
    matchesFilters(source, summaries.get(source.placeId), filters),
  );
  matched.sort((left, right) => {
    if (filters.sort === "visits") {
      const leftVisits = summaries.get(left.placeId)?.visits ?? -1;
      const rightVisits = summaries.get(right.placeId)?.visits ?? -1;
      if (leftVisits !== rightVisits) return rightVisits - leftVisits;
    }
    return Number(left.placeId) - Number(right.placeId);
  });
  const page = matched.slice(filters.cursor, filters.cursor + filters.limit);
  const entries = await hydratePlaces(page.map((place) => place.placeId));
  const nextCursor =
    filters.cursor + page.length < matched.length ? filters.cursor + page.length : null;
  return {
    entries,
    total: matched.length,
    nextCursor,
    cached: summaries.size,
    catalogSize: sources.length,
  };
}

export async function searchCatalogNames(query: string): Promise<{
  entries: CatalogEntry[];
  archiveMatches: number;
}> {
  const needle = query.trim();
  const index = await loadArchiveIndex();
  const matches = searchArchivedPlaces(index.places.values(), needle);
  const starters = (await loadStarterPlaces()).filter((place) => {
    const haystack = `${place.name} ${place.creatorName ?? ""} ${place.placeId}`.toLowerCase();
    return needle
      .toLowerCase()
      .split(/[^a-z0-9]+/i)
      .filter((token) => token.length > 0)
      .every((token) => haystack.includes(token));
  });
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const place of [...matches, ...starters]) {
    if (seen.has(place.placeId)) continue;
    seen.add(place.placeId);
    ids.push(place.placeId);
    if (ids.length >= 24) break;
  }
  const cached = await cachedNameMatches(needle).catch(() => []);
  for (const entry of cached) {
    if (seen.has(entry.placeId)) continue;
    seen.add(entry.placeId);
    ids.push(entry.placeId);
    if (ids.length >= 36) break;
  }
  const entries = await hydratePlaces(ids);
  if (entries.length > 0 || ids.length === 0) {
    return { entries, archiveMatches: matches.length };
  }
  const checkedAt = new Date().toISOString();
  const fallback: CatalogEntry[] = [];
  for (const placeId of ids) {
    const archived = index.places.get(placeId);
    if (archived) {
      fallback.push(entryFromArchivedPlace(archived, checkedAt));
      continue;
    }
    const starter = starters.find((place) => place.placeId === placeId);
    if (starter) fallback.push(entryFromStarterPlace(starter, checkedAt));
  }
  return { entries: fallback, archiveMatches: matches.length };
}

export async function cachedNameMatches(query: string): Promise<CatalogEntry[]> {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const rows = await sql<CacheSummary>(
    `select payload from place_cache
     where lower(coalesce(name, '')) like $1 escape '\\'
        or lower(coalesce(archived_name, '')) like $1 escape '\\'
        or lower(coalesce(current_name, '')) like $1 escape '\\'
        or lower(coalesce(creator_name, '')) like $1 escape '\\'
     order by length(place_id), place_id
     limit 48`,
    [likeNeedle(needle)],
  );
  return rows.map((row) => row.payload).filter((entry) => entry?.placeId);
}

async function nextWarmBatch(limit: number): Promise<string[]> {
  const sources = await browseSources();
  const cached = await sql<{ place_id: string; checked_at: string | Date }>(
    `select place_id, checked_at from place_cache`,
  );
  const checked = new Map(
    cached.map((row) => [row.place_id, new Date(row.checked_at).getTime()]),
  );
  const missing = sources
    .filter((source) => !checked.has(source.placeId))
    .slice(0, limit)
    .map((source) => source.placeId);
  if (missing.length > 0) return missing;
  const staleBefore = Date.now() - STALE_MS;
  return sources
    .filter((source) => (checked.get(source.placeId) ?? 0) < staleBefore)
    .slice(0, limit)
    .map((source) => source.placeId);
}

export function startCacheWarmer(): void {
  // On Vercel without a shared database, background warming only fights Roblox
  // rate limits and burns the same cold isolate the user request needs.
  if (process.env.VERCEL && !(process.env.DATABASE_URL?.trim())) return;
  if (warmer.catalogWarmRunning) return;
  warmer.catalogWarmRunning = true;
  void (async () => {
    let failures = 0;
    try {
      while (failures < 8) {
        const batch = await nextWarmBatch(8);
        if (batch.length === 0) break;
        try {
          const entries = await hydratePlaces(batch, true);
          if (entries.length === 0) failures += 1;
          else failures = 0;
        } catch {
          failures += 1;
          await new Promise((resolve) => setTimeout(resolve, 4000));
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    } finally {
      warmer.catalogWarmRunning = false;
    }
  })();
}

export function parseBrowseFilters(params: URLSearchParams): BrowseFilters | { error: string } {
  const query = params.get("q")?.trim().toLowerCase() ?? "";
  const creator = params.get("creator")?.trim().toLowerCase() ?? "";
  const status = params.get("status")?.trim() ?? "";
  const year = params.get("year")?.trim() ?? "";
  const era = params.get("era") === "original" ? "original" : "";
  const starters = params.get("starters") === "1";
  const sort = params.get("sort") === "visits" ? "visits" : "id";
  const cursorRaw = params.get("cursor");
  const cursor = cursorRaw == null || cursorRaw === "" ? 0 : Number(cursorRaw);
  if (query.length > 80 || creator.length > 80) {
    return { error: "Search text is too long." };
  }
  if (
    status &&
    !["playing", "listed", "unrated", "restricted", "gone", "missing"].includes(status)
  ) {
    return { error: "Status filter is invalid." };
  }
  if (year && !/^\d{4}$/.test(year)) return { error: "Year must be four digits." };
  if (!Number.isInteger(cursor) || cursor < 0) return { error: "Browse cursor is invalid." };
  return {
    query,
    creator,
    status: status as BrowseFilters["status"],
    year,
    era,
    starters,
    sort,
    cursor,
    limit: PAGE_LIMIT,
  };
}
