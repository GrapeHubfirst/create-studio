import { TOOL_SLUGS } from './tools.js';
// Which affiliate a landing page visitor came from (PRD create-studio-affiliates §9.5). ?a=<Whop username> is a
// Whop-paid affiliate, carried onto Whop's checkout as ?a=, which Whop credits. ?ref=<code> is a hand-paid partner,
// sent through /go, which makes a checkout tagged with the code. The newest link wins, and it is kept 30 days in this
// browser, the same window Whop keeps its own cookie.
export const REF_KEY = 'cs_ref';
export const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const A_RE = /^[A-Za-z0-9_.-]{1,40}$/;
const CODE_RE = /^[a-z0-9][a-z0-9-]{1,30}$/;

// The referral this visit carries: one from the address (to store), else a stored one still under 30 days old.
export function currentRef(search, stored, now = Date.now()) {
  const q = new URLSearchParams(search || '');
  const a = q.get('a');
  const ref = (q.get('ref') || '').toLowerCase();
  if (a && A_RE.test(a)) return { kind: 'a', code: a, at: now, fresh: true };
  if (ref && CODE_RE.test(ref)) return { kind: 'ref', code: ref, at: now, fresh: true };
  let s = null;
  try { s = typeof stored === 'string' ? JSON.parse(stored) : stored; } catch { s = null; }
  if (!s || !['a', 'ref'].includes(s.kind) || typeof s.at !== 'number' || now - s.at > KEEP_MS) return null;
  if (s.kind === 'a' ? !A_RE.test(s.code) : !CODE_RE.test(s.code)) return null;
  return { kind: s.kind, code: s.code, at: s.at, fresh: false };
}

// Where Start free trial goes for that referral, or null to leave the plain checkout link alone. A referred buyer also
// gets the referral promo code (Whop's checkout reads ?promoCode=); /go adds it for a hand-paid partner's buyer.
// With a plan (pricing tiers §9.6), the promo code goes only on a plan Whop takes it on, and a hand-paid partner's /go
// link carries the plan. `promoPlans`: /config.js promoPlans (worker/billing.js promoPlans: the two monthly plans until
// in-house goes live, none after, since the new plans refuse today's referral code); today's two when not given.
export const PROMO_PLANS = ['starter_month', 'pro_month'];
export function trialHref(checkoutUrl, ref, promo = null, plan = null, promoPlans = PROMO_PLANS) {
  if (!ref || !checkoutUrl) return null;
  if (ref.kind === 'ref') return `/go?ref=${encodeURIComponent(ref.code)}${plan ? `&plan=${encodeURIComponent(plan)}` : ''}`;
  const sep = checkoutUrl.includes('?') ? '&' : '?';
  const withPromo = promo && (!plan || (promoPlans || PROMO_PLANS).includes(plan));
  return `${checkoutUrl}${sep}a=${encodeURIComponent(ref.code)}${withPromo ? `&promoCode=${encodeURIComponent(promo)}` : ''}`;
}

// A visitor from one of the site's own SEO guides, which link to /?from=seo (PRD create-studio-seo-pages). Start free
// trial then goes to a Whop checkout tagged as SEO (it went through the "SEO pages" tracking link until 2026-11-15),
// so the SEO dashboard counts the users, sales and revenue the guides bring. Kept 30 days like a referral. An affiliate's link wins over it, because the affiliate is paid on the sale.
export const SEO_KEY = 'cs_from_seo';
// /go?src=seo makes a Whop checkout tagged cs_source=seo, so SEO users, sales and revenue can be counted (worker/affiliates.js).
export const SEO_TRIAL_URL = '/go?src=seo';

// This visit's SEO tag: from the address (to store), else a stored one under 30 days old, else null. A visitor from
// one of the free tools (/?from=seo&tool=<slug>, PRD trial-growth-free-tools) also carries the tool's slug, kept with
// the tag, so the trial is credited to that tool (D-135). A stored tag from before the tools has no tool.
export function fromSeo(search, stored, now = Date.now()) {
  const q = new URLSearchParams(search || '');
  if (q.get('from') === 'seo') {
    const tool = TOOL_SLUGS.includes(q.get('tool')) ? q.get('tool') : null;
    return tool ? { at: now, fresh: true, tool } : { at: now, fresh: true };
  }
  let s = null;
  try { s = typeof stored === 'string' ? JSON.parse(stored) : stored; } catch { s = null; }
  if (!s || typeof s.at !== 'number' || now - s.at > KEEP_MS) return null;
  return TOOL_SLUGS.includes(s.tool) ? { at: s.at, fresh: false, tool: s.tool } : { at: s.at, fresh: false };
}
