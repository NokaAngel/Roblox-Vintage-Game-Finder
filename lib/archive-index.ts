import { readFile } from "node:fs/promises";
import path from "node:path";
import { legacyItemUrl } from "@/lib/place-ref";
import {
  archivedItemSnapshotUrl,
  catalogPlaces,
  readArchivedCapture,
} from "@/lib/roblox";
import type { CatalogEntry } from "@/lib/types";
import type { StarterPlace } from "@/lib/starters";

export type ArchiveCapture = {
  placeId: string;
  timestamp: string;
  original: string;
};

export type ArchivedPlace = ArchiveCapture & {
  name: string;
  creatorName: string;
};

type CapturesFile = {
  from: number;
  to: number;
  captures: ArchiveCapture[];
};

type PlacesFile = {
  from: number;
  to: number;
  complete?: boolean;
  places: ArchivedPlace[];
};

const SCAN_BATCH = 8;
const MATCH_LIMIT = 24;

const titleCache = new Map<string, ArchivedPlace | null>();
let indexCache: {
  captures: ArchiveCapture[];
  places: Map<string, ArchivedPlace>;
  complete: boolean;
} | null = null;

async function readJson<T>(fileName: string): Promise<T | null> {
  try {
    const raw = await readFile(path.join(process.cwd(), "data", fileName), "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function loadArchiveIndex(): Promise<{
  captures: ArchiveCapture[];
  places: Map<string, ArchivedPlace>;
  complete: boolean;
}> {
  if (!indexCache) {
    const [capturesFile, placesFile] = await Promise.all([
      readJson<CapturesFile>("archive-captures.json"),
      readJson<PlacesFile>("archive-places.json"),
    ]);
    const captures = Array.isArray(capturesFile?.captures)
      ? capturesFile.captures.filter(
          (row) =>
            /^\d{1,20}$/.test(row.placeId) &&
            archivedItemSnapshotUrl(row.timestamp, row.original),
        )
      : [];
    const places = new Map<string, ArchivedPlace>();
    for (const row of placesFile?.places ?? []) {
      if (!row?.placeId || !row.name) continue;
      if (!archivedItemSnapshotUrl(row.timestamp, row.original)) continue;
      places.set(row.placeId, row);
    }
    const complete = placesFile?.complete === true && captures.length > 0;
    indexCache = { captures, places, complete };
  }
  if (titleCache.size === 0) return indexCache;
  const places = new Map(indexCache.places);
  for (const [placeId, row] of titleCache) {
    if (row) places.set(placeId, row);
  }
  return { captures: indexCache.captures, places, complete: indexCache.complete };
}

function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .filter((token) => token.length > 0);
}

export function archiveNameMatches(place: ArchivedPlace, query: string): boolean {
  const haystack = `${place.name} ${place.creatorName}`.toLowerCase();
  return tokens(query).every((token) => haystack.includes(token));
}

export function searchArchivedPlaces(
  places: Iterable<ArchivedPlace>,
  query: string,
): ArchivedPlace[] {
  const matches: ArchivedPlace[] = [];
  for (const place of places) {
    if (archiveNameMatches(place, query)) matches.push(place);
  }
  matches.sort((a, b) => Number(a.placeId) - Number(b.placeId));
  return matches;
}

export async function attachIndexedItemArchive(
  entry: CatalogEntry,
): Promise<CatalogEntry> {
  const index = await loadArchiveIndex();
  const capture = index.captures.find((row) => row.placeId === entry.placeId);

  if (entry.archive.available && entry.archive.url) {
    if (entry.archiveThumbnailUrl || !capture) return entry;
    const recovered = await readArchivedCapture(capture.timestamp, capture.original).catch(
      () => null,
    );
    return {
      ...entry,
      archiveThumbnailUrl: recovered?.thumbnailUrl ?? entry.archiveThumbnailUrl,
    };
  }

  if (!capture) return entry;
  const url = archivedItemSnapshotUrl(capture.timestamp, capture.original);
  if (!url) return entry;
  const archived = index.places.get(entry.placeId);
  const recovered = entry.archiveThumbnailUrl
    ? null
    : await readArchivedCapture(capture.timestamp, capture.original).catch(() => null);
  return {
    ...entry,
    currentName: entry.currentName ?? entry.name,
    archivedName: archived?.name ?? entry.archivedName,
    name: archived?.name ?? entry.name,
    creatorName: entry.creatorName ?? archived?.creatorName ?? null,
    nameSource: archived?.name ? "archive" : entry.nameSource,
    archiveThumbnailUrl: entry.archiveThumbnailUrl ?? recovered?.thumbnailUrl ?? null,
    archive: {
      available: true,
      url,
      timestamp: capture.timestamp,
    },
  };
}

export function entryFromArchivedPlace(
  place: ArchivedPlace,
  checkedAt = new Date().toISOString(),
): CatalogEntry {
  const url = archivedItemSnapshotUrl(place.timestamp, place.original);
  return {
    placeId: place.placeId,
    universeId: null,
    name: place.name,
    description: null,
    creatorName: place.creatorName || null,
    creatorType: null,
    created: null,
    updated: null,
    visits: null,
    playing: null,
    favorites: null,
    copyingAllowed: null,
    contentRestricted: null,
    genre: null,
    thumbnailUrl: null,
    thumbnailWideUrl: null,
    archiveThumbnailUrl: null,
    canonicalPath: null,
    playabilityStatus: null,
    status: "listed",
    statusLabel: "Archive record",
    statusDetail:
      "Name and creator come from an archived Item.aspx page. A live Roblox check was not available for this response.",
    era: "unknown",
    createdYear: null,
    robloxUrl: `https://www.roblox.com/games/${place.placeId}`,
    legacyUrl: legacyItemUrl(place.placeId),
    nameSource: "archive",
    currentName: null,
    archivedName: place.name,
    privacyType: null,
    universeActive: null,
    universeArchived: null,
    universeUpdated: null,
    assetTypeId: null,
    goneReasons: [],
    archive: {
      available: Boolean(url),
      url,
      timestamp: place.timestamp,
    },
    checkedAt,
  };
}

export function entryFromStarterPlace(
  place: StarterPlace,
  checkedAt = new Date().toISOString(),
): CatalogEntry {
  return {
    placeId: place.placeId,
    universeId: null,
    name: place.name,
    description: null,
    creatorName: place.creatorName,
    creatorType: null,
    created: null,
    updated: null,
    visits: null,
    playing: null,
    favorites: null,
    copyingAllowed: null,
    contentRestricted: null,
    genre: null,
    thumbnailUrl: null,
    thumbnailWideUrl: null,
    archiveThumbnailUrl: null,
    canonicalPath: null,
    playabilityStatus: null,
    status: "listed",
    statusLabel: "Archive record",
    statusDetail:
      "Starter place name from the local catalog. A live Roblox check was not available for this response.",
    era: "unknown",
    createdYear: null,
    robloxUrl: `https://www.roblox.com/games/${place.placeId}`,
    legacyUrl: legacyItemUrl(place.placeId),
    nameSource: place.source === "archive" ? "archive" : null,
    currentName: null,
    archivedName: place.source === "archive" ? place.name : null,
    privacyType: null,
    universeActive: null,
    universeArchived: null,
    universeUpdated: null,
    assetTypeId: null,
    goneReasons: [],
    archive: {
      available: false,
      url: null,
      timestamp: null,
    },
    checkedAt,
  };
}

function overlayArchivedPlace(entry: CatalogEntry, archived: ArchivedPlace): CatalogEntry {
  const url = archivedItemSnapshotUrl(archived.timestamp, archived.original);
  return {
    ...entry,
    currentName: entry.currentName ?? entry.name,
    archivedName: archived.name,
    name: archived.name,
    creatorName: archived.creatorName || entry.creatorName,
    nameSource: "archive",
    archive: {
      available: Boolean(url),
      url: url ?? entry.archive.url,
      timestamp: archived.timestamp,
    },
  };
}

export async function catalogArchivedPlaces(
  places: ArchivedPlace[],
): Promise<CatalogEntry[]> {
  if (places.length === 0) return [];
  const checkedAt = new Date().toISOString();
  let live: CatalogEntry[] = [];
  try {
    live = await catalogPlaces(places.map((place) => place.placeId));
  } catch {
    live = [];
  }
  const liveById = new Map(live.map((entry) => [entry.placeId, entry]));
  return places.map((place) => {
    const entry = liveById.get(place.placeId);
    // A failed universe resolve looks like "missing". Prefer the archived name
    // over claiming Roblox has no place for a known classic ID.
    if (entry && entry.status !== "missing") return overlayArchivedPlace(entry, place);
    return entryFromArchivedPlace(place, entry?.checkedAt ?? checkedAt);
  });
}

async function titleForCapture(
  capture: ArchiveCapture,
  known: Map<string, ArchivedPlace>,
): Promise<ArchivedPlace | null> {
  const indexed = known.get(capture.placeId) ?? titleCache.get(capture.placeId);
  if (indexed) return indexed;
  if (titleCache.has(capture.placeId)) return null;
  const recovered = await readArchivedCapture(capture.timestamp, capture.original);
  if (!recovered.name) {
    titleCache.set(capture.placeId, null);
    return null;
  }
  const place: ArchivedPlace = {
    ...capture,
    name: recovered.name,
    creatorName: recovered.creatorName ?? "",
  };
  titleCache.set(capture.placeId, place);
  return place;
}

export async function scanArchivedPlaces(
  query: string,
  cursor: number,
): Promise<{
  matches: ArchivedPlace[];
  nextCursor: number | null;
  scanned: number;
  total: number;
}> {
  const index = await loadArchiveIndex();
  const captures = index.captures;
  const start = Math.min(Math.max(cursor, 0), captures.length);
  const matches: ArchivedPlace[] = [];
  let networkReads = 0;
  let indexWalk = 0;
  let next = start;

  while (next < captures.length && networkReads < SCAN_BATCH && indexWalk < 2500) {
    const capture = captures[next];
    next += 1;
    indexWalk += 1;
    const known = index.places.get(capture.placeId);
    let place = known ?? null;
    if (!known) {
      if (titleCache.has(capture.placeId)) {
        place = titleCache.get(capture.placeId) ?? null;
      } else {
        networkReads += 1;
        place = await titleForCapture(capture, index.places);
      }
    }
    if (place && archiveNameMatches(place, query)) matches.push(place);
  }

  return {
    matches,
    nextCursor: next < captures.length ? next : null,
    scanned: next,
    total: captures.length,
  };
}

export { MATCH_LIMIT, SCAN_BATCH };
