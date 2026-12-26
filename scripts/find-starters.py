#!/usr/bin/env python3
"""Find surviving Roblox starter place names.

Early starter places were copied onto new accounts and often kept the
template name. Most of those Item.aspx pages were never archived, so this
script reads public place metadata for early IDs and keeps the names that
still match a starter template.
"""

from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT = DATA / "starter-places.json"
ARCHIVE = DATA / "archive-places.json"

USER_AGENT = "VintageCatalog/1.0 (classic place catalog; public Roblox metadata only)"
SCAN_FROM = 1
SCAN_TO = 3000
WORKERS = 3

STARTER_NAME = re.compile(
    r"^(?:"
    r"sandy place|"
    r"classic place|"
    r"doll ?7?place|"
    r"room_environment(?:_blue)?|"
    r"room environment(?: blue)?|"
    r"bulding room|"
    r"building room|"
    r"happy home in robloxia|"
    r"classic: happy home in robloxia|"
    r"empty baseplate|"
    r"ground environment|"
    r"brickyard(?: v\d+)?|"
    r".*starter place.*"
    r")$",
    re.I,
)

KNOWN = {
    "1507": "2006 room starter",
    "1524": "2006 doll starter",
    "1525": "2006 sandy starter",
    "1526": "2006 classic starter",
    "1527": "2006 brickyard",
    "1557": "2006 doll starter copy",
    "1645": "2006 building-room starter",
    "2145": "Public copy of the 2006 starter map",
    "8879": "Public copy of the 2006 starter place",
    "65033": "Happy Home in Robloxia template",
    "65036": "Empty Baseplate template",
}


def fetch_json(url: str, timeout: int = 20):
    request = urllib.request.Request(
        url,
        headers={"Accept": "application/json", "User-Agent": USER_AGENT},
    )
    last_error = None
    for attempt in range(5):
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return json.loads(response.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as error:
            last_error = error
            if error.code in {429, 500, 502, 503, 504}:
                time.sleep(1.5 * (attempt + 1))
                continue
            if error.code == 404:
                return None
            raise
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
            last_error = error
            time.sleep(1.2 * (attempt + 1))
    raise RuntimeError(f"{url} failed: {last_error}")


def universe_id(place_id: str) -> str | None:
    data = fetch_json(f"https://apis.roblox.com/universes/v1/places/{place_id}/universe")
    if not isinstance(data, dict) or data.get("universeId") in (None, ""):
        return None
    return str(data["universeId"])


def asset_details(place_id: str) -> dict | None:
    data = fetch_json(f"https://economy.roblox.com/v2/assets/{place_id}/details")
    return data if isinstance(data, dict) else None


def game_name(universe: str) -> tuple[str | None, str | None]:
    data = fetch_json(f"https://games.roblox.com/v1/games?universeIds={universe}")
    rows = data.get("data") if isinstance(data, dict) else None
    if not rows:
        return None, None
    game = rows[0]
    name = game.get("name")
    creator = (game.get("creator") or {}).get("name")
    if not name or name == "[TITLE UNAVAILABLE]":
        return None, creator
    return name, creator


def inspect_place(place_id: str) -> dict | None:
    universe = universe_id(place_id)
    if not universe:
        return None
    name, creator = game_name(universe)
    created = None
    asset = None
    if not name or place_id in KNOWN:
        asset = asset_details(place_id)
        if asset and asset.get("AssetTypeId") == 9:
            name = name or asset.get("Name")
            creator = creator or (asset.get("Creator") or {}).get("Name")
            created = asset.get("Created")
    if not name:
        return None
    starter = bool(STARTER_NAME.match(name.strip())) or place_id in KNOWN
    if not starter:
        return None
    return {
        "placeId": place_id,
        "universeId": universe,
        "name": name,
        "creatorName": creator,
        "created": created,
        "source": "live",
        "note": KNOWN.get(place_id) or "Starter place name still on Roblox",
    }


def archive_matches() -> list[dict]:
    if not ARCHIVE.exists():
        return []
    rows = json.loads(ARCHIVE.read_text()).get("places") or []
    found = []
    for row in rows:
        name = (row.get("name") or "").strip()
        if not name or not STARTER_NAME.match(name):
            continue
        found.append(
            {
                "placeId": str(row["placeId"]),
                "universeId": None,
                "name": name,
                "creatorName": row.get("creatorName"),
                "created": None,
                "source": "archive",
                "note": "Starter place name from an archived Item.aspx page",
            }
        )
    return found


def main() -> None:
    found: dict[str, dict] = {}
    place_ids = [str(place_id) for place_id in range(SCAN_FROM, SCAN_TO + 1)]
    checked = 0
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        futures = {pool.submit(inspect_place, place_id): place_id for place_id in place_ids}
        for future in as_completed(futures):
            checked += 1
            place_id = futures[future]
            try:
                row = future.result()
            except Exception as error:
                print(f"fail {place_id}: {error}", flush=True)
                row = None
            if row:
                found[row["placeId"]] = row
                print(f"found {row['placeId']} {row['name']} ({row['creatorName']})", flush=True)
            if checked % 100 == 0:
                print(f"checked {checked}/{len(place_ids)} kept {len(found)}", flush=True)

    for place_id, note in KNOWN.items():
        if place_id in found:
            found[place_id]["note"] = note
            continue
        try:
            row = inspect_place(place_id)
        except Exception as error:
            print(f"known fail {place_id}: {error}", flush=True)
            row = None
        if row:
            row["note"] = note
            found[place_id] = row
            print(f"found {row['placeId']} {row['name']} ({row['creatorName']})", flush=True)

    for row in archive_matches():
        current = found.get(row["placeId"])
        if current:
            if current.get("source") == "live":
                current["archiveName"] = row["name"]
            continue
        found[row["placeId"]] = row
        print(f"archive {row['placeId']} {row['name']}", flush=True)

    places = sorted(found.values(), key=lambda row: int(row["placeId"]))
    OUT.write_text(
        json.dumps(
            {
                "checkedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "from": SCAN_FROM,
                "to": SCAN_TO,
                "places": places,
            },
            indent=2,
        )
        + "\n"
    )
    print(f"wrote {len(places)} starter places to {OUT}", flush=True)


if __name__ == "__main__":
    main()
