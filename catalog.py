#!/usr/bin/env python3
"""Catalog classic Roblox places by live status.

This replaces the original place-ID walker. It batches metadata lookups,
records whether a place is playing, listed, unrated, restricted, or missing,
and writes JSON instead of a play-this text list.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

USER_AGENT = "VintageCatalog/1.0 (classic place catalog; public Roblox metadata only)"
CLASSICS = [
    "1818",
    "1451",
    "1525",
    "1526",
    "1501",
    "1578",
    "1552",
    "47324",
    "14403",
    "25415",
]


def fetch_json(url: str, timeout: int = 15):
    request = urllib.request.Request(
        url,
        headers={"Accept": "application/json", "User-Agent": USER_AGENT},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def parse_place_ref(value: str) -> str | None:
    trimmed = value.strip()
    if re.fullmatch(r"[1-9]\d{0,19}", trimmed):
        return trimmed
    candidate = trimmed
    if not re.match(r"https?://", candidate, re.I):
        if candidate.lower().startswith(("www.", "roblox.com", "item.aspx")):
            candidate = "https://" + candidate
        else:
            return None
    parsed = urllib.parse.urlparse(candidate)
    host = (parsed.hostname or "").lower()
    if host not in {"roblox.com", "www.roblox.com", "item.aspx"}:
        return None
    query = urllib.parse.parse_qs(parsed.query)
    path = parsed.path.rstrip("/")
    if path.lower().endswith("/item.aspx") or path.lower() == "/item.aspx" or host == "item.aspx":
        for key in ("ID", "id", "Id"):
            values = query.get(key) or []
            if values and re.fullmatch(r"[1-9]\d{0,19}", values[0]):
                return values[0]
        return None
    match = re.match(r"^/games/(\d{1,20})(?:/|$)", path, re.I)
    if match:
        return match.group(1)
    return None


def universe_id(place_id: str) -> str | None:
    data = fetch_json(f"https://apis.roblox.com/universes/v1/places/{place_id}/universe")
    value = data.get("universeId")
    return str(value) if value else None


def chunks(items, size):
    for index in range(0, len(items), size):
        yield items[index : index + size]


def games_by_universe(universe_ids):
    found = {}

    def read(group):
        data = fetch_json(
            "https://games.roblox.com/v1/games?universeIds=" + ",".join(group)
        )
        rows = data.get("data", [])
        batch = {}
        for index, row in enumerate(rows):
            row_id = str(row.get("id") or "")
            if row_id and row_id != "0":
                batch[row_id] = row
            elif index < len(group):
                batch[group[index]] = row
        return batch

    for group in chunks(universe_ids, 50):
        found.update(read(group))

    hidden = []
    for universe_id in universe_ids:
        game = found.get(universe_id)
        if not game or game.get("name") == "[TITLE UNAVAILABLE]" or str(game.get("created") or "").startswith("0001-"):
            hidden.append(universe_id)
    if hidden:
        pad = "1525" if "13058" in hidden else "13058"
        recovered = read(hidden + [pad])
        for universe_id in hidden:
            game = recovered.get(universe_id)
            if game and game.get("name") != "[TITLE UNAVAILABLE]":
                found[universe_id] = game
    return found


def playability_by_universe(universe_ids):
    found = {}
    for group in chunks(universe_ids, 50):
        rows = fetch_json(
            "https://games.roblox.com/v1/games/multiget-playability-status?universeIds="
            + ",".join(group)
        )
        for row in rows:
            found[str(row.get("universeId"))] = row
    return found


def classify(game, playability):
    if not game:
        return "missing", "Missing"
    if game.get("isContentRestricted") is True:
        return "restricted", "Restricted"
    status = (playability or {}).get("playabilityStatus")
    if status == "ContextualPlayabilityUnrated":
        return "unrated", "Unrated"
    if status and status not in {"GuestProhibited", "Playable"} and playability.get("isPlayable") is False:
        return "restricted", "Restricted"
    if (game.get("playing") or 0) > 0 or status == "Playable":
        return "playing", "Playing now"
    return "listed", "Page available"


def catalog(place_ids):
    checked_at = datetime.now(timezone.utc).isoformat()
    resolved = []
    for place_id in place_ids:
        try:
            resolved.append((place_id, universe_id(place_id)))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            resolved.append((place_id, None))
        time.sleep(0.05)

    universe_ids = [uid for _, uid in resolved if uid]
    games = games_by_universe(universe_ids) if universe_ids else {}
    playability = playability_by_universe(universe_ids) if universe_ids else {}

    entries = []
    for place_id, uid in resolved:
        game = games.get(uid) if uid else None
        unavailable = bool(
            game
            and (
                game.get("name") == "[TITLE UNAVAILABLE]"
                or str(game.get("created") or "").startswith("0001-")
            )
        )
        if unavailable:
            game = None
        if unavailable and uid:
            status, label = "gone", "Gone from site"
        else:
            status, label = classify(game, playability.get(uid) if uid else None)
        asset = None
        universe = None
        try:
            asset = fetch_json(f"https://economy.roblox.com/v2/assets/{place_id}/details")
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            asset = None
        if uid:
            try:
                universe = fetch_json(f"https://develop.roblox.com/v1/universes/{uid}")
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
                universe = None
        place_asset = asset if isinstance(asset, dict) and asset.get("AssetTypeId") == 9 else None
        created = (game or {}).get("created") or (place_asset or {}).get("Created")
        year = int(created[:4]) if created else None
        privacy = (universe or {}).get("privacyType") if isinstance(universe, dict) else None
        active = (universe or {}).get("isActive") if isinstance(universe, dict) else None
        archived = (universe or {}).get("isArchived") if isinstance(universe, dict) else None
        reasons = []
        if status != "missing" and (privacy == "Private" or active is False):
            status, label = "gone", "Gone from site"
        if status == "gone":
            reasons.append("Roblox does not present this experience as a normal public game page.")
            if privacy == "Private":
                reasons.append("The universe record says the experience is Private.")
            elif privacy and privacy != "Public":
                reasons.append(f"The universe privacy is {privacy}.")
            if active is False:
                reasons.append("The universe record says the experience is inactive.")
            if archived is True:
                reasons.append("The universe record says the experience is archived.")
        entries.append(
            {
                "placeId": place_id,
                "universeId": uid,
                "name": (game or {}).get("name") or (place_asset or {}).get("Name") or (universe or {}).get("name"),
                "creator": ((game or {}).get("creator") or {}).get("name")
                or ((place_asset or {}).get("Creator") or {}).get("Name")
                or (universe or {}).get("creatorName"),
                "description": (game or {}).get("description")
                or (place_asset or {}).get("Description")
                or (universe or {}).get("description"),
                "privacyType": privacy,
                "universeActive": active,
                "universeArchived": archived,
                "goneReasons": reasons,
                "created": created,
                "updated": (game or {}).get("updated") or (place_asset or {}).get("Updated"),
                "visits": (game or {}).get("visits"),
                "playing": (game or {}).get("playing"),
                "copyingAllowed": (game or {}).get("copyingAllowed"),
                "playabilityStatus": (playability.get(uid) or {}).get("playabilityStatus")
                if uid
                else None,
                "status": status,
                "statusLabel": label,
                "era": "original" if year and 2006 <= year <= 2009 else ("later" if year else "unknown"),
                "robloxUrl": f"https://www.roblox.com/games/{place_id}",
                "archiveUrl": f"https://web.archive.org/web/*/http://www.roblox.com/Item.aspx?ID={place_id}",
                "checkedAt": checked_at,
            }
        )
    return entries


def main():
    parser = argparse.ArgumentParser(description="Catalog classic Roblox place status.")
    parser.add_argument(
        "--place",
        action="append",
        help="Place ID, games link, or Item.aspx link. Repeatable.",
    )
    parser.add_argument("--start", type=int, default=1450, help="First place ID for a scan.")
    parser.add_argument("--count", type=int, default=0, help="How many IDs to scan, max 40.")
    parser.add_argument("--classics", action="store_true", help="Check the built-in classic shelf.")
    parser.add_argument("--out", default="catalog.json", help="JSON output path.")
    args = parser.parse_args()

    place_ids = []
    if args.classics or (not args.place and args.count == 0):
        place_ids.extend(CLASSICS)
    if args.place:
        for value in args.place:
            parsed = parse_place_ref(value)
            if not parsed:
                parser.error(f"Could not read a place ID from {value}")
            place_ids.append(parsed)
    if args.count:
        if args.count < 1 or args.count > 40:
            parser.error("--count must be between 1 and 40")
        place_ids.extend(str(args.start + offset) for offset in range(args.count))

    # Keep order, drop duplicates.
    ordered = list(dict.fromkeys(place_ids))
    entries = catalog(ordered)
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump({"checkedAt": datetime.now(timezone.utc).isoformat(), "entries": entries}, handle, indent=2)
        handle.write("\n")

    for entry in entries:
        name = entry["name"] or "(no public record)"
        print(f"{entry['placeId']:>8}  {entry['statusLabel']:<16}  {name}")
    print(f"Wrote {len(entries)} records to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
