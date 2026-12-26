export type ClassicSeed = {
  placeId: string;
  note: string;
  name?: string;
  creatorName?: string;
};

// Early public places the original finder was built to surface.
// Creation year is confirmed live; this list is only a starting shelf.
// Names are filled in when the archive index has no Item.aspx title.
export const CLASSIC_SEEDS: ClassicSeed[] = [
  { placeId: "1818", note: "Roblox's first multiplayer level" },
  { placeId: "1451", note: "Erik Cassel's early rocket battle" },
  { placeId: "1525", note: "2006 starter place" },
  { placeId: "1526", note: "2006 classic place" },
  { placeId: "1501", note: "Early headquarters place" },
  { placeId: "1578", note: "2006 pirate ship" },
  {
    placeId: "1552",
    note: "2006 castle destruction",
    name: "Castle Destruction",
    creatorName: "Crazy Eddie",
  },
  { placeId: "47324", note: "Shedletsky sword fight map" },
  { placeId: "14403", note: "Classic brick battle" },
  { placeId: "25415", note: "Classic rocket arena" },
  {
    placeId: "1595",
    note: "2006 Rube Goldberg machine",
    name: "Rube Goldberg Machine",
    creatorName: "RubeGoldberg",
  },
  { placeId: "1527", note: "2006 brickyard" },
];

export function classicSeed(placeId: string) {
  return CLASSIC_SEEDS.find((seed) => seed.placeId === placeId) ?? null;
}
