#!/usr/bin/env node
/**
 * Pull this account's CurseForge projects and their files into
 * data/projects.json, and optionally download the actual release files
 * into dist/files/ so they can be attached to a GitHub Release.
 *
 * Runs in GitHub Actions (see .github/workflows/sync-mods.yml) because the
 * CurseForge CDN blocks datacenter IP ranges — GitHub's runners are let in.
 *
 * Env vars:
 *   CURSEFORGE_API_KEY  required — https://console.curseforge.com/
 *   CF_AUTHOR           default "the_creative_master"
 *   CF_GAME_ID          default 432 (Minecraft)
 *   SITE_MC             default "26.3"
 *   DOWNLOAD_FILES      "1" to fetch release files into dist/files
 *   OUT_JSON            default data/projects.json
 *
 * Manual overrides (copy, gallery order, etc.) live in the script's
 * PROJECT_OVERRIDES map so re-syncs never clobber hand-written copy.
 */

import fs from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const API = "https://api.curseforge.com/v1";
const KEY = process.env.CURSEFORGE_API_KEY;
const AUTHOR = process.env.CF_AUTHOR || "the_creative_master";
const GAME_ID = Number(process.env.CF_GAME_ID || 432);
const SITE_MC = process.env.SITE_MC || "26.3";
const DO_DOWNLOAD = process.env.DOWNLOAD_FILES === "1";
const OUT_JSON = process.env.OUT_JSON || "data/projects.json";
const FILES_DIR = "dist/files";

if (!KEY) {
  console.error("CURSEFORGE_API_KEY is not set — add it as a repository secret.");
  process.exit(1);
}

const CLASS_SLUG = { 6: "mc-mods", 6552: "shaders" };

/** Hand-written content per project, keyed by CurseForge slug. */
const PROJECT_OVERRIDES = {
  "magik-wands": {
    description:
      "A survival magic mod that adds 20 craftable wands — TNT, withers, ender dragons, lightning. Every wand has to be earned through a full progression chain first.",
    highlight: []
  },
  "sonnet-shaders": {
    description:
      "A lightweight Iris shader pack with real dynamic shadows, clear reflective water and warm lighting — while the vanilla sky and clouds stay exactly as you remember them.",
    highlight: []
  }
};

const headers = { Accept: "application/json", "x-api-key": KEY };

async function api(pathname, params = {}) {
  const url = new URL(API + pathname);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`${res.status} ${res.statusText} for ${url.pathname}`);
  }
  return res.json();
}

const fmtKB = (bytes) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${(bytes / 1024).toFixed(1)} KB`;

const isoDate = (s) => String(s || "").slice(0, 10);

function fileKind(name) {
  return /\.jar$/i.test(name) ? "jar" : "zip";
}

function assetId(url) {
  try {
    return Number(new URL(url).pathname.split("/").pop()) || 0;
  } catch {
    return 0;
  }
}

/** Old CurseForge download URL -> mediafilez CDN URL, using the file id. */
function cdnFor(file) {
  const id = file.id;
  const name = encodeURIComponent(file.fileName).replace(/%2F/gi, "/");
  return `https://mediafilez.forgecdn.net/files/${String(id).slice(0, 4)}/${String(
    id
  ).slice(4)}/${name}`;
}

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${res.status} for ${url}`);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
  const stat = await fs.stat(dest);
  return stat.size;
}

async function main() {
  // 1. Find the author's projects.
  const search = await api("/mods/search", {
    gameId: GAME_ID,
    author: AUTHOR,
    pageSize: 50
  });
  const found = search.data || [];
  if (!found.length) throw new Error(`No projects found for author "${AUTHOR}"`);

  const projects = [];
  const downloads = [];

  for (const mod of found) {
    const slug = mod.slug;
    const override = PROJECT_OVERRIDES[slug] || {};

    // 2. Every file, newest first.
    const filesRes = await api(`/mods/${mod.id}/files`, { pageSize: 200 });
    const files = (filesRes.data || []).sort(
      (a, b) => new Date(b.fileDate) - new Date(a.fileDate)
    );
    if (!files.length) continue;

    // 3. Gallery screenshots (real CurseForge images; no generated art).
    let gallery = [];
    try {
      const shots = await api(`/mods/${mod.id}/screenshots`);
      gallery = (shots.data || []).map((s) => ({
        src: s.thumbnailUrl || s.url,
        alt: s.title || `${mod.name} screenshot`
      }));
    } catch {
      /* some project types have no gallery endpoint */
    }

    const primaryFile = files[0];
    const loaders = [...new Set(files.flatMap((f) => f.gameVersions.filter(isLoader)))];
    const mcVersions = [...new Set(files.flatMap((f) => f.gameVersions.filter(isMc)))];
    const logoMode = gallery.length === 0;

    const entry = {
      id: slug,
      slug,
      cfId: mod.id,
      kind: mod.classId === 6552 ? "shader" : "mod",
      kindLabel: mod.classId === 6552 ? "Shader pack" : "Mod",
      name: mod.name,
      tagline: override.tagline || extractTagline(mod.summary),
      blurb: override.description || stripHtml(mod.summary),
      version: primaryFile.displayName || primaryFile.fileName,
      mc: mcVersions.length ? mcVersions : [SITE_MC],
      loaders: loaders.length ? loaders : ["Iris"],
      size: fmtKB(primaryFile.fileLength),
      downloads: mod.downloadCount,
      released: isoDate(primaryFile.fileDate),
      requires: override.requires || "",
      links: {
        curseforge: `https://www.curseforge.com/minecraft/${CLASS_SLUG[mod.classId] || "mc-mods"}/${slug}`,
        files: `https://www.curseforge.com/minecraft/${CLASS_SLUG[mod.classId] || "mc-mods"}/${slug}/files/all`
      },
      images: {
        logo: mod.logo ? mod.logo.url : "",
        logoThumb: mod.logo ? mod.logo.thumbnailUrl : "",
        logoMode,
        cover: logoMode ? (mod.logo ? mod.logo.url : "") : gallery[0].src,
        gallery
      },
      sections: override.sections || [],
      files: files.map((f) => ({
        id: `${slug}-${f.id}`,
        cfFileId: f.id,
        name: f.fileName,
        version: f.displayName || f.fileName,
        kind: fileKind(f.fileName),
        size: fmtKB(f.fileLength),
        uploaded: isoDate(f.fileDate),
        downloads: f.downloadCount,
        mc: f.gameVersions.filter(isMc),
        loaders: f.gameVersions.filter(isLoader),
        cdn: f.downloadUrl || cdnFor(f),
        page: `https://www.curseforge.com/minecraft/${CLASS_SLUG[mod.classId] || "mc-mods"}/${slug}/download/${f.id}`,
        notes: /\.jar$/i.test(f.fileName) ? "Universal jar — Fabric or NeoForge." : "Drop the zip into shaderpacks/."
      }))
    };

    projects.push(entry);

    // 4. Optionally fetch the actual files for the GitHub Release mirror.
    if (DO_DOWNLOAD) {
      for (const f of files) {
        const dest = path.join(FILES_DIR, f.fileName);
        try {
          const bytes = await download(f.downloadUrl || cdnFor(f), dest);
          console.log(`  ↓ ${f.fileName} (${fmtKB(bytes)})`);
          downloads.push({ name: f.fileName, path: dest });
        } catch (err) {
          console.warn(`  ! ${f.fileName}: ${err.message}`);
        }
      }
    }
  }

  // Sort projects: mods first, then by release date.
  projects.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "mod" ? -1 : 1));

  const existing = JSON.parse(await fs.readFile(OUT_JSON, "utf8").catch(() => "{}"));
  const site = {
    ...(existing.site || {}),
    cfTotalDownloads: projects.reduce((n, p) => n + (p.downloads || 0), 0),
    updated: new Date().toISOString().slice(0, 10)
  };

  await fs.writeFile(
    OUT_JSON,
    JSON.stringify({ site, projects }, null, 2) + "\n"
  );
  console.log(`Wrote ${OUT_JSON} — ${projects.length} projects.`);

  // Manifest the workflow turns into release assets.
  if (DO_DOWNLOAD && downloads.length) {
    await fs.writeFile(
      "dist/downloads.json",
      JSON.stringify(downloads, null, 2) + "\n"
    );
  }
}

function isLoader(v) {
  return ["Fabric", "Forge", "NeoForge", "Quilt", "Iris", "OptiFine"].includes(v);
}
function isMc(v) {
  return /^\d+\.\d+(\.\d+)?$/.test(v);
}
function stripHtml(s) {
  return String(s || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
function extractTagline(summary) {
  const t = stripHtml(summary);
  return t.length > 72 ? t.slice(0, 69).trimEnd() + "…" : t;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
