// Are.na API v3. Public channels work signed out (guest rate limit: 30 reads a minute);
// signed in, requests carry the bearer token: private channels, higher limits.
import * as auth from "./auth.js";

const API = "https://api.are.na/v3";
const cache = new Map();

export class ArenaError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let onRate = () => {};
export const watchRate = fn => { onRate = fn; };

// Signed-out reads are also kept in sessionStorage for 10 minutes, so reloads and going
// back to the index don't spend the guest limit again. Signed-in reads stay in memory only.
const TTL = 10 * 60 * 1000;
function sessionGet(key) {
  try {
    const v = JSON.parse(sessionStorage.getItem("vision.api." + key) || "null");
    return v && Date.now() - v.at < TTL ? v.data : null;
  } catch { return null; }
}
function sessionSet(key, data) {
  try { sessionStorage.setItem("vision.api." + key, JSON.stringify({ at: Date.now(), data })); } catch {}
}

export async function get(path, { fresh = false } = {}) {
  const t = auth.token();
  const key = (t ? "a:" : "g:") + path;
  if (!fresh && cache.has(key)) return cache.get(key);
  const hit = !t && !fresh && sessionGet(key);
  if (hit) { const p = Promise.resolve(hit); cache.set(key, p); return p; }
  const p = (async () => {
    const headers = t ? { authorization: "Bearer " + t } : {};
    const r = await fetch(API + path, { headers, credentials: "omit" });
    const left = r.headers.get("x-ratelimit-remaining"), limit = r.headers.get("x-ratelimit-limit");
    if (left != null) onRate(+left, +limit);
    if (r.status === 401 && t) { auth.signOut(); location.reload(); throw new ArenaError(401, "signed out"); }
    if (r.status === 429) {
      const wait = r.headers.get("retry-after");
      throw new ArenaError(429, `Are.na is rate limiting reads${wait ? `; try again in ${wait}s` : ""}.${t ? "" : " Signing in raises the limit."}`);
    }
    if (r.status === 404 || r.status === 403) throw new ArenaError(r.status, t
      ? "This channel doesn't exist, or you don't have access to it."
      : "This channel doesn't exist, or it might be private. Sign in to open private channels.");
    if (!r.ok) throw new ArenaError(r.status, `Are.na answered ${r.status}.`);
    const data = await r.json();
    if (!t) sessionSet(key, data);
    return data;
  })();
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  return p;
}

const str = v => (typeof v === "string" ? v : "");

// "https://www.are.na/someone/some-channel", "are.na/x/y?tab=…", or a bare slug -> slug.
export function parseSlug(input) {
  let s = str(input).trim();
  if (!s) return null;
  try {
    if (/are\.na\//i.test(s)) {
      const u = new URL(/^https?:/i.test(s) ? s : "https://" + s);
      const parts = u.pathname.split("/").filter(Boolean);
      const i = parts.indexOf("channels");
      s = i >= 0 ? parts[i + 1] : parts[parts.length - 1];
    }
  } catch { /* fall through to slug test */ }
  s = (s || "").toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,199}$/.test(s) ? s : null;
}

export function channel(slug) {
  return get(`/channels/${encodeURIComponent(slug)}`).then(c => ({
    slug: c.slug,
    title: str(c.title) || c.slug,
    owner: { name: str(c.owner?.name), slug: str(c.owner?.slug) },
    count: c.counts?.contents ?? null,
    visibility: str(c.visibility),
    url: `https://www.are.na/${c.owner?.slug ? c.owner.slug + "/" : "channel/"}${c.slug}`,
  }));
}

// A block reduced to what a board needs. Null for blocks a board can't show (channels,
// blocks still processing, attachments without previews).
export function toItem(b) {
  if (!b || b.base_type === "Channel" || b.type === "Channel") return null;
  if (b.image?.src || b.image?.medium?.src) {
    const im = b.image;
    const w = im.width || im.medium?.width || 1, h = im.height || im.medium?.height || 1;
    return {
      id: b.id, kind: "image",
      title: str(b.title) || str(im.filename) || "",
      aspect: w / h,
      thumb: im.small?.src || im.medium?.src || im.src,
      src: im.medium?.src || im.src,
      large: im.large?.src || im.src,
    };
  }
  if (b.type === "Text") {
    const text = str(b.content?.plain || b.content?.markdown).trim();
    if (!text) return null;
    return { id: b.id, kind: "text", title: str(b.title), text: text.slice(0, 600), aspect: 1 };
  }
  return null;
}

// One page of a channel's contents, in the channel's order (newest first). Items + paging.
export async function contents(slug, page = 1, per = 100) {
  const r = await get(`/channels/${encodeURIComponent(slug)}/contents?per=${per}&page=${page}`);
  const items = (Array.isArray(r?.data) ? r.data : []).map(toItem).filter(Boolean);
  return { items, more: !!r?.meta?.has_more_pages, total: r?.meta?.total_count ?? null };
}

// The signed-in person and their channels (the first 100, most recently updated first).
export async function me() {
  if (!auth.token()) return null;
  const u = await get("/me");
  const id = str(u?.slug) || (Number.isInteger(u?.id) ? String(u.id) : "");
  if (!id) return null;
  const r = await get(`/users/${encodeURIComponent(id)}/contents?type=Channel&per=100&sort=updated_at_desc`);
  const channels = (Array.isArray(r?.data) ? r.data : [])
    .filter(c => c?.type === "Channel" && c.slug)
    .map(c => ({ slug: c.slug, title: str(c.title) || c.slug, visibility: str(c.visibility) || "public", count: c.counts?.contents ?? null }));
  return { name: str(u.name) || id, slug: id, channels, total: r?.meta?.total_count ?? channels.length };
}
