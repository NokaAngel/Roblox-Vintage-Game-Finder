import {
  entryFromArchivedPlace,
  entryFromStarterPlace,
  loadArchiveIndex,
} from "@/lib/archive-index";
import { CLASSIC_SEEDS } from "@/lib/classics";
import { hydratePlaces, saveCachedEntries } from "@/lib/place-cache";
import { rateLimit } from "@/lib/request-guard";
import { loadStarterPlaces } from "@/lib/starters";

export async function GET(request: Request) {
  const limited = rateLimit(request);
  if (limited) return limited;

  try {
    const placeIds = CLASSIC_SEEDS.map((seed) => seed.placeId);
    let entries = await hydratePlaces(placeIds);
    if (entries.length < placeIds.length) {
      const [index, starters] = await Promise.all([
        loadArchiveIndex(),
        loadStarterPlaces(),
      ]);
      const starterById = new Map(starters.map((place) => [place.placeId, place]));
      const seen = new Set(entries.map((entry) => entry.placeId));
      const checkedAt = new Date().toISOString();
      for (const placeId of placeIds) {
        if (seen.has(placeId)) continue;
        const archived = index.places.get(placeId);
        if (archived) {
          entries.push(entryFromArchivedPlace(archived, checkedAt));
          continue;
        }
        const starter = starterById.get(placeId);
        const seed = CLASSIC_SEEDS.find((row) => row.placeId === placeId);
        if (starter) {
          entries.push(entryFromStarterPlace(starter, checkedAt));
        } else if (seed?.name) {
          entries.push(
            entryFromStarterPlace(
              {
                placeId,
                name: seed.name,
                creatorName: seed.creatorName ?? null,
                note: seed.note,
                source: "live",
              },
              checkedAt,
            ),
          );
        }
      }
      entries = placeIds
        .map((placeId) => entries.find((entry) => entry.placeId === placeId))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    }
    await saveCachedEntries(entries).catch(() => undefined);
    const notes = Object.fromEntries(
      CLASSIC_SEEDS.map((seed) => [seed.placeId, seed.note]),
    );
    return Response.json({
      entries,
      notes,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return Response.json(
      { error: "The classic shelf could not be loaded from Roblox." },
      { status: 502 },
    );
  }
}
