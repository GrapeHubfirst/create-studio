// The free tools on the public site (PRD trial-growth-free-tools §9.1): one list, read by the Worker (worker/tools.js,
// worker/affiliates.js), the tool pages (web/tools.js) and the landing page's SEO tag (web/shared/referral.js).
export const TOOL_SLUGS = ['ad-hook-generator', 'ad-script-grader', 'ad-angle-generator'];

// Each tool's fields: [name, min chars (0 = optional), max chars]. Anything else in the body is refused.
export const TOOL_FIELDS = {
  'ad-hook-generator': [['product', 10, 300], ['buyer', 0, 200]],
  'ad-script-grader': [['script', 200, 6000], ['product', 0, 300]],
  'ad-angle-generator': [['product', 10, 300], ['buyer', 0, 200]],
};

// The button after a result. It says "Make this ad free in Create Studio" once the free first ad (initiative
// create-studio-trial-growth, milestone 1) is live; until then the plain trial line (PRD §9.6, the /ship checklist).
export const TOOL_CTA = 'Make this ad free in Rendr';

// The checks a body must pass, shared by the page (before sending) and the Worker (before any model call).
// Returns null when the body is fine, else a plain sentence for the person.
export function checkToolInput(slug, body) {
  const fields = TOOL_FIELDS[slug];
  if (!fields) return 'There is no such tool.';
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'Fill in the form first.';
  const names = fields.map(([n]) => n);
  for (const key of Object.keys(body)) if (!names.includes(key)) return 'Something unexpected was sent. Reload the page and try again.';
  for (const [name, min, max] of fields) {
    const v = body[name] == null ? '' : body[name];
    if (typeof v !== 'string') return 'Something unexpected was sent. Reload the page and try again.';
    const len = v.trim().length;
    if (min && len < min) return name === 'script' ? `Your script needs at least ${min} characters.` : `Tell us a little more about your product, at least ${min} characters.`;
    if (len > max) return `That is too long. Keep it under ${max} characters.`;
  }
  return null;
}

// A parsed answer is usable when it has the parts the page shows. Returns null when fine, else what is wrong.
export function checkResult(slug, r) {
  if (!r || typeof r !== 'object') return 'not an object';
  if (slug === 'ad-hook-generator') return Array.isArray(r.hooks) && r.hooks.length >= 5 && r.hooks.every((h) => h && h.line) ? null : 'hooks missing';
  if (slug === 'ad-angle-generator') return Array.isArray(r.angles) && r.angles.length >= 4 && r.angles.every((a) => a && a.name && a.hook) ? null : 'angles missing';
  if (slug === 'ad-script-grader') {
    const ok = Number.isInteger(r.score) && r.score >= 0 && r.score <= 100 && Array.isArray(r.parts) && r.parts.length === 6
      && r.parts.every((p) => p && Number.isInteger(p.score) && p.score >= 0 && p.score <= 10) && Array.isArray(r.new_hooks);
    return ok ? null : 'grade missing';
  }
  return 'no such tool';
}
