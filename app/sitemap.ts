import type { MetadataRoute } from "next";
import { loadArchiveIndex } from "@/lib/archive-index";
import { CLASSIC_SEEDS } from "@/lib/classics";
import { SITE_URL } from "@/lib/site";
import { loadStarterPlaces } from "@/lib/starters";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  "use cache";
  const [index, starters] = await Promise.all([loadArchiveIndex(), loadStarterPlaces()]);
  const places = new Map<string, string>();
  for (const place of index.places.values()) places.set(place.placeId, place.placeId);
  for (const place of starters) places.set(place.placeId, place.placeId);
  for (const seed of CLASSIC_SEEDS) places.set(seed.placeId, seed.placeId);

  const creators = new Set<string>();
  for (const place of index.places.values()) {
    const name = place.creatorName.trim();
    if (name) creators.add(name);
  }

  return [
    { url: SITE_URL, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/about`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/terms`, changeFrequency: "yearly", priority: 0.2 },
    ...[...places.keys()].map((placeId) => ({
      url: `${SITE_URL}/places/${placeId}`,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...[...creators].map((name) => ({
      url: `${SITE_URL}/creators/${encodeURIComponent(name)}`,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];
}
