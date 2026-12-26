# Vintage Catalog

This repository has evolved from the original 2006–2009 Roblox Vintage Game Finder Python script into **Vintage Catalog**, a Next.js web app deployed on Vercel at [https://vintage.nokaangel.dev](https://vintage.nokaangel.dev).

The original script and its README are preserved in [`legacy/`](legacy/). That 2025 finder walked early place IDs and wrote a text list of games created from 2006 to 2009. It assumed a found place was still a playable destination. After Roblox's maturity rules, many of those pages remain online while play access does not.

Vintage Catalog checks classic Roblox places and records what is still true about each one: still playing, page still listed, unrated, restricted, gone from the site, or missing.

This project is not affiliated with Roblox Corporation.

## Overview

- Status comes first. A place can still have a public page after it stops being playable.
- Creation year marks the era. A classic that was updated recently, such as Crossroads, stays in the catalog.
- Lookups use the endpoints that still respond: universe mapping, batched game metadata, thumbnails, and signed-out playability.
- Search finds current Roblox names and archived Item.aspx names together, then labels remakes by created year.
- Creator search lists a username's current games and the classic places stored under that creator name.
- Archive search reads Wayback copies of `Item.aspx` place pages captured from 2006 to 2010 and matches the archived name or creator.
- Item.aspx is shown only when that page is in the Wayback Machine. Roblox's current page is `/games/` plus the place ID.
- Gone from site means the place ID was found, but Roblox no longer publishes the game. The place record then reads the asset and universe records for the hidden name, creator, dates, privacy, and whether the universe is inactive. Missing means Roblox has no place for that ID.
- Found places can be added to a list that stays in the browser and can be exported as text.
- ID scans still cover the early range, 40 places at a time, and keep missing IDs visible.
- Each place links to its current `/games/` page. An archived Item.aspx link appears only when Wayback has that page.
- Results are JSON, and the web catalog keeps recent place checks in the browser.

The catalog reads the archive files in `data/` (`archive-places.json`, `archive-captures.json`, and `starter-places.json`) and can answer pages without a database.

## Local development

Requirements: Node.js 20+ and npm.

```bash
git clone https://github.com/NokaAngel/Roblox-Vintage-Game-Finder.git
cd Roblox-Vintage-Game-Finder
npm ci
npm run dev
```

Open the local URL printed by the dev server.

Useful scripts:

```bash
npm test        # archive fallback checks
npm run lint    # ESLint
npm run build   # production Next.js build, then optional Postgres migrations
npm start       # serve the production build
```

`npm run build` runs `next build` and then `node scripts/migrate.mjs`. If `DATABASE_URL` is unset, the migrate step prints `migrate: nothing to do` and exits successfully.

The page is rebuilt from the [24 July 2008 Roblox stylesheet](https://web.archive.org/web/20080724040450cs_/http://www.roblox.com/CSS/AllCSS.ashx): Comic Sans body text, a 900px column, the #6e99c9 navigation bar, white buttons that turn #6e99c9 on hover, and Item.aspx panel colors.

- **Browse** pages through the cached catalog, 24 places at a time. Names come from the archive index and the starter-place list. Live status, visits, and thumbnails are saved as places are checked, and the site keeps filling that cache in the background.
- **Archive** searches Wayback Machine copies of old `Item.aspx?ID=` pages. A search can page through every matching archived name. A name matches the archived title or creator. A place ID or Item.aspx link is accepted only when that Item.aspx page is in the archive. Add a result to the saved list.
- **Place or link** checks a place ID, a current `/games/` URL, or an old `Item.aspx?ID=` link. The Roblox link is the current `/games/` page. An Item.aspx link appears only when Wayback has that archived page. If Roblox no longer returns the public game record, the catalog reads the archived Item.aspx title when one exists.
- **Search** asks Roblox search and also matches archived names and renamed places already in the cache, then loads live metadata for the hits.
- **Creator** looks up a Roblox username or an archived creator name and lists that creator's current games together with the classic places saved under that name.
- **Scan IDs** walks a short range, starting at 1450 by default.
- **Classic shelf** loads a small set of early public places.
- **Starter places** lists starter place names recovered from early place IDs and archived Item.aspx pages, including Sandy Place, Doll Place, room_environment, Bulding Room, Happy Home in Robloxia, and Empty Baseplate.
- **Saved list** keeps chosen places in this browser. Export writes the list as a text file.
- Place records use the 512×512 icon when Roblox returns one. If Roblox has a real game thumbnail, the record shows the 768×432 image. Older places whose live thumbnail is only the default picture can still show the 420×230 thumbnail from an archived Item.aspx page.
- **About Us**, **Privacy Policy**, and **Terms of Service** are linked from the footer.

Wayback does not index archived page titles. `scripts/index-archive.py` reads the 2006–2010 Item.aspx captures and stores place titles in `data/archive-places.json`. A name search uses those titles. If some pages are still unread, the catalog says how many have been read, and Read more pages continues through the rest. Rerun the script to keep filling the title index.

## Optional Postgres (`DATABASE_URL`)

A database is optional. Without `DATABASE_URL`:

- Local `npm run dev` / `npm start` uses an in-process PGlite cache (`.pglite/` on disk in development).
- Vercel skips that local cache and still answers from archive JSON plus live Roblox checks.

Set `DATABASE_URL` to a Postgres connection string when you want checked place records to persist between visits and across serverless instances. `DATABASE_URL_UNPOOLED` is used for migrations when present; otherwise migrations use `DATABASE_URL`.

```bash
# example for local Postgres; do not commit real credentials
export DATABASE_URL="postgres://USER:PASSWORD@HOST:5432/DBNAME"
npm run build
```

On Vercel, add `DATABASE_URL` (and `DATABASE_URL_UNPOOLED` if your provider gives a separate unpooled URL) in the project environment variables. The production build applies the SQL files in `migrations/` when a database URL is available.

Never commit `.env` files. `.gitignore` already excludes `.env*`.

## Command line

Python 3.10+ is enough. The CLI uses the standard library.

```bash
python3 catalog.py --classics
python3 catalog.py --place 1818 --place 1451
python3 catalog.py --place "http://www.roblox.com/Item.aspx?ID=2363917"
python3 catalog.py --start 1450 --count 25 --out scan.json
```

## Vercel

Deploy this repository to Vercel, then add the domain `vintage.nokaangel.dev` to that project. Point the domain's DNS at Vercel with the record Vercel shows for the domain. After the GitHub pull request is merged to `main`, Vercel's Git integration can build and deploy the Next.js app.

Search engines can read `/robots.txt`, `/sitemap.xml`, and the place and creator pages under `/places/` and `/creators/`. Those pages use the archive index, so a crawler can index a classic place name without running a live Roblox check. A top search ranking is not guaranteed.

## Limits

Playability is checked without a Roblox login. "Page available" means public metadata still exists and the place is not marked unrated. Opening the place can still require an account. When the public games API hides a title, the catalog reads `economy.roblox.com` asset details and `develop.roblox.com` universe details. A one-universe games request can also hide a private place that the same API returns in a batch, so the catalog retries those lookups. Those records can show a private or inactive experience, with visits and dates when Roblox still returns them. The catalog does not download place files or bypass Roblox access rules.

## License

MIT. See [LICENSE](LICENSE).

## Original Python script

The original 2006–2009 Roblox Vintage Game Finder script and README are preserved in [`legacy/`](legacy/).
