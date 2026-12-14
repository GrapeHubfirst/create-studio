// Which kind of link a member pasted (home_chat_revamp 6.1), shared by the Worker and the page: one ad from the Meta Ads
// Library, one TikTok, Instagram or YouTube video, one Pinterest pin, or a direct picture link. `page` is true when the link
// opens a whole page of things (an Ads Library search, a profile, a channel, a board) instead of one item: the intake refuses
// those with one plain line and never picks ads from the page. Pure: no network, no DOM.
const HOSTS = [
  { kind: 'meta', host: /^(www\.|m\.|web\.|l\.)?facebook\.com$/i, one: (u) => /^\/ads\/library\/?$/.test(u.pathname) && /^\d{5,25}$/.test(u.searchParams.get('id') || '') },
  { kind: 'tiktok', host: /^(www\.|m\.)?tiktok\.com$/i, one: (u) => /^\/@[^/]+\/video\/\d+/.test(u.pathname) || /^\/(t|v)\/[\w-]+/.test(u.pathname) },
  { kind: 'tiktok', host: /^(vm|vt)\.tiktok\.com$/i, one: (u) => /^\/[\w-]+/.test(u.pathname) },
  { kind: 'instagram', host: /^(www\.|m\.)?instagram\.com$/i, one: (u) => /^\/(p|reel|reels|tv)\/[\w-]+/.test(u.pathname) || /^\/[^/]+\/(p|reel)\/[\w-]+/.test(u.pathname) },
  { kind: 'youtube', host: /^(www\.|m\.|music\.)?youtube\.com$/i, one: (u) => (u.pathname === '/watch' && Boolean(u.searchParams.get('v'))) || /^\/(shorts|embed|live)\/[\w-]+/.test(u.pathname) },
  { kind: 'youtube', host: /^youtu\.be$/i, one: (u) => /^\/[\w-]{6,}/.test(u.pathname) },
  { kind: 'pinterest', host: /^(www\.|[a-z]{2}\.)?pinterest\.(com|[a-z]{2}(\.[a-z]{2})?)$/i, one: (u) => /^\/pin\/\d+/.test(u.pathname) },
  { kind: 'pinterest', host: /^pin\.it$/i, one: (u) => /^\/[\w-]+/.test(u.pathname) },
];
// A link straight to a picture file.
const IMAGE_LINK = /\.(png|jpe?g|webp|gif)$/i;
// The kinds that are one video or one ad (the swipe or UGC fork), and the kinds that are one picture (the photo fork).
export const VIDEO_KINDS = ['meta', 'tiktok', 'instagram', 'youtube'];
export const PHOTO_KINDS = ['pinterest', 'image'];

// {kind, page} for a link the intake knows, or null for any other address (a store, a Drive file, a Dropbox link).
export function kindOf(link) {
  let u;
  try { u = new URL(String(link ?? '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = HOSTS.find((x) => x.host.test(u.hostname));
  if (h) return { kind: h.kind, page: !h.one(u) };
  if (IMAGE_LINK.test(u.pathname)) return { kind: 'image', page: false };
  return null;
}

// The first web link in what a member typed, without a trailing full stop or comma, or null when there is none.
const LINK_IN = /https?:\/\/[^\s<>"')\]]+/i;
export const linkIn = (text) => String(text ?? '').match(LINK_IN)?.[0].replace(/[.,;!?]+$/, '') ?? null;
