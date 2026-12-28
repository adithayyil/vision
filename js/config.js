// Sign in with Are.na needs an OAuth application of your own (it's free):
//   1. Go to https://www.are.na/developers/applications (or dev.are.na/oauth/applications)
//      and create an application.
//   2. Set its redirect URI to exactly where this app is served, with the trailing slash,
//      e.g. http://127.0.0.1:5173/  (what `serve` in the nix dev shell uses).
//   3. Paste the application's Client ID (the "UID") below. It's public; no secret is
//      needed or used: the browser signs in with OAuth 2 + PKCE.
// Leave it empty and the app still works with public channels; it just hides sign in.
export const CLIENT_ID = "";

// Must match the redirect URI registered on Are.na. Defaults to this page's address.
export const REDIRECT_URI = location.origin + location.pathname;

// Public channels shown on the landing page.
export const FEATURED = [
  "living-soft-and-vibrant",
  "accidental-album-art",
  "spaceship-earth",
  "flickr-finding",
  "arena-influences",
];
