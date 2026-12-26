import { browsePlaces, parseBrowseFilters } from "@/lib/place-cache";
import { rateLimit } from "@/lib/request-guard";

export async function GET(request: Request) {
  const limited = rateLimit(request, 90);
  if (limited) return limited;

  const filters = parseBrowseFilters(new URL(request.url).searchParams);
  if ("error" in filters) {
    return Response.json({ error: filters.error }, { status: 400 });
  }

  try {
    const page = await browsePlaces(filters);
    return Response.json({
      ...page,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return Response.json(
      { error: "The catalog browse list could not be loaded." },
      { status: 502 },
    );
  }
}
