// Board layouts. Pure functions: given items (each with an aspect ratio and an optional
// size), a stage width W, a stage height H (or null for "free", where the layout picks its
// own height), a gap, the height a caption takes, and options { count, fit }, return one
// cell per item plus the height used. A cell is { x, y, w, h, fit } where h includes the
// caption; fit is "cover" (crop to the cell) or "contain" (show the whole block inside).
// `count` is the number of columns (rows, for the rows layout), or 0 to pick one.
// An item's size ("s" | "m" | "l" | "xl") makes it span 2 or 3 cells (l, xl); "s" is
// handled by the board, which insets the block inside its cell.

const sum = a => a.reduce((s, v) => s + v, 0);
const SPAN = { l: 2, xl: 3 };
export const spanOf = it => SPAN[it?.size] || 1;

// A small stable hash, so "salon" scatters the same way every time for the same block.
export function rand(id, salt) {
  let h = 2166136261 ^ salt;
  const s = String(id);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// First-fit packing of square spans into c columns, in order. Returns each item's
// { col, row, s } and the number of rows used.
function pack(spans, c) {
  const occ = [];
  const free = (r, col, s) => {
    for (let y = r; y < r + s; y++) for (let x = col; x < col + s; x++) if (occ[y]?.[x]) return false;
    return true;
  };
  let rows = 0, start = 0; // never place before the row the previous item started on
  const out = spans.map(s0 => {
    const s = Math.min(s0, c);
    for (let r = start; ; r++) {
      for (let col = 0; col + s <= c; col++) {
        if (!free(r, col, s)) continue;
        for (let y = r; y < r + s; y++) { occ[y] ||= []; for (let x = col; x < col + s; x++) occ[y][x] = true; }
        rows = Math.max(rows, r + s);
        if (s0 === 1) start = r; // big blocks can let later small ones fill in beside them
        return { col, row: r, s };
      }
    }
  });
  return { places: out, rows };
}

// A grid of cells where big blocks span several. Picks the column count whose cells come
// closest to square without leaving many holes (unless `count` fixes it).
function cells(items, W, H, g, cap, count, fit, x0 = 0, y0 = 0) {
  const n = items.length;
  if (!n) return { boxes: [], height: 0 };
  const spans = items.map(spanOf);
  const units = sum(spans.map(s => s * s));
  const maxSpan = Math.max(...spans);
  let c;
  if (count > 0) c = count;
  else if (H == null) c = Math.max(Math.min(maxSpan, 3), units <= 3 ? n : Math.ceil(Math.sqrt(units)));
  else {
    let best = 1, bestScore = Infinity;
    for (let k = 1; k <= Math.max(1, Math.min(units, 12)); k++) {
      const { rows } = pack(spans, k);
      const cw = (W - (k - 1) * g) / k, ch = (H - (rows - 1) * g) / rows - cap;
      if (cw <= 0 || ch <= 0) continue;
      const score = Math.abs(Math.log(cw / ch)) + 0.6 * (k * rows - units) / units;
      if (score < bestScore) { bestScore = score; best = k; }
    }
    c = best;
  }
  const { places, rows } = pack(spans, c);
  const cw = Math.max(1, (W - (c - 1) * g) / c);
  const ch = H == null ? cw + cap : Math.max(1, (H - (rows - 1) * g) / rows);
  const boxes = places.map(({ col, row, s }) => ({
    x: x0 + col * (cw + g), y: y0 + row * (ch + g),
    w: s * cw + (s - 1) * g, h: s * ch + (s - 1) * g, fit,
  }));
  return { boxes, height: rows * ch + (rows - 1) * g, cols: c };
}

export function grid(items, W, H, g, cap, o = {}) {
  return cells(items, W, H, g, cap, o.count || 0, o.fit || "cover");
}

// One big block first, the rest in a grid beside it (landscape) or under it (portrait).
export function feature(items, W, H, g, cap, o = {}) {
  const n = items.length, fit = o.fit || "cover", count = o.count || 0;
  if (n <= 1) {
    const h = H == null ? W * 0.75 + cap : H;
    return { boxes: n ? [{ x: 0, y: 0, w: W, h, fit }] : [], height: n ? h : 0 };
  }
  const rest = items.slice(1), few = rest.length <= 2;
  if (H == null) {
    const heroH = W * 0.66 + cap;
    const r = cells(rest, W, null, g, cap, count, fit, 0, heroH + g);
    return { boxes: [{ x: 0, y: 0, w: W, h: heroH, fit }, ...r.boxes], height: heroH + g + r.height };
  }
  if (W >= H * 1.1) {
    const heroW = (W - g) * (few ? 0.6 : 0.5);
    const r = cells(rest, W - heroW - g, H, g, cap, count, fit, heroW + g, 0);
    return { boxes: [{ x: 0, y: 0, w: heroW, h: H, fit }, ...r.boxes], height: H };
  }
  const heroH = (H - g) * (few ? 0.62 : 0.55);
  const r = cells(rest, W, H - heroH - g, g, cap, count, fit, 0, heroH + g);
  return { boxes: [{ x: 0, y: 0, w: W, h: heroH, fit }, ...r.boxes], height: H };
}

// Split aspects, in order, into `r` rows of roughly equal total aspect.
function partition(idx, aspects, r) {
  const total = sum(idx.map(i => aspects[i])), target = total / r, rows = [];
  let row = [], acc = 0;
  idx.forEach((i, k) => {
    const a = aspects[i], left = idx.length - k, rowsLeft = r - rows.length;
    // Close the row when adding this item overshoots more than leaving it out would,
    // or when every remaining item is needed to fill the remaining rows.
    if (row.length && rowsLeft > 1 && (Math.abs(acc + a - target) > Math.abs(acc - target) || left < rowsLeft)) {
      rows.push(row); row = []; acc = 0;
    }
    row.push(i); acc += a;
  });
  if (row.length) rows.push(row);
  return rows;
}

// Rows in order: a big block gets a row of its own; the runs of ordinary blocks between
// them share `r` rows, in proportion to how wide they are.
function splitRows(items, aspects, r) {
  const segs = [];
  items.forEach((it, i) => {
    if (spanOf(it) > 1) segs.push({ big: i });
    else if (segs.length && segs[segs.length - 1].idx) segs[segs.length - 1].idx.push(i);
    else segs.push({ idx: [i] });
  });
  const runs = segs.filter(s => s.idx);
  const widths = runs.map(s => sum(s.idx.map(i => aspects[i])));
  const total = sum(widths) || 1;
  // Largest-remainder split of r rows by width: every run gets at least one row and at
  // most one per block, and no run is left with the scraps.
  const quota = widths.map(w => r * w / total);
  runs.forEach((s, k) => { s.r = Math.min(s.idx.length, Math.max(1, Math.floor(quota[k]))); });
  let spare = r - sum(runs.map(s => s.r));
  const order = runs.map((s, k) => k).sort((x, y) => (quota[y] - runs[y].r) - (quota[x] - runs[x].r));
  while (spare > 0 && order.some(k => runs[k].r < runs[k].idx.length)) {
    for (const k of order) {
      if (spare <= 0) break;
      if (runs[k].r < runs[k].idx.length) { runs[k].r++; spare--; }
    }
  }
  const rows = [];
  segs.forEach(s => { if (s.big != null) rows.push([s.big]); else rows.push(...partition(s.idx, aspects, s.r)); });
  return rows;
}

function rowsFor(items, W, H, g, cap, r) {
  const aspects = items.map(it => it.aspect || 1);
  const rows = splitRows(items, aspects, r);
  // Each row at full width: image height = (W - gaps) / sum(aspects).
  let full = rows.map(ix => (W - (ix.length - 1) * g) / sum(ix.map(i => aspects[i])));
  // A big block's row is at most 2× (large) or 3× (huge) as tall as an ordinary row,
  // so it stands out without swallowing the sheet.
  const ordinary = full.filter((_, k) => !(rows[k].length === 1 && spanOf(items[rows[k][0]]) > 1));
  const typical = ordinary.length ? sum(ordinary) / ordinary.length : W / 3;
  full = full.map((h, k) => rows[k].length === 1 && spanOf(items[rows[k][0]]) > 1 ? Math.min(h, typical * spanOf(items[rows[k][0]])) : h);
  const fixed = rows.length * cap + (rows.length - 1) * g;
  let s = 1;
  if (H != null) s = Math.min(1, (H - fixed) / sum(full));
  if (s <= 0) return null;
  const boxes = new Array(items.length);
  let y = 0;
  rows.forEach((ix, k) => {
    const ih = full[k] * s;
    const rowW = sum(ix.map(i => aspects[i] * ih)) + (ix.length - 1) * g;
    let x = (W - rowW) / 2;
    ix.forEach(i => {
      const w = aspects[i] * ih;
      boxes[i] = { x, y, w, h: ih + cap, fit: "contain" };
      x += w + g;
    });
    y += ih + cap + g;
  });
  const height = y - g;
  if (H != null) { const dy = (H - height) / 2; boxes.forEach(b => { b.y += dy; }); }
  const covered = sum(boxes.map(b => b.w * (b.h - cap)));
  // Justified rows read best when ordinary rows are about the same height; score that too.
  const even = ordinary.length > 1 ? Math.min(...ordinary) / Math.max(...ordinary) : 1;
  return { boxes, height: H == null ? height : H, covered, score: covered * even ** 1.5 };
}

// Justified rows: every block keeps its own shape; rows are scaled to fill the width
// (and, on a fixed format, the whole block is scaled to fit the height and centered).
export function rows(items, W, H, g, cap, o = {}) {
  const n = items.length;
  if (!n) return { boxes: [], height: H ?? 0 };
  const small = items.filter(it => spanOf(it) === 1);
  const total = sum(small.map(it => it.aspect || 1));
  const maxR = Math.max(1, small.length);
  if (o.count > 0) return rowsFor(items, W, H, g, cap, Math.min(o.count, maxR)) || { boxes: [], height: H ?? 0 };
  if (H == null) return rowsFor(items, W, null, g, cap, Math.max(1, Math.min(maxR, Math.round(total / 3))));
  let best = null;
  for (let r = 1; r <= maxR; r++) {
    const t = rowsFor(items, W, H, g, cap, r);
    if (t && (!best || t.score > best.score)) best = t;
  }
  return best || { boxes: [], height: H };
}

function columnsFor(items, W, H, g, cap, c) {
  const cw = (W - (c - 1) * g) / c;
  if (cw <= 0) return null;
  const heights = new Array(c).fill(0);
  const placed = items.map(it => {
    const s = Math.min(spanOf(it), c);
    // the run of s columns whose tallest is shortest
    let k = 0, kTop = Infinity;
    for (let j = 0; j + s <= c; j++) {
      const top = Math.max(...heights.slice(j, j + s));
      if (top < kTop - 0.01) { kTop = top; k = j; }
    }
    const w = s * cw + (s - 1) * g;
    const h = w / (it.aspect || 1) + cap;
    for (let j = k; j < k + s; j++) heights[j] = kTop + h + g;
    return { col: k, s, y: kTop, h };
  });
  const T = Math.max(...heights) - g;
  // On a fixed format, scale the whole set down to fit the height and center it.
  const sc = H == null ? 1 : Math.min(1, H / T);
  const w1 = cw * sc, gs = g * sc;
  const totalW = c * w1 + (c - 1) * gs;
  const x0 = (W - totalW) / 2;
  const y0 = H == null ? 0 : (H - T * sc) / 2;
  const boxes = placed.map(p => ({
    x: x0 + p.col * (w1 + gs), y: y0 + p.y * sc,
    w: p.s * w1 + (p.s - 1) * gs, h: (p.h - cap) * sc + cap, fit: "contain",
  }));
  const covered = sum(boxes.map(b => b.w * (b.h - cap)));
  return { boxes, height: H == null ? T : H, covered };
}

// Columns (masonry): blocks keep their shape and stack into the shortest column; big
// blocks span two or three columns.
export function columns(items, W, H, g, cap, o = {}) {
  const n = items.length;
  if (!n) return { boxes: [], height: H ?? 0 };
  const minC = Math.min(3, Math.max(...items.map(spanOf)));
  if (o.count > 0) return columnsFor(items, W, H, g, cap, Math.max(o.count, 1));
  if (H == null) return columnsFor(items, W, null, g, cap, Math.max(minC, Math.min(n, W > 700 ? 4 : 3)));
  let best = null;
  for (let c = 1; c <= Math.min(Math.max(n, minC), 10); c++) {
    const t = columnsFor(items, W, H, g, cap, c);
    if (t && (!best || t.covered > best.covered)) best = t;
  }
  return best;
}

// Salon: a loose grid where each block sits at its own size inside its cell (big blocks
// get bigger cells), nudged off center by a little, with a lot of air around it.
const SALON_SCALE = { s: 0.62, m: 1, l: 1.12, xl: 1.18 };
export function float(items, W, H, g, cap, o = {}) {
  const air = Math.max(g, W * 0.03);
  const base = cells(items, W, H, air, 0, o.count || 0, "contain");
  const boxes = base.boxes.map((cell, i) => {
    const it = items[i], a = it.aspect || 1;
    const f = Math.min(0.96, (0.62 + rand(it.id, 1) * 0.26) * (SALON_SCALE[it.size] || 1));
    const availW = cell.w * f, availH = Math.max(1, (cell.h - cap) * f);
    let w = availW, h = w / a;
    if (h > availH) { h = availH; w = h * a; }
    const slackX = cell.w - w, slackY = cell.h - cap - h;
    const x = cell.x + slackX / 2 + (rand(it.id, 2) - 0.5) * slackX * 0.7;
    const y = cell.y + slackY / 2 + (rand(it.id, 3) - 0.5) * slackY * 0.7;
    return { x, y, w, h: h + cap, fit: "contain", own: true };
  });
  return { boxes, height: base.height };
}

export const LAYOUTS = { grid, rows, columns, feature, float };
