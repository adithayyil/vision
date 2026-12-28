// Sign in with Are.na: OAuth 2 authorization code + PKCE, `read` scope. No server and no
// client secret; the browser trades the code for a token at api.are.na/v3/oauth/token.
// The token is kept in localStorage so a sign-in survives reloads; sign out forgets it.
import { CLIENT_ID, REDIRECT_URI } from "./config.js";

const AUTHORIZE = "https://www.are.na/oauth/authorize";
const TOKEN = "https://api.are.na/v3/oauth/token";
const KEY = "vision.arena.token", PENDING = "vision.arena.pending";

function get(store, k) { try { return window[store].getItem(k); } catch { return null; } }
function set(store, k, v) {
  try { v == null ? window[store].removeItem(k) : window[store].setItem(k, v); return true; }
  catch { return false; }
}

export const available = () => !!CLIENT_ID;
export const token = () => get("localStorage", KEY);
export const signOut = () => set("localStorage", KEY, null);

const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = n => b64url(crypto.getRandomValues(new Uint8Array(n)));

// Off to Are.na. `back` is the hash route to come back to. False if storage is blocked.
export async function signIn(back = location.hash) {
  const verifier = random(48), state = random(16);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const safeBack = /^#\/[^\s<>"]*$/.test(back) ? back : "#/";
  if (!set("sessionStorage", PENDING, JSON.stringify({ verifier, state, back: safeBack }))) return false;
  const q = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: "code", scope: "read",
    state, code_challenge: challenge, code_challenge_method: "S256",
  });
  location.assign(AUTHORIZE + "?" + q);
  return true;
}

// Back from Are.na with ?code=&state= (or ?error=). Clears the query from the address,
// restores the route, trades the code for a token. Resolves to a message ("" = fine).
export async function finish() {
  const q = new URLSearchParams(location.search);
  if (!q.has("code") && !q.has("error")) return "";
  let pending = null;
  try { pending = JSON.parse(get("sessionStorage", PENDING) || "null"); } catch {}
  set("sessionStorage", PENDING, null);
  history.replaceState(null, "", location.pathname + (pending?.back || "#/"));
  if (!pending?.state || q.get("state") !== pending.state) return "Sign in didn't finish. Try again.";
  if (q.has("error")) return q.get("error") === "access_denied" ? "" : "Are.na didn't sign you in. Try again.";
  try {
    const r = await fetch(TOKEN, {
      method: "POST", credentials: "omit", cache: "no-store",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code", client_id: CLIENT_ID, code: q.get("code") || "",
        redirect_uri: REDIRECT_URI, code_verifier: pending.verifier,
      }),
    });
    const d = await r.json().catch(() => null);
    if (!r.ok || typeof d?.access_token !== "string" || !d.access_token) throw new Error(String(r.status));
    if (!set("localStorage", KEY, d.access_token)) throw new Error("storage blocked");
    return "";
  } catch (err) {
    return `Are.na didn't sign you in (${err.message}). Try again.`;
  }
}
