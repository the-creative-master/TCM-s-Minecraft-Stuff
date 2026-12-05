/* ============================================================
   TCM's Minecraft Stuff
   Renders project cards + the downloads table from data/projects.json.

   Download strategy, best first:
   1. GitHub Release mirror (filled in automatically by
      .github/workflows/sync-mods.yml) — files really hosted here.
   2. Official CurseForge CDN link (+ source page as a last resort).
   ============================================================ */

(function () {
  "use strict";

  const MIRROR_REPO = "the-creative-master/TCM-s-Minecraft-Stuff";
  const MIRROR_RELEASE = "mods"; // tag of the release the sync workflow fills
  const CF_WARN = "CurseForge's download page shows an ad countdown before the file starts — skip it by mirroring.";

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const ICONS = {
    jar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 2h6a1 1 0 1 1 0 2h-1v2.4c0 .5.2 1 .6 1.4l1.9 2A3 3 0 0 1 17.5 12v7A3 3 0 0 1 14.5 22h-5A3 3 0 0 1 6.5 19v-7c0-.8.3-1.6.9-2.2l1.9-2c.4-.4.6-.9.6-1.4V4H9a1 1 0 0 1 0-2Zm-.5 10.5V19c0 .8.7 1.5 1.5 1.5h4c.8 0 1.5-.7 1.5-1.5v-6.5h-7Z"/></svg>',
    zip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h8l6 6v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm2 0v3h3V2H8Zm0 5v3h3V7H8Zm0 5v3h3v-3H8Z"/></svg>',
    fabric: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16v4h-4v8h-3v-4H8v4H4V8Z"/></svg>',
    neoforge: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 2 4 14h6l-1.5 8L20 9h-7l.5-7Z"/></svg>',
    iris: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5c5 0 9.3 4.2 10.8 6.2.3.4.3 1.2 0 1.6C21.3 14.8 17 19 12 19s-9.3-4.2-10.8-6.2c-.3-.4-.3-1.2 0-1.6C2.7 9.2 7 5 12 5Zm0 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z"/></svg>',
    download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a1 1 0 0 1 1 1v9.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-5 5a1 1 0 0 1-1.4 0l-5-5a1 1 0 1 1 1.4-1.4l3.3 3.3V4a1 1 0 0 1 1-1Zm-8 15a1 1 0 0 1 1 1v1h14v-1a1 1 0 1 1 2 0v1.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 20.5V19a1 1 0 0 1 1-1Z"/></svg>',
    external: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 1 1-2 0V5.4l-8.3 8.3a1 1 0 0 1-1.4-1.4L18.6 4H15a1 1 0 0 1-1-1ZM5 5h5a1 1 0 1 1 0 2H5v12h12v-5a1 1 0 1 1 2 0v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/></svg>',
    warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5a1.7 1.7 0 0 1 1.5.9l9 15.6A1.7 1.7 0 0 1 21 21.5H3a1.7 1.7 0 0 1-1.5-2.5l9-15.6a1.7 1.7 0 0 1 1.5-.9Zm-1 6.5v6h2V9h-2Zm0 8v2h2v-2h-2Z"/></svg>'
  };

  const state = {
    data: null,
    mirror: { available: false, assets: [], tag: null }
  };

  /* ---------------- helpers ---------------- */

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );

  const loaderIcon = (l) => {
    const k = String(l).toLowerCase().replace(/\s+/g, "");
    const cls = k === "neoforge" ? "neoforge" : k === "iris" ? "iris" : "fabric";
    return `<span class="loader ${cls}"><span class="ico">${ICONS[cls] || ICONS.fabric}</span>${esc(l)}</span>`;
  };

  const kindClass = (kind) => (kind === "shader" ? "kind-shader" : "kind-mod");

  const fmtCount = (n) =>
    typeof n === "number" ? n.toLocaleString("en-US") : esc(n);

  /* Find a mirrored asset on GitHub Releases for a given file name. */
  function mirrorFor(fileName) {
    if (!state.mirror.available) return null;
    return (
      state.mirror.assets.find((a) => a.name === fileName) ||
      state.mirror.assets.find(
        (a) => a.name.toLowerCase() === String(fileName).toLowerCase()
      ) ||
      null
    );
  }

  /* Build {href, download, source} for one file. */
  function resolveDownload(file) {
    const mirrored = mirrorFor(file.name);
    if (mirrored) {
      return {
        href: mirrored.browser_download_url,
        download: file.name,
        source: "mirror",
        button: "Download",
        buttonIcon: ICONS.download
      };
    }
    if (file.cdn) {
      return {
        href: file.cdn,
        download: file.name,
        source: "cdn",
        button: "Download",
        buttonIcon: ICONS.download
      };
    }
    return {
      href: file.page,
      download: null,
      source: "page",
      button: "Get on CurseForge",
      buttonIcon: ICONS.external
    };
  }

  /* Collapsible per-project write-up (crafting chain, features, notes). */
  function renderDetails(p) {
    if (!p.sections || !p.sections.length) return "";
    const blocks = p.sections.map((sec) => {
      let inner = "";
      if (sec.paragraphs) {
        inner += sec.paragraphs.map((t) => `<p>${esc(t)}</p>`).join("");
      }
      if (sec.steps) {
        inner += `<ol class="dk-steps">${sec.steps.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>`;
      }
      if (sec.groups) {
        inner += `<dl class="dk-groups">${sec.groups
          .map((g) => `<dt>${esc(g.name)}</dt><dd>${esc(g.text)}</dd>`)
          .join("")}</dl>`;
      }
      if (sec.bullets) {
        inner += `<ul class="dk-list">${sec.bullets.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
      }
      if (sec.callout) {
        inner += `<p class="dk-callout">${esc(sec.callout)}</p>`;
      }
      return `<section class="dk-sec"><h4>${esc(sec.title)}</h4>${inner}</section>`;
    }).join("");

    return `<details class="project-details">
      <summary>More about ${esc(p.name)}</summary>
      <div class="dk-body">${blocks}</div>
    </details>`;
  }

  /* ---------------- project cards ---------------- */

  function renderProjects() {
    const grid = $("#projectGrid");
    if (!grid) return;

    grid.innerHTML = state.data.projects
      .map((p) => {
        const coverImg = p.images.logoMode
          ? `<img src="${esc(p.images.logo)}" alt="${esc(p.name)} project artwork from CurseForge"
                  loading="lazy" referrerpolicy="no-referrer"
                  data-fallback="${esc(p.images.logoThumb)}" class="logo-mode" />`
          : `<img src="${esc(p.images.cover)}" alt="${esc(p.name)} screenshot from CurseForge"
                  loading="lazy" referrerpolicy="no-referrer"
                  data-fallback="${esc(p.images.logo)}" />`;

        const latest = p.files[0];
        const dl = resolveDownload(latest);
        const mirrorsForLatest = Boolean(mirrorFor(latest.name));

        return `
        <article class="project reveal" id="project-${esc(p.id)}">
          <a class="project-cover ${p.images.logoMode ? "is-logo" : ""}" href="${esc(p.links.curseforge)}"
             target="_blank" rel="noopener" aria-label="Open ${esc(p.name)} on CurseForge">
            ${coverImg}
            <div class="cover-badges">
              <span class="chip ${kindClass(p.kind)}">${esc(p.kindLabel)}</span>
              <span class="chip mc">MC ${esc(p.mc[0])}</span>
              <span class="chip dl">${fmtCount(p.downloads)} downloads</span>
            </div>
          </a>

          <div class="project-body">
            <div class="project-title-row">
              ${p.images.logoMode ? "" : `<img class="project-logo" src="${esc(p.images.logoThumb)}"
                    alt="" loading="lazy" referrerpolicy="no-referrer" />`}
              <div>
                <h3>${esc(p.name)}</h3>
                <p class="tagline">${esc(p.tagline)}</p>
              </div>
            </div>

            <p class="blurb">${esc(p.blurb)}</p>

            ${renderDetails(p)}

            <div class="loader-row" aria-label="Supported loaders">
              ${p.loaders.map(loaderIcon).join("")}
            </div>

            <div class="meta-list">
              <div class="m"><div class="k">Version</div><div class="v">${esc(p.version)}</div></div>
              <div class="m"><div class="k">File size</div><div class="v">${esc(latest.size)}</div></div>
              <div class="m"><div class="k">Updated</div><div class="v">${esc(fmtDate(p.released))}</div></div>
            </div>

            <div class="card-actions">
              <a class="btn${p.kind === "mod" ? "" : " gold"}" href="${esc(dl.href)}"
                 ${dl.download ? `download="${esc(dl.download)}"` : `target="_blank" rel="noopener"`}
                 data-src="${dl.source}">
                ${dl.buttonIcon} ${dl.button}
              </a>
              <a class="btn ghost" href="${esc(p.links.curseforge)}" target="_blank" rel="noopener">
                ${ICONS.external} CurseForge
              </a>
            </div>
            <p class="card-src">
              ${mirrorsForLatest
                ? `Hosted here · also on CurseForge`
                : `File served from CurseForge CDN`}
            </p>
          </div>
        </article>`;
      })
      .join("");
  }

  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso + (iso.length === 10 ? "T12:00:00Z" : ""));
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }

  /* ---------------- downloads table ---------------- */

  let activeFilter = "all";

  function allFiles() {
    const out = [];
    state.data.projects.forEach((p, pIndex) => {
      p.files.forEach((f, fIndex) => {
        out.push({ ...f, project: p, isLatest: fIndex === 0, pIndex, fIndex });
      });
    });
    return out;
  }

  function renderTable() {
    const tbody = $("#dlTable tbody");
    if (!tbody) return;
    const rows = allFiles().filter(
      (f) => activeFilter === "all" || f.project.id === activeFilter
    );

    tbody.innerHTML = rows
      .map((f) => {
        const dl = resolveDownload(f);
        return `
        <tr data-project="${esc(f.project.id)}">
          <td data-label="File">
            <div class="file-cell">
              <span class="file-icon ${esc(f.kind)}">${ICONS[f.kind] || ICONS.jar}</span>
              <span>
                <span class="file-name">${esc(f.name)}</span>
                <span class="file-sub">${esc(f.notes || (f.kind === "jar" ? "Mod jar" : "Shader pack zip"))}</span>
              </span>
            </div>
          </td>
          <td data-label="Project"><span class="proj-pill">${esc(f.project.name)}</span></td>
          <td data-label="Version">
            <span class="mono">${esc(f.version)}</span>
            ${f.isLatest ? '<span class="tag">latest</span>' : '<span class="tag old">legacy</span>'}
          </td>
          <td data-label="Game">${esc(f.mc.join(", "))}</td>
          <td data-label="Loaders">${f.loaders.map(loaderIcon).join(" ")}</td>
          <td data-label="Size" class="mono">${esc(f.size)}</td>
          <td data-label="Uploaded"><span class="mono">${esc(fmtDate(f.uploaded))}</span></td>
          <td class="cell-action">
            <a class="btn small${f.isLatest ? " gold" : " ghost"}" href="${esc(dl.href)}"
               ${dl.download ? `download="${esc(dl.download)}"` : `target="_blank" rel="noopener"`}
               data-src="${dl.source}" title="Download ${esc(f.name)}">
              ${dl.buttonIcon} ${dl.button}
            </a>
          </td>
        </tr>`;
      })
      .join("");

    const count = $("#fileCount");
    if (count) {
      count.textContent = `${rows.length} file${rows.length === 1 ? "" : "s"}`;
    }
  }

  function wireFilters() {
    $$(".filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeFilter = btn.dataset.filter;
        $$(".filter-btn").forEach((b) =>
          b.setAttribute("aria-pressed", String(b === btn))
        );
        renderTable();
      });
    });
  }

  function wireLatestButton() {
    const btn = $("#latestBoth");
    const firstMod = state.data.projects.find((p) => p.kind === "mod");
    if (!btn || !firstMod) return;
    const latest = firstMod.files[0];
    const dl = resolveDownload(latest);
    btn.href = dl.href;
    if (dl.download) btn.setAttribute("download", dl.download);
    else {
      btn.removeAttribute("download");
      btn.setAttribute("target", "_blank");
      btn.setAttribute("rel", "noopener");
    }
  }

  /* ---------------- gallery ---------------- */

  function renderGallery() {
    const host = $("#galleryGrid");
    if (!host) return;
    const shots = [];
    state.data.projects.forEach((p) => {
      (p.images.gallery || []).forEach((g, i) => {
        shots.push({ ...g, project: p, hero: i === 0 });
      });
    });
    if (!shots.length) {
      const section = $("#gallery");
      if (section) section.hidden = true;
      return;
    }
    host.innerHTML = shots
      .map(
        (g) => `
      <a class="shot${g.hero ? " hero-shot" : ""}" href="${esc(g.src)}" target="_blank" rel="noopener">
        <img src="${esc(g.src)}" alt="${esc(g.alt)}" loading="lazy" referrerpolicy="no-referrer" />
        <span class="shot-cap"><span class="proj-pill">${esc(g.project.name)}</span><span class="shot-hint">Open full size ↗</span></span>
      </a>`
      )
      .join("");
  }

  /* ---------------- mirror detection ---------------- */

  async function detectMirror() {
    // Only try when opened over http(s); file:// often blocks this and it's
    // a pure enhancement anyway.
    if (location.protocol !== "http:" && location.protocol !== "https:") return;
    try {
      const res = await fetch(
        `https://api.github.com/repos/${MIRROR_REPO}/releases/tags/${MIRROR_RELEASE}`,
        { headers: { Accept: "application/vnd.github+json" } }
      );
      if (!res.ok) return;
      const rel = await res.json();
      if (!rel || !Array.isArray(rel.assets)) return;
      state.mirror = {
        available: true,
        assets: rel.assets,
        tag: rel.tag_name
      };
      const note = $("#mirrorState");
      if (note) {
        note.textContent =
          " A copy of every file is also hosted in this repo's GitHub Releases — those buttons switch over automatically.";
      }
    } catch (_) {
      /* offline or rate-limited — CDN links still work */
    }
  }

  /* ---------------- misc polish ---------------- */

  function wireReveal() {
    const items = $$(".reveal");
    if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      items.forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.06 }
    );
    items.forEach((el) => io.observe(el));
  }

  function starfield() {
    const canvas = $(".stars");
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w, h, stars, raf;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
      w = canvas.width = Math.floor(innerWidth * DPR);
      h = canvas.height = Math.floor(innerHeight * DPR);
      const n = Math.min(150, Math.floor((w * h) / (26000 * DPR)));
      stars = Array.from({ length: n }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: (Math.random() * 1.3 + 0.4) * DPR,
        a: Math.random() * 0.6 + 0.15,
        tw: Math.random() * 0.012 + 0.003,
        p: Math.random() * Math.PI * 2
      }));
    }

    function tick() {
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        s.p += s.tw;
        const a = s.a * (0.62 + 0.38 * Math.sin(s.p));
        ctx.beginPath();
        ctx.fillStyle = `rgba(214, 200, 255, ${a.toFixed(3)})`;
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    }

    resize();
    tick();
    let t;
    addEventListener("resize", () => {
      clearTimeout(t);
      t = setTimeout(() => {
        cancelAnimationFrame(raf);
        resize();
        tick();
      }, 160);
    });
  }

  function wireImageFallbacks() {
    // CurseForge art is hotlinked; if a screenshot ever 404s, swap in the logo.
    const imgs = $$("img[data-fallback]");
    const hero = document.querySelector("img[data-hero-img]");
    if (hero) {
      const fb = hero.getAttribute("data-fallback");
      if (fb) hero.setAttribute("data-fallback", fb);
      imgs.push(hero);
    }
    imgs.forEach((img) => {
      img.addEventListener("error", function onErr() {
        img.removeEventListener("error", onErr);
        const alt = img.getAttribute("data-fallback");
        if (alt && img.src !== alt) img.src = alt;
      });
    });
  }

  function fillStats() {
    const projects = state.data.projects;
    const values = {
      projects: projects.length,
      files: projects.reduce((n, p) => n + p.files.length, 0),
      loaders: new Set(projects.flatMap((p) => p.loaders)).size,
      downloads:
        (state.data.site && state.data.site.cfTotalDownloads) ||
        projects.reduce((n, p) => n + (p.downloads || 0), 0)
    };
    Object.entries(values).forEach(([key, value]) => {
      const el = document.querySelector(`[data-stat="${key}"]`);
      if (el) el.textContent = fmtCount(value);
    });
  }

  function fixYear() {
    const y = $("#year");
    if (y) y.textContent = new Date().getFullYear();
  }

  /* ---------------- boot ---------------- */

  async function boot() {
    try {
      const res = await fetch("data/projects.json", { cache: "no-cache" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      state.data = await res.json();
    } catch (err) {
      console.error("Could not load data/projects.json", err);
      const tbody = $("#dlTable tbody");
      if (tbody) {
        tbody.innerHTML =
          '<tr class="empty-row"><td colspan="8">Could not load the project list. If you opened index.html directly, try the live site — or grab the files on CurseForge.</td></tr>';
      }
      return;
    }

    renderProjects();
    renderGallery();
    fillStats();
    await detectMirror();
    renderTable();
    wireFilters();
    wireLatestButton();
    wireImageFallbacks();
    wireReveal();
    starfield();
    fixYear();
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
