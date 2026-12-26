#!/usr/bin/env python3
"""Build a title index of archived Roblox Item.aspx place pages.

Wayback's CDX index lists captures by URL, not by page title. This script
collects the latest 2006-2010 capture of each plain Item.aspx?ID= page, then
reads that snapshot's title so the catalog can search archived place names.
"""

from __future__ import annotations

import html
import json
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
CAPTURES_PATH = DATA / "archive-captures.json"
PLACES_PATH = DATA / "archive-places.json"
PROGRESS_PATH = DATA / "archive-index-progress.json"
SKIPPED_PATH = DATA / "archive-skipped.json"

FROM_YEAR = "2006"
TO_YEAR = "2010"
USER_AGENT = "Mozilla/5.0"
PLAIN_ITEM = re.compile(
    r"^https?://(?:www\.)?roblox\.com(?::80)?/Item\.aspx\?ID=(\d+)$",
    re.I,
)
TITLE_RE = re.compile(r"<title>(.*?)</title>", re.I | re.S)
PLACES_TITLE = re.compile(r"^(.+?) by (.+?) - ROBLOX Places$", re.I)
FREE_GAME_TITLE = re.compile(r"^(.+?), a Free Game by (.+?) - ROBLOX\b", re.I)


def fetch_json(url: str, timeout: int = 70):
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8", "replace"))


def cdx_page(page: int):
    params = {
        "url": "www.roblox.com/Item.aspx?ID=*",
        "from": FROM_YEAR,
        "to": TO_YEAR,
        "filter": "statuscode:200",
        "fl": "original,timestamp",
        "output": "json",
        "page": str(page),
    }
    url = "https://web.archive.org/cdx/search/cdx?" + urllib.parse.urlencode(params)
    last_error = None
    for attempt in range(4):
        try:
            rows = fetch_json(url)
            return rows[1:] if isinstance(rows, list) and rows else []
        except urllib.error.HTTPError as error:
            # Wayback returns 400 once the page number is past the last CDX page.
            if error.code == 400:
                return []
            last_error = error
            time.sleep(2 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
            last_error = error
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"CDX page {page} failed: {last_error}")


def latest_captures() -> list[dict[str, str]]:
    latest: dict[str, dict[str, str]] = {}
    for page in range(0, 80):
        rows = cdx_page(page)
        if not rows:
            break
        kept = 0
        for original, timestamp in rows:
            match = PLAIN_ITEM.match(original)
            if not match or not re.fullmatch(r"\d{14}", timestamp):
                continue
            place_id = match.group(1)
            if place_id == "0":
                continue
            current = latest.get(place_id)
            if current is None or timestamp > current["timestamp"]:
                latest[place_id] = {
                    "placeId": place_id,
                    "timestamp": timestamp,
                    "original": original,
                }
                kept += 1
        print(f"cdx page {page}: {len(rows)} rows, {len(latest)} places", flush=True)
        if kept == 0 and page > 0 and len(rows) < 10:
            break
    captures = sorted(latest.values(), key=lambda row: int(row["placeId"]))
    return captures


def parse_title(raw: str) -> tuple[str | None, str | None]:
    title = html.unescape(re.sub(r"\s+", " ", raw)).strip()
    places = PLACES_TITLE.match(title)
    if places:
        return places.group(1).strip(), places.group(2).strip()
    free_game = FREE_GAME_TITLE.match(title)
    if free_game:
        return free_game.group(1).strip(), free_game.group(2).strip()
    return None, None


def read_title(capture: dict[str, str]) -> tuple[str, dict[str, str] | None]:
    snapshot = (
        f"https://web.archive.org/web/{capture['timestamp']}id_/{capture['original']}"
    )
    for attempt in range(3):
        try:
            html_text = subprocess.check_output(
                ["curl", "-sSL", "--max-time", "20", "-A", USER_AGENT, "--", snapshot],
                timeout=25,
                stderr=subprocess.DEVNULL,
            ).decode("utf-8", "replace")
        except (subprocess.SubprocessError, OSError):
            time.sleep(1 + attempt)
            continue
        match = TITLE_RE.search(html_text)
        if not match:
            time.sleep(1 + attempt)
            continue
        title = html.unescape(re.sub(r"\s+", " ", match.group(1))).strip()
        # A blocked or redirected snapshot is not evidence that the item is gone.
        if (
            not title
            or title == "Wayback Machine"
            or title.startswith("ROBLOX: A FREE Virtual World-Building Game")
            or "Temporarily Offline" in title
        ):
            if attempt == 0:
                time.sleep(0.5)
                continue
            return "fail", None
        name, creator = parse_title(title)
        if not name:
            return "skip", None
        return "place", {
            "placeId": capture["placeId"],
            "name": name,
            "creatorName": creator or "",
            "timestamp": capture["timestamp"],
            "original": capture["original"],
        }
    return "fail", None


def write_json(path: Path, payload) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    tmp.replace(path)


def load_skipped() -> set[str]:
    if not SKIPPED_PATH.exists():
        return set()
    payload = json.loads(SKIPPED_PATH.read_text())
    return {str(item) for item in payload.get("placeIds", [])}


def load_places() -> dict[str, dict[str, str]]:
    if not PLACES_PATH.exists():
        return {}
    payload = json.loads(PLACES_PATH.read_text())
    places = payload.get("places", payload if isinstance(payload, list) else [])
    found = {}
    for row in places:
        if isinstance(row, dict) and row.get("placeId") and row.get("name"):
            found[str(row["placeId"])] = row
    return found


def main() -> None:
    DATA.mkdir(exist_ok=True)
    if CAPTURES_PATH.exists():
        captures = json.loads(CAPTURES_PATH.read_text())["captures"]
        print(f"loaded {len(captures)} captures", flush=True)
    else:
        captures = latest_captures()
        write_json(
            CAPTURES_PATH,
            {
                "from": int(FROM_YEAR),
                "to": int(TO_YEAR),
                "captures": captures,
            },
        )
        print(f"wrote {len(captures)} captures", flush=True)

    places = load_places()
    skipped = load_skipped()
    pending = [
        capture
        for capture in captures
        if capture["placeId"] not in places and capture["placeId"] not in skipped
    ]
    print(f"{len(places)} titles already indexed, {len(pending)} remaining", flush=True)

    failed_captures: list[dict[str, str]] = []

    def index_batch(batch: list[dict[str, str]], label: str) -> None:
        done = 0
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = {pool.submit(read_title, capture): capture for capture in batch}
            for future in as_completed(futures):
                capture = futures[future]
                done += 1
                try:
                    status, row = future.result()
                except Exception:
                    status, row = "fail", None
                if status == "place" and row:
                    places[row["placeId"]] = row
                elif status == "skip":
                    skipped.add(capture["placeId"])
                elif label == "first":
                    failed_captures.append(capture)
                if done % 25 == 0 or done == len(batch):
                    ordered = [places[key] for key in sorted(places, key=int)]
                    write_json(
                        PLACES_PATH,
                        {
                            "from": int(FROM_YEAR),
                            "to": int(TO_YEAR),
                            "complete": False,
                            "places": ordered,
                        },
                    )
                    write_json(SKIPPED_PATH, {"placeIds": sorted(skipped, key=int)})
                    write_json(
                        PROGRESS_PATH,
                        {
                            "indexed": len(places),
                            "skipped": len(skipped),
                            "failed": len(failed_captures),
                            "checked": done,
                            "remaining": len(batch) - done,
                            "total": len(captures),
                            "pass": label,
                        },
                    )
                    print(
                        f"{label}: titles {len(places)} indexed, {len(skipped)} skipped, {done}/{len(batch)} checked",
                        flush=True,
                    )

    index_batch(pending, "first")
    retry = [capture for capture in failed_captures if capture["placeId"] not in places]
    if retry:
        print(f"retrying {len(retry)} unread pages", flush=True)
        index_batch(retry, "retry")

    ordered = [places[key] for key in sorted(places, key=int)]
    write_json(
        PLACES_PATH,
        {
            "from": int(FROM_YEAR),
            "to": int(TO_YEAR),
            "complete": True,
            "places": ordered,
        },
    )
    print(f"done: {len(ordered)} titled places", flush=True)


if __name__ == "__main__":
    main()
