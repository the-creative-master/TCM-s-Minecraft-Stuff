# TCM's Minecraft Stuff

A tiny downloads site for my Minecraft mods and shaders — **Magik Wands**
(Fabric + NeoForge) and **Sonnet Shaders** (Iris), plus links straight to
CurseForge.

Plain HTML/CSS/JS. No build step, no framework, no tracking.

## Run it locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

A static server is required — opening `index.html` with `file://` blocks the
JSON fetch.

## How it's put together

```
index.html                     the whole page
css/styles.css                 styling (fonts are bundled in assets/fonts)
js/app.js                      renders project cards + the downloads table
data/projects.json             project & file metadata (single source of truth)
scripts/sync-curseforge.mjs    pulls fresh data/files from the CurseForge API
.github/workflows/             Pages deploy + weekly CurseForge sync
```

Project artwork and screenshots are loaded straight from the official
CurseForge CDN (`media.forgecdn.net`), so they always match the project pages.

## Downloads

Every download button points at the **official CurseForge-hosted file**, so
files are always the real, current release once that file is referenced.

If the `mods` GitHub Release exists (see below), `js/app.js` automatically
switches every button to the copy hosted in this repo's Releases instead — one
click, no CurseForge ad page in between.

## Refreshing the data / mirroring files

`.github/workflows/sync-mods.yml` runs weekly (or on demand):

1. validates the CurseForge API key,
2. re-reads both projects and rewrites `data/projects.json`,
3. downloads each release file and attaches it to a `mods` GitHub Release,
4. redeploys GitHub Pages if anything changed.

Enable it by adding a repository secret:

| Secret                | Where to get it                              |
| --------------------- | -------------------------------------------- |
| `CURSEFORGE_API_KEY`  | <https://console.curseforge.com/> (free key) |

GitHub hosts the mirror because CurseForge's CDN refuses datacenter IPs; the
runners are allowed through.

## Deploying

Push to `main` (or run the **Deploy site** workflow manually). One-time setup:
**Settings → Pages → Source: GitHub Actions**.

Projects on CurseForge: <https://www.curseforge.com/members/the_creative_master/projects>

Not affiliated with Mojang or Microsoft.
