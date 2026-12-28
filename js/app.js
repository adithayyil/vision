import * as auth from "./auth.js";
import * as arena from "./arena.js";
import { FEATURED } from "./config.js";
import { model, renderDOM, toPNG, PAPERS, FORMATS } from "./board.js";

const $ = (s, el = document) => el.querySelector(s);
const main = $("#main");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = n => (n == null ? "" : Number(n).toLocaleString("en-US"));

let authNote = "";
let cleanup = () => {};

// --- storage (per-browser conveniences: boards you were making, last settings) ----------

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// --- view switch -------------------------------------------------------------------

function switchHTML(name, options, current) {
  return `<div class="sl" role="group" data-switch="${name}"><span class="track"></span><span class="bar"></span>` +
    options.map(o => `<button type="button" data-value="${o.value}" aria-current="${o.value === current}">` +
      `${o.swatch ? `<span class="sw" style="background:${o.swatch}"></span>` : ""}${esc(o.label)}</button>`).join("") +
    `</div>`;
}
function placeBars(root = document) {
  root.querySelectorAll(".sl").forEach(sl => {
    const on = sl.querySelector('button[aria-current="true"]'), bar = sl.querySelector(".bar");
    if (!on || !bar) return;
    bar.style.setProperty("--on-y", on.offsetTop + "px");
    bar.style.setProperty("--on-h", on.offsetHeight + "px");
    requestAnimationFrame(() => bar.setAttribute("data-placed", ""));
  });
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
  el.innerHTML = `<span class="gray">signed in</span> <button class="text-button" type="button" data-signout>Sign out</button>`;
  try {
    const me = await arena.me();
    if (me) el.innerHTML = `<span class="gray">${esc(me.name)}</span> <button class="text-button" type="button" data-signout>Sign out</button>`;
  } catch {}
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
          <p class="gray">Grid, rows, a feature, or a loose salon hang. Square, portrait, a phone or desktop wallpaper.</p>
        </div>
        <div class="how">
          <span class="lbl">Open a channel</span>
          <form class="open" id="open">
            <input id="open-input" placeholder="are.na/someone/a-channel, or its slug" autocomplete="off" spellcheck="false" aria-label="Are.na channel">
            <button type="submit">Open</button>
          </form>
          <p class="err" id="open-err"></p>
        </div>
      </div>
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

  if (auth.available() && auth.token()) loadMine();
  loadFeatured();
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

const DEFAULTS = { layout: "grid", format: "portrait", paper: "white", gap: "hairline", labels: "on", captions: "off" };
const MAX_ON_BOARD = 48;

function nextYear() {
  const d = new Date();
  return String(d.getMonth() >= 10 ? d.getFullYear() + 1 : d.getFullYear());
}

async function boardView(slug) {
  main.innerHTML = `<div class="loader">loading ${esc(slug)}…</div>`;
  let c, first;
  try {
    [c, first] = await Promise.all([arena.channel(slug), arena.contents(slug, 1)]);
  } catch (err) {
    setChannel(null);
    const offer = err.status !== 429 && auth.available() && !auth.token();
    main.innerHTML = `<div class="wrap"><div class="side"></div><div class="work">
      <p>${esc(err.message)}</p>
      ${offer ? `<p style="margin-top:var(--line)"><a href="#" data-signin>Sign in with Are.na</a></p>` : ""}
      <p style="margin-top:var(--line)"><a href="#/">Back to the index</a></p></div></div>`;
    return;
  }
  if (location.hash !== "#/c/" + slug) return; // navigated away while loading
  setChannel(c);
  document.title = `${c.title} · vision`;

  const key = "vision.board." + slug;
  const saved = store.get(key);
  const board = {
    title: saved?.title ?? c.title,
    subtitle: saved?.subtitle ?? nextYear(),
    source: `are.na/${c.owner.slug ? c.owner.slug + "/" : ""}${c.slug}`,
    items: saved?.items ?? first.items.filter(i => i.kind === "image").slice(0, 9),
    settings: { ...DEFAULTS, ...store.get("vision.settings"), ...saved?.settings },
  };
  const pool = { items: first.items, page: 1, more: first.more, total: first.total };

  let saveT = 0;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      store.set(key, { title: board.title, subtitle: board.subtitle, items: board.items, settings: board.settings });
      store.set("vision.settings", board.settings);
    }, 250);
  };

  const s = board.settings;
  main.innerHTML = `
  <div class="wrap maker">
    <aside class="side" id="side">
      <div class="wide">
        <label class="field"><span class="lbl">Title</span><input id="f-title" value="${esc(board.title)}" spellcheck="false"></label>
      </div>
      <div class="wide">
        <label class="field"><span class="lbl">Subtitle</span><input id="f-sub" value="${esc(board.subtitle)}" spellcheck="false"></label>
      </div>
      <div><span class="lbl">Layout</span>${switchHTML("layout", [
        { value: "grid", label: "Grid" }, { value: "rows", label: "Rows" },
        { value: "feature", label: "Feature" }, { value: "float", label: "Salon" }], s.layout)}</div>
      <div><span class="lbl">Format</span>${switchHTML("format",
        Object.entries(FORMATS).map(([value, f]) => ({ value, label: f.label })), s.format)}</div>
      <div><span class="lbl">Paper</span>${switchHTML("paper",
        Object.entries(PAPERS).map(([value, p]) => ({ value, label: value[0].toUpperCase() + value.slice(1), swatch: p.bg })), s.paper)}</div>
      <div><span class="lbl">Gap</span>${switchHTML("gap", [
        { value: "none", label: "None" }, { value: "hairline", label: "Hairline" }, { value: "air", label: "Air" }], s.gap)}</div>
      <div><span class="lbl">Labels</span>${switchHTML("labels", [{ value: "on", label: "On" }, { value: "off", label: "Off" }], s.labels)}</div>
      <div><span class="lbl">Captions</span>${switchHTML("captions", [{ value: "off", label: "Off" }, { value: "on", label: "On" }], s.captions)}</div>
      <div class="wide actions">
        <span class="lbl">Board</span>
        <button class="text-button" type="button" id="a-png">Download PNG</button>
        <button class="text-button" type="button" id="a-shuffle">Shuffle</button>
        <button class="text-button" type="button" id="a-fill">Fill with images</button>
        <button class="text-button" type="button" id="a-clear">Clear</button>
      </div>
    </aside>
    <div class="work" id="work">
      <div class="stagebox"><div class="board" id="board"></div></div>
      <div class="boardmeta"><span id="b-dims"></span><span class="hint">Drag to reorder · × to remove</span></div>
      <div class="poolhead"><span><span class="lbl" style="display:inline">Blocks</span> <span class="gray" id="pool-count"></span></span>
        <span class="gray">Click to add or remove</span></div>
      <div class="pool" id="pool"></div>
      <div class="poolfoot"><button class="text-button" type="button" id="pool-more" hidden>Load more</button>
        <span class="err" id="pool-err" style="margin:0 0 0 12px"></span></div>
    </div>
  </div>`;
  placeBars(main);

  const boardEl = $("#board"), poolEl = $("#pool"), stagebox = $(".stagebox");
  let current = null;

  function sizeFor() {
    const ratio = FORMATS[s.format]?.ratio;
    const avail = stagebox.clientWidth;
    if (!ratio) return Math.max(240, avail);
    const maxH = Math.max(320, window.innerHeight - 140);
    return Math.max(220, Math.min(avail, maxH * ratio));
  }
  function draw() {
    if (!boardEl.isConnected) return;
    current = model(board, sizeFor());
    renderDOM(boardEl, current);
    $(".boardmeta").style.width = current.W + "px";
    const sc = exportScale(current);
    $("#b-dims").textContent = `${FORMATS[s.format].label} · PNG ${Math.round(current.W * sc)} × ${Math.round(current.H * sc)}`;
  }
  function drawPool() {
    const picked = new Map(board.items.map((it, i) => [it.id, i + 1]));
    poolEl.innerHTML = pool.items.map(it => {
      const n = picked.get(it.id);
      const face = it.kind === "image"
        ? `<img src="${esc(it.thumb)}" alt="" loading="lazy" decoding="async">`
        : `<span class="txt">${esc(it.text.slice(0, 160))}</span>`;
      return `<button type="button" data-id="${it.id}" aria-pressed="${!!n}" data-n="${n || ""}" title="${esc(it.title || (it.kind === "text" ? "text" : ""))}">${face}</button>`;
    }).join("");
    $("#pool-count").textContent = pool.total != null ? `· ${fmt(pool.total)} in the channel, ${board.items.length} on the board` : "";
    $("#pool-more").hidden = !pool.more;
  }
  const update = () => { draw(); drawPool(); save(); };
  update();

  // Settings
  $("#side").addEventListener("click", e => {
    const b = e.target.closest(".sl > button");
    if (!b) return;
    const sl = b.closest(".sl");
    s[sl.dataset.switch] = b.dataset.value;
    sl.querySelectorAll("button").forEach(x => x.setAttribute("aria-current", String(x === b)));
    placeBars(sl.parentElement);
    update();
  });
  $("#f-title").addEventListener("input", e => { board.title = e.target.value; draw(); save(); });
  $("#f-sub").addEventListener("input", e => { board.subtitle = e.target.value; draw(); save(); });

  // Actions
  $("#a-shuffle").addEventListener("click", () => {
    const a = board.items;
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    update();
  });
  $("#a-clear").addEventListener("click", () => { board.items = []; update(); });
  $("#a-fill").addEventListener("click", () => {
    const have = new Set(board.items.map(i => i.id));
    const want = Math.max(0, 12 - board.items.length);
    board.items.push(...pool.items.filter(i => i.kind === "image" && !have.has(i.id)).slice(0, want));
    update();
  });
  $("#a-png").addEventListener("click", async e => {
    const btn = e.currentTarget;
    if (!board.items.length) return;
    btn.disabled = true; btn.textContent = "Rendering…";
    try {
      const blob = await toPNG(current, exportScale(current));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${slug}-vision-board.png`;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      btn.textContent = "Download PNG";
    } catch (err) {
      btn.textContent = "Couldn't render the PNG; try again";
      console.error(err);
    } finally { btn.disabled = false; }
  });

  // Pool: click to add or remove
  poolEl.addEventListener("click", e => {
    const b = e.target.closest("button[data-id]");
    if (!b) return;
    const id = +b.dataset.id;
    const i = board.items.findIndex(x => x.id === id);
    if (i >= 0) board.items.splice(i, 1);
    else if (board.items.length < MAX_ON_BOARD) board.items.push(pool.items.find(x => x.id === id));
    update();
  });
  $("#pool-more").addEventListener("click", async e => {
    const btn = e.currentTarget;
    btn.disabled = true; btn.textContent = "Loading…"; $("#pool-err").textContent = "";
    try {
      const next = await arena.contents(slug, pool.page + 1);
      pool.page += 1; pool.more = next.more;
      const seen = new Set(pool.items.map(i => i.id));
      pool.items.push(...next.items.filter(i => !seen.has(i.id)));
      drawPool();
    } catch (err) { $("#pool-err").textContent = err.message; }
    btn.disabled = false; btn.textContent = "Load more";
  });

  // Board: × removes, drag to reorder
  boardEl.addEventListener("click", e => {
    const x = e.target.closest("[data-remove]");
    if (!x) return;
    board.items.splice(+x.dataset.remove, 1);
    update();
  });
  let from = -1;
  boardEl.addEventListener("dragstart", e => {
    const t = e.target.closest("[data-i]");
    if (!t) return;
    from = +t.dataset.i;
    t.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(from));
  });
  boardEl.addEventListener("dragover", e => {
    const t = e.target.closest("[data-i]");
    if (from < 0 || !t) return;
    e.preventDefault();
    boardEl.querySelectorAll(".over").forEach(o => o !== t && o.classList.remove("over"));
    if (+t.dataset.i !== from) t.classList.add("over");
  });
  boardEl.addEventListener("dragleave", e => { e.target.closest?.("[data-i]")?.classList.remove("over"); });
  boardEl.addEventListener("drop", e => {
    const t = e.target.closest("[data-i]");
    if (from < 0 || !t) return;
    e.preventDefault();
    const to = +t.dataset.i;
    if (to !== from) { const [it] = board.items.splice(from, 1); board.items.splice(to, 0, it); }
    from = -1;
    update();
  });
  boardEl.addEventListener("dragend", () => {
    from = -1;
    boardEl.querySelectorAll(".dragging, .over").forEach(o => o.classList.remove("dragging", "over"));
  });

  const ro = new ResizeObserver(() => draw());
  ro.observe(stagebox);
  const onResize = () => draw();
  window.addEventListener("resize", onResize);
  document.fonts?.ready.then(() => { if (boardEl.isConnected) draw(); });
  cleanup = () => { ro.disconnect(); window.removeEventListener("resize", onResize); };
}

// The PNG's scale: about 3600px on the long side, at least twice the screen size.
function exportScale(m) {
  return Math.min(6, Math.max(2, 3600 / Math.max(m.W, m.H)));
}

// --- routing -----------------------------------------------------------------------

function route() {
  cleanup(); cleanup = () => {};
  const m = /^#\/c\/([a-z0-9][a-z0-9_-]*)/i.exec(location.hash);
  if (m) boardView(m[1].toLowerCase());
  else landing();
  window.scrollTo(0, 0);
}

(async function boot() {
  authNote = await auth.finish();
  renderAccount();
  window.addEventListener("hashchange", route);
  route();
})();
