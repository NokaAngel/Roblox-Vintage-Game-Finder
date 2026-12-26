export type CatalogStatus =
  | "playing"
  | "listed"
  | "unrated"
  | "restricted"
  | "gone"
  | "missing";

export type EraKind = "original" | "later" | "unknown";

export type ArchiveSnapshot = {
  available: boolean;
  url: string | null;
  timestamp: string | null;
};

export type CatalogEntry = {
  placeId: string;
  universeId: string | null;
  name: string | null;
  description: string | null;
  creatorName: string | null;
  creatorType: string | null;
  created: string | null;
  updated: string | null;
  visits: number | null;
  playing: number | null;
  favorites: number | null;
  copyingAllowed: boolean | null;
  contentRestricted: boolean | null;
  genre: string | null;
  thumbnailUrl: string | null;
  thumbnailWideUrl: string | null;
  archiveThumbnailUrl: string | null;
  canonicalPath: string | null;
  playabilityStatus: string | null;
  status: CatalogStatus;
  statusLabel: string;
  statusDetail: string;
  era: EraKind;
  createdYear: number | null;
  robloxUrl: string;
  legacyUrl: string;
  nameSource: "live" | "archive" | "asset" | null;
  currentName: string | null;
  archivedName: string | null;
  privacyType: string | null;
  universeActive: boolean | null;
  universeArchived: boolean | null;
  universeUpdated: string | null;
  assetTypeId: number | null;
  goneReasons: string[];
  archive: ArchiveSnapshot;
  checkedAt: string;
};

export type CatalogResponse = {
  entries: CatalogEntry[];
  checkedAt: string;
};

export type ApiError = {
  error: string;
};
