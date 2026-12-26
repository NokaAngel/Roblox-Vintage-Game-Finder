import { readFile } from "node:fs/promises";
import path from "node:path";

export type StarterPlace = {
  placeId: string;
  name: string;
  creatorName: string | null;
  note: string;
  source: "live" | "archive";
};

type StarterFile = {
  places?: StarterPlace[];
};

let cached: StarterPlace[] | null = null;

export async function loadStarterPlaces(): Promise<StarterPlace[]> {
  if (cached) return cached;
  const file = path.join(process.cwd(), "data", "starter-places.json");
  const raw = JSON.parse(await readFile(file, "utf8")) as StarterFile;
  cached = (raw.places ?? []).filter(
    (place) => place?.placeId && /^\d{1,20}$/.test(place.placeId) && place.name,
  );
  return cached;
}
