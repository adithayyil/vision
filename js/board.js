// The board: one model (every element's box, in board pixels) drawn two ways, as DOM for
// the page and onto a canvas for the PNG, so the export matches what's on screen.
import { LAYOUTS } from "./layout.js";

export const PAPERS = {
  white: { bg: "#ffffff" },
  bone:  { bg: "#f2efe9" },
  fog:   { bg: "#e9ebec" },
  sage:  { bg: "#e3e6dc" },
  ink:   { bg: "#121212" },
};

export const FORMATS = {
  square:   { label: "Square", ratio: 1 },
  portrait: { label: "Portrait 4:5", ratio: 4 / 5 },
  print:    { label: "Print A-size", ratio: 1 / Math.SQRT2 },
  letter:   { label: "Letter", ratio: 8.5 / 11 },
  phone:    { label: "Phone", ratio: 9 / 19.5 },
  desktop:  { label: "Desktop 16:9", ratio: 16 / 9 },
  custom:   { label: "Custom", ratio: null },
  free:     { label: "Free height", ratio: null },
};

export const FONTS = {
  areal: { label: "Areal", family: '"Areal", Arial, "Helvetica Neue", Helvetica, sans-serif', load: "Areal", bold: 700 },
  arealmono: { label: "Areal Mono", family: '"Areal Mono", "JetBrains Mono", ui-monospace, Menlo, monospace', load: "Areal Mono", bold: 700 },
  sans:  { label: "Inter", family: 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif', load: "Inter", bold: 600 },
  serif: { label: "Serif", family: '"Instrument Serif", Georgia, "Times New Roman", serif', load: "Instrument Serif", bold: 400 },
  mono:  { label: "JetBrains Mono", family: '"JetBrains Mono", ui-monospace, Menlo, monospace', load: "JetBrains Mono", bold: 600 },
};

// Image filters as CSS filter functions; the PNG applies the same math to pixels.
export const FILTERS = {
  none:  { label: "None", ops: [] },
  mono:  { label: "Mono", ops: [["grayscale", 1]] },
  noir:  { label: "Noir", ops: [["grayscale", 1], ["contrast", 1.35], ["brightness", 0.95]] },
  soft:  { label: "Soft", ops: [["saturate", 0.7], ["contrast", 0.9], ["brightness", 1.05]] },
  warm:  { label: "Warm", ops: [["sepia", 0.3], ["saturate", 1.15], ["contrast", 0.97]] },
};

export const DEFAULTS = {
  layout: "grid", count: 0, fit: "cover", gap: 1, margin: 6, radius: 0,
  format: "portrait", ratioW: 3, ratioH: 4,
  paper: "white", paperColor: "#e8e2d6", filter: "none",
  font: "areal", header: "split", titleSize: "s", footer: "on",
  captions: "off", quotes: "tinted", quoteSize: "m", exportSize: "large",
};

const TITLE_SIZES = { s: 1, m: 1.8, l: 3.2 };
const QUOTE_SIZES = { s: 0.8, m: 1, l: 1.35 };

export function ratioOf(s) {
  if (s.format === "custom") {
    const w = +s.ratioW, h = +s.ratioH;
    return w > 0 && h > 0 ? Math.min(4, Math.max(0.25, w / h)) : 3 / 4;
  }
  return FORMATS[s.format]?.ratio ?? null;
}

// --- color -------------------------------------------------------------------------

function hexToRgb(hex) {
  let h = String(hex || "").replace("#", "");
  if (h.length === 3) h = h.split("").map(c => c + c).join("");
  const n = parseInt(h, 16);
  return Number.isFinite(n) && h.length === 6 ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [255, 255, 255];
}
const toHex = rgb => "#" + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => toHex(hexToRgb(a).map((v, i) => v + (hexToRgb(b)[i] - v) * t));
function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
// Foreground, muted and tile tone for any paper color.
export function paperColors(s) {
  const bg = s.paper === "custom" ? (/^#[0-9a-f]{6}$/i.test(s.paperColor) ? s.paperColor : "#ffffff") : (PAPERS[s.paper] || PAPERS.white).bg;
  const dark = luminance(bg) < 0.35;
  const fg = dark ? "#ececec" : "#111111";
  return { bg, fg, muted: mix(bg, fg, dark ? 0.5 : 0.48), tone: mix(bg, fg, dark ? 0.07 : 0.05), dark };
}

// --- text measuring ----------------------------------------------------------------

let measureCtx = null;
function measurer(size, weight, family) {
  measureCtx ||= document.createElement("canvas").getContext("2d");
  measureCtx.font = `${weight || 400} ${size}px ${family}`;
  return measureCtx;
}

function ellipsize(text, size, maxW, weight, family) {
  text = String(text || "");
  if (maxW <= 0) return "";
  const ctx = measurer(size, weight, family);
  if (ctx.measureText(text).width <= maxW) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid).trimEnd() + "…").width <= maxW) lo = mid; else hi = mid - 1;
  }
  return lo ? text.slice(0, lo).trimEnd() + "…" : "";
}

// Word-wrap into at most maxLines lines of maxW; the last line gets an ellipsis if cut.
function wrap(text, size, maxW, maxLines, family) {
  const ctx = measurer(size, 400, family);
  const out = [];
  for (const para of String(text).split(/\n+/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + " " + word : word;
      if (ctx.measureText(next).width <= maxW || !line) line = next;
      else { out.push(line); line = word; }
    }
    if (line) out.push(line);
    if (out.length > maxLines) break;
  }
  const lines = out.slice(0, maxLines).map(l => ellipsize(l, size, maxW, 400, family));
  if (out.length > maxLines && lines.length) {
    const last = lines.length - 1;
    lines[last] = ellipsize(lines[last].replace(/…$/, "") + "…", size, maxW, 400, family);
  }
  return lines;
}

// A caption worth printing: yours if you wrote one; else the block's title, unless it's
// just a file name or a hash.
export function autoCaption(it) {
  const t = (it.title || "").trim();
  if (!t) return "";
  if (/\.(jpe?g|png|gif|webp|heic|avif|tiff?|bmp)$/i.test(t)) return "";
  if (/^[0-9a-f]{6,}([-_][0-9a-f]{2,})+/i.test(t) || /^[0-9a-f]{16,}$/i.test(t)) return "";
  if (/^(img|dsc|image|screenshot|photo|pxl)[\s_-]?\d/i.test(t)) return "";
  return t;
}
function captionFor(it, mode) {
  if (mode === "off") return "";
  const mine = (it.caption || "").trim();
  if (mode === "mine") return mine;
  return mine || autoCaption(it);
}

// --- model -------------------------------------------------------------------------

// Build the model for a board W pixels wide.
export function model(board, W) {
  const s = { ...DEFAULTS, ...board.settings };
  const paper = paperColors(s);
  const font = FONTS[s.font] || FONTS.areal;
  const fam = font.family;
  const ratio = ratioOf(s);
  // Margins and type scale with the sheet's area, so a wide desktop board and a tall phone
  // board read at the same weight as a portrait one.
  const area = Math.sqrt(W * (ratio ? W / ratio : W));
  const pad = Math.round(area * (+s.margin || 0) / 100);
  const meta = Math.max(7, area * 0.0155);
  const edge = Math.max(pad, meta * 1.6); // labels never touch the sheet's edge
  const items = board.items;
  const els = [];

  // Header
  const title = (board.title || "").trim(), subtitle = (board.subtitle || "").trim();
  const header = s.header !== "off" && (title || subtitle) ? s.header : "off";
  const tSize = meta * (TITLE_SIZES[s.titleSize] || 1);
  let headH = 0;
  if (header === "split") headH = Math.max(tSize, meta) * 1.2;
  else if (header !== "off") headH = (title ? tSize * 1.15 : 0) + (subtitle ? meta * 1.5 : 0);
  const headBand = headH ? headH + meta * 1.8 : 0;

  // Footer
  const footText = (board.footer ?? "").trim();
  const footer = s.footer !== "off";
  const footBand = footer ? meta * 3 : 0;

  const top = headH ? Math.max(pad, edge) : pad;
  const stageX = pad, stageW = Math.max(10, W - 2 * pad);
  const stageY = top + headBand;
  const g = +s.gap || 0;
  const gap = g === 0 ? 0 : g === 1 ? Math.max(1, W / 900) : W * g / 1000;
  const capMode = s.captions || "off";
  const capSize = meta * 0.92;
  const anyCaption = capMode !== "off" && items.some(it => captionFor(it, capMode));
  const cap = anyCaption ? capSize * 2.1 : 0;
  const fn = LAYOUTS[s.layout] || LAYOUTS.grid;

  let H, stageH;
  if (ratio) {
    H = W / ratio; // unrounded, so the PNG keeps the exact aspect (2880 × 3600, not 2877)
    stageH = Math.max(10, H - stageY - (footer ? Math.max(pad, edge) + footBand : pad));
  } else {
    stageH = null;
  }
  const lay = fn(items, stageW, stageH, gap, cap, { count: +s.count || 0, fit: s.fit });
  if (!ratio) {
    stageH = lay.height || stageW * 0.5;
    H = Math.round(stageY + stageH + (footer ? Math.max(pad, edge) + footBand : pad));
  }

  const radius = area * (+s.radius || 0) / 1000;
  const qs = QUOTE_SIZES[s.quoteSize] || 1;
  lay.boxes.forEach((b, i) => {
    const it = items[i];
    const cx = stageX + b.x, cy = stageY + b.y, cw = b.w, ch = Math.max(1, b.h - cap);
    const fit = it.fit === "cover" || it.fit === "contain" ? it.fit : b.fit;
    let x = cx, y = cy, w = cw, h = ch;
    if (fit === "contain" && it.kind !== "text") {
      const a = it.aspect || 1;
      w = cw; h = w / a;
      if (h > ch) { h = ch; w = h * a; }
      x = cx + (cw - w) / 2; y = cy + (ch - h) / 2;
    }
    // Small blocks sit inset in their cell (salon sizes its own blocks).
    if (it.size === "s" && !b.own) {
      const k = 0.66;
      x += w * (1 - k) / 2; y += h * (1 - k) / 2; w *= k; h *= k;
    }
    const r = Math.min(radius, w / 2, h / 2);
    if (it.kind === "text") {
      const size = Math.max(6, Math.min(area * 0.016 * qs, w * 0.075 * qs));
      const lh = size * (s.font === "serif" ? 1.3 : 1.45);
      const inner = Math.max(10, w - size * 3);
      const maxLines = Math.max(1, Math.floor((h - size * 2.4) / lh));
      const lines = wrap(it.text || "", size, inner, maxLines, fam);
      els.push({ type: "text", i, x, y, w, h, r, size, lh, lines, family: fam, color: paper.fg,
                 tone: s.quotes === "plain" ? null : paper.tone });
    } else {
      els.push({ type: "img", i, x, y, w, h, r, item: it, fx: it.fx ?? 0.5, fy: it.fy ?? 0.5, filter: s.filter });
    }
    const t = captionFor(it, capMode);
    if (cap && t) {
      const maxW = Math.max(w, cw * 0.9);
      els.push({ type: "label", x, y: cy + ch + capSize * 0.5, size: capSize, color: paper.muted, align: "left",
                 family: fam, maxW, text: ellipsize(t, capSize, maxW, 400, fam) });
    }
  });

  if (header !== "off") {
    const tw = font.bold;
    if (header === "split") {
      const y = top + (Math.max(tSize, meta) - tSize) * 0.6;
      if (title) els.push({ type: "label", x: pad, y, size: tSize, weight: tw, color: paper.fg, align: "left", family: fam,
                            text: ellipsize(title, tSize, stageW * (subtitle ? 0.66 : 1), tw, fam) });
      if (subtitle) els.push({ type: "label", x: W - pad, y: top + (Math.max(tSize, meta) - meta) * 0.75, size: meta, color: paper.muted,
                               align: "right", family: fam, text: ellipsize(subtitle, meta, stageW * (title ? 0.32 : 1), 400, fam) });
    } else {
      const align = header === "centered" ? "center" : "left";
      const x = align === "center" ? W / 2 : pad;
      let y = top;
      if (title) { els.push({ type: "label", x, y, size: tSize, weight: tw, color: paper.fg, align, family: fam,
                              text: ellipsize(title, tSize, stageW, tw, fam) }); y += tSize * 1.15 + meta * 0.3; }
      if (subtitle) els.push({ type: "label", x, y, size: meta, color: paper.muted, align, family: fam,
                               text: ellipsize(subtitle, meta, stageW, 400, fam) });
    }
  }
  if (footer) {
    const y = H - Math.max(pad, edge) - meta * 1.2;
    const count = `${items.length} ${items.length === 1 ? "block" : "blocks"}`;
    if (footText) els.push({ type: "label", x: pad, y, size: meta, color: paper.muted, align: "left", family: fam,
                             text: ellipsize(footText, meta, stageW * 0.72, 400, fam) });
    els.push({ type: "label", x: W - pad, y, size: meta, color: paper.muted, align: "right", family: fam, text: count });
  }
  return { W, H, paper, els, font, empty: !items.length, stage: { x: stageX, y: stageY, w: stageW, h: stageH } };
}

// --- DOM ---------------------------------------------------------------------------

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const px = v => `${Math.round(v * 100) / 100}px`;

export function cssFilter(name) {
  const ops = FILTERS[name]?.ops || [];
  return ops.length ? ops.map(([f, v]) => `${f}(${v})`).join(" ") : "none";
}

export function renderDOM(el, m, { selected = -1 } = {}) {
  el.style.width = px(m.W);
  el.style.height = px(m.H);
  el.style.background = m.paper.bg;
  el.style.color = m.paper.fg;
  el.classList.toggle("dark", m.paper.dark);
  const parts = m.els.map(e => {
    const box = `left:${px(e.x)};top:${px(e.y)};width:${px(e.w)};height:${px(e.h)};border-radius:${px(e.r || 0)}`;
    const sel = e.i === selected ? " sel" : "";
    const handle = sel ? `<span class="b-handle" aria-hidden="true"></span>` : "";
    if (e.type === "img") {
      return `<div class="b-tile b-img${sel}" data-i="${e.i}" tabindex="-1" style="${box}">` +
        `<img src="${esc(e.item.src)}" alt="${esc(e.item.title)}" draggable="false" decoding="async" ` +
        `style="object-position:${(e.fx * 100).toFixed(1)}% ${(e.fy * 100).toFixed(1)}%;filter:${cssFilter(e.filter)}">${handle}</div>`;
    }
    if (e.type === "text") {
      const top = (e.h - e.lines.length * e.lh) / 2;
      return `<div class="b-tile b-text${sel}" data-i="${e.i}" tabindex="-1" style="${box};background:${e.tone || "transparent"};` +
        `font-family:${esc(e.family)};font-size:${px(e.size)};line-height:${px(e.lh)}">` +
        `<div style="position:absolute;left:0;right:0;top:${px(top)}">${e.lines.map(l => `<div>${esc(l)}</div>`).join("")}</div>${handle}</div>`;
    }
    const pos = e.align === "right" ? `right:${px(m.W - e.x)}` : e.align === "center" ? `left:0;right:0;text-align:center` : `left:${px(e.x)}`;
    return `<div class="b-label" style="${pos};top:${px(e.y)};font-family:${esc(e.family)};font-size:${px(e.size)};` +
      `line-height:${px(e.size * 1.2)};color:${e.color};font-weight:${e.weight || 400}${e.maxW ? `;max-width:${px(e.maxW)}` : ""}">${esc(e.text)}</div>`;
  });
  if (m.empty) {
    const s = m.stage;
    parts.push(`<div class="b-empty" style="left:${px(s.x)};top:${px(s.y)};width:${px(s.w)};height:${px(s.h)};color:${m.paper.muted}">` +
      `Pick blocks below to start the board.</div>`);
  }
  el.innerHTML = parts.join("");
}

// --- PNG ---------------------------------------------------------------------------

function load(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.decoding = "async";
    im.onload = () => res(im);
    im.onerror = () => rej(new Error("image failed: " + src));
    im.src = src;
  });
}

// The CSS filter functions, applied to pixels (sRGB, like browsers do for CSS filters).
function matrixFor(f, a) {
  const s = 1 - a;
  if (f === "grayscale") return [
    0.2126 + 0.7874 * s, 0.7152 - 0.7152 * s, 0.0722 - 0.0722 * s,
    0.2126 - 0.2126 * s, 0.7152 + 0.2848 * s, 0.0722 - 0.0722 * s,
    0.2126 - 0.2126 * s, 0.7152 - 0.7152 * s, 0.0722 + 0.9278 * s];
  if (f === "sepia") return [
    0.393 + 0.607 * s, 0.769 - 0.769 * s, 0.189 - 0.189 * s,
    0.349 - 0.349 * s, 0.686 + 0.314 * s, 0.168 - 0.168 * s,
    0.272 - 0.272 * s, 0.534 - 0.534 * s, 0.131 + 0.869 * s];
  if (f === "saturate") return [
    0.213 + 0.787 * a, 0.715 - 0.715 * a, 0.072 - 0.072 * a,
    0.213 - 0.213 * a, 0.715 + 0.285 * a, 0.072 - 0.072 * a,
    0.213 - 0.213 * a, 0.715 - 0.715 * a, 0.072 + 0.928 * a];
  return null;
}
function filterPixels(data, ops) {
  for (const [f, a] of ops) {
    const M = matrixFor(f, a);
    for (let p = 0; p < data.length; p += 4) {
      let r = data[p], g = data[p + 1], b = data[p + 2];
      if (M) {
        const nr = M[0] * r + M[1] * g + M[2] * b, ng = M[3] * r + M[4] * g + M[5] * b, nb = M[6] * r + M[7] * g + M[8] * b;
        r = nr; g = ng; b = nb;
      } else if (f === "contrast") {
        r = (r - 127.5) * a + 127.5; g = (g - 127.5) * a + 127.5; b = (b - 127.5) * a + 127.5;
      } else if (f === "brightness") {
        r *= a; g *= a; b *= a;
      }
      data[p] = r; data[p + 1] = g; data[p + 2] = b; // Uint8ClampedArray clamps
    }
  }
}

function clipRound(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (r > 0 && ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.clip();
}

async function draw(m, scale) {
  const fams = [...new Set([m.font.load])];
  await Promise.all(fams.flatMap(f => [document.fonts.load(`400 16px "${f}"`), document.fonts.load(`600 16px "${f}"`)])).catch(() => {});
  const c = document.createElement("canvas");
  c.width = Math.round(m.W * scale);
  c.height = Math.round(m.H * scale);
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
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
      ctx.save();
      clipRound(ctx, e.x, e.y, e.w, e.h, e.r);
      if (!im) { ctx.fillStyle = m.paper.tone; ctx.fillRect(e.x, e.y, e.w, e.h); ctx.restore(); return; }
      // object-fit: cover with object-position fx/fy
      const iw = im.naturalWidth, ih = im.naturalHeight, ir = iw / ih, br = e.w / e.h;
      let sw = iw, sh = ih;
      if (ir > br) sw = ih * br; else sh = iw / br;
      const sx = (iw - sw) * e.fx, sy = (ih - sh) * e.fy;
      const ops = FILTERS[e.filter]?.ops || [];
      if (ops.length) {
        const ow = Math.max(1, Math.round(e.w * scale)), oh = Math.max(1, Math.round(e.h * scale));
        const off = document.createElement("canvas");
        off.width = ow; off.height = oh;
        const o = off.getContext("2d");
        o.imageSmoothingQuality = "high";
        o.drawImage(im, sx, sy, sw, sh, 0, 0, ow, oh);
        const data = o.getImageData(0, 0, ow, oh);
        filterPixels(data.data, ops);
        o.putImageData(data, 0, 0);
        ctx.drawImage(off, e.x, e.y, e.w, e.h);
      } else {
        ctx.drawImage(im, sx, sy, sw, sh, e.x, e.y, e.w, e.h);
      }
      ctx.restore();
    } else if (e.type === "text") {
      if (e.tone) {
        ctx.save(); clipRound(ctx, e.x, e.y, e.w, e.h, e.r);
        ctx.fillStyle = e.tone; ctx.fillRect(e.x, e.y, e.w, e.h);
        ctx.restore();
      }
      ctx.fillStyle = e.color;
      ctx.font = `400 ${e.size}px ${e.family}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const top = e.y + (e.h - e.lines.length * e.lh) / 2;
      e.lines.forEach((l, j) => ctx.fillText(l, e.x + e.w / 2, top + e.lh * (j + 0.5)));
    } else {
      ctx.fillStyle = e.color;
      ctx.font = `${e.weight || 400} ${e.size}px ${e.family}`;
      ctx.textAlign = e.align;
      ctx.textBaseline = "middle";
      ctx.fillText(e.text, e.align === "center" ? m.W / 2 : e.x, e.y + e.size * 0.6);
    }
  });
  const blob = await new Promise(res => c.toBlob(res, "image/png"));
  c.width = c.height = 0; // free the memory now
  return blob;
}

// Render to a PNG blob. Big canvases can fail (Safari caps canvas area), so step the
// scale down until one succeeds.
export async function toPNG(m, scale) {
  let s = scale;
  for (let tries = 0; tries < 4; tries++) {
    try {
      const blob = await draw(m, s);
      if (blob) return { blob, width: Math.round(m.W * s), height: Math.round(m.H * s) };
    } catch (err) {
      if (tries === 3) throw err;
    }
    s *= 0.7;
  }
  throw new Error("Couldn't render the PNG at any size.");
}
