// Board layouts. Pure functions: given items (each with an aspect ratio), a stage width W,
// a stage height H (or null for "free", where the layout picks its own height), a gap, the
// height a caption takes, and options { count, fit }, return one cell per item plus the
// height used. A cell is { x, y, w, h, fit } where h includes the caption; fit is "cover"
// (crop to the cell) or "contain" (show the whole block inside the cell).
// `count` is the number of columns (rows, for the rows layout), or 0 to pick one.

const sum = a => a.reduce((s, v) => s + v, 0);

// A small stable hash, so "salon" scatters the same way every time for the same block.
export function rand(id, salt) {
  let h = 2166136261 ^ salt;
  const s = String(id);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// The column count whose cells come closest to square, without leaving many empty cells.
function bestCols(n, W, H, g, cap) {
  let best = 1, bestScore = Infinity;
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c);
    const cw = (W - (c - 1) * g) / c, ch = (H - (r - 1) * g) / r - cap;
    if (cw <= 0 || ch <= 0) continue;
    const score = Math.abs(Math.log(cw / ch)) + 0.6 * (c * r - n) / n;
    if (score < bestScore) { bestScore = score; best = c; }
  }
  return best;
}

function cells(n, W, H, g, cap, count, fit, x0 = 0, y0 = 0) {
  if (!n) return { boxes: [], height: 0 };
  let c;
  if (count > 0) c = Math.min(count, n);
  else if (H == null) c = n <= 3 ? n : Math.ceil(Math.sqrt(n));
  else c = bestCols(n, W, H, g, cap);
  const r = Math.ceil(n / c);
  const cw = Math.max(1, (W - (c - 1) * g) / c);
  const ch = H == null ? cw + cap : Math.max(1, (H - (r - 1) * g) / r);
  const boxes = [];
  for (let i = 0; i < n; i++) {
    const col = i % c, row = Math.floor(i / c);
    boxes.push({ x: x0 + col * (cw + g), y: y0 + row * (ch + g), w: cw, h: ch, fit });
  }
  return { boxes, height: r * ch + (r - 1) * g };
}

export function grid(items, W, H, g, cap, o = {}) {
  return cells(items.length, W, H, g, cap, o.count || 0, o.fit || "cover");
}

// One big block first, the rest in a grid beside it (landscape) or under it (portrait).
export function feature(items, W, H, g, cap, o = {}) {
  const n = items.length, fit = o.fit || "cover", count = o.count || 0;
  if (n <= 1) {
    const h = H == null ? W * 0.75 + cap : H;
    return { boxes: n ? [{ x: 0, y: 0, w: W, h, fit }] : [], height: n ? h : 0 };
  }
  const rest = n - 1;
  if (H == null) {
    const heroH = W * 0.66 + cap;
    const r = cells(rest, W, null, g, cap, count, fit, 0, heroH + g);
    return { boxes: [{ x: 0, y: 0, w: W, h: heroH, fit }, ...r.boxes], height: heroH + g + r.height };
  }
  if (W >= H * 1.1) {
    const heroW = (W - g) * (rest <= 2 ? 0.6 : 0.5);
    const r = cells(rest, W - heroW - g, H, g, cap, count, fit, heroW + g, 0);
    return { boxes: [{ x: 0, y: 0, w: heroW, h: H, fit }, ...r.boxes], height: H };
  }
  const heroH = (H - g) * (rest <= 2 ? 0.62 : 0.55);
  const r = cells(rest, W, H - heroH - g, g, cap, count, fit, 0, heroH + g);
  return { boxes: [{ x: 0, y: 0, w: W, h: heroH, fit }, ...r.boxes], height: H };
}

// Split aspects, in order, into `r` rows of roughly equal total aspect.
function partition(aspects, r) {
  const total = sum(aspects), target = total / r, rows = [];
  let row = [], acc = 0;
  aspects.forEach((a, i) => {
    const left = aspects.length - i, rowsLeft = r - rows.length;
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

function rowsFor(items, W, H, g, cap, r) {
  const aspects = items.map(it => it.aspect || 1);
  const rows = partition(aspects, r);
  // Each row at full width: image height = (W - gaps) / sum(aspects).
  const full = rows.map(ix => (W - (ix.length - 1) * g) / sum(ix.map(i => aspects[i])));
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
  return { boxes, height: H == null ? height : H, covered };
}

// Justified rows: every block keeps its own shape; rows are scaled to fill the width
// (and, on a fixed format, the whole block is scaled to fit the height and centered).
export function rows(items, W, H, g, cap, o = {}) {
  const n = items.length;
  if (!n) return { boxes: [], height: H ?? 0 };
  const total = sum(items.map(it => it.aspect || 1));
  if (o.count > 0) return rowsFor(items, W, H, g, cap, Math.min(o.count, n)) || { boxes: [], height: H ?? 0 };
  if (H == null) return rowsFor(items, W, null, g, cap, Math.max(1, Math.min(n, Math.round(total / 3))));
  let best = null;
  for (let r = 1; r <= n; r++) {
    const t = rowsFor(items, W, H, g, cap, r);
    if (t && (!best || t.covered > best.covered)) best = t;
  }
  return best || { boxes: [], height: H };
}

function columnsFor(items, W, H, g, cap, c) {
  const cw = (W - (c - 1) * g) / c;
  if (cw <= 0) return null;
  const heights = new Array(c).fill(0);
  const placed = items.map(it => {
    const k = heights.indexOf(Math.min(...heights));
    const h = cw / (it.aspect || 1) + cap;
    const box = { col: k, y: heights[k], h };
    heights[k] += h + g;
    return box;
  });
  const T = Math.max(...heights) - g;
  // On a fixed format, scale the whole set down to fit the height and center it.
  const s = H == null ? 1 : Math.min(1, H / T);
  const w = cw * s, gs = g * s;
  const totalW = c * w + (c - 1) * gs;
  const x0 = (W - totalW) / 2;
  const y0 = H == null ? 0 : (H - T * s) / 2;
  const boxes = placed.map(p => ({ x: x0 + p.col * (w + gs), y: y0 + p.y * s, w, h: (p.h - cap) * s + cap, fit: "contain" }));
  const covered = sum(boxes.map(b => b.w * (b.h - cap)));
  return { boxes, height: H == null ? T : H, covered };
}

// Columns (masonry): blocks keep their shape and stack into the shortest column.
export function columns(items, W, H, g, cap, o = {}) {
  const n = items.length;
  if (!n) return { boxes: [], height: H ?? 0 };
  if (o.count > 0) return columnsFor(items, W, H, g, cap, Math.min(o.count, n));
  if (H == null) return columnsFor(items, W, null, g, cap, Math.max(1, Math.min(n, W > 700 ? 4 : 3)));
  let best = null;
  for (let c = 1; c <= Math.min(n, 10); c++) {
    const t = columnsFor(items, W, H, g, cap, c);
    if (t && (!best || t.covered > best.covered)) best = t;
  }
  return best;
}

// Salon: a loose grid where each block sits at its own size inside its cell, nudged off
// center by a little, with a lot of air around it.
export function float(items, W, H, g, cap, o = {}) {
  const n = items.length;
  const air = Math.max(g, W * 0.03);
  const base = cells(n, W, H, air, 0, o.count || 0, "contain");
  const boxes = base.boxes.map((cell, i) => {
    const it = items[i], a = it.aspect || 1;
    const f = 0.62 + rand(it.id, 1) * 0.26;
    const availW = cell.w * f, availH = Math.max(1, (cell.h - cap) * f);
    let w = availW, h = w / a;
    if (h > availH) { h = availH; w = h * a; }
    const slackX = cell.w - w, slackY = cell.h - cap - h;
    const x = cell.x + slackX / 2 + (rand(it.id, 2) - 0.5) * slackX * 0.7;
    const y = cell.y + slackY / 2 + (rand(it.id, 3) - 0.5) * slackY * 0.7;
    return { x, y, w, h: h + cap, fit: "contain" };
  });
  return { boxes, height: base.height };
}

export const LAYOUTS = { grid, rows, columns, feature, float };
