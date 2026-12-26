import { searchCatalogNames, saveCachedEntries } from "@/lib/place-cache";
import { catalogPlaces, searchPlaces } from "@/lib/roblox";
import { rateLimit } from "@/lib/request-guard";

export async function GET(request: Request) {
  const limited = rateLimit(request);
  if (limited) return limited;

  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 80) {
    return Response.json(
      { error: "Search with 2 to 80 characters." },
      { status: 400 },
    );
  }

  try {
    const placeIds = await searchPlaces(query).catch(() => []);
    let live: Awaited<ReturnType<typeof catalogPlaces>> = [];
    if (placeIds.length) {
      try {
        live = await catalogPlaces(placeIds);
        await saveCachedEntries(live).catch(() => undefined);
      } catch {
        live = [];
      }
    }
    const named = await searchCatalogNames(query);
    const seen = new Set(live.map((entry) => entry.placeId));
    const entries = [
      ...live,
      ...named.entries.filter((entry) => !seen.has(entry.placeId)),
    ];
    if (entries.length === 0 && placeIds.length === 0 && named.archiveMatches === 0) {
      return Response.json({
        query,
        entries: [],
        archiveMatches: 0,
        checkedAt: new Date().toISOString(),
      });
    }
    return Response.json({
      query,
      entries,
      archiveMatches: named.archiveMatches,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return Response.json(
      { error: "The catalog search did not finish. Try again." },
      { status: 502 },
    );
  }
}
