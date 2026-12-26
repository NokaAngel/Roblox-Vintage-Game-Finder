"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { parsePlaceRef } from "@/lib/place-ref";
import type { CatalogEntry, CatalogStatus } from "@/lib/types";

type HistoryItem = {
  placeId: string;
  name: string | null;
  status: CatalogStatus;
  statusLabel: string;
  checkedAt: string;
};

type SavedPlace = {
  placeId: string;
  name: string | null;
  creatorName: string | null;
  status: CatalogStatus;
  statusLabel: string;
  archiveUrl: string | null;
  robloxUrl?: string;
  legacyUrl: string;
  addedAt: string;
};

type ArchiveSearchResponse = {
  entries: CatalogEntry[];
  totalMatches: number;
  scanned: number;
  total: number;
  nextCursor: number | null;
  nextOffset?: number | null;
  complete: boolean;
  error?: string;
};

type BrowseResponse = {
  entries: CatalogEntry[];
  total: number;
  nextCursor: number | null;
  cached: number;
  catalogSize: number;
};

type CreatorChoice = {
  name: string;
  kind: "user" | "group" | "archive";
  userId: string | null;
  groupId: string | null;
  archiveCount: number;
};

type CreatorSearchResponse = {
  creatorName: string | null;
  userId: string | null;
  groupId: string | null;
  choices: CreatorChoice[];
  entries: CatalogEntry[];
  total: number;
  nextCursor: number | null;
  archiveMatches: number;
  liveMatches: number;
  liveCapped: boolean;
  error?: string;
};

const HISTORY_KEY = "vintage-catalog-history";
const LIST_KEY = "vintage-catalog-list";

const PAGE_SIZE = 24;

const FILTERS: { id: "all" | CatalogStatus | "original"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "original", label: "2006–2009" },
  { id: "playing", label: "Playing now" },
  { id: "listed", label: "Page available" },
  { id: "unrated", label: "Unrated" },
  { id: "restricted", label: "Restricted" },
  { id: "gone", label: "Gone from site" },
  { id: "missing", label: "Missing" },
];

function formatCount(value: number | null): string {
  if (value == null) return "—";
  return new Intl.NumberFormat("en-US").format(value);
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function isPlaceholderIcon(url: string | null): boolean {
  return !url || !url.includes("/Image/");
}

function keepStarterName(current: CatalogEntry, next: CatalogEntry): CatalogEntry {
  if (!current.archivedName || current.archivedName !== current.name) {
    return { ...current, ...next };
  }
  return {
    ...current,
    ...next,
    name: current.name,
    archivedName: current.archivedName,
    currentName: next.currentName ?? next.name ?? current.currentName,
  };
}

function listThumbnail(entry: CatalogEntry): string | null {
  if (isPlaceholderIcon(entry.thumbnailUrl) && entry.archiveThumbnailUrl) {
    return entry.archiveThumbnailUrl;
  }
  return entry.thumbnailUrl;
}

function PlacePager({
  label,
  page,
  pageCount,
  disabled,
  onPage,
}: {
  label: string;
  page: number;
  pageCount: number;
  disabled: boolean;
  onPage: (page: number) => void;
}) {
  if (pageCount <= 1) return null;
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const next = Number(data.get("page"));
        if (!Number.isInteger(next)) return;
        onPage(Math.min(pageCount, Math.max(1, next)) - 1);
      }}
    >
      <Button
        type="button"
        variant="outline"
        disabled={disabled || page <= 0}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </Button>
      <p className="text-xs text-[#333]">{label}</p>
      <Input
        key={page}
        name="page"
        defaultValue={String(page + 1)}
        aria-label="Page number"
        inputMode="numeric"
        className="h-8 w-16"
      />
      <Button type="submit" variant="outline" disabled={disabled}>
        Go
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={disabled || page >= pageCount - 1}
        onClick={() => onPage(page + 1)}
      >
        Next
      </Button>
    </form>
  );
}

function statusClass(status: CatalogStatus): string {
  switch (status) {
    case "playing":
      return "rounded-none bg-emerald-700 text-white";
    case "listed":
      return "rounded-none bg-sky-700 text-white";
    case "unrated":
      return "rounded-none bg-amber-600 text-white";
    case "restricted":
      return "rounded-none bg-orange-800 text-white";
    case "gone":
      return "rounded-none bg-rose-800 text-white";
    case "missing":
      return "rounded-none bg-stone-600 text-white";
  }
}

const historyListeners = new Set<() => void>();
const listListeners = new Set<() => void>();

function emit(listeners: Set<() => void>) {
  for (const listener of listeners) listener();
}

function subscribeStore(listeners: Set<() => void>, listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function historySnapshot(): string {
  return localStorage.getItem(HISTORY_KEY) ?? "[]";
}

function listSnapshot(): string {
  return localStorage.getItem(LIST_KEY) ?? "[]";
}

function parseHistory(raw: string): HistoryItem[] {
  try {
    const parsed = JSON.parse(raw) as HistoryItem[];
    return Array.isArray(parsed) ? parsed.slice(0, 30) : [];
  } catch {
    return [];
  }
}

function parseList(raw: string): SavedPlace[] {
  try {
    const parsed = JSON.parse(raw) as SavedPlace[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && /^\d{1,20}$/.test(item.placeId));
  } catch {
    return [];
  }
}

function saveHistory(items: HistoryItem[]) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 30)));
  emit(historyListeners);
}

function saveList(items: SavedPlace[]) {
  localStorage.setItem(LIST_KEY, JSON.stringify(items));
  emit(listListeners);
}

function toSavedPlace(entry: CatalogEntry): SavedPlace {
  return {
    placeId: entry.placeId,
    name: entry.name,
    creatorName: entry.creatorName,
    status: entry.status,
    statusLabel: entry.statusLabel,
    archiveUrl: entry.archive.available ? entry.archive.url : null,
    robloxUrl: entry.robloxUrl,
    legacyUrl: entry.legacyUrl,
    addedAt: new Date().toISOString(),
  };
}

export function CatalogApp() {
  const [entries, setEntries] = useState<CatalogEntry[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<CatalogEntry | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [placeId, setPlaceId] = useState("1818");
  const [query, setQuery] = useState("Crossroads");
  const [creatorQuery, setCreatorQuery] = useState("builderman");
  const [creatorChoices, setCreatorChoices] = useState<CreatorChoice[]>([]);
  const [creatorNote, setCreatorNote] = useState<string | null>(null);
  const [creatorCursor, setCreatorCursor] = useState(0);
  const [creatorTotal, setCreatorTotal] = useState(0);
  const [creatorUserId, setCreatorUserId] = useState<string | null>(null);
  const [creatorGroupId, setCreatorGroupId] = useState<string | null>(null);
  const [archiveQuery, setArchiveQuery] = useState("Crossroads");
  const [startId, setStartId] = useState("1450");
  const [count, setCount] = useState("25");
  const [loading, setLoading] = useState(true);
  const [scanningArchive, setScanningArchive] = useState(false);
  const [archiveProgress, setArchiveProgress] = useState<string | null>(null);
  const [archiveCursor, setArchiveCursor] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState("Browse catalog");
  const archiveStop = useRef(false);
  const historyRaw = useSyncExternalStore(
    (listener) => subscribeStore(historyListeners, listener),
    historySnapshot,
    () => "[]",
  );
  const listRaw = useSyncExternalStore(
    (listener) => subscribeStore(listListeners, listener),
    listSnapshot,
    () => "[]",
  );
  const history = useMemo(() => parseHistory(historyRaw), [historyRaw]);
  const saved = useMemo(() => parseList(listRaw), [listRaw]);
  const savedIds = useMemo(() => new Set(saved.map((item) => item.placeId)), [saved]);
  const [nextStartId, setNextStartId] = useState<number | null>(null);
  const [browseCursor, setBrowseCursor] = useState(0);
  const [browseTotal, setBrowseTotal] = useState(0);
  const [archiveOffset, setArchiveOffset] = useState(0);
  const [archiveTotal, setArchiveTotal] = useState(0);
  const [starterCursor, setStarterCursor] = useState(0);
  const [starterTotal, setStarterTotal] = useState(0);
  const [listPage, setListPage] = useState(0);
  const [browseQuery, setBrowseQuery] = useState("");
  const [browseCreator, setBrowseCreator] = useState("");
  const [browseYear, setBrowseYear] = useState("");
  const [browseSort, setBrowseSort] = useState<"id" | "visits">("id");
  const [browseStarters, setBrowseStarters] = useState(false);
  const [cacheProgress, setCacheProgress] = useState<string | null>(null);
  const [searchNote, setSearchNote] = useState<string | null>(null);
  const [tab, setTab] = useState("browse");
  const listAnchor = useRef<HTMLDivElement | null>(null);
  const browseBusy = useRef(false);
  const browseGen = useRef(0);
  const enrichedPlaces = useRef(new Set<string>());

  useEffect(() => {
    if (sourceLabel !== "Browse catalog") return;
    void loadBrowse(0);
    // Reload the cached catalog when the browse filters change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceLabel, filter, browseSort, browseStarters]);

  useEffect(() => {
    if (!selected) return;
    if (selected.thumbnailWideUrl || selected.archiveThumbnailUrl) return;
    if (enrichedPlaces.current.has(selected.placeId)) return;
    const placeId = selected.placeId;
    enrichedPlaces.current.add(placeId);
    let cancelled = false;
    async function enrich() {
      try {
        const response = await fetch(`/api/lookup?ref=${encodeURIComponent(placeId)}`);
        if (!response.ok || cancelled) return;
        const data = (await response.json()) as { entry: CatalogEntry };
        if (cancelled) return;
        setSelected((current) =>
          current?.placeId === placeId
            ? keepStarterName(current, data.entry)
            : current,
        );
        setEntries((current) =>
          current.map((entry) =>
            entry.placeId === placeId
              ? keepStarterName(entry, data.entry)
              : entry,
          ),
        );
      } catch {
        // The square icon is still shown if the larger thumbnail lookup fails.
      }
    }
    void enrich();
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const filtered = useMemo(() => {
    if (
      sourceLabel === "Browse catalog" ||
      sourceLabel === "Starter places" ||
      sourceLabel.startsWith("Creator:") ||
      sourceLabel.startsWith("Archive:")
    ) {
      return entries;
    }
    return entries.filter((entry) => {
      if (filter === "all") return true;
      if (filter === "original") return entry.era === "original";
      return entry.status === filter;
    });
  }, [entries, filter, sourceLabel]);

  const serverPaged =
    sourceLabel === "Browse catalog" ||
    sourceLabel === "Starter places" ||
    sourceLabel.startsWith("Creator:") ||
    (sourceLabel.startsWith("Archive:") && archiveTotal > PAGE_SIZE);

  const pageCount = serverPaged
    ? sourceLabel === "Browse catalog"
      ? Math.max(1, Math.ceil(browseTotal / PAGE_SIZE))
      : sourceLabel === "Starter places"
        ? Math.max(1, Math.ceil(starterTotal / PAGE_SIZE))
        : sourceLabel.startsWith("Creator:")
          ? Math.max(1, Math.ceil(creatorTotal / PAGE_SIZE))
          : Math.max(1, Math.ceil(archiveTotal / PAGE_SIZE))
    : Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageIndex = serverPaged
    ? sourceLabel === "Browse catalog"
      ? Math.floor(browseCursor / PAGE_SIZE)
      : sourceLabel === "Starter places"
        ? Math.floor(starterCursor / PAGE_SIZE)
        : sourceLabel.startsWith("Creator:")
          ? Math.floor(creatorCursor / PAGE_SIZE)
          : Math.floor(archiveOffset / PAGE_SIZE)
    : Math.min(listPage, pageCount - 1);
  const visible = serverPaged
    ? filtered
    : filtered.slice(pageIndex * PAGE_SIZE, pageIndex * PAGE_SIZE + PAGE_SIZE);
  const pageTotal = serverPaged
    ? sourceLabel === "Browse catalog"
      ? browseTotal
      : sourceLabel === "Starter places"
        ? starterTotal
        : sourceLabel.startsWith("Creator:")
          ? creatorTotal
          : archiveTotal
    : filtered.length;
  const pageStart = pageTotal === 0 ? 0 : pageIndex * PAGE_SIZE + 1;
  const pageEnd = Math.min(pageTotal, pageIndex * PAGE_SIZE + visible.length);

  const counts = useMemo(() => {
    const tally = {
      playing: 0,
      listed: 0,
      unrated: 0,
      restricted: 0,
      gone: 0,
      missing: 0,
    };
    for (const entry of visible) tally[entry.status] += 1;
    return tally;
  }, [visible]);

  function showPlacePage(nextPage: number) {
    const page = Math.min(pageCount, Math.max(1, nextPage + 1)) - 1;
    listAnchor.current?.scrollIntoView({ block: "start" });
    if (sourceLabel === "Browse catalog") {
      void loadBrowse(page * PAGE_SIZE);
      return;
    }
    if (sourceLabel === "Starter places") {
      void loadStarters(page * PAGE_SIZE);
      return;
    }
    if (sourceLabel.startsWith("Creator:")) {
      void loadCreator(creatorQuery, page * PAGE_SIZE, {
        userId: creatorUserId,
        groupId: creatorGroupId,
      });
      return;
    }
    if (sourceLabel.startsWith("Archive:") && archiveTotal > PAGE_SIZE) {
      void loadArchivePage(page * PAGE_SIZE);
      return;
    }
    setListPage(page);
  }

  function remember(entry: CatalogEntry) {
    const item: HistoryItem = {
      placeId: entry.placeId,
      name: entry.name,
      status: entry.status,
      statusLabel: entry.statusLabel,
      checkedAt: entry.checkedAt,
    };
    const next = [item, ...history.filter((row) => row.placeId !== entry.placeId)];
    saveHistory(next);
  }

  function addToList(entry: CatalogEntry) {
    if (savedIds.has(entry.placeId)) return;
    saveList([toSavedPlace(entry), ...saved]);
  }

  function addVisibleToList() {
    const next = [...saved];
    const seen = new Set(savedIds);
    for (const entry of visible) {
      if (seen.has(entry.placeId)) continue;
      seen.add(entry.placeId);
      next.unshift(toSavedPlace(entry));
    }
    saveList(next);
  }

  function removeFromList(placeIdToRemove: string) {
    saveList(saved.filter((item) => item.placeId !== placeIdToRemove));
  }

  function exportList() {
    const lines = [
      "Vintage Catalog list",
      ...saved.map((item) =>
        [
          item.name ?? `Place ${item.placeId}`,
          item.placeId,
          item.creatorName ?? "",
          item.statusLabel,
          item.robloxUrl ?? `https://www.roblox.com/games/${item.placeId}`,
          item.archiveUrl ?? "",
        ].join("\t"),
      ),
    ];
    const blob = new Blob([`${lines.join("\n")}\n`], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "vintage-catalog-list.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function readError(response: Response): Promise<string> {
    try {
      const data = (await response.json()) as { error?: string };
      return data.error || "The catalog check failed.";
    } catch {
      return "The catalog check failed.";
    }
  }

  async function loadBrowse(cursor = 0) {
    const params = new URLSearchParams();
    if (browseQuery.trim()) params.set("q", browseQuery.trim());
    if (browseCreator.trim()) params.set("creator", browseCreator.trim());
    if (browseYear.trim()) params.set("year", browseYear.trim());
    if (browseSort === "visits") params.set("sort", "visits");
    if (browseStarters) params.set("starters", "1");
    if (filter === "original") params.set("era", "original");
    else if (filter !== "all") params.set("status", filter);
    if (cursor > 0) params.set("cursor", String(cursor));
    if (browseYear.trim() && !/^\d{4}$/.test(browseYear.trim())) {
      setError("Year must be four digits.");
      return;
    }
    const generation = browseGen.current + 1;
    browseGen.current = generation;
    browseBusy.current = true;
    archiveStop.current = true;
    setScanningArchive(false);
    setArchiveProgress(null);
    setArchiveCursor(null);
    setLoading(true);
    setError(null);
    setSourceLabel("Browse catalog");
    setListPage(0);
    setNextStartId(null);
    try {
      const response = await fetch(`/api/browse?${params.toString()}`);
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as BrowseResponse;
      if (generation !== browseGen.current) return;
      setEntries(data.entries);
      setNotes({});
      setSelected(data.entries[0] ?? null);
      setBrowseCursor(cursor);
      setBrowseTotal(data.total);
      setCacheProgress(
        `Cached ${data.cached} of ${data.catalogSize} places. ${data.total} match this view.`,
      );
    } catch (err) {
      if (generation !== browseGen.current) return;
      setEntries([]);
      setSelected(null);
      setError(err instanceof Error ? err.message : "Could not browse the catalog.");
    } finally {
      if (generation === browseGen.current) {
        browseBusy.current = false;
        setLoading(false);
      }
    }
  }

  async function loadClassics() {
    archiveStop.current = true;
    setScanningArchive(false);
    setArchiveProgress(null);
    setArchiveCursor(null);
    setLoading(true);
    setError(null);
    setSourceLabel("Classic shelf");
    setListPage(0);
    setNextStartId(null);
    setCacheProgress(null);
    try {
      const response = await fetch("/api/classics");
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        entries: CatalogEntry[];
        notes: Record<string, string>;
      };
      setEntries(data.entries);
      setNotes(data.notes ?? {});
      setSelected(data.entries[0] ?? null);
    } catch (err) {
      setEntries([]);
      setSelected(null);
      setError(err instanceof Error ? err.message : "Could not load classics.");
    } finally {
      setLoading(false);
    }
  }

  async function loadStarters(cursor = 0) {
    archiveStop.current = true;
    setScanningArchive(false);
    setArchiveProgress(null);
    setArchiveCursor(null);
    setLoading(true);
    setError(null);
    setSourceLabel("Starter places");
    setListPage(0);
    setNextStartId(null);
    setCacheProgress(null);
    try {
      const response = await fetch(`/api/starters?cursor=${cursor}`);
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        entries: CatalogEntry[];
        notes: Record<string, string>;
        nextCursor: number | null;
        total: number;
      };
      setEntries(data.entries);
      setNotes(data.notes ?? {});
      setSelected(data.entries[0] ?? null);
      setStarterCursor(cursor);
      setStarterTotal(data.total);
    } catch (err) {
      setEntries([]);
      setSelected(null);
      setError(err instanceof Error ? err.message : "Could not load starter places.");
    } finally {
      setLoading(false);
    }
  }

  async function loadCreator(
    name = creatorQuery,
    cursor = 0,
    picked?: { userId?: string | null; groupId?: string | null },
  ) {
    const trimmed = name.trim();
    if (!/^[A-Za-z0-9 ._'!:-]{2,60}$/.test(trimmed)) {
      setError("Search for a creator with 2 to 60 characters.");
      return;
    }
    archiveStop.current = true;
    setScanningArchive(false);
    setArchiveProgress(null);
    setArchiveCursor(null);
    setLoading(true);
    setError(null);
    setCreatorQuery(trimmed);
    setSourceLabel(`Creator: ${trimmed}`);
    setListPage(0);
    setNextStartId(null);
    setCacheProgress(null);
    try {
      const params = new URLSearchParams({ q: trimmed });
      if (cursor > 0) params.set("cursor", String(cursor));
      if (picked?.userId) params.set("userId", picked.userId);
      if (picked?.groupId) params.set("groupId", picked.groupId);
      const response = await fetch(`/api/creator?${params.toString()}`);
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as CreatorSearchResponse;
      setCreatorChoices(data.choices ?? []);
      setCreatorUserId(data.userId);
      setCreatorGroupId(data.groupId);
      setCreatorCursor(cursor);
      setCreatorTotal(data.total);
      setEntries(data.entries);
      setSelected(data.entries[0] ?? null);
      if (data.choices?.length) {
        setCreatorNote("Several creators match that name. Choose one to see their games.");
      } else if (data.creatorName) {
        const live = data.liveCapped
          ? `the first ${data.liveMatches} current games`
          : `${data.liveMatches} current ${data.liveMatches === 1 ? "game" : "games"}`;
        setCreatorNote(
          `${data.creatorName}: ${data.archiveMatches} archived ${data.archiveMatches === 1 ? "place" : "places"} and ${live}.`,
        );
        setSourceLabel(`Creator: ${data.creatorName}`);
      } else {
        setCreatorNote("No creator matched that name.");
      }
    } catch (err) {
      setEntries([]);
      setSelected(null);
      setCreatorChoices([]);
      setCreatorNote(null);
      setError(err instanceof Error ? err.message : "Creator search failed.");
    } finally {
      setLoading(false);
    }
  }

  async function lookupPlace(id = placeId) {
    const trimmed = id.trim();
    const resolved = parsePlaceRef(trimmed);
    if (!resolved) {
      setError("Enter a place ID, a games link, or an Item.aspx link.");
      return;
    }
    archiveStop.current = true;
    setScanningArchive(false);
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/lookup?ref=${encodeURIComponent(trimmed)}`);
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { entry: CatalogEntry };
      setSourceLabel(`Place ${resolved}`);
      setListPage(0);
      setNextStartId(null);
      setArchiveProgress(null);
      setArchiveCursor(null);
      setEntries([data.entry]);
      setSelected(data.entry);
      remember(data.entry);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lookup failed.");
    } finally {
      setLoading(false);
    }
  }

  async function runSearch() {
    const trimmed = query.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setError("Search with 2 to 80 characters.");
      return;
    }
    archiveStop.current = true;
    setScanningArchive(false);
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`);
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        entries: CatalogEntry[];
        archiveMatches?: number;
      };
      setSourceLabel(`Search: ${trimmed}`);
      setListPage(0);
      setSearchNote(
        data.archiveMatches
          ? `${data.archiveMatches} archived ${data.archiveMatches === 1 ? "name matches" : "names match"}. The first archived matches are included with the live results.`
          : null,
      );
      setNextStartId(null);
      setArchiveProgress(null);
      setArchiveCursor(null);
      setEntries(data.entries);
      setSelected(data.entries[0] ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed.");
    } finally {
      setLoading(false);
    }
  }

  async function readArchiveSearch(url: string): Promise<ArchiveSearchResponse> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(await readError(response));
    return (await response.json()) as ArchiveSearchResponse;
  }

  async function runArchiveSearch() {
    const trimmed = archiveQuery.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setError("Search the archive with a name, place ID, or Item.aspx link.");
      return;
    }
    archiveStop.current = false;
    setLoading(true);
    setScanningArchive(false);
    setArchiveCursor(null);
    setError(null);
    setNextStartId(null);
    setSourceLabel(`Archive: ${trimmed}`);
    setListPage(0);
    try {
      const first = await readArchiveSearch(
        `/api/archive-search?q=${encodeURIComponent(trimmed)}`,
      );
      setEntries(first.entries);
      setSelected(first.entries[0] ?? null);
      setArchiveCursor(first.nextCursor);
      setArchiveOffset(0);
      setArchiveTotal(first.totalMatches);
      setArchiveProgress(
        first.complete
          ? `${first.totalMatches} archived ${first.totalMatches === 1 ? "place" : "places"}`
          : `${first.entries.length} matched in ${first.scanned} of ${first.total} archived pages read so far`,
      );
    } catch (err) {
      setEntries([]);
      setSelected(null);
      setError(err instanceof Error ? err.message : "Archive search failed.");
    } finally {
      setLoading(false);
    }
  }

  async function loadArchivePage(offset: number) {
    const trimmed = archiveQuery.trim();
    if (trimmed.length < 2 || offset < 0) return;
    setLoading(true);
    setError(null);
    try {
      const page = await readArchiveSearch(
        `/api/archive-search?q=${encodeURIComponent(trimmed)}&offset=${offset}`,
      );
      setEntries(page.entries);
      setSelected(page.entries[0] ?? null);
      setArchiveOffset(offset);
      setArchiveTotal(page.totalMatches);
      setArchiveCursor(page.nextCursor);
      setArchiveProgress(
        `${page.totalMatches} archived ${page.totalMatches === 1 ? "place" : "places"}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Archive search failed.");
    } finally {
      setLoading(false);
    }
  }

  async function readMoreArchive() {
    const trimmed = archiveQuery.trim();
    if (archiveCursor == null || trimmed.length < 2) return;
    archiveStop.current = false;
    setScanningArchive(true);
    setError(null);
    try {
      let cursor: number | null = archiveCursor;
      const found = [...entries];
      const seen = new Set(found.map((entry) => entry.placeId));
      let pages = 0;
      while (cursor != null && !archiveStop.current && pages < 6) {
        const page = await readArchiveSearch(
          `/api/archive-search?q=${encodeURIComponent(trimmed)}&cursor=${cursor}`,
        );
        pages += 1;
        for (const entry of page.entries) {
          if (seen.has(entry.placeId)) continue;
          seen.add(entry.placeId);
          found.push(entry);
        }
        setEntries([...found]);
        setSelected((current) => current ?? found[0] ?? null);
        setArchiveCursor(page.nextCursor);
        setArchiveProgress(
          page.complete
            ? `Checked ${page.scanned} archived place pages, ${found.length} matched`
            : `Read ${page.scanned} of ${page.total} archived pages, ${found.length} matched`,
        );
        cursor = page.nextCursor;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Archive search failed.");
    } finally {
      setScanningArchive(false);
    }
  }

  async function runScan(from = startId) {
    const trimmedStart = from.trim();
    const trimmedCount = count.trim();
    if (!/^\d{1,15}$/.test(trimmedStart) || !/^\d{1,2}$/.test(trimmedCount)) {
      setError("Start ID and count must be positive whole numbers.");
      return;
    }
    archiveStop.current = true;
    setScanningArchive(false);
    setStartId(trimmedStart);
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startId: trimmedStart, count: trimmedCount }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        entries: CatalogEntry[];
        nextStartId: number;
      };
      setSourceLabel(`Scan from ${trimmedStart}`);
      setListPage(0);
      setArchiveProgress(null);
      setArchiveCursor(null);
      setEntries(data.entries);
      setSelected(data.entries.find((entry) => entry.status !== "missing") ?? data.entries[0] ?? null);
      setNextStartId(data.nextStartId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="classic-page">
      <div className="classic-shell flex min-w-0 flex-col gap-3">
      <Tabs
        value={tab}
        onValueChange={(value) => {
          const next = typeof value === "string" ? value : "browse";
          setTab(next);
          if (next === "browse") void loadBrowse(0);
        }}
      >
        <div className="classic-masthead">
          <header className="classic-banner">
            <h1>Vintage Catalog</h1>
            <Link href="/" aria-label="Vintage Catalog home">
              {/* The banner is a local file with the catalog name already drawn on it. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/banner.png"
                alt="Vintage Catalog, Classic Place Catalog"
                width={997}
                height={197}
              />
            </Link>
          </header>
          <div className="classic-nav">
            <TabsList className="h-auto w-full flex-wrap justify-center">
              <TabsTrigger value="browse">Browse</TabsTrigger>
              <span className="classic-nav-sep" aria-hidden="true">|</span>
              <TabsTrigger value="archive">Archive</TabsTrigger>
              <span className="classic-nav-sep" aria-hidden="true">|</span>
              <TabsTrigger value="lookup">Place or link</TabsTrigger>
              <span className="classic-nav-sep" aria-hidden="true">|</span>
              <TabsTrigger value="search">Search</TabsTrigger>
              <span className="classic-nav-sep" aria-hidden="true">|</span>
              <TabsTrigger value="creator">Creator</TabsTrigger>
              <span className="classic-nav-sep" aria-hidden="true">|</span>
              <TabsTrigger value="scan">Scan IDs</TabsTrigger>
            </TabsList>
          </div>
        </div>
        <div className="classic-home-panel">
        <div className="classic-toolbar">
          <p className="max-w-xl text-[12px] leading-5 text-[#333]">
            Page through the cached catalog, search archived and current names,
            and keep the finds on a list.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void loadClassics()}>
              Reload classic shelf
            </Button>
            <Button variant="outline" onClick={() => void loadStarters()}>
              Starter places
            </Button>
          </div>
        </div>

        <section className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-6">
          {(
            [
              ["Playing now", counts.playing],
              ["Page available", counts.listed],
              ["Unrated", counts.unrated],
              ["Restricted", counts.restricted],
              ["Gone from site", counts.gone],
              ["Missing", counts.missing],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="classic-count px-2 py-1">
              <span className="text-[11px] text-[#555]">{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </section>
        <TabsContent value="browse" className="pt-3">
          <form
            className="grid gap-2 sm:grid-cols-[1fr_8rem_5rem_7rem_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              setSourceLabel("Browse catalog");
    setListPage(0);
              void loadBrowse(0);
            }}
          >
            <Input
              value={browseQuery}
              onChange={(event) => setBrowseQuery(event.target.value)}
              aria-label="Search the cached catalog"
              placeholder="Name, creator, or place ID"
            />
            <Input
              value={browseCreator}
              onChange={(event) => setBrowseCreator(event.target.value)}
              aria-label="Creator"
              placeholder="Creator"
            />
            <Input
              value={browseYear}
              onChange={(event) => setBrowseYear(event.target.value)}
              aria-label="Created year"
              placeholder="Year"
              inputMode="numeric"
            />
            <select
              value={browseSort}
              onChange={(event) =>
                setBrowseSort(event.target.value === "visits" ? "visits" : "id")
              }
              aria-label="Sort catalog"
              className="h-8 border border-[#777] bg-white px-2 text-[12px]"
            >
              <option value="id">Place ID</option>
              <option value="visits">Visits</option>
            </select>
            <Button type="submit" disabled={loading}>
              Browse
            </Button>
          </form>
          <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={browseStarters}
              onChange={(event) => setBrowseStarters(event.target.checked)}
            />
            Starter places only
          </label>
          <p className="mt-2 text-xs text-muted-foreground">
            Page through the cached catalog. Names come from the archive index
            and the starter list. Live status, visits, and thumbnails are saved
            as places are checked. Status and year filters use places already
            checked, and the cache keeps filling in the background.
          </p>
          {cacheProgress ? (
            <p className="mt-2 text-xs text-muted-foreground">{cacheProgress}</p>
          ) : null}
        </TabsContent>
        <TabsContent value="archive" className="pt-3">
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              void runArchiveSearch();
            }}
          >
            <Input
              value={archiveQuery}
              onChange={(event) => setArchiveQuery(event.target.value)}
              aria-label="Search archived places"
              placeholder="Crossroads or http://www.roblox.com/Item.aspx?ID=2363917"
            />
            <Button type="submit" disabled={loading || scanningArchive}>
              Search archive
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={loading || scanningArchive || archiveCursor == null}
              onClick={() => void readMoreArchive()}
            >
              Read more pages
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!scanningArchive}
              onClick={() => {
                archiveStop.current = true;
              }}
            >
              Stop
            </Button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            Wayback lists old Item.aspx pages by address, not by title. This
            search reads those archived pages from 2006 to 2010 and matches the
            place name or creator. A place ID or old Item.aspx link is used only
            when that Item.aspx page is in the archive. The current Roblox page
            is /games/ with the place ID. If some titles are still unread, Read
            more pages continues through the rest.
          </p>
          {archiveProgress ? (
            <p className="mt-2 text-xs text-muted-foreground">{archiveProgress}</p>
          ) : null}
        </TabsContent>
        <TabsContent value="lookup" className="pt-3">
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              void lookupPlace();
            }}
          >
            <Input
              value={placeId}
              onChange={(event) => setPlaceId(event.target.value)}
              aria-label="Place ID or Roblox link"
              placeholder="1818 or https://www.roblox.com/games/1818"
            />
            <Button type="submit" disabled={loading}>
              Check place
            </Button>
          </form>
        </TabsContent>
        <TabsContent value="creator" className="pt-3">
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              void loadCreator(creatorQuery, 0);
            }}
          >
            <Input
              value={creatorQuery}
              onChange={(event) => setCreatorQuery(event.target.value)}
              aria-label="Creator name"
              placeholder="builderman"
            />
            <Button type="submit" disabled={loading}>
              Find games
            </Button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            Looks up a Roblox username or an archived creator name, then lists
            that creator&apos;s current games and the classic places saved under
            that name.
          </p>
          {creatorNote ? (
            <p className="mt-2 text-xs text-muted-foreground">{creatorNote}</p>
          ) : null}
          {creatorChoices.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {creatorChoices.map((choice) => (
                <Button
                  key={`${choice.kind}-${choice.name}`}
                  type="button"
                  variant="outline"
                  disabled={loading}
                  onClick={() =>
                    void loadCreator(choice.name, 0, {
                      userId: choice.userId,
                      groupId: choice.groupId,
                    })
                  }
                >
                  {choice.name}
                  {choice.archiveCount > 0 ? ` · ${choice.archiveCount} archived` : ""}
                </Button>
              ))}
            </div>
          ) : null}
        </TabsContent>
        <TabsContent value="search" className="pt-3">
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              void runSearch();
            }}
          >
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search Roblox"
              placeholder="Crossroads"
            />
            <Button type="submit" disabled={loading}>
              Search
            </Button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            Search finds current Roblox names and archived Item.aspx names
            together. The created year separates a 2007 original from a newer
            copy.
          </p>
          {searchNote ? (
            <p className="mt-2 text-xs text-muted-foreground">{searchNote}</p>
          ) : null}
        </TabsContent>
        <TabsContent value="scan" className="pt-3">
          <form
            className="grid gap-2 sm:grid-cols-[1fr_8rem_auto_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              void runScan();
            }}
          >
            <Input
              value={startId}
              onChange={(event) => setStartId(event.target.value)}
              inputMode="numeric"
              aria-label="Starting place ID"
            />
            <Input
              value={count}
              onChange={(event) => setCount(event.target.value)}
              inputMode="numeric"
              aria-label="How many IDs to scan"
            />
            <Button type="submit" disabled={loading}>
              Scan range
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={loading || nextStartId == null}
              onClick={() => {
                if (nextStartId == null) return;
                void runScan(String(nextStartId));
              }}
            >
              Next range
            </Button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            Scans up to 40 IDs at a time, starting from the original finder&apos;s
            early range. Missing IDs stay in the results so gaps are visible.
          </p>
        </TabsContent>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((item) => (
          <Button
            key={item.id}
            size="sm"
            variant="outline"
            aria-pressed={filter === item.id}
            onClick={() => {
              setFilter(item.id);
              setListPage(0);
            }}
          >
            {item.label}
          </Button>
        ))}
        <Button
          size="sm"
          variant="outline"
          disabled={visible.length === 0}
          onClick={addVisibleToList}
        >
          Add shown to list
        </Button>
      </div>

      {error ? (
        <div className="border border-[#a32020] bg-[#fff4f4] px-3 py-2 text-sm text-[#a32020]">
          {error}
        </div>
      ) : null}

      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(18rem,0.85fr)]">
        <section className="flex min-w-0 flex-col gap-3">
          <div ref={listAnchor} className="classic-panel-title flex min-w-0 items-baseline justify-between gap-3">
            <h2 className="min-w-0 truncate">{sourceLabel}</h2>
            <p className="shrink-0 text-xs font-normal text-[#333]">
              {loading
                ? "Checking the archive…"
                : scanningArchive
                  ? `${visible.length} shown, still reading`
                  : pageTotal > visible.length
                  ? `${pageStart}–${pageEnd} of ${pageTotal}`
                  : `${visible.length} shown`}
            </p>
          </div>
          {loading ? (
            <div className="grid gap-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <div
                  key={index}
                  className="h-20 animate-pulse border border-[#555] bg-[#eee]"
                />
              ))}
            </div>
          ) : null}
          {!loading && pageCount > 1 ? (
            <PlacePager
              label={`Page ${pageIndex + 1} of ${pageCount}`}
              page={pageIndex}
              pageCount={pageCount}
              disabled={loading}
              onPage={showPlacePage}
            />
          ) : null}
          {!loading && visible.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-sm text-muted-foreground">
                {scanningArchive
                  ? "No matching archived title yet. The search is still reading older Item.aspx pages."
                  : creatorChoices.length > 0
                    ? "Choose a creator above to see their games."
                    : "Nothing in this view. Try another archive name, a place ID, or a different filter."}
              </CardContent>
            </Card>
          ) : null}
          {!loading
            ? visible.map((entry) => (
                <div
                  key={entry.placeId}
                  className={`classic-row w-full min-w-0 px-2 py-2 text-left ${
                    selected?.placeId === entry.placeId ? "classic-row-selected" : ""
                  }`}
                >
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setSelected(entry)}
                      className="flex min-w-0 flex-1 gap-3 text-left"
                    >
                      {listThumbnail(entry) ? (
                        // Roblox CDN icons are remote and change often.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={listThumbnail(entry) ?? ""}
                          alt=""
                          className="size-16 border border-[#555] bg-white object-cover"
                        />
                      ) : (
                        <div className="flex size-16 items-center justify-center border border-[#555] bg-white text-[10px] text-[#555]">
                          No image
                        </div>
                      )}
                      <div className="min-w-0 flex-1 overflow-hidden">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-[13px] font-medium break-words">
                            {entry.name ?? `Place ${entry.placeId}`}
                          </p>
                          <Badge className={statusClass(entry.status)}>
                            {entry.statusLabel}
                          </Badge>
                          {entry.era === "original" ? (
                            <Badge variant="outline">2006–2009</Badge>
                          ) : null}
                          {entry.era === "later" ? (
                            <Badge variant="secondary">Later remake</Badge>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs break-words text-muted-foreground">
                          ID {entry.placeId}
                          {entry.creatorName ? ` · ${entry.creatorName}` : ""}
                          {notes[entry.placeId] ? ` · ${notes[entry.placeId]}` : ""}
                        </p>
                        <p className="mt-1 text-xs break-words text-muted-foreground">
                          {formatCount(entry.visits)} visits ·{" "}
                          {formatCount(entry.playing)} playing · updated{" "}
                          {formatDate(entry.updated)}
                        </p>
                      </div>
                    </button>
                    <Button
                      size="sm"
                      variant={savedIds.has(entry.placeId) ? "secondary" : "outline"}
                      disabled={savedIds.has(entry.placeId)}
                      onClick={() => addToList(entry)}
                    >
                      {savedIds.has(entry.placeId) ? "On list" : "Add"}
                    </Button>
                  </div>
                </div>
              ))
            : null}
          {!loading && pageCount > 1 ? (
            <PlacePager
              label={`Page ${pageIndex + 1} of ${pageCount}`}
              page={pageIndex}
              pageCount={pageCount}
              disabled={loading}
              onPage={showPlacePage}
            />
          ) : null}
        </section>

        <aside className="flex min-w-0 flex-col gap-3">
          <section className="classic-panel">
            <h2 className="classic-panel-title">
              {selected?.name ?? "Place record"}
            </h2>
            <div className="flex flex-col gap-3 p-3">
              {selected ? (
                <>
                  <div className="flex flex-col gap-3 sm:flex-row">
                    {selected.thumbnailUrl &&
                    !(
                      isPlaceholderIcon(selected.thumbnailUrl) &&
                      (selected.thumbnailWideUrl || selected.archiveThumbnailUrl)
                    ) ? (
                      // Roblox CDN icons are remote and change often.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={selected.thumbnailUrl}
                        alt=""
                        className="size-40 shrink-0 border border-[#555] bg-white object-cover"
                      />
                    ) : selected.thumbnailWideUrl || selected.archiveThumbnailUrl ? null : (
                      <div className="flex size-40 shrink-0 items-center justify-center border border-[#555] bg-white text-xs text-[#555]">
                        No image
                      </div>
                    )}
                    <div className="flex flex-wrap content-start gap-2">
                      <Badge className={statusClass(selected.status)}>
                        {selected.statusLabel}
                      </Badge>
                      {selected.createdYear ? (
                        <Badge variant="outline">Created {selected.createdYear}</Badge>
                      ) : null}
                    </div>
                  </div>
                  {selected.thumbnailWideUrl || selected.archiveThumbnailUrl ? (
                    // Larger place thumbnails come from Roblox or an archived Item.aspx page.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={selected.thumbnailWideUrl ?? selected.archiveThumbnailUrl ?? ""}
                      alt=""
                      className="h-auto w-full border border-[#555] bg-white object-contain"
                      onError={(event) => {
                        const image = event.currentTarget;
                        if (!image.dataset.retried) {
                          image.dataset.retried = "1";
                          const current = image.src;
                          image.src = "";
                          image.src = current;
                          return;
                        }
                        const fallback = selected.archiveThumbnailUrl;
                        if (fallback && image.src !== fallback) {
                          image.dataset.retried = "";
                          image.src = fallback;
                          return;
                        }
                        image.style.display = "none";
                      }}
                    />
                  ) : null}
                  {selected.goneReasons.length === 0 ? (
                    <p className="text-sm leading-6 text-muted-foreground">
                      {selected.statusDetail}
                    </p>
                  ) : null}
                  {selected.nameSource === "archive" ? (
                    <p className="text-xs text-muted-foreground">
                      The listed name comes from the archived Item.aspx page.
                    </p>
                  ) : null}
                  {selected.nameSource === "asset" ? (
                    <p className="text-xs text-muted-foreground">
                      The public games API hid this title. The name, creator,
                      and dates come from the place asset and universe records.
                    </p>
                  ) : null}
                  {selected.goneReasons.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-5 text-sm leading-6 text-muted-foreground">
                      {selected.goneReasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  ) : null}
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                    <dt className="text-muted-foreground">Place ID</dt>
                    <dd>
                      <Link href={`/places/${selected.placeId}`}>{selected.placeId}</Link>
                    </dd>
                    <dt className="text-muted-foreground">Universe</dt>
                    <dd>{selected.universeId ?? "—"}</dd>
                    <dt className="text-muted-foreground">Creator</dt>
                    <dd>
                      {selected.creatorName ? (
                        <button
                          type="button"
                          className="underline"
                          onClick={() => {
                            setTab("creator");
                            void loadCreator(selected.creatorName ?? "", 0);
                          }}
                        >
                          {selected.creatorName}
                        </button>
                      ) : (
                        "—"
                      )}
                    </dd>
                    <dt className="text-muted-foreground">Current name</dt>
                    <dd>{selected.currentName ?? "—"}</dd>
                    <dt className="text-muted-foreground">Archived name</dt>
                    <dd>{selected.archivedName ?? "—"}</dd>
                    <dt className="text-muted-foreground">Privacy</dt>
                    <dd>{selected.privacyType ?? "—"}</dd>
                    <dt className="text-muted-foreground">Universe active</dt>
                    <dd>
                      {selected.universeActive == null
                        ? "—"
                        : selected.universeActive
                          ? "Yes"
                          : "No"}
                    </dd>
                    <dt className="text-muted-foreground">Universe archived</dt>
                    <dd>
                      {selected.universeArchived == null
                        ? "—"
                        : selected.universeArchived
                          ? "Yes"
                          : "No"}
                    </dd>
                    <dt className="text-muted-foreground">Created</dt>
                    <dd>{formatDate(selected.created)}</dd>
                    <dt className="text-muted-foreground">Updated</dt>
                    <dd>{formatDate(selected.updated)}</dd>
                    <dt className="text-muted-foreground">Universe updated</dt>
                    <dd>{formatDate(selected.universeUpdated)}</dd>
                    <dt className="text-muted-foreground">Visits</dt>
                    <dd>{formatCount(selected.visits)}</dd>
                    <dt className="text-muted-foreground">Playing</dt>
                    <dd>{formatCount(selected.playing)}</dd>
                    <dt className="text-muted-foreground">Copying</dt>
                    <dd>
                      {selected.copyingAllowed == null
                        ? "—"
                        : selected.copyingAllowed
                          ? "Allowed"
                          : "Locked"}
                    </dd>
                    <dt className="text-muted-foreground">Playability</dt>
                    <dd className="break-words">
                      {selected.playabilityStatus ?? "—"}
                    </dd>
                  </dl>
                  {selected.description ? (
                    <p className="text-sm leading-6 break-words whitespace-pre-wrap text-muted-foreground">
                      {selected.description}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      disabled={savedIds.has(selected.placeId)}
                      onClick={() => addToList(selected)}
                    >
                      {savedIds.has(selected.placeId) ? "On list" : "Add to list"}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => void lookupPlace(selected.placeId)}
                    >
                      Recheck with archive
                    </Button>
                    <a
                      className="classic-link inline-flex h-8 items-center px-1 text-sm"
                      href={selected.robloxUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Roblox /games/ page
                    </a>
                    {selected.archive.available && selected.archive.url ? (
                      <a
                        className="classic-link inline-flex h-8 items-center px-1 text-sm"
                        href={selected.archive.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Archived Item.aspx
                      </a>
                    ) : null}
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Select a place to see its status, dates, and archive link.
                </p>
              )}
            </div>
          </section>

          <section className="classic-panel">
            <div className="classic-saved-head">
              <h2>Saved list</h2>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saved.length === 0}
                  onClick={exportList}
                >
                  Export
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={saved.length === 0}
                  onClick={() => saveList([])}
                >
                  Clear
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-2 p-3">
              {saved.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Add archived places here. The list stays in this browser, and
                  Export writes it as a text file.
                </p>
              ) : (
                saved.map((item) => (
                  <div
                    key={item.placeId}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 text-sm"
                  >
                    <button
                      type="button"
                      className="min-w-0 flex-1 break-words text-left hover:underline"
                      onClick={() => {
                        setPlaceId(item.placeId);
                        void lookupPlace(item.placeId);
                      }}
                    >
                      {item.name ?? `Place ${item.placeId}`}
                    </button>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {item.statusLabel}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => removeFromList(item.placeId)}
                    >
                      Remove
                    </Button>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="classic-panel">
            <h2 className="classic-panel-title">Recent checks</h2>
            <div className="flex flex-col gap-2 p-3">
              {history.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Place ID checks stay in this browser so you can see what you
                  already looked up.
                </p>
              ) : (
                history.map((item) => (
                  <button
                    key={`${item.placeId}-${item.checkedAt}`}
                    type="button"
                    className="flex items-center justify-between gap-2 px-2 py-1.5 text-left text-sm hover:bg-white"
                    onClick={() => {
                      setPlaceId(item.placeId);
                      void lookupPlace(item.placeId);
                    }}
                  >
                    <span className="truncate">
                      {item.name ?? `Place ${item.placeId}`}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {item.statusLabel}
                    </span>
                  </button>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>
        </div>
      </Tabs>
      </div>
    </div>
  );
}
