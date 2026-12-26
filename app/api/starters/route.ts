import { entryFromStarterPlace } from "@/lib/archive-index";
import { hydratePlaces, saveCachedEntries } from "@/lib/place-cache";
import { rateLimit } from "@/lib/request-guard";
import { loadStarterPlaces } from "@/lib/starters";

const PAGE_SIZE = 24;

export async function GET(request: Request) {
  const limited = rateLimit(request);
  if (limited) return limited;

  const cursorParam = new URL(request.url).searchParams.get("cursor");
  const cursor = cursorParam == null ? 0 : Number(cursorParam);
  if (!Number.isInteger(cursor) || cursor < 0) {
    return Response.json({ error: "Starter place cursor is invalid." }, { status: 400 });
  }

  try {
    const places = await loadStarterPlaces();
    const page = places.slice(cursor, cursor + PAGE_SIZE);
    const byId = new Map(page.map((place) => [place.placeId, place]));
    let entries = page.length
      ? await hydratePlaces(page.map((place) => place.placeId))
      : [];
    if (entries.length < page.length) {
      const seen = new Set(entries.map((entry) => entry.placeId));
      const checkedAt = new Date().toISOString();
      for (const place of page) {
        if (seen.has(place.placeId)) continue;
        entries.push(entryFromStarterPlace(place, checkedAt));
      }
      entries = page
        .map((place) => entries.find((entry) => entry.placeId === place.placeId))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    }
    const notes = Object.fromEntries(page.map((place) => [place.placeId, place.note]));
    const named = entries.map((entry) => {
      const starter = byId.get(entry.placeId);
      if (!starter) return entry;
      const liveName = entry.name;
      const renamed =
        Boolean(liveName) &&
        liveName?.trim().toLowerCase() !== starter.name.trim().toLowerCase();
      return {
        ...entry,
        name: starter.name,
        currentName: entry.currentName ?? liveName,
        archivedName: renamed || starter.source === "archive" ? starter.name : entry.archivedName,
        creatorName: entry.creatorName ?? starter.creatorName,
      };
    });
    await saveCachedEntries(named).catch(() => undefined);
    const nextCursor = cursor + page.length < places.length ? cursor + page.length : null;
    return Response.json({
      entries: named,
      notes,
      total: places.length,
      nextCursor,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return Response.json(
      { error: "The starter place list could not be loaded." },
      { status: 502 },
    );
  }
}
