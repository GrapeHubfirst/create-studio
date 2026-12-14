// The affiliate offer and the YouTuber bounty, shared by the Worker (worker/bounties.js) and the browser (web/earn.js,
// the Earn pop-up, Admin's bounty table and the landing page's test). PRD trial-growth-affiliate-push §8 and §9.
// The commission itself is set on the products in Whop; COMMISSION_PERCENT is the number the copy promises, and the
// ship step changes Whop to it before this copy goes live (PRD §17).
export const COMMISSION_PERCENT = 35;
export const REFERRALS_FOR_FREE = 3;
export const REFERRALS_FOR_PRO = 5;

// The rate the Earn pop-up and the strip say, from one place: Whop's own rate for the member (GET /api/affiliate's
// rate_percent, the product's member rate or its global rate), and COMMISSION_PERCENT when Whop has not answered or
// gave no rate.
export function rateOf(a) {
  const r = Number(a?.rate_percent);
  return Number.isFinite(r) && r > 0 ? Math.round(r * 10) / 10 : COMMISSION_PERCENT;
}

// The tracker in the Earn pop-up: how many of its 5 bars are filled, and what the big number says. `active` is Whop's
// active_members_count for the member's affiliate record (GET /api/affiliate's `paying`).
export function meterDots(active) {
  const n = Math.max(0, Math.floor(Number(active) || 0));
  return Math.min(n, REFERRALS_FOR_PRO);
}
// {n, goal, label}: "0 of 3 people to cover your plan", then "3 of 5 people to cover Pro", then Pro is covered (no goal).
export function meterView(active) {
  const n = Math.max(0, Math.floor(Number(active) || 0));
  if (n < REFERRALS_FOR_FREE) return { n, goal: REFERRALS_FOR_FREE, label: 'people to cover your plan' };
  if (n < REFERRALS_FOR_PRO) return { n, goal: REFERRALS_FOR_PRO, label: 'people to cover Pro' };
  return { n, goal: null, label: 'Pro is covered. Keep going.' };
}

export const BOUNTY_USD = 250;
export const MIN_SUBSCRIBERS = 3000;
export const MAX_OPEN = 5;
export const REASON_MAX = 300;
export const NOTE_MAX = 500;
export const OPEN_STATUSES = ['channel_sent', 'channel_approved', 'video_sent'];
export const BOUNTY_STATUSES = ['channel_sent', 'channel_approved', 'video_sent', 'video_approved', 'paid', 'rejected'];

export const BOUNTY_RULES = [
  'YouTube only. The channel has 3,000 subscribers or more.',
  'Send us the channel first. We say yes or no before they post.',
  'The video is about Rendr and has your link in it.',
  'We check the video, then we pay you $250.',
];

// What the member sees for each status. {reason} and {date} are filled in by statusLine.
export const STATUS_LINE = {
  channel_sent: 'Waiting for review.',
  channel_approved: 'Approved. Have them post with your link, then send us the video.',
  video_sent: 'Video sent. Waiting for review.',
  video_approved: 'Approved. Your $250 is on the way.',
  paid: 'Paid $250 on {date}.',
  rejected: 'Not approved: {reason}',
};
export function statusLine(b) {
  const day = b?.paid_at ? new Date(b.paid_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }) : '';
  return (STATUS_LINE[b?.status] || '').replace('{date}', day).replace('{reason}', b?.reason || '');
}

// A link's host, lowercased, without www. or m., or null when it is not an http(s) link.
function hostAndUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (!['https:', 'http:'].includes(u.protocol)) return null;
  return { u, host: u.hostname.toLowerCase().replace(/^(www|m)\./, '') };
}

// A YouTube channel link as one key per channel (youtube.com/@name, /channel/<id>, /c/<name>, /user/<name>; anything
// after the first two path parts is dropped), or null. Video links (youtu.be, /watch, /shorts) are not channels.
export function channelKey(raw) {
  const p = hostAndUrl(raw);
  if (!p || p.host !== 'youtube.com') return null;
  const parts = p.u.pathname.split('/').filter(Boolean);
  if (!parts.length) return null;
  if (/^@[A-Za-z0-9._-]{1,100}$/.test(parts[0])) return `youtube.com/${parts[0].toLowerCase()}`;
  if (['channel', 'c', 'user'].includes(parts[0].toLowerCase()) && parts[1] && /^[A-Za-z0-9._-]{1,100}$/.test(parts[1])) {
    return `youtube.com/${parts[0].toLowerCase()}/${parts[1].toLowerCase()}`;
  }
  return null;
}

// A YouTube video link (youtube.com/watch?v=, youtube.com/shorts/<id>, youtu.be/<id>; Shorts count, Christian
// 2026-11-23), trimmed, or null.
export function videoOk(raw) {
  const p = hostAndUrl(raw);
  if (!p) return null;
  const parts = p.u.pathname.split('/').filter(Boolean);
  const id = /^[A-Za-z0-9_-]{5,20}$/;
  if (p.host === 'youtu.be' && parts[0] && id.test(parts[0])) return p.u.toString();
  if (p.host !== 'youtube.com') return null;
  if (parts[0] === 'watch' && id.test(p.u.searchParams.get('v') || '')) return p.u.toString();
  if (parts[0] === 'shorts' && parts[1] && id.test(parts[1])) return p.u.toString();
  return null;
}
