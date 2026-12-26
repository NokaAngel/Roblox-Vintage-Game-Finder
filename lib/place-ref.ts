const ROBLOX_HOSTS = new Set(["roblox.com", "www.roblox.com"]);

function cleanId(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!/^\d{1,20}$/.test(trimmed) || trimmed === "0") return null;
  return trimmed;
}

function idFromSearch(params: URLSearchParams): string | null {
  for (const key of ["ID", "id", "Id"]) {
    const found = cleanId(params.get(key));
    if (found) return found;
  }
  return null;
}

export function parsePlaceRef(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 300) return null;

  const bare = cleanId(trimmed);
  if (bare) return bare;

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.startsWith("www.") || trimmed.startsWith("roblox.com") || trimmed.startsWith("Item.aspx")
      ? `https://${trimmed.replace(/^\/+/, "")}`
      : null;
  if (!withScheme) return null;

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  if (!ROBLOX_HOSTS.has(host) && host !== "item.aspx") return null;

  const path = url.pathname.replace(/\/+$/, "");
  if (/\/Item\.aspx$/i.test(path) || /^\/?Item\.aspx$/i.test(path) || host === "item.aspx") {
    return idFromSearch(url.searchParams);
  }

  const gameMatch = path.match(/^\/games\/(\d{1,20})(?:\/|$)/i);
  if (gameMatch) return cleanId(gameMatch[1]);

  return null;
}

export function legacyItemUrl(placeId: string): string {
  return `https://www.roblox.com/Item.aspx?ID=${placeId}`;
}
