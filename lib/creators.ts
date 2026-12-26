import { loadArchiveIndex } from "@/lib/archive-index";
import { hydratePlaces } from "@/lib/place-cache";
import {
  findGroupByName,
  listCreatorRootPlaces,
  lookupUsernames,
  searchUsers,
} from "@/lib/roblox";
import { loadStarterPlaces } from "@/lib/starters";
import type { CatalogEntry } from "@/lib/types";

const PAGE_LIMIT = 24;
const LIVE_PLACE_CAP = 100;

export type CreatorChoice = {
  name: string;
  kind: "user" | "group" | "archive";
  userId: string | null;
  groupId: string | null;
  archiveCount: number;
};

export type CreatorSearchResult = {
  query: string;
  creatorName: string | null;
  userId: string | null;
  groupId: string | null;
  choices: CreatorChoice[];
  entries: CatalogEntry[];
  total: number;
  nextCursor: number | null;
  archiveMatches: number;
  liveMatches: number;
  liveCapped: boolean;
};

function sameName(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function emptyChoices(query: string, choices: CreatorChoice[]): CreatorSearchResult {
  return {
    query,
    creatorName: null,
    userId: null,
    groupId: null,
    choices,
    entries: [],
    total: 0,
    nextCursor: null,
    archiveMatches: 0,
    liveMatches: 0,
    liveCapped: false,
  };
}

async function nearbyChoices(
  query: string,
  creators: Map<string, { name: string; placeIds: string[] }>,
): Promise<CreatorChoice[]> {
  const [userHits, archiveHits] = await Promise.all([
    searchUsers(query).catch(() => []),
    Promise.resolve(
      [...creators.values()]
        .filter((creator) => creator.name.toLowerCase().includes(query.toLowerCase()))
        .sort((left, right) => right.placeIds.length - left.placeIds.length)
        .slice(0, 8),
    ),
  ]);
  const choices: CreatorChoice[] = [];
  const seen = new Set<string>();
  for (const user of userHits.slice(0, 8)) {
    const key = user.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    choices.push({
      name: user.name,
      kind: "user",
      userId: user.id,
      groupId: null,
      archiveCount: creators.get(key)?.placeIds.length ?? 0,
    });
  }
  for (const creator of archiveHits) {
    const key = creator.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    choices.push({
      name: creator.name,
      kind: "archive",
      userId: null,
      groupId: null,
      archiveCount: creator.placeIds.length,
    });
  }
  return choices;
}

async function archiveCreators(): Promise<Map<string, { name: string; placeIds: string[] }>> {
  const [index, starters] = await Promise.all([loadArchiveIndex(), loadStarterPlaces()]);
  const creators = new Map<string, { name: string; placeIds: string[] }>();
  function add(name: string | null | undefined, placeId: string) {
    const trimmed = name?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    const current = creators.get(key) ?? { name: trimmed, placeIds: [] };
    if (!current.placeIds.includes(placeId)) current.placeIds.push(placeId);
    creators.set(key, current);
  }
  for (const place of index.places.values()) add(place.creatorName, place.placeId);
  for (const place of starters) add(place.creatorName, place.placeId);
  return creators;
}

function archiveMatchesFor(
  creators: Map<string, { name: string; placeIds: string[] }>,
  names: string[],
): { name: string; placeIds: string[] } | null {
  for (const name of names) {
    const hit = creators.get(name.trim().toLowerCase());
    if (hit) return hit;
  }
  return null;
}

export async function searchCreatorGames(
  query: string,
  cursor: number,
  picked?: { userId?: string; groupId?: string; name?: string },
): Promise<CreatorSearchResult> {
  const creators = await archiveCreators();
  const exactArchive = creators.get(query.toLowerCase()) ?? null;
  const users = picked?.userId
    ? []
    : await lookupUsernames([query]).catch(() => []);
  const exactUser =
    picked?.userId != null
      ? { id: picked.userId, name: picked.name || query }
      : (users.find((user) => sameName(user.name, query)) ?? null);
  const groups = picked?.groupId || exactUser ? [] : await findGroupByName(query).catch(() => []);
  const exactGroup =
    picked?.groupId != null
      ? { id: picked.groupId, name: picked.name || query }
      : (groups.find((group) => sameName(group.name, query)) ?? null);

  if (!exactUser && !exactGroup && !exactArchive && !picked?.name) {
    return emptyChoices(query, await nearbyChoices(query, creators));
  }

  const creatorName = exactUser?.name || exactGroup?.name || exactArchive?.name || picked?.name || query;
  const previewArchive = archiveMatchesFor(creators, [creatorName, query, picked?.name ?? ""]);
  if (
    !picked?.userId &&
    !picked?.groupId &&
    exactUser &&
    !exactArchive &&
    !previewArchive
  ) {
    const livePreview = await listCreatorRootPlaces("users", exactUser.id, 1).catch(() => ({
      placeIds: [],
      capped: false,
    }));
    if (livePreview.placeIds.length === 0) {
      const nearby = await nearbyChoices(query, creators);
      if (nearby.length > 0) {
        return emptyChoices(query, nearby);
      }
    }
  }
  const archive = archiveMatchesFor(creators, [creatorName, query, picked?.name ?? ""]);
  const live = exactUser
    ? await listCreatorRootPlaces("users", exactUser.id, LIVE_PLACE_CAP).catch(() => ({
        placeIds: [] as string[],
        capped: false,
      }))
    : exactGroup
      ? await listCreatorRootPlaces("groups", exactGroup.id, LIVE_PLACE_CAP).catch(() => ({
          placeIds: [] as string[],
          capped: false,
        }))
      : { placeIds: [] as string[], capped: false };
  const seen = new Set<string>();
  const placeIds: string[] = [];
  for (const placeId of [...(archive?.placeIds ?? []), ...live.placeIds]) {
    if (seen.has(placeId)) continue;
    seen.add(placeId);
    placeIds.push(placeId);
  }
  placeIds.sort((left, right) => Number(left) - Number(right));
  const pageIds = placeIds.slice(cursor, cursor + PAGE_LIMIT);
  const entries = await hydratePlaces(pageIds).catch(() => []);
  return {
    query,
    creatorName,
    userId: exactUser?.id ?? null,
    groupId: exactGroup?.id ?? null,
    choices: [],
    entries,
    total: placeIds.length,
    nextCursor: cursor + pageIds.length < placeIds.length ? cursor + pageIds.length : null,
    archiveMatches: archive?.placeIds.length ?? 0,
    liveMatches: live.placeIds.length,
    liveCapped: live.capped,
  };
}
