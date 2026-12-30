// Sign in with Are.na needs an OAuth application of your own (it's free):
//   1. Go to https://www.are.na/developers/applications (or dev.are.na/oauth/applications)
//      and create an application.
//   2. Set its redirect URI to exactly where this app is served, with the trailing slash,
//      e.g. http://127.0.0.1:5173/  (what `serve` in the nix dev shell uses).
//   3. Paste the application's Client ID (the "UID") below. It's public; no secret is
//      needed or used: the browser signs in with OAuth 2 + PKCE.
// Leave it empty and the app still works with public channels; it just hides sign in.
export const CLIENT_ID = "R0JtA2JmMC3hvwGLtGAhIIlRX0z8P8k6f-Fs-fbaRdw";

// Must match the redirect URI registered on Are.na. Defaults to this page's address.
export const REDIRECT_URI = location.origin + location.pathname;

// Areal, Are.na's typeface by Dinamo (https://are.al.are.na/). Its free license doesn't allow
// putting the font in a public repository, so it isn't committed (fonts/ is gitignored).
// Get it from https://abcdinamo.com/free/areal and copy these WOFF2 files from the zip into
// fonts/: ABCAreal-Regular, -Medium, -Bold, ABCArealMono-Regular, -Bold.
// Locally they're served from fonts/. The live site gets them from the vision-fonts Pages
// project (fonts-host/_worker.js, uploaded with `deploy-fonts`), which only serves vision's
// own origins. Empty turns Areal off (Arial, which Areal revives).
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
export const AREAL_DIR = LOCAL ? "fonts/" : "https://vision-fonts.pages.dev/";

// Public channels shown on the landing page.
export const FEATURED = [
  "living-soft-and-vibrant",
  "accidental-album-art",
  "spaceship-earth",
  "flickr-finding",
  "arena-influences",
];
