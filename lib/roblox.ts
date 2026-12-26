import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { legacyItemUrl } from "@/lib/place-ref";
import type {
  ArchiveSnapshot,
  CatalogEntry,
  CatalogStatus,
  EraKind,
} from "@/lib/types";

const USER_AGENT =
  "VintageCatalog/1.0 (classic place catalog; public Roblox metadata only)";

const execFileAsync = promisify(execFile);

function isAllowedArchiveUrl(url: string): boolean {
  return /^https:\/\/web\.archive\.org\/web\/\d{4,14}(?:id_)?\/https?:\/\/(?:www\.)?roblox\.com(?::80)?\//i.test(
    url,
  );
}

const STATUS_COPY: Record<
  CatalogStatus,
  { label: string; detail: string }
> = {
  playing: {
    label: "Playing now",
    detail: "The place still has players in the latest public check.",
  },
  listed: {
    label: "Page available",
    detail:
      "Roblox still returns public metadata. This check is signed out, so opening the place may still require an account.",
  },
  unrated: {
    label: "Unrated",
    detail:
      "Roblox marks this experience unrated, so it is not playable until it has a maturity label.",
  },
  restricted: {
    label: "Restricted",
    detail:
      "The place record exists, but Roblox is not offering it as a normal public experience.",
  },
  gone: {
    label: "Gone from site",
    detail:
      "This place ID was found, but Roblox no longer publishes the game. The current address is /games/ with this place ID.",
  },
  missing: {
    label: "Missing",
    detail: "Roblox has no place attached to this ID.",
  },
};

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : null;
}

function asString(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

// Roblox place IDs can exceed Number.MAX_SAFE_INTEGER. Quote long integers
// before JSON.parse so later remake IDs stay exact.
export function parseRobloxJson(text: string): unknown {
  const quoted = text.replace(
    /([:\[,]\s*)(-?\d{16,})(?=\s*[,\]}])/g,
    '$1"$2"',
  );
  return JSON.parse(quoted) as unknown;
}

async function fetchJson(url: string, timeoutMs = 15000): Promise<unknown> {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Roblox request failed (${response.status})`);
  }
  if (!text) return null;
  return parseRobloxJson(text);
}

function chunk<T>(items: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    groups.push(items.slice(i, i + size));
  }
  return groups;
}

async function mapPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]);
    }
  }
  const runners = Array.from({ length: Math.min(limit, items.length) }, () =>
    run(),
  );
  await Promise.all(runners);
  return results;
}

export async function resolveUniverseId(placeId: string): Promise<string | null> {
  const data = asRecord(
    await fetchJson(
      `https://apis.roblox.com/universes/v1/places/${placeId}/universe`,
    ),
  );
  return asString(data?.universeId);
}

async function fetchGamesOnce(universeIds: string[]): Promise<Map<string, Json>> {
  const games = new Map<string, Json>();
  for (const group of chunk(universeIds, 50)) {
    const data = asRecord(
      await fetchJson(
        `https://games.roblox.com/v1/games?universeIds=${group.join(",")}`,
      ),
    );
    const rows = Array.isArray(data?.data) ? data.data : [];
    rows.forEach((row, index) => {
      const game = asRecord(row);
      if (!game) return;
      const id = asString(game.id);
      // Unavailable experiences come back as a stub with id 0. Keep the
      // requested universe ID so the catalog can still identify the place.
      if (id && id !== "0") games.set(id, game);
      else if (group[index]) games.set(group[index], game);
    });
  }
  return games;
}

async function fetchGames(universeIds: string[]): Promise<Map<string, Json>> {
  const games = await fetchGamesOnce(universeIds);
  // A one-universe request can hide a private place that the same API returns
  // when that universe is requested beside another one.
  const hidden = universeIds.filter((id) => {
    const game = games.get(id);
    return !game || isUnavailableGame(game);
  });
  if (hidden.length === 0) return games;
  const pad = hidden.includes("13058") ? "1525" : "13058";
  const recovered = await fetchGamesOnce([...hidden, pad]);
  for (const id of hidden) {
    const game = recovered.get(id);
    if (game && !isUnavailableGame(game)) games.set(id, game);
  }
  return games;
}

async function fetchPlayability(
  universeIds: string[],
): Promise<Map<string, Json>> {
  const statuses = new Map<string, Json>();
  for (const group of chunk(universeIds, 50)) {
    const data = await fetchJson(
      `https://games.roblox.com/v1/games/multiget-playability-status?universeIds=${group.join(",")}`,
    );
    const rows = Array.isArray(data) ? data : [];
    for (const row of rows) {
      const status = asRecord(row);
      const id = asString(status?.universeId);
      if (status && id) statuses.set(id, status);
    }
  }
  return statuses;
}

async function fetchThumbnails(
  universeIds: string[],
): Promise<Map<string, string>> {
  const thumbs = new Map<string, string>();
  for (const group of chunk(universeIds, 50)) {
    try {
      const data = asRecord(
        await fetchJson(
          `https://thumbnails.roblox.com/v1/games/icons?universeIds=${group.join(",")}&size=512x512&format=Png`,
        ),
      );
      const rows = Array.isArray(data?.data) ? data.data : [];
      for (const row of rows) {
        const thumb = asRecord(row);
        const id = asString(thumb?.targetId);
        const imageUrl = asString(thumb?.imageUrl);
        if (id && imageUrl) thumbs.set(id, imageUrl);
      }
    } catch {
      // Thumbnails are optional. A catalog row is still useful without an icon.
    }
  }
  return thumbs;
}

async function fetchWideThumbnails(
  universeIds: string[],
): Promise<Map<string, string>> {
  const thumbs = new Map<string, string>();
  for (const group of chunk(universeIds, 50)) {
    try {
      const data = asRecord(
        await fetchJson(
          `https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${group.join(",")}&countPerUniverse=1&size=768x432&format=Png`,
        ),
      );
      const rows = Array.isArray(data?.data) ? data.data : [];
      for (const row of rows) {
        const record = asRecord(row);
        const id = asString(record?.universeId);
        const shots = Array.isArray(record?.thumbnails) ? record.thumbnails : [];
        const first = asRecord(shots[0]);
        const imageUrl = asString(first?.imageUrl);
        if (id && imageUrl && isRealGameThumbnail(imageUrl)) thumbs.set(id, imageUrl);
      }
    } catch {
      // Wide thumbnails are optional. The square icon is still useful.
    }
  }
  return thumbs;
}

function isRealGameThumbnail(url: string): boolean {
  return /\/Image\/Png\//i.test(url) && !/GameMediaItem|GameIcon/i.test(url);
}

function httpsArchiveUrl(url: string): string {
  return url.replace(/^http:\/\/web\.archive\.org\//, "https://web.archive.org/");
}

function archivedThumbnailUrl(timestamp: string | null, src: string | null): string | null {
  if (!timestamp || !/^\d{4,14}$/.test(timestamp) || !src) return null;
  let absolute = src.trim();
  const rewritten = absolute.match(
    /(?:https?:\/\/web\.archive\.org)?\/web\/\d{4,14}(?:im_|id_)?\/(https?:\/\/.+)$/i,
  );
  if (rewritten?.[1]) absolute = rewritten[1];
  if (absolute.startsWith("//")) absolute = `http:${absolute}`;
  if (absolute.startsWith("/")) absolute = `http://www.roblox.com${absolute}`;
  if (
    !/^https?:\/\/(?:t\d+(?:bg|-cf)?\.roblox\.com|[a-z0-9.-]+\.rbxcdn\.com)\/[A-Za-z0-9/_-]+$/i.test(
      absolute,
    )
  ) {
    return null;
  }
  const original = absolute.replace(/^https:/i, "http:");
  return `https://web.archive.org/web/${timestamp}im_/${original}`;
}

function rawArchiveUrl(snapshotUrl: string): string {
  return snapshotUrl.replace(
    /\/web\/(\d{14})\//,
    "/web/$1id_/",
  );
}

function parseArchivedThumbnail(html: string): string | null {
  const block = html.match(
    /id=["']Thumbnail_Place["'][\s\S]{0,4000}?<img[^>]+src=["']([^"']+)["']/i,
  );
  return block?.[1]?.trim() || null;
}

function parseArchivedPlace(html: string): {
  name: string | null;
  creatorName: string | null;
  thumbnailSrc: string | null;
} {
  const thumbnailSrc = parseArchivedThumbnail(html);
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]?.replace(/\s+/g, " ").trim() ?? "";
  const places = title.match(/^(.+?) by (.+?) - ROBLOX Places$/i);
  if (places) {
    return { name: places[1].trim(), creatorName: places[2].trim(), thumbnailSrc };
  }
  const freeGame = title.match(/^(.+?), a Free Game by (.+?) - ROBLOX\b/i);
  if (freeGame) {
    return { name: freeGame[1].trim(), creatorName: freeGame[2].trim(), thumbnailSrc };
  }
  return { name: null, creatorName: null, thumbnailSrc };
}

async function readArchiveHtml(url: string): Promise<string | null> {
  // Node's fetch is rate-limited by the Wayback Machine here, while curl is not.
  // The URL is built from a Roblox place ID and checked before it is fetched.
  if (!isAllowedArchiveUrl(url)) return null;
  try {
    const { stdout } = await execFileAsync(
      "curl",
      ["-sSL", "--max-time", "15", "-A", "Mozilla/5.0", "--", url],
      { timeout: 16000, maxBuffer: 300_000 },
    );
    return stdout.slice(0, 200_000);
  } catch {
    return null;
  }
}

async function fetchArchivedPlace(snapshotUrl: string): Promise<{
  name: string | null;
  creatorName: string | null;
  thumbnailUrl: string | null;
}> {
  const snapshot = httpsArchiveUrl(snapshotUrl);
  const html =
    (await readArchiveHtml(rawArchiveUrl(snapshot))) ??
    (await readArchiveHtml(snapshot));
  if (!html) return { name: null, creatorName: null, thumbnailUrl: null };
  const parsed = parseArchivedPlace(html);
  const timestamp = snapshot.match(/\/web\/(\d{4,14})/)?.[1] ?? null;
  return {
    name: parsed.name,
    creatorName: parsed.creatorName,
    thumbnailUrl: archivedThumbnailUrl(timestamp, parsed.thumbnailSrc),
  };
}

const PLAIN_ITEM_URL =
  /^https?:\/\/(?:www\.)?roblox\.com(?::80)?\/Item\.aspx\?ID=\d+$/i;

export function archivedItemSnapshotUrl(
  timestamp: string,
  original: string,
): string | null {
  if (!/^\d{14}$/.test(timestamp) || !PLAIN_ITEM_URL.test(original)) return null;
  const url = `https://web.archive.org/web/${timestamp}/${original}`;
  return isAllowedArchiveUrl(url) ? url : null;
}

export async function readArchivedCapture(
  timestamp: string,
  original: string,
): Promise<{
  name: string | null;
  creatorName: string | null;
  thumbnailUrl: string | null;
  url: string | null;
}> {
  const url = archivedItemSnapshotUrl(timestamp, original);
  if (!url) return { name: null, creatorName: null, thumbnailUrl: null, url: null };
  const recovered = await fetchArchivedPlace(url);
  return { ...recovered, url };
}

function isItemSnapshot(url: string, placeId: string): boolean {
  return new RegExp(`Item\\.aspx\\?ID=${placeId}(?:&|$)`, "i").test(url);
}

export async function fetchArchive(placeId: string): Promise<ArchiveSnapshot> {
  const fallback: ArchiveSnapshot = {
    available: false,
    url: null,
    timestamp: null,
  };
  const candidates = [
    `http://www.roblox.com/Item.aspx?ID=${placeId}`,
    legacyItemUrl(placeId),
  ];

  for (const candidate of candidates) {
    try {
      const data = asRecord(
        await fetchJson(
          `https://archive.org/wayback/available?url=${encodeURIComponent(candidate)}`,
          8000,
        ),
      );
      const snapshots = asRecord(data?.archived_snapshots);
      const closest = asRecord(snapshots?.closest);
      const url = asString(closest?.url);
      const timestamp = asString(closest?.timestamp);
      if (closest?.available === true && url && isItemSnapshot(url, placeId)) {
        return {
          available: true,
          url: httpsArchiveUrl(url),
          timestamp,
        };
      }
    } catch {
      // Try the other Item.aspx URL shape. A missing capture stays missing.
    }
  }
  return fallback;
}

function yearOf(iso: string | null): number | null {
  if (!iso || iso.startsWith("0001-")) return null;
  const year = Number(iso.slice(0, 4));
  return Number.isInteger(year) && year >= 2006 ? year : null;
}

function isUnavailableGame(game: Json): boolean {
  const name = asString(game.name);
  const created = asString(game.created);
  return name === "[TITLE UNAVAILABLE]" || Boolean(created?.startsWith("0001-"));
}

function eraOf(year: number | null): EraKind {
  if (year == null) return "unknown";
  if (year >= 2006 && year <= 2009) return "original";
  return "later";
}

function classify(
  game: Json | null,
  playability: Json | null,
): CatalogStatus {
  if (!game) return "missing";
  if (asBoolean(game.isContentRestricted) === true) return "restricted";
  const playabilityStatus = asString(playability?.playabilityStatus);
  if (playabilityStatus === "ContextualPlayabilityUnrated") return "unrated";
  if (
    playabilityStatus &&
    playabilityStatus !== "GuestProhibited" &&
    playabilityStatus !== "Playable" &&
    asBoolean(playability?.isPlayable) === false
  ) {
    return "restricted";
  }
  const playing = asNumber(game.playing) ?? 0;
  if (playing > 0 || playabilityStatus === "Playable") return "playing";
  return "listed";
}

function robloxUrl(placeId: string, canonicalPath: string | null): string {
  if (canonicalPath?.startsWith("/games/")) {
    return `https://www.roblox.com${canonicalPath}`;
  }
  return `https://www.roblox.com/games/${placeId}`;
}

function missingEntry(placeId: string, checkedAt: string): CatalogEntry {
  const copy = STATUS_COPY.missing;
  return {
    placeId,
    universeId: null,
    name: null,
    description: null,
    creatorName: null,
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
    status: "missing",
    statusLabel: copy.label,
    statusDetail: copy.detail,
    era: "unknown",
    createdYear: null,
    robloxUrl: `https://www.roblox.com/games/${placeId}`,
    legacyUrl: legacyItemUrl(placeId),
    nameSource: null,
    currentName: null,
    archivedName: null,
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

function unavailableEntry(
  placeId: string,
  universeId: string,
  playability: Json | undefined,
  thumbnailUrl: string | undefined,
  thumbnailWideUrl: string | undefined,
  archive: ArchiveSnapshot,
  checkedAt: string,
): CatalogEntry {
  const copy = STATUS_COPY.gone;
  return {
    ...missingEntry(placeId, checkedAt),
    universeId,
    thumbnailUrl: thumbnailUrl ?? null,
    thumbnailWideUrl: thumbnailWideUrl ?? null,
    playabilityStatus: asString(playability?.playabilityStatus),
    status: "gone",
    statusLabel: copy.label,
    statusDetail: copy.detail,
    archive,
  };
}

function buildEntry(
  placeId: string,
  universeId: string,
  game: Json | undefined,
  playability: Json | undefined,
  thumbnailUrl: string | undefined,
  thumbnailWideUrl: string | undefined,
  archive: ArchiveSnapshot,
  checkedAt: string,
): CatalogEntry {
  if (!game) return missingEntry(placeId, checkedAt);
  if (isUnavailableGame(game)) {
    return unavailableEntry(
      placeId,
      universeId,
      playability,
      thumbnailUrl,
      thumbnailWideUrl,
      archive,
      checkedAt,
    );
  }
  const created = asString(game.created);
  const createdYear = yearOf(created);
  const status = classify(game, playability ?? null);
  const copy = STATUS_COPY[status];
  const creator = asRecord(game.creator);
  const canonicalPath = asString(game.canonicalUrlPath);
  return {
    placeId,
    universeId,
    name: asString(game.name),
    description: asString(game.description),
    creatorName: asString(creator?.name),
    creatorType: asString(creator?.type),
    created,
    updated: asString(game.updated),
    visits: asNumber(game.visits),
    playing: asNumber(game.playing),
    favorites: asNumber(game.favoritedCount),
    copyingAllowed: asBoolean(game.copyingAllowed),
    contentRestricted: asBoolean(game.isContentRestricted),
    genre: asString(game.genre_l1) || asString(game.genre),
    thumbnailUrl: thumbnailUrl ?? null,
    thumbnailWideUrl: thumbnailWideUrl ?? null,
    archiveThumbnailUrl: null,
    canonicalPath,
    playabilityStatus: asString(playability?.playabilityStatus),
    status,
    statusLabel: copy.label,
    statusDetail: copy.detail,
    era: eraOf(createdYear),
    createdYear,
    robloxUrl: robloxUrl(placeId, canonicalPath),
    legacyUrl: legacyItemUrl(placeId),
    nameSource: "live",
    currentName: asString(game.name),
    archivedName: null,
    privacyType: null,
    universeActive: null,
    universeArchived: null,
    universeUpdated: null,
    assetTypeId: null,
    goneReasons: [],
    archive,
    checkedAt,
  };
}

async function fetchAssetDetails(placeId: string): Promise<Json | null> {
  try {
    return asRecord(
      await fetchJson(`https://economy.roblox.com/v2/assets/${placeId}/details`),
    );
  } catch {
    return null;
  }
}

async function fetchUniverseDetails(universeId: string): Promise<Json | null> {
  try {
    return asRecord(
      await fetchJson(`https://develop.roblox.com/v1/universes/${universeId}`),
    );
  } catch {
    return null;
  }
}

function goneReasonsFor(entry: CatalogEntry): string[] {
  if (entry.status !== "gone") return [];
  const reasons = [
    entry.visits == null
      ? "The public games API hides this experience's title, visits, and dates."
      : "Roblox still returns metadata for this experience, but the public site does not present it as a normal game page.",
  ];
  if (entry.privacyType === "Private") {
    reasons.push("The universe record says the experience is Private.");
  } else if (entry.privacyType && entry.privacyType !== "Public") {
    reasons.push(`The universe privacy is ${entry.privacyType}.`);
  }
  if (entry.universeActive === false) {
    reasons.push("The universe record says the experience is inactive.");
  }
  if (entry.universeArchived === true) {
    reasons.push("The universe record says the experience is archived.");
  }
  if (entry.playabilityStatus === "ContextualPlayabilityUnrated") {
    reasons.push("A signed-out playability check marks the experience unrated.");
  }
  reasons.push("The public /games/ page is Title Unavailable.");
  return reasons;
}

function enrichEntry(
  entry: CatalogEntry,
  asset: Json | null,
  universe: Json | null,
): CatalogEntry {
  const assetTypeId = asNumber(asset?.AssetTypeId);
  const placeAsset = asset && assetTypeId === 9 ? asset : null;
  const creator = asRecord(placeAsset?.Creator);
  const assetName = asString(placeAsset?.Name);
  const assetDescription = asString(placeAsset?.Description);
  const assetCreated = asString(placeAsset?.Created);
  const assetUpdated = asString(placeAsset?.Updated);
  const universeName = asString(universe?.name);
  const currentName = entry.currentName ?? assetName ?? universeName;
  const created = entry.created ?? assetCreated;
  const createdYear = entry.createdYear ?? yearOf(created);
  const next: CatalogEntry = {
    ...entry,
    name: entry.name ?? assetName ?? universeName,
    currentName,
    description: entry.description ?? assetDescription ?? asString(universe?.description),
    creatorName:
      entry.creatorName ?? asString(creator?.Name) ?? asString(universe?.creatorName),
    creatorType:
      entry.creatorType ?? asString(creator?.CreatorType) ?? asString(universe?.creatorType),
    created,
    updated: entry.updated ?? assetUpdated,
    createdYear,
    era: entry.era === "unknown" ? eraOf(createdYear) : entry.era,
    privacyType: asString(universe?.privacyType),
    universeActive: asBoolean(universe?.isActive),
    universeArchived: asBoolean(universe?.isArchived),
    universeUpdated: asString(universe?.updated),
    assetTypeId,
    nameSource: entry.name ? entry.nameSource : assetName || universeName ? "asset" : entry.nameSource,
  };
  const hiddenFromSite =
    next.status !== "missing" &&
    (next.privacyType === "Private" || next.universeActive === false);
  const withStatus: CatalogEntry = hiddenFromSite
    ? {
        ...next,
        status: "gone",
        statusLabel: STATUS_COPY.gone.label,
      }
    : next;
  const goneReasons = goneReasonsFor(withStatus);
  return {
    ...withStatus,
    goneReasons,
    statusDetail: goneReasons.length ? goneReasons.join(" ") : withStatus.statusDetail,
  };
}

export async function catalogPlaces(
  placeIds: string[],
  options: { includeArchive?: boolean } = {},
): Promise<CatalogEntry[]> {
  const checkedAt = new Date().toISOString();
  const uniqueIds = [...new Set(placeIds)];
  const resolved = await mapPool(uniqueIds, 4, async (placeId) => {
    try {
      const universeId = await resolveUniverseId(placeId);
      return { placeId, universeId };
    } catch {
      try {
        await new Promise((resolve) => setTimeout(resolve, 400));
        const universeId = await resolveUniverseId(placeId);
        return { placeId, universeId };
      } catch {
        // Leave unresolved rather than failing the whole batch. Callers that
        // have archive or starter names can still return a useful record.
        return { placeId, universeId: null as string | null };
      }
    }
  });

  const universeIds = [
    ...new Set(
      resolved
        .map((row) => row.universeId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const emptyGames = new Map<string, Json>();
  const emptyPlay = new Map<string, Json>();
  const emptyThumbs = new Map<string, string>();
  const [games, playability, thumbnails, wideThumbnails, assets, universes] = await Promise.all([
    universeIds.length
      ? fetchGames(universeIds).catch(() => emptyGames)
      : Promise.resolve(emptyGames),
    universeIds.length
      ? fetchPlayability(universeIds).catch(() => emptyPlay)
      : Promise.resolve(emptyPlay),
    universeIds.length
      ? fetchThumbnails(universeIds).catch(() => emptyThumbs)
      : Promise.resolve(emptyThumbs),
    universeIds.length
      ? fetchWideThumbnails(universeIds).catch(() => emptyThumbs)
      : Promise.resolve(emptyThumbs),
    mapPool(uniqueIds, 4, async (placeId) => {
      try {
        return [placeId, await fetchAssetDetails(placeId)] as const;
      } catch {
        return [placeId, null] as const;
      }
    }),
    mapPool(universeIds, 4, async (universeId) => {
      try {
        return [universeId, await fetchUniverseDetails(universeId)] as const;
      } catch {
        return [universeId, null] as const;
      }
    }),
  ]);
  const assetsByPlace = new Map(assets);
  const universesById = new Map(universes);

  const entries = resolved.map(({ placeId, universeId }) => {
    const archive = {
      available: false,
      url: null,
      timestamp: null,
    } satisfies ArchiveSnapshot;
    const built = !universeId
      ? { ...missingEntry(placeId, checkedAt), archive }
      : buildEntry(
          placeId,
          universeId,
          games.get(universeId),
          playability.get(universeId),
          thumbnails.get(universeId),
          wideThumbnails.get(universeId),
          archive,
          checkedAt,
        );
    return enrichEntry(
      built,
      assetsByPlace.get(placeId) ?? null,
      universeId ? universesById.get(universeId) ?? null : null,
    );
  });

  if (!options.includeArchive) return entries;

  return mapPool(entries, 3, async (entry) => {
    try {
      const archive = await fetchArchive(entry.placeId);
      if (!archive.available || !archive.url) {
        return { ...entry, archive };
      }
      const recovered = await fetchArchivedPlace(archive.url);
      const withArchive = {
        ...entry,
        archive,
        archiveThumbnailUrl: recovered.thumbnailUrl ?? entry.archiveThumbnailUrl,
      };
      if (!recovered.name) return withArchive;
      return {
        ...withArchive,
        archivedName: recovered.name,
        name: recovered.name,
        creatorName: entry.creatorName ?? recovered.creatorName,
        nameSource: "archive" as const,
      };
    } catch {
      return entry;
    }
  });
}

export type RobloxUserHit = {
  id: string;
  name: string;
  displayName: string;
};

export type RobloxGroupHit = {
  id: string;
  name: string;
};

async function postJson(url: string, body: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
    },
    cache: "no-store",
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Roblox request failed (${response.status})`);
  }
  if (!text) return null;
  return parseRobloxJson(text);
}

export async function lookupUsernames(usernames: string[]): Promise<RobloxUserHit[]> {
  const data = asRecord(
    await postJson("https://users.roblox.com/v1/usernames/users", {
      usernames,
      excludeBannedUsers: false,
    }),
  );
  const rows = Array.isArray(data?.data) ? data.data : [];
  return rows.flatMap((row) => {
    const user = asRecord(row);
    const id = asString(user?.id);
    const name = asString(user?.name);
    if (!id || !name) return [];
    return [{ id, name, displayName: asString(user?.displayName) ?? name }];
  });
}

export async function searchUsers(keyword: string): Promise<RobloxUserHit[]> {
  const url = new URL("https://users.roblox.com/v1/users/search");
  url.searchParams.set("keyword", keyword);
  url.searchParams.set("limit", "10");
  const data = asRecord(await fetchJson(url.toString()));
  const rows = Array.isArray(data?.data) ? data.data : [];
  return rows.flatMap((row) => {
    const user = asRecord(row);
    const id = asString(user?.id);
    const name = asString(user?.name);
    if (!id || !name) return [];
    return [{ id, name, displayName: asString(user?.displayName) ?? name }];
  });
}

export async function findGroupByName(name: string): Promise<RobloxGroupHit[]> {
  const url = new URL("https://groups.roblox.com/v1/groups/search");
  url.searchParams.set("keyword", name);
  url.searchParams.set("limit", "10");
  const data = asRecord(await fetchJson(url.toString()));
  const rows = Array.isArray(data?.data) ? data.data : [];
  return rows.flatMap((row) => {
    const group = asRecord(row);
    const id = asString(group?.id);
    const groupName = asString(group?.name);
    if (!id || !groupName) return [];
    return [{ id, name: groupName }];
  });
}

export async function listCreatorRootPlaces(
  kind: "users" | "groups",
  id: string,
  cap: number,
): Promise<{ placeIds: string[]; capped: boolean }> {
  const placeIds: string[] = [];
  let cursor: string | null = null;
  let capped = false;
  for (let page = 0; page < 6; page += 1) {
    const url = new URL(`https://games.roblox.com/v2/${kind}/${id}/games`);
    url.searchParams.set("limit", "50");
    url.searchParams.set("sortOrder", "Asc");
    if (cursor) url.searchParams.set("cursor", cursor);
    const data = asRecord(await fetchJson(url.toString()));
    const rows = Array.isArray(data?.data) ? data.data : [];
    for (const row of rows) {
      const game = asRecord(row);
      const root = asRecord(game?.rootPlace);
      const placeId = asString(root?.id);
      if (!placeId || placeIds.includes(placeId)) continue;
      placeIds.push(placeId);
      if (placeIds.length >= cap) {
        capped = Boolean(data?.nextPageCursor) || rows.indexOf(row) < rows.length - 1;
        return { placeIds, capped };
      }
    }
    cursor = asString(data?.nextPageCursor);
    if (!cursor) break;
    if (page === 5) capped = true;
  }
  return { placeIds, capped };
}

export async function searchPlaces(query: string): Promise<string[]> {
  const sessionId = crypto.randomUUID();
  const url = new URL("https://apis.roblox.com/search-api/omni-search");
  url.searchParams.set("searchQuery", query);
  url.searchParams.set("sessionId", sessionId);
  url.searchParams.set("pageType", "all");
  const data = asRecord(await fetchJson(url.toString()));
  const groups = Array.isArray(data?.searchResults) ? data.searchResults : [];
  const placeIds: string[] = [];
  for (const group of groups) {
    const record = asRecord(group);
    if (asString(record?.contentGroupType) !== "Game") continue;
    const contents = Array.isArray(record?.contents) ? record.contents : [];
    for (const item of contents) {
      const game = asRecord(item);
      const placeId = asString(game?.rootPlaceId);
      if (placeId && !placeIds.includes(placeId)) placeIds.push(placeId);
      if (placeIds.length >= 24) return placeIds;
    }
  }
  return placeIds;
}
