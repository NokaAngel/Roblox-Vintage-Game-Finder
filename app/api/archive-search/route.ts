import { parsePlaceRef } from "@/lib/place-ref";
import {
  attachIndexedItemArchive,
  catalogArchivedPlaces,
  entryFromArchivedPlace,
  loadArchiveIndex,
  MATCH_LIMIT,
  scanArchivedPlaces,
  searchArchivedPlaces,
} from "@/lib/archive-index";
import { catalogPlaces } from "@/lib/roblox";
import { saveCachedEntries } from "@/lib/place-cache";
import { parsePositiveInt, rateLimit } from "@/lib/request-guard";

export async function GET(request: Request) {
  const limited = rateLimit(request, 90);
  if (limited) return limited;

  const params = new URL(request.url).searchParams;
  const query = params.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 80) {
    return Response.json(
      { error: "Search the archive with 2 to 80 characters." },
      { status: 400 },
    );
  }

  const placeId = parsePlaceRef(query);
  if (placeId) {
    try {
      const index = await loadArchiveIndex();
      const archived = index.places.get(placeId);
      let entry = null;
      try {
        const [found] = await catalogPlaces([placeId], { includeArchive: true });
        entry = found ? await attachIndexedItemArchive(found) : found;
      } catch {
        entry = archived ? entryFromArchivedPlace(archived) : null;
      }
      if (!entry && archived) entry = entryFromArchivedPlace(archived);
      if (entry) await saveCachedEntries([entry]).catch(() => undefined);
      if (!entry?.archive.available) {
        return Response.json(
          { error: "That Item.aspx page is not in the Wayback Machine." },
          { status: 404 },
        );
      }
      return Response.json({
        query,
        entries: [entry],
        totalMatches: 1,
        scanned: 1,
        total: 1,
        nextCursor: null,
        complete: true,
        checkedAt: new Date().toISOString(),
      });
    } catch {
      return Response.json(
        { error: "The archived place lookup did not respond. Try again." },
        { status: 502 },
      );
    }
  }

  const cursorParam = params.get("cursor");
  const offsetParam = params.get("offset");
  const scanning = cursorParam != null;
  const cursor = scanning ? parsePositiveInt(cursorParam, 1) : null;
  if (scanning && (cursor == null || cursorParam === "0")) {
    if (cursorParam !== "0") {
      return Response.json({ error: "Archive scan cursor is invalid." }, { status: 400 });
    }
  }
  const scanCursor = cursorParam === "0" ? 0 : cursor;
  const offset = offsetParam == null || offsetParam === "" ? 0 : Number(offsetParam);
  if (!Number.isInteger(offset) || offset < 0) {
    return Response.json({ error: "Archive match offset is invalid." }, { status: 400 });
  }

  try {
    if (!scanning) {
      const index = await loadArchiveIndex();
      const matches = searchArchivedPlaces(index.places.values(), query);
      const pageMatches = matches.slice(offset, offset + MATCH_LIMIT);
      const entries = await catalogArchivedPlaces(pageMatches);
      await saveCachedEntries(entries).catch(() => undefined);
      const nextOffset =
        offset + pageMatches.length < matches.length ? offset + pageMatches.length : null;
      const needsScan = !index.complete && index.captures.length > 0;
      return Response.json({
        query,
        entries,
        totalMatches: matches.length,
        scanned: index.places.size,
        total: index.captures.length || index.places.size,
        nextCursor: needsScan ? 0 : null,
        nextOffset,
        complete: !needsScan,
        checkedAt: new Date().toISOString(),
      });
    }

    const page = await scanArchivedPlaces(query, scanCursor ?? 0);
    const entries = await catalogArchivedPlaces(page.matches);
    return Response.json({
      query,
      entries,
      totalMatches: entries.length,
      scanned: page.scanned,
      total: page.total,
      nextCursor: page.nextCursor,
      complete: page.nextCursor == null,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return Response.json(
      { error: "The Wayback archive search did not finish. Try again." },
      { status: 502 },
    );
  }
}
