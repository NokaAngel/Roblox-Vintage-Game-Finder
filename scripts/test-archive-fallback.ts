import assert from "node:assert/strict";
import {
  archiveNameMatches,
  entryFromArchivedPlace,
  entryFromStarterPlace,
  searchArchivedPlaces,
} from "../lib/archive-index";

const sample = {
  placeId: "1818",
  timestamp: "20080701120000",
  original: "http://www.roblox.com/Item.aspx?ID=1818",
  name: "Crossroads",
  creatorName: "ROBLOX",
};

const entry = entryFromArchivedPlace(sample, "2026-01-01T00:00:00.000Z");
assert.equal(entry.placeId, "1818");
assert.equal(entry.name, "Crossroads");
assert.equal(entry.archivedName, "Crossroads");
assert.equal(entry.creatorName, "ROBLOX");
assert.equal(entry.nameSource, "archive");
assert.equal(entry.archive.available, true);
assert.match(entry.archive.url ?? "", /web\.archive\.org/);
assert.equal(entry.statusLabel, "Archive record");
assert.equal(entry.status, "listed");

const starter = entryFromStarterPlace(
  {
    placeId: "1525",
    name: "Sandy Place",
    creatorName: "david.baszucki",
    note: "2006 sandy starter",
    source: "live",
  },
  "2026-01-01T00:00:00.000Z",
);
assert.equal(starter.name, "Sandy Place");
assert.equal(starter.placeId, "1525");
assert.equal(starter.statusLabel, "Archive record");

assert.equal(archiveNameMatches(sample, "cross"), true);
assert.equal(archiveNameMatches(sample, "roads roblox"), true);
assert.equal(archiveNameMatches(sample, "brookhaven"), false);

const matches = searchArchivedPlaces(
  [
    sample,
    {
      placeId: "999",
      timestamp: "20080701120000",
      original: "http://www.roblox.com/Item.aspx?ID=999",
      name: "Other Place",
      creatorName: "Someone",
    },
  ],
  "Crossroads",
);
assert.equal(matches.length, 1);
assert.equal(matches[0]?.placeId, "1818");

console.log("ok archive fallback");
