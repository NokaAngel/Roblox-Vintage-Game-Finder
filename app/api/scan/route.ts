import { saveCachedEntries } from "@/lib/place-cache";
import { catalogPlaces } from "@/lib/roblox";
import {
  parsePositiveInt,
  rateLimit,
  rejectCrossSiteWrite,
} from "@/lib/request-guard";

const MAX_SCAN = 40;

export async function POST(request: Request) {
  const blocked = rejectCrossSiteWrite(request);
  if (blocked) return blocked;
  const limited = rateLimit(request);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send a JSON scan request." }, { status: 400 });
  }

  const record =
    body !== null && typeof body === "object"
      ? (body as { startId?: unknown; count?: unknown })
      : {};
  const startId = parsePositiveInt(
    typeof record.startId === "number"
      ? String(record.startId)
      : typeof record.startId === "string"
        ? record.startId
        : null,
    1450,
  );
  const count = parsePositiveInt(
    typeof record.count === "number"
      ? String(record.count)
      : typeof record.count === "string"
        ? record.count
        : null,
    25,
  );

  if (startId == null || count == null) {
    return Response.json(
      { error: "Start ID and count must be positive whole numbers." },
      { status: 400 },
    );
  }
  if (count > MAX_SCAN) {
    return Response.json(
      { error: `Scan at most ${MAX_SCAN} place IDs at a time.` },
      { status: 400 },
    );
  }

  const placeIds = Array.from({ length: count }, (_, index) =>
    String(startId + index),
  );

  try {
    const entries = await catalogPlaces(placeIds);
    await saveCachedEntries(entries).catch(() => undefined);
    return Response.json({
      startId,
      count,
      nextStartId: startId + count,
      entries,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return Response.json(
      { error: "The place ID scan did not finish. Try a smaller range." },
      { status: 502 },
    );
  }
}
