// Serves Areal (Are.na's typeface by Dinamo) to the vision site only. The font files aren't
// in this repo (their license forbids public repositories); `deploy-fonts` (flake.nix)
// uploads them from the local, gitignored fonts/ folder next to this script.
// Fonts are sent only to requests from vision's own origins, with CORS for those origins.

const ALLOWED = [
  /^https:\/\/([a-z0-9-]+\.)?visionboard-axh\.pages\.dev$/, // the site and its preview builds
  /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/,              // local development
];

const cors = origin => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Vary": "Origin",
});

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = ALLOWED.some(r => r.test(origin));
    if (request.method === "OPTIONS") {
      return new Response(null, { status: allowed ? 204 : 403, headers: allowed ? cors(origin) : {} });
    }
    if (!allowed || !/\.woff2$/.test(new URL(request.url).pathname)) {
      return new Response("Not available.", { status: 403, headers: { "Vary": "Origin" } });
    }
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors(origin))) out.headers.set(k, v);
    if (res.ok) out.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    return out;
  },
};
