// The board: one model (every element's box, in board pixels) drawn two ways, as DOM for
// the page and onto a canvas for the PNG, so the export matches what's on screen.
import { LAYOUTS } from "./layout.js";

export const PAPERS = {
  white: { bg: "#ffffff", fg: "#111111", muted: "#8b8b8b", tone: "#f3f3f1" },
  bone:  { bg: "#f2efe9", fg: "#1b1a18", muted: "#8f897f", tone: "#e7e2d8" },
  fog:   { bg: "#e9ebec", fg: "#16181a", muted: "#80868b", tone: "#dde0e2" },
  ink:   { bg: "#121212", fg: "#ececec", muted: "#767676", tone: "#1f1f1f" },
};

export const FORMATS = {
  square:   { label: "Square", ratio: 1 },
  portrait: { label: "Portrait 4:5", ratio: 4 / 5 },
  phone:    { label: "Phone", ratio: 9 / 19.5 },
  desktop:  { label: "Desktop 16:9", ratio: 16 / 9 },
  free:     { label: "Free", ratio: null },
};

export const GAPS = { none: 0, hairline: 0.0012, air: 0.018 };

const FONT = 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif';
let measureCtx = null;
function measurer(size, weight = 400) {
  measureCtx ||= document.createElement("canvas").getContext("2d");
  measureCtx.font = `${weight} ${size}px ${FONT}`;
  return measureCtx;
}

function ellipsize(text, size, maxW, weight) {
  const ctx = measurer(size, weight);
  if (ctx.measureText(text).width <= maxW) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid).trimEnd() + "…").width <= maxW) lo = mid; else hi = mid - 1;
  }
  return lo ? text.slice(0, lo).trimEnd() + "…" : "";
}

// Word-wrap into at most maxLines lines of maxW; the last line gets an ellipsis if cut.
function wrap(text, size, maxW, maxLines) {
  const ctx = measurer(size);
  const out = [];
  for (const para of text.split(/\n+/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + " " + word : word;
      if (ctx.measureText(next).width <= maxW || !line) line = next;
      else { out.push(line); line = word; }
    }
    if (line) out.push(line);
    if (out.length > maxLines) break;
  }
  const lines = out.slice(0, maxLines).map(l => ellipsize(l, size, maxW));
  if (out.length > maxLines && lines.length) {
    const last = lines.length - 1;
    lines[last] = ellipsize(lines[last].replace(/…$/, "") + "…", size, maxW);
  }
  return lines;
}

// A caption worth printing: the block's title, unless it's just a file name or a hash.
function caption(it) {
  const t = (it.title || "").trim();
  if (!t) return "";
  if (/\.(jpe?g|png|gif|webp|heic|avif|tiff?|bmp)$/i.test(t)) return "";
  if (/^[0-9a-f]{6,}([-_][0-9a-f]{2,})+/i.test(t) || /^[0-9a-f]{16,}$/i.test(t)) return "";
  if (/^(img|dsc|image|screenshot|photo)[\s_-]?\d/i.test(t)) return "";
  return t;
}

// Build the model for a board W pixels wide.
export function model(board, W) {
  const s = board.settings;
  const paper = PAPERS[s.paper] || PAPERS.white;
  const ratio = FORMATS[s.format]?.ratio ?? null;
  // Margins and type scale with the sheet's area, so a wide desktop board and a tall phone
  // board read at the same weight as a portrait one.
  const area = Math.sqrt(W * (ratio ? W / ratio : W));
  const pad = Math.round(area * 0.06);
  const meta = Math.max(8, area * 0.0155);
  const labels = s.labels !== "off";
  const band = labels ? meta * 3.2 : 0;
  const stageX = pad, stageY = pad + band, stageW = W - 2 * pad;
  const gap = Math.max(GAPS[s.gap] ? 1 : 0, W * (GAPS[s.gap] ?? 0));
  const capSize = meta * 0.92;
  const cap = s.captions === "on" ? capSize * 2.2 : 0;
  const items = board.items;
  const fn = LAYOUTS[s.layout] || LAYOUTS.grid;

  let H, stageH;
  if (ratio) {
    H = Math.round(W / ratio);
    stageH = H - stageY - pad - band;
  } else {
    stageH = null;
  }
  const lay = fn(items, stageW, stageH, gap, cap);
  if (!ratio) { stageH = lay.height || stageW * 0.5; H = Math.round(stageY + stageH + band + pad); }

  const els = [];
  lay.boxes.forEach((b, i) => {
    const it = items[i];
    const x = stageX + b.x, y = stageY + b.y, w = b.w, h = b.h - cap;
    if (it.kind === "text") {
      const size = Math.max(7, Math.min(W * 0.016, w * 0.075));
      const lh = size * 1.45;
      const inner = Math.max(10, w - size * 3);
      const maxLines = Math.max(1, Math.floor((h - size * 3) / lh));
      const lines = wrap(it.text, size, inner, maxLines);
      els.push({ type: "text", i, x, y, w, h, size, lh, lines, color: paper.fg, tone: paper.tone });
    } else {
      els.push({ type: "img", i, x, y, w, h, fit: b.fit, item: it });
    }
    if (cap) {
      const t = caption(it);
      els.push({ type: "label", x, y: y + h + capSize * 0.55, size: capSize, color: paper.muted, align: "left",
                 text: ellipsize(t, capSize, w) });
    }
  });

  if (labels) {
    const top = pad, bot = H - pad - meta * 1.2;
    const left = board.title || "", right = board.subtitle || "";
    els.push({ type: "label", x: pad, y: top, size: meta, weight: 600, color: paper.fg, align: "left",
               text: ellipsize(left, meta, stageW * 0.6, 600) });
    els.push({ type: "label", x: W - pad, y: top, size: meta, color: paper.muted, align: "right",
               text: ellipsize(right, meta, stageW * 0.38) });
    els.push({ type: "label", x: pad, y: bot, size: meta, color: paper.muted, align: "left",
               text: ellipsize(board.source || "", meta, stageW * 0.7) });
    els.push({ type: "label", x: W - pad, y: bot, size: meta, color: paper.muted, align: "right",
               text: `${items.length} ${items.length === 1 ? "block" : "blocks"}` });
  }
  return { W, H, paper, els, empty: !items.length, stage: { x: stageX, y: stageY, w: stageW, h: stageH } };
}

// --- DOM ---------------------------------------------------------------------------

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const px = v => `${Math.round(v * 100) / 100}px`;

export function renderDOM(el, m) {
  el.style.width = px(m.W);
  el.style.height = px(m.H);
  el.style.background = m.paper.bg;
  el.style.color = m.paper.fg;
  const parts = m.els.map(e => {
    const box = `left:${px(e.x)};top:${px(e.y)};width:${px(e.w)};height:${px(e.h)}`;
    if (e.type === "img") {
      return `<div class="b-img" data-i="${e.i}" draggable="true" style="${box}">` +
        `<img src="${esc(e.item.src)}" alt="${esc(e.item.title)}" draggable="false" loading="lazy" decoding="async" style="object-fit:${e.fit}">` +
        `<button class="b-x" type="button" data-remove="${e.i}" aria-label="remove">×</button></div>`;
    }
    if (e.type === "text") {
      const top = (e.h - e.lines.length * e.lh) / 2;
      return `<div class="b-text" data-i="${e.i}" draggable="true" style="${box};background:${e.tone};font-size:${px(e.size)};line-height:${px(e.lh)}">` +
        `<div style="position:absolute;left:0;right:0;top:${px(top)}">${e.lines.map(l => `<div>${esc(l)}</div>`).join("")}</div>` +
        `<button class="b-x" type="button" data-remove="${e.i}" aria-label="remove">×</button></div>`;
    }
    const pos = e.align === "right" ? `right:${px(m.W - e.x)}` : `left:${px(e.x)}`;
    return `<div class="b-label" style="${pos};top:${px(e.y)};font-size:${px(e.size)};line-height:${px(e.size * 1.2)};color:${e.color};font-weight:${e.weight || 400}">${esc(e.text)}</div>`;
  });
  if (m.empty) {
    const s = m.stage;
    parts.push(`<div class="b-empty" style="left:${px(s.x)};top:${px(s.y)};width:${px(s.w)};height:${px(s.h)};color:${m.paper.muted}">Pick blocks below to start the board.</div>`);
  }
  el.innerHTML = parts.join("");
}

// --- PNG ---------------------------------------------------------------------------

function load(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => res(im);
    im.onerror = () => rej(new Error("image failed: " + src));
    im.src = src;
  });
}

export async function toPNG(m, scale) {
  await document.fonts.ready;
  await Promise.all([document.fonts.load(`400 16px Inter`), document.fonts.load(`600 16px Inter`)]).catch(() => {});
  const c = document.createElement("canvas");
  c.width = Math.round(m.W * scale);
  c.height = Math.round(m.H * scale);
  const ctx = c.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = m.paper.bg;
  ctx.fillRect(0, 0, m.W, m.H);
  ctx.imageSmoothingQuality = "high";

  const imgs = await Promise.all(m.els.map(e => e.type === "img"
    ? load(e.w * scale > 1000 ? e.item.large : e.item.src).catch(() => load(e.item.src)).catch(() => null)
    : null));

  m.els.forEach((e, k) => {
    if (e.type === "img") {
      const im = imgs[k];
      if (!im) { ctx.fillStyle = m.paper.tone; ctx.fillRect(e.x, e.y, e.w, e.h); return; }
      const ir = im.naturalWidth / im.naturalHeight, br = e.w / e.h;
      let sx = 0, sy = 0, sw = im.naturalWidth, sh = im.naturalHeight;
      if (e.fit === "cover") {
        if (ir > br) { sw = sh * br; sx = (im.naturalWidth - sw) / 2; }
        else { sh = sw / br; sy = (im.naturalHeight - sh) / 2; }
        ctx.drawImage(im, sx, sy, sw, sh, e.x, e.y, e.w, e.h);
      } else {
        let w = e.w, h = w / ir;
        if (h > e.h) { h = e.h; w = h * ir; }
        ctx.drawImage(im, e.x + (e.w - w) / 2, e.y + (e.h - h) / 2, w, h);
      }
    } else if (e.type === "text") {
      ctx.fillStyle = e.tone;
      ctx.fillRect(e.x, e.y, e.w, e.h);
      ctx.fillStyle = e.color;
      ctx.font = `400 ${e.size}px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const top = e.y + (e.h - e.lines.length * e.lh) / 2;
      e.lines.forEach((l, j) => ctx.fillText(l, e.x + e.w / 2, top + e.lh * (j + 0.5)));
    } else {
      ctx.fillStyle = e.color;
      ctx.font = `${e.weight || 400} ${e.size}px ${FONT}`;
      ctx.textAlign = e.align;
      ctx.textBaseline = "middle";
      ctx.fillText(e.text, e.x, e.y + e.size * 0.6);
    }
  });
  return new Promise(res => c.toBlob(res, "image/png"));
}
