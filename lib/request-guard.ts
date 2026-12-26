const WINDOW_MS = 60_000;
const MAX_HITS = 40;

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return request.headers.get("x-real-ip") || "local";
}

export function rateLimit(request: Request, maxHits = MAX_HITS): Response | null {
  const key = clientKey(request);
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return null;
  }
  current.count += 1;
  if (current.count > maxHits) {
    return Response.json(
      { error: "Too many catalog checks. Wait a minute and try again." },
      { status: 429 },
    );
  }
  return null;
}

export function rejectCrossSiteWrite(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return Response.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  return null;
}

export function parsePlaceId(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!/^\d{1,20}$/.test(trimmed)) return null;
  if (trimmed === "0") return null;
  return trimmed;
}

export function parsePositiveInt(value: string | null, fallback: number): number | null {
  if (value == null || value === "") return fallback;
  if (!/^\d{1,15}$/.test(value)) return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return null;
  return parsed;
}
