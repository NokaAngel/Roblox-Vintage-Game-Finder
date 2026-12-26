import {
  attachIndexedItemArchive,
  entryFromArchivedPlace,
  entryFromStarterPlace,
  loadArchiveIndex,
} from "@/lib/archive-index";
import { parsePlaceRef } from "@/lib/place-ref";
import { saveCachedEntries } from "@/lib/place-cache";
import { catalogPlaces } from "@/lib/roblox";
import { rateLimit } from "@/lib/request-guard";
import { loadStarterPlaces } from "@/lib/starters";

export async function GET(request: Request) {
  const limited = rateLimit(request);
  if (limited) return limited;

  const params = new URL(request.url).searchParams;
  const placeId = parsePlaceRef(params.get("ref") ?? params.get("placeId"));
  if (!placeId) {
    return Response.json(
      { error: "Enter a place ID, a games link, or an Item.aspx link." },
      { status: 400 },
    );
  }

  try {
    let found = null;
    try {
      const [live] = await catalogPlaces([placeId], { includeArchive: true });
      found = live ?? null;
    } catch {
      found = null;
    }
    if (!found) {
      const [index, starters] = await Promise.all([
        loadArchiveIndex(),
        loadStarterPlaces(),
      ]);
      const archived = index.places.get(placeId);
      const starter = starters.find((place) => place.placeId === placeId);
      if (archived) found = entryFromArchivedPlace(archived);
      else if (starter) found = entryFromStarterPlace(starter);
    }
    if (!found) {
      return Response.json({ error: "The place lookup returned no record." }, { status: 502 });
    }
    const entry = await attachIndexedItemArchive(found);
    await saveCachedEntries([entry]).catch(() => undefined);
    return Response.json({ entry, checkedAt: entry.checkedAt });
  } catch {
    return Response.json(
      { error: "Roblox or the archive lookup did not respond. Try again." },
      { status: 502 },
    );
  }
}
