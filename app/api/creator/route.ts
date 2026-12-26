import { searchCreatorGames } from "@/lib/creators";
import { rateLimit } from "@/lib/request-guard";

const CREATOR_QUERY = /^[A-Za-z0-9 ._'!:-]{2,60}$/;

export async function GET(request: Request) {
  const limited = rateLimit(request, 40);
  if (limited) return limited;

  const params = new URL(request.url).searchParams;
  const query = params.get("q")?.trim() ?? "";
  if (!CREATOR_QUERY.test(query)) {
    return Response.json(
      { error: "Search for a creator with 2 to 60 characters." },
      { status: 400 },
    );
  }

  const cursorRaw = params.get("cursor");
  const cursor = cursorRaw == null || cursorRaw === "" ? 0 : Number(cursorRaw);
  if (!Number.isInteger(cursor) || cursor < 0 || cursor > 5000) {
    return Response.json({ error: "Creator cursor is invalid." }, { status: 400 });
  }

  const userId = params.get("userId")?.trim() ?? "";
  const groupId = params.get("groupId")?.trim() ?? "";
  if ((userId && !/^\d{1,20}$/.test(userId)) || (groupId && !/^\d{1,20}$/.test(groupId))) {
    return Response.json({ error: "Creator ID is invalid." }, { status: 400 });
  }

  try {
    const result = await searchCreatorGames(query, cursor, {
      userId: userId || undefined,
      groupId: groupId || undefined,
      name: userId || groupId ? query : undefined,
    });
    return Response.json({
      ...result,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return Response.json(
      { error: "The creator search did not finish. Try again." },
      { status: 502 },
    );
  }
}
