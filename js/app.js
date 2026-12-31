import * as auth from "./auth.js";
import * as arena from "./arena.js";
import { FEATURED, AREAL_DIR } from "./config.js";
import { model, renderDOM, toPNG, ratioOf, PAPERS, FORMATS, FONTS, FILTERS, DEFAULTS } from "./board.js";

const $ = (s, el = document) => el.querySelector(s);
const main = $("#main");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = n => (n == null ? "" : Number(n).toLocaleString("en-US"));
const cap1 = s => s[0].toUpperCase() + s.slice(1);

// Areal, when configured (see config.js). Loaded with the FontFace API so nothing is
// requested when it isn't, and a missing file just leaves Arial in place.
if (AREAL_DIR && window.FontFace) {
  const faces = [
    ["Areal", "ABCAreal-Regular", "400"], ["Areal", "ABCAreal-Medium", "500"], ["Areal", "ABCAreal-Bold", "700"],
    ["Areal Mono", "ABCArealMono-Regular", "400"], ["Areal Mono", "ABCArealMono-Bold", "700"],
  ];
  for (const [family, file, weight] of faces) {
    const f = new FontFace(family, `url("${AREAL_DIR}${file}.woff2") format("woff2")`, { weight, display: "swap" });
    document.fonts.add(f);
    if (weight === "400" || family === "Areal") f.load().catch(() => console.warn(`${file} didn't load; falling back.`));
  }
}

let authNote = "";
let cleanup = () => {};
let navId = 0;

// --- storage (per-browser conveniences: boards you were making, last settings) ----------

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

// --- controls ----------------------------------------------------------------------

// The view switch: options on a hairline track, a bar that slides to the chosen one.
// `h` lays it out as a row (for short options).
function switchHTML(name, options, current, { h = false } = {}) {
  return `<div class="sl${h ? " h" : ""}" role="radiogroup" data-switch="${name}"><span class="track"></span><span class="bar"></span>` +
    options.map(o => `<button type="button" role="radio" data-value="${esc(o.value)}" aria-checked="${String(o.value) === String(current)}">` +
      `${o.swatch ? `<span class="sw" style="background:${o.swatch}"></span>` : ""}${esc(o.label)}</button>`).join("") +
    `</div>`;
}
// Re-place bars without animating (after web fonts load and change the labels' widths).
function snapBars(root = document) {
  const bars = [...root.querySelectorAll(".sl > .bar[data-placed]")];
  bars.forEach(b => { b.style.transition = "none"; });
  placeBars(root);
  bars.forEach(b => { const cs = getComputedStyle(b); void (cs.width + cs.transform + cs.height); b.style.transition = ""; });
}
document.fonts?.addEventListener?.("loadingdone", () => snapBars());
document.fonts?.ready.then(() => snapBars());

function placeBars(root = document) {
  root.querySelectorAll(".sl").forEach(sl => {
    const on = sl.querySelector('button[aria-checked="true"]'), bar = sl.querySelector(".bar");
    if (!on || !bar || !sl.offsetParent) return;
    bar.style.setProperty("--on-x", on.offsetLeft + "px");
    bar.style.setProperty("--on-y", on.offsetTop + "px");
    bar.style.setProperty("--on-w", on.offsetWidth + "px");
    bar.style.setProperty("--on-h", on.offsetHeight + "px");
    requestAnimationFrame(() => bar.setAttribute("data-placed", ""));
  });
}
// Replace a panel's HTML without replaying the switches' fade-in: each bar starts where
// the old one was, so only a switch whose value changed slides. Scroll position and the
// focused control survive too.
function rerender(el, html) {
  const prev = {};
  el.querySelectorAll(".sl").forEach(sl => {
    const b = sl.querySelector(".bar");
    if (b?.hasAttribute("data-placed")) prev[sl.dataset.switch] = b.style.cssText;
  });
  const a = document.activeElement;
  const focus = el.contains(a) ? (a.closest(".sl") ? `[data-switch="${a.closest(".sl").dataset.switch}"] [data-value="${a.dataset.value}"]`
    : a.dataset.text ? `[data-text="${a.dataset.text}"]` : a.dataset.range ? `[data-range="${a.dataset.range}"]` : null) : null;
  const scroll = el.scrollTop;
  el.innerHTML = html;
  el.scrollTop = scroll;
  const bars = [];
  el.querySelectorAll(".sl").forEach(sl => {
    const css = prev[sl.dataset.switch];
    if (css == null) return;
    const b = sl.querySelector(".bar");
    b.style.cssText = css;
    b.style.transition = "none";
    b.setAttribute("data-placed", "");
    bars.push(b);
  });
  // Resolve each bar's style at its old position before transitions come back on;
  // a layout flush alone can skip them, and they'd animate in from zero width.
  bars.forEach(b => { const cs = getComputedStyle(b); void (cs.width + cs.transform + cs.height + cs.opacity); });
  bars.forEach(b => { b.style.transition = ""; });
  placeBars(el);
  if (focus) el.querySelector(focus)?.focus({ preventScroll: true });
}

function rangeHTML(name, label, value, min, max, show) {
  return `<label class="range"><span class="lbl">${esc(label)} <span class="val" data-val="${name}">${esc(show(value))}</span></span>` +
    `<input type="range" data-range="${name}" min="${min}" max="${max}" step="1" value="${value}"></label>`;
}

// --- header ------------------------------------------------------------------------

function setChannel(c) {
  const a = $("#chan");
  if (!c) { a.hidden = true; return; }
  a.hidden = false;
  a.textContent = c.title;
  a.href = c.url;
}

async function renderAccount() {
  const el = $("#account");
  if (!auth.available()) { el.innerHTML = ""; return; }
  if (!auth.token()) { el.innerHTML = `<a href="#" data-signin>Sign in with Are.na</a>`; return; }
  const out = name => `<span class="gray">${esc(name)}</span> <button class="text-button" type="button" data-signout>Sign out</button>`;
  el.innerHTML = out("signed in");
  try { const me = await arena.me(); if (me) el.innerHTML = out(me.name); } catch {}
}

document.addEventListener("click", async e => {
  const a = e.target.closest("[data-signin], [data-signout]");
  if (!a) return;
  e.preventDefault();
  if (a.hasAttribute("data-signout")) { auth.signOut(); location.reload(); return; }
  if (!(await auth.signIn(location.hash || "#/"))) a.textContent = "this browser blocks signing in (storage is off)";
});

arena.watchRate((left, limit) => {
  $("#rate").textContent = left < 10 ? `${left} of ${limit} Are.na reads left this minute` : "";
});

// --- your boards (an index of boards saved in this browser) ------------------------

const BOARDS = "vision.boards";
function rememberBoard(slug, info) {
  const all = store.get(BOARDS) || {};
  all[slug] = { ...all[slug], ...info, at: Date.now() };
  store.set(BOARDS, all);
}
function forgetBoard(slug) {
  const all = store.get(BOARDS) || {};
  delete all[slug];
  store.set(BOARDS, all);
  store.del("vision.board." + slug);
}

// --- landing -----------------------------------------------------------------------

function landing() {
  setChannel(null);
  document.title = "vision: boards from Are.na channels";
  main.innerHTML = `
  <div class="wrap">
    <div class="side"><div><span class="lbl">Index</span></div></div>
    <div class="work">
      <div class="cols">
        <div class="intro">
          <p><b>vision</b> makes a vision board out of an Are.na channel: pick the blocks that matter, arrange them on a quiet sheet, and save it as an image.</p>
          <p class="gray">Grid, rows, columns, a feature, or a loose salon hang. Square, portrait, A-size or letter print, a phone or desktop wallpaper, or any shape you like.</p>
        </div>
        <div class="how">
          <span class="lbl">Open a channel</span>
          <form class="open" id="open">
            <input id="open-input" placeholder="are.na/someone/a-channel, or its slug" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Are.na channel">
            <button type="submit">Open</button>
          </form>
          <p class="err" id="open-err"></p>
        </div>
      </div>
      <section class="section" id="boards" hidden></section>
      ${auth.available() ? `<section class="section" id="mine"><span class="lbl">Your channels</span>${mineHTML()}</section>` : ""}
      <section class="section"><span class="lbl">Public channels</span><div class="rows" id="featured"></div></section>
    </div>
  </div>`;

  $("#open").addEventListener("submit", e => {
    e.preventDefault();
    const slug = arena.parseSlug($("#open-input").value);
    if (!slug) { $("#open-err").textContent = "That doesn't look like an Are.na channel link or slug."; return; }
    location.hash = "#/c/" + slug;
  });

  renderBoards();
  if (auth.available() && auth.token()) loadMine();
  loadFeatured();
}

function renderBoards() {
  const el = $("#boards");
  const all = Object.entries(store.get(BOARDS) || {}).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
  if (!all.length) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<span class="lbl">Your boards</span><div class="rows light">` + all.map(([slug, b]) => `
    <a href="#/c/${esc(slug)}" data-board="${esc(slug)}"><div class="cols">
      <span class="t">${esc(b.title || slug)}</span>
      <span class="by">${esc(b.channel || slug)}</span>
      <span class="n">${fmt(b.count || 0)} · <button class="text-button forget" type="button" data-forget="${esc(slug)}">forget</button></span>
    </div>${b.thumbs?.length ? `<div class="strip">${b.thumbs.slice(0, 12).map(t => `<span><img src="${esc(t)}" alt="" loading="lazy"></span>`).join("")}${"<span></span>".repeat(Math.max(0, 12 - b.thumbs.length))}</div>` : ""}</a>`).join("") + `</div>`;
  el.querySelectorAll("[data-forget]").forEach(b => b.addEventListener("click", e => {
    e.preventDefault(); e.stopPropagation();
    if (!confirm("Forget this board? Its blocks and settings in this browser are deleted.")) return;
    forgetBoard(b.dataset.forget);
    renderBoards();
  }));
}

function mineHTML() {
  if (authNote) return `<p class="note">${esc(authNote)}</p>${signInOffer()}`;
  if (!auth.token()) return signInOffer();
  return `<p class="note">loading your channels…</p>`;
}
const signInOffer = () => `<p style="max-width:60ch"><a href="#" data-signin>Sign in with Are.na</a> to make boards from your own channels, private ones included. Reads are faster and less rate limited when signed in.</p>`;

async function loadMine() {
  const el = $("#mine");
  try {
    const me = await arena.me();
    if (!el.isConnected || !me) return;
    const rows = me.channels.map(c => `
      <a href="#/c/${esc(c.slug)}"><div class="cols">
        <span class="t">${esc(c.title)}</span><span class="by">${esc(c.visibility)}</span><span class="n">${fmt(c.count)}</span>
      </div></a>`).join("");
    el.innerHTML = `<span class="lbl">Your channels · ${fmt(me.total)}</span>` +
      (rows ? `<div class="rows light">${rows}</div>` : `<p class="note">${esc(me.name)}, you don't have any channels yet.</p>`);
  } catch (err) {
    if (el.isConnected) el.innerHTML = `<span class="lbl">Your channels</span><p class="note">${esc(err.message)}</p>`;
  }
}

async function loadFeatured() {
  const el = $("#featured");
  el.innerHTML = FEATURED.map(slug => `<a href="#/c/${slug}" data-slug="${slug}"><div class="cols">
    <span class="t">${esc(slug)}</span><span class="by"></span><span class="n"></span></div>
    <div class="strip">${"<span></span>".repeat(12)}</div></a>`).join("");
  for (const slug of FEATURED) {
    const row = el.querySelector(`[data-slug="${slug}"]`);
    try {
      const [c, page] = await Promise.all([arena.channel(slug), arena.contents(slug, 1, 24)]);
      if (!row.isConnected) return;
      row.querySelector(".t").textContent = c.title;
      row.querySelector(".by").textContent = c.owner.name ? "by " + c.owner.name : "";
      row.querySelector(".n").textContent = fmt(c.count);
      const imgs = page.items.filter(i => i.kind === "image").slice(0, 12);
      row.querySelector(".strip").innerHTML = imgs.map(i => `<span><img src="${esc(i.thumb)}" alt="" loading="lazy"></span>`).join("") +
        "<span></span>".repeat(Math.max(0, 12 - imgs.length));
    } catch (err) {
      if (!row.isConnected) return;
      row.querySelector(".by").textContent = err.message;
      if (err.status === 429) break;
    }
  }
}

// --- the board maker ---------------------------------------------------------------

const MAX_ON_BOARD = 60;
const SIZES = ["s", "m", "l", "xl"];
const SIZE_LABELS = { s: "Small", m: "Normal", l: "Large", xl: "Huge" };
const EXPORT_SIZES = { standard: 2400, large: 3600, max: 6000 };

function nextYear() {
  const d = new Date();
  return String(d.getMonth() >= 10 ? d.getFullYear() + 1 : d.getFullYear());
}

// Settings saved by an older version of the app.
function migrate(s = {}) {
  const out = { ...s };
  if (typeof out.gap === "string") out.gap = { none: 0, hairline: 1, air: 18 }[out.gap] ?? 1;
  if (out.labels === "off") { out.header ??= "off"; out.footer ??= "off"; }
  delete out.labels;
  if (out.captions === "on") out.captions = "all";
  for (const k of Object.keys(out)) if (!(k in DEFAULTS)) delete out[k];
  return out;
}

const exportScale = (m, size) => Math.max(1, (EXPORT_SIZES[size] || 3600) / Math.max(m.W, m.H));
const slugify = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").slice(0, 60);

async function boardView(slug, myNav) {
  main.innerHTML = `<div class="loader">loading ${esc(slug)}…</div>`;
  let c, first;
  try {
    [c, first] = await Promise.all([arena.channel(slug), arena.contents(slug, 1)]);
  } catch (err) {
    if (myNav !== navId) return;
    setChannel(null);
    const offer = err.status !== 429 && auth.available() && !auth.token();
    main.innerHTML = `<div class="wrap"><div class="side"></div><div class="work">
      <p>${esc(err.message)}</p>
      ${offer ? `<p style="margin-top:var(--line)"><a href="#" data-signin>Sign in with Are.na</a></p>` : ""}
      <p style="margin-top:var(--line)"><a href="#/">Back to the index</a></p></div></div>`;
    return;
  }
  if (myNav !== navId) return; // navigated away while loading
  setChannel(c);
  document.title = `${c.title} · vision`;

  const key = "vision.board." + slug;
  const saved = store.get(key);
  const source = `are.na/${c.owner.slug ? c.owner.slug + "/" : ""}${c.slug}`;
  const board = {
    title: saved?.title ?? c.title,
    subtitle: saved?.subtitle ?? nextYear(),
    footer: saved?.footer ?? source,
    items: Array.isArray(saved?.items) ? saved.items : first.items.filter(i => i.kind === "image").slice(0, 9),
    settings: { ...DEFAULTS, ...migrate(store.get("vision.settings")), ...migrate(saved?.settings) },
  };
  const s = board.settings;
  const pool = { items: first.items, page: 1, more: first.more, total: first.total, filter: "all" };
  let selected = -1;
  let current = null;

  // --- saving & history ---
  let saveT = 0, dirty = false;
  const persist = () => store.set(key, { title: board.title, subtitle: board.subtitle, footer: board.footer, items: board.items, settings: board.settings });
  const flush = () => {
    const ok = persist();
    store.set("vision.settings", board.settings);
    rememberBoard(slug, { title: board.title || c.title, channel: c.title, count: board.items.length,
                          thumbs: board.items.filter(i => i.thumb).slice(0, 12).map(i => i.thumb) });
    const note = $("#save-note");
    if (note) note.textContent = ok ? "" : "Couldn't save in this browser (storage full or off).";
  };
  const save = () => {
    dirty = true;
    clearTimeout(saveT);
    saveT = setTimeout(flush, 250);
  };
  const snap = () => JSON.stringify({ title: board.title, subtitle: board.subtitle, footer: board.footer, items: board.items, settings: board.settings });
  const hist = { past: [], future: [] };
  const commit = () => {
    hist.past.push(snap());
    if (hist.past.length > 150) hist.past.shift();
    hist.future = [];
    syncHistory();
  };
  function restore(json) {
    const v = JSON.parse(json);
    board.title = v.title; board.subtitle = v.subtitle; board.footer = v.footer;
    board.items = v.items;
    Object.keys(s).forEach(k => delete s[k]);
    Object.assign(s, v.settings);
    if (selected >= board.items.length) selected = -1;
    renderSide(); update();
  }
  const undo = () => { if (!hist.past.length) return; hist.future.push(snap()); restore(hist.past.pop()); syncHistory(); };
  const redo = () => { if (!hist.future.length) return; hist.past.push(snap()); restore(hist.future.pop()); syncHistory(); };
  function syncHistory() {
    $("#a-undo").disabled = !hist.past.length;
    $("#a-redo").disabled = !hist.future.length;
  }

  // --- page ---
  main.innerHTML = `
  <div class="wrap maker">
    <aside class="side" id="side"></aside>
    <div class="work" id="work">
      <div class="stagebox"><div class="board" id="board" aria-label="board"></div></div>
      <div class="boardbar" id="boardbar">
        <span class="acts">
          <button class="text-button" type="button" id="a-undo" title="Undo (Ctrl+Z)" disabled>Undo</button>
          <button class="text-button" type="button" id="a-redo" title="Redo (Ctrl+Shift+Z)" disabled>Redo</button>
          <button class="text-button" type="button" id="a-shuffle">Shuffle</button>
          <button class="text-button" type="button" id="a-fill">Fill</button>
          <button class="text-button" type="button" id="a-clear">Clear</button>
        </span>
        <span class="acts right">
          <span class="gray" id="b-dims"></span>
          <button class="text-button" type="button" id="a-copy" hidden>Copy</button>
          <button class="text-button strong" type="button" id="a-png">Download PNG</button>
        </span>
      </div>
      <p class="err small" id="save-note"></p>
      <div class="selbar" id="selbar" hidden></div>
      <div class="poolhead">
        <span><span class="lbl inline">Blocks</span> <span class="gray" id="pool-count"></span></span>
        <span class="acts">${switchHTML("poolfilter", [{ value: "all", label: "All" }, { value: "image", label: "Images" }, { value: "text", label: "Text" }], "all", { h: true })}
          <button class="text-button" type="button" id="a-addtext">Add text</button></span>
      </div>
      <div class="pool" id="pool"></div>
      <div class="poolfoot"><button class="text-button" type="button" id="pool-more" hidden>Load more</button>
        <span class="err" id="pool-err"></span></div>
    </div>
  </div>`;

  const boardEl = $("#board"), poolEl = $("#pool"), stagebox = $(".stagebox"), side = $("#side"), selbar = $("#selbar");

  // --- settings panel ---
  // Phones start with every group closed, so the blocks aren't pushed far down the page.
  const openGroups = new Set(store.get("vision.open") || (matchMedia("(max-width: 760px)").matches ? [] : ["text", "layout", "sheet"]));
  const group = (id, label, body) => `<details data-group="${id}"${openGroups.has(id) ? " open" : ""}><summary>${label}</summary><div class="gbody">${body}</div></details>`;
  const countLabel = () => (s.layout === "rows" ? "Rows" : "Columns");
  const showCount = v => (+v ? String(v) : "auto");
  const showGap = v => (+v === 0 ? "none" : +v === 1 ? "hairline" : (v / 10).toFixed(1) + "%");
  const showPct = v => v + "%";
  const showRadius = v => (+v ? (v / 10).toFixed(1) + "%" : "square");

  function renderSide() {
    const cellFit = ["grid", "feature"].includes(s.layout);
    rerender(side,
      group("text", "Text", `
        <label class="field"><span class="lbl">Title</span><input data-text="title" value="${esc(board.title)}" spellcheck="false"></label>
        <label class="field"><span class="lbl">Subtitle</span><input data-text="subtitle" value="${esc(board.subtitle)}" spellcheck="false"></label>
        <label class="field"><span class="lbl">Footer</span><input data-text="footer" value="${esc(board.footer)}" spellcheck="false" placeholder="${esc(source)}"></label>
        <div class="ctl"><span class="lbl">Header</span>${switchHTML("header", [
          { value: "split", label: "Split" }, { value: "stacked", label: "Stacked" }, { value: "centered", label: "Centered" }, { value: "off", label: "Off" }], s.header, { h: true })}</div>
        <div class="ctl"><span class="lbl">Title size</span>${switchHTML("titleSize", [{ value: "s", label: "S" }, { value: "m", label: "M" }, { value: "l", label: "L" }], s.titleSize, { h: true })}</div>
        <div class="ctl"><span class="lbl">Show footer</span>${switchHTML("footer", [{ value: "on", label: "On" }, { value: "off", label: "Off" }], s.footer, { h: true })}</div>
        <div class="ctl"><span class="lbl">Font</span>${switchHTML("font", Object.entries(FONTS).map(([value, f]) => ({ value, label: f.label })), s.font)}</div>
        <div class="ctl"><span class="lbl">Captions</span>${switchHTML("captions", [{ value: "off", label: "Off" }, { value: "mine", label: "Mine" }, { value: "all", label: "All" }], s.captions, { h: true })}</div>`) +
      group("layout", "Layout", `
        <div class="ctl"><span class="lbl">Layout</span>${switchHTML("layout", [
          { value: "grid", label: "Grid" }, { value: "rows", label: "Rows" }, { value: "columns", label: "Columns" },
          { value: "feature", label: "Feature" }, { value: "float", label: "Salon" }], s.layout)}</div>
        ${rangeHTML("count", countLabel(), s.count, 0, 10, showCount)}
        ${cellFit ? `<div class="ctl"><span class="lbl">Image fit</span>${switchHTML("fit", [{ value: "cover", label: "Crop" }, { value: "contain", label: "Whole" }], s.fit, { h: true })}</div>` : ""}
        ${rangeHTML("gap", "Gap", s.gap, 0, 50, showGap)}
        ${rangeHTML("margin", "Margin", s.margin, 0, 15, showPct)}
        ${rangeHTML("radius", "Corners", s.radius, 0, 60, showRadius)}`) +
      group("sheet", "Sheet", `
        <div class="ctl"><span class="lbl">Format</span>${switchHTML("format", Object.entries(FORMATS).map(([value, f]) => ({ value, label: f.label })), s.format)}</div>
        ${s.format === "custom" ? `<div class="ratio"><input type="number" data-num="ratioW" min="1" max="100" step="0.1" value="${esc(s.ratioW)}" aria-label="width"><span class="gray">:</span><input type="number" data-num="ratioH" min="1" max="100" step="0.1" value="${esc(s.ratioH)}" aria-label="height"></div>` : ""}
        <div class="ctl"><span class="lbl">Paper</span>${switchHTML("paper", [...Object.entries(PAPERS).map(([value, p]) => ({ value, label: cap1(value), swatch: p.bg })),
          { value: "custom", label: "Custom", swatch: s.paperColor }], s.paper)}</div>
        ${s.paper === "custom" ? `<label class="color"><input type="color" data-color="paperColor" value="${esc(s.paperColor)}"><span class="gray">${esc(s.paperColor)}</span></label>` : ""}`) +
      group("look", "Images & text", `
        <div class="ctl"><span class="lbl">Filter</span>${switchHTML("filter", Object.entries(FILTERS).map(([value, f]) => ({ value, label: f.label })), s.filter)}</div>
        <div class="ctl"><span class="lbl">Text tiles</span>${switchHTML("quotes", [{ value: "tinted", label: "Tinted" }, { value: "plain", label: "Plain" }], s.quotes, { h: true })}</div>
        <div class="ctl"><span class="lbl">Text size</span>${switchHTML("quoteSize", [{ value: "s", label: "S" }, { value: "m", label: "M" }, { value: "l", label: "L" }], s.quoteSize, { h: true })}</div>`) +
      group("export", "Export", `
        <div class="ctl"><span class="lbl">Size</span>${switchHTML("exportSize", [{ value: "standard", label: "2400" }, { value: "large", label: "3600" }, { value: "max", label: "6000" }], s.exportSize, { h: true })}</div>
        <p class="gray small">Pixels on the long side. Very large boards may be scaled down on phones.</p>
        <p class="ctl"><button class="text-button" type="button" id="a-reset">Reset style</button></p>`));
  }

  // --- drawing ---
  function sizeFor() {
    const ratio = ratioOf(s);
    const avail = Math.max(200, stagebox.clientWidth);
    if (!ratio) return Math.floor(avail);
    const maxH = Math.max(300, window.innerHeight - 150);
    return Math.floor(Math.max(180, Math.min(avail, maxH * ratio)));
  }
  function draw() {
    if (!boardEl.isConnected) return;
    current = model(board, sizeFor());
    renderDOM(boardEl, current, { selected });
    $("#boardbar").style.maxWidth = Math.max(current.W, 320) + "px";
    const sc = exportScale(current, s.exportSize);
    $("#b-dims").textContent = `${Math.round(current.W * sc)} × ${Math.round(current.H * sc)}`;
  }
  function drawPool() {
    const picked = new Map(board.items.map((it, i) => [String(it.id), i + 1]));
    const shown = pool.items.filter(it => pool.filter === "all" || it.kind === pool.filter);
    poolEl.innerHTML = shown.map(it => {
      const n = picked.get(String(it.id));
      const face = it.kind === "image"
        ? `<img src="${esc(it.thumb)}" alt="" loading="lazy" decoding="async">`
        : `<span class="txt">${esc(it.text.slice(0, 160))}</span>`;
      return `<button type="button" data-id="${esc(it.id)}" aria-pressed="${!!n}" data-n="${n || ""}" title="${esc(it.title || (it.kind === "text" ? it.text.slice(0, 80) : ""))}">${face}</button>`;
    }).join("") || `<p class="gray empty">No ${pool.filter === "text" ? "text" : "image"} blocks loaded${pool.more ? " yet; load more below" : ""}.</p>`;
    const full = board.items.length >= MAX_ON_BOARD;
    $("#pool-count").textContent = `${board.items.length}${full ? " (full)" : ""} on the board` +
      (pool.total != null ? ` · ${fmt(pool.total)} in the channel` : "");
    poolEl.classList.toggle("full", full);
    $("#pool-more").hidden = !pool.more;
  }
  function drawSel() {
    const it = board.items[selected];
    if (!it) { selected = -1; selbar.hidden = true; selbar.innerHTML = ""; return; }
    selbar.hidden = false;
    const isText = it.kind === "text";
    const fitNow = it.fit || "auto";
    const focus = [0, 0.5, 1].flatMap(fy => [0, 0.5, 1].map(fx => {
      const on = Math.abs((it.fx ?? 0.5) - fx) < 0.01 && Math.abs((it.fy ?? 0.5) - fy) < 0.01;
      return `<button type="button" class="dot${on ? " on" : ""}" data-focus="${fx},${fy}" aria-label="focus ${fx},${fy}"></button>`;
    })).join("");
    rerender(selbar, `
      <div class="selhead"><span><b>№ ${selected + 1}</b> <span class="gray">${esc(isText ? "text" : (it.title || "image").slice(0, 60))}</span></span>
        <span class="acts">
          <button class="text-button" type="button" data-sel="prev" ${selected === 0 ? "disabled" : ""}>← Earlier</button>
          <button class="text-button" type="button" data-sel="next" ${selected === board.items.length - 1 ? "disabled" : ""}>Later →</button>
          <button class="text-button" type="button" data-sel="first" ${selected === 0 ? "disabled" : ""}>Make first</button>
          <button class="text-button" type="button" data-sel="remove">Remove</button>
          <button class="text-button" type="button" data-sel="done">Done</button>
        </span></div>
      <div class="selbody">
        ${isText ? `<label class="field wide"><span class="lbl">Text</span><textarea data-item="text" rows="3">${esc(it.text)}</textarea></label>` : ""}
        <div class="ctl wide"><span class="lbl">Size <span class="gray">(or drag the corner, or press + and −)</span></span>${switchHTML("itemsize", SIZES.map(v => ({ value: v, label: SIZE_LABELS[v] })), it.size || "m", { h: true })}</div>
        <label class="field wide"><span class="lbl">Caption ${s.captions === "off" ? `<span class="gray">(turn captions on to show it)</span>` : ""}</span>
          <input data-item="caption" value="${esc(it.caption || "")}" placeholder="${esc(isText ? "" : (it.title || ""))}" spellcheck="false"></label>
        ${isText ? "" : `<div class="ctl"><span class="lbl">Fit</span>${switchHTML("itemfit", [{ value: "auto", label: "Default" }, { value: "cover", label: "Crop" }, { value: "contain", label: "Whole" }], fitNow, { h: true })}</div>
        <div class="ctl"><span class="lbl">Crop focus</span><div class="focus">${focus}</div></div>`}
      </div>`);
  }
  const update = () => { draw(); drawPool(); drawSel(); save(); };
  const select = i => { selected = i; draw(); drawSel(); };

  renderSide();
  draw(); drawPool(); drawSel(); // first paint: nothing saved until you change something
  placeBars($(".poolhead"));
  syncHistory();
  if (navigator.clipboard?.write && window.ClipboardItem) $("#a-copy").hidden = false;

  // --- settings events ---
  side.addEventListener("toggle", e => {
    const d = e.target.closest?.("details");
    if (!d) return;
    d.open ? openGroups.add(d.dataset.group) : openGroups.delete(d.dataset.group);
    store.set("vision.open", [...openGroups]);
    if (d.open) placeBars(d);
  }, true);
  side.addEventListener("click", e => {
    const b = e.target.closest(".sl > button");
    if (b) {
      const name = b.closest(".sl").dataset.switch;
      if (String(s[name]) === b.dataset.value) return;
      commit();
      s[name] = b.dataset.value;
      if (name === "font") document.fonts?.load(`400 16px "${FONTS[s.font].load}"`).then(draw).catch(() => {});
      renderSide(); update();
      return;
    }
    if (e.target.closest("#a-reset")) {
      commit();
      Object.assign(s, DEFAULTS);
      renderSide(); update();
    }
  });
  // Typing and dragging sliders make one history step per gesture, not per keystroke.
  let gesture = false;
  const startGesture = () => { if (!gesture) { commit(); gesture = true; } };
  const endGesture = () => { gesture = false; };
  side.addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.text) { startGesture(); board[t.dataset.text] = t.value; draw(); save(); }
    else if (t.dataset.range) {
      startGesture();
      s[t.dataset.range] = +t.value;
      const show = { count: showCount, gap: showGap, margin: showPct, radius: showRadius }[t.dataset.range];
      side.querySelector(`[data-val="${t.dataset.range}"]`).textContent = show(t.value);
      draw(); save();
    } else if (t.dataset.num) {
      startGesture(); s[t.dataset.num] = Math.max(0.1, Math.min(100, +t.value || 1)); draw(); save();
    } else if (t.dataset.color) {
      startGesture(); s.paperColor = t.value; t.nextElementSibling.textContent = t.value;
      const sw = side.querySelector('[data-switch="paper"] [data-value="custom"] .sw');
      if (sw) sw.style.background = t.value;
      draw(); save();
    }
  });
  side.addEventListener("change", endGesture);
  side.addEventListener("focusout", endGesture);

  // --- board actions ---
  $("#a-undo").addEventListener("click", undo);
  $("#a-redo").addEventListener("click", redo);
  $("#a-shuffle").addEventListener("click", () => {
    if (board.items.length < 2) return;
    commit();
    const a = board.items;
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    selected = -1; update();
  });
  $("#a-clear").addEventListener("click", () => {
    if (!board.items.length) return;
    commit(); board.items = []; selected = -1; update();
  });
  $("#a-fill").addEventListener("click", () => {
    const have = new Set(board.items.map(i => String(i.id)));
    const add = pool.items.filter(i => i.kind === "image" && !have.has(String(i.id))).slice(0, Math.max(0, Math.min(12, MAX_ON_BOARD - board.items.length)));
    if (!add.length) return;
    commit(); board.items.push(...add); update();
  });
  const fileName = () => `${slugify(board.title) || slug}-vision-board.png`;
  async function render() {
    await document.fonts?.ready;
    draw(); // re-measure with the fonts in place
    return toPNG(current, exportScale(current, s.exportSize));
  }
  $("#a-png").addEventListener("click", async e => {
    const btn = e.currentTarget;
    if (!board.items.length) return;
    btn.disabled = true; btn.textContent = "Rendering…";
    try {
      const { blob } = await render();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileName();
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      btn.textContent = "Download PNG";
    } catch (err) {
      console.error(err);
      btn.textContent = "Couldn't render; try again";
    } finally { btn.disabled = false; }
  });
  $("#a-copy").addEventListener("click", async e => {
    const btn = e.currentTarget;
    if (!board.items.length) return;
    btn.disabled = true; btn.textContent = "Copying…";
    try {
      // Safari wants the ClipboardItem created inside the click, holding a promise.
      const blobP = render().then(r => r.blob);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blobP })]);
      btn.textContent = "Copied";
    } catch (err) {
      console.error(err);
      btn.textContent = "Couldn't copy";
    } finally { btn.disabled = false; setTimeout(() => { btn.textContent = "Copy"; }, 1600); }
  });

  // --- pool ---
  $(".poolhead").addEventListener("click", e => {
    const b = e.target.closest('[data-switch="poolfilter"] > button');
    if (!b) return;
    pool.filter = b.dataset.value;
    b.parentElement.querySelectorAll("button").forEach(x => x.setAttribute("aria-checked", String(x === b)));
    placeBars(b.parentElement.parentElement);
    drawPool();
  });
  $("#a-addtext").addEventListener("click", () => {
    if (board.items.length >= MAX_ON_BOARD) return;
    commit();
    board.items.push({ id: "t" + Date.now().toString(36), kind: "text", text: "Write something here", title: "", aspect: 1, custom: true });
    selected = board.items.length - 1;
    update();
    const ta = selbar.querySelector('[data-item="text"]');
    ta?.focus(); ta?.select();
  });
  poolEl.addEventListener("click", e => {
    const b = e.target.closest("button[data-id]");
    if (!b) return;
    const i = board.items.findIndex(x => String(x.id) === b.dataset.id);
    if (i < 0 && board.items.length >= MAX_ON_BOARD) return;
    commit();
    if (i >= 0) { board.items.splice(i, 1); if (selected === i) selected = -1; else if (selected > i) selected--; }
    else board.items.push(pool.items.find(x => String(x.id) === b.dataset.id));
    update();
  });
  $("#pool-more").addEventListener("click", async e => {
    const btn = e.currentTarget;
    btn.disabled = true; btn.textContent = "Loading…"; $("#pool-err").textContent = "";
    try {
      const next = await arena.contents(slug, pool.page + 1);
      pool.page += 1; pool.more = next.more;
      const seen = new Set(pool.items.map(i => String(i.id)));
      pool.items.push(...next.items.filter(i => !seen.has(String(i.id))));
      drawPool();
    } catch (err) { $("#pool-err").textContent = err.message; }
    btn.disabled = false; btn.textContent = "Load more";
  });

  // --- selection bar ---
  // Move an item; the selection follows the item that was selected (`follow` makes the
  // moved item the selection, as the toolbar and arrow keys do).
  const move = (from, to, follow = true) => {
    if (to < 0 || to >= board.items.length || to === from) return;
    commit();
    const keep = board.items[selected];
    const [it] = board.items.splice(from, 1);
    board.items.splice(to, 0, it);
    selected = follow ? to : keep ? board.items.indexOf(keep) : -1;
    update();
  };
  const setSize = (i, size, record = true) => {
    const it = board.items[i];
    if (!it || (it.size || "m") === size) return false;
    if (record) commit();
    if (size === "m") delete it.size; else it.size = size;
    return true;
  };
  const stepSize = d => {
    const it = board.items[selected];
    if (!it) return;
    const k = Math.max(0, Math.min(SIZES.length - 1, SIZES.indexOf(it.size || "m") + d));
    if (setSize(selected, SIZES[k])) { draw(); drawSel(); save(); }
  };
  const removeSel = () => {
    if (selected < 0) return;
    commit(); board.items.splice(selected, 1); selected = -1; update();
  };
  selbar.addEventListener("click", e => {
    const a = e.target.closest("[data-sel]")?.dataset.sel;
    if (a === "prev") move(selected, selected - 1);
    else if (a === "next") move(selected, selected + 1);
    else if (a === "first") move(selected, 0);
    else if (a === "remove") removeSel();
    else if (a === "done") select(-1);
    const f = e.target.closest("[data-focus]");
    if (f) {
      const [fx, fy] = f.dataset.focus.split(",").map(Number);
      commit(); Object.assign(board.items[selected], { fx, fy }); draw(); drawSel(); save();
    }
    const z = e.target.closest('[data-switch="itemsize"] > button');
    if (z && setSize(selected, z.dataset.value)) { draw(); drawSel(); save(); }
    const b = e.target.closest('[data-switch="itemfit"] > button');
    if (b) {
      commit();
      const it = board.items[selected];
      if (b.dataset.value === "auto") delete it.fit; else it.fit = b.dataset.value;
      draw(); drawSel(); save();
    }
  });
  selbar.addEventListener("input", e => {
    const t = e.target, it = board.items[selected];
    if (!it || !t.dataset.item) return;
    startGesture();
    it[t.dataset.item] = t.value;
    draw(); save();
  });
  selbar.addEventListener("focusout", endGesture);

  // --- board: tap to select, drag to reorder (mouse at once; touch after a long press) ---
  let drag = null;
  const clearDrag = () => {
    if (!drag) return;
    clearTimeout(drag.timer);
    drag.tile?.classList.remove("dragging", "lift");
    if (drag.tile) drag.tile.style.transform = "";
    boardEl.querySelectorAll(".over").forEach(o => o.classList.remove("over"));
    boardEl.classList.remove("is-dragging");
    drag = null;
  };
  let resize = null;
  boardEl.addEventListener("pointerdown", e => {
    if (e.button > 0) return;
    if (e.target.closest(".b-handle") && selected >= 0) {
      e.preventDefault();
      const r = e.target.closest(".b-tile").getBoundingClientRect();
      const it = board.items[selected];
      const span = { l: 2, xl: 3 }[it.size] || 1;
      resize = { pid: e.pointerId, x0: e.clientX, y0: e.clientY, start: SIZES.indexOf(it.size || "m"),
                 unit: Math.max(24, Math.min(r.width, r.height) / span * 0.55), committed: false };
      try { boardEl.setPointerCapture(e.pointerId); } catch {}
      boardEl.classList.add("is-resizing");
      return;
    }
    const tile = e.target.closest(".b-tile");
    if (!tile) { if (selected >= 0) select(-1); return; }
    const touch = e.pointerType === "touch";
    drag = { i: +tile.dataset.i, tile, x0: e.clientX, y0: e.clientY, armed: !touch, started: false, over: -1, touch, pid: e.pointerId };
    if (touch) drag.timer = setTimeout(() => { if (drag) { drag.armed = true; tile.classList.add("lift"); navigator.vibrate?.(8); } }, 260);
  });
  boardEl.addEventListener("pointermove", e => {
    if (resize && e.pointerId === resize.pid) {
      const d = ((e.clientX - resize.x0) + (e.clientY - resize.y0)) / 2;
      const k = Math.max(0, Math.min(SIZES.length - 1, resize.start + Math.round(d / resize.unit)));
      if (setSize(selected, SIZES[k], !resize.committed)) { resize.committed = true; draw(); }
      return;
    }
    if (!drag || e.pointerId !== drag.pid) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0, dist = Math.hypot(dx, dy);
    if (!drag.armed) { if (dist > 8) { drag.cancelled = true; clearDrag(); } return; }
    if (!drag.started) {
      if (dist < 5) return;
      drag.started = true;
      drag.tile.classList.add("dragging");
      boardEl.classList.add("is-dragging");
      try { boardEl.setPointerCapture(e.pointerId); } catch {}
    }
    drag.tile.style.transform = `translate(${dx}px, ${dy}px)`;
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest(".b-tile");
    const over = under && under !== drag.tile ? +under.dataset.i : -1;
    if (over !== drag.over) {
      boardEl.querySelectorAll(".over").forEach(o => o.classList.remove("over"));
      if (over >= 0) under.classList.add("over");
      drag.over = over;
    }
  });
  const endResize = () => {
    if (!resize) return;
    const changed = resize.committed;
    resize = null;
    boardEl.classList.remove("is-resizing");
    if (changed) { drawSel(); save(); }
  };
  boardEl.addEventListener("pointerup", e => {
    if (resize && e.pointerId === resize.pid) { endResize(); return; }
    if (!drag || e.pointerId !== drag.pid) return;
    const d = drag;
    clearDrag();
    if (d.started) { if (d.over >= 0) move(d.i, d.over, false); }
    else select(d.i === selected ? -1 : d.i);
  });
  boardEl.addEventListener("pointercancel", () => { clearDrag(); endResize(); });
  // Once a long press arms a touch drag, stop the page from scrolling under the finger.
  const onTouchMove = e => { if (drag?.armed || resize) e.preventDefault(); };
  boardEl.addEventListener("touchmove", onTouchMove, { passive: false });
  boardEl.addEventListener("contextmenu", e => { if (drag?.touch) e.preventDefault(); });

  // --- keyboard ---
  const onKey = e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === "y" && !typing) { e.preventDefault(); redo(); return; }
    if (typing || selected < 0) return;
    if (e.key === "Escape") select(-1);
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeSel(); }
    else if (e.key === "+" || e.key === "=") { e.preventDefault(); stepSize(1); }
    else if (e.key === "-" || e.key === "_") { e.preventDefault(); stepSize(-1); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); move(selected, selected - 1); }
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); move(selected, selected + 1); }
  };
  document.addEventListener("keydown", onKey);

  // --- sizing ---
  let lastW = 0;
  const ro = new ResizeObserver(() => {
    const w = stagebox.clientWidth;
    if (w !== lastW) { lastW = w; draw(); placeBars(side); }
  });
  ro.observe(stagebox);
  const onResize = () => draw();
  window.addEventListener("resize", onResize);
  document.fonts?.ready.then(() => { if (boardEl.isConnected) draw(); });
  document.fonts?.load(`400 16px "${FONTS[s.font].load}"`).then(() => { if (boardEl.isConnected) draw(); }).catch(() => {});
  cleanup = () => {
    ro.disconnect();
    window.removeEventListener("resize", onResize);
    document.removeEventListener("keydown", onKey);
    clearTimeout(saveT);
    if (dirty) flush();
  };
}

// --- routing -----------------------------------------------------------------------

function route() {
  cleanup(); cleanup = () => {};
  const my = ++navId;
  const m = /^#\/c\/([a-z0-9][a-z0-9_-]*)/i.exec(location.hash);
  if (m) boardView(m[1].toLowerCase(), my);
  else landing();
  window.scrollTo(0, 0);
}

(async function boot() {
  authNote = await auth.finish();
  renderAccount();
  window.addEventListener("hashchange", route);
  route();
})();
