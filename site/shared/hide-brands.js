// Hide brands (PRD create-studio-hide-brands): a filming switch for the owner and the partners and creators listed in
// the Worker var HIDE_BRANDS_PROFILES. While it is on, this browser saves the moment it was turned on and sends it with
// every request as X-Hide-Brands, and the Worker (worker/hide-brands.js) sends back only what is shown: items whose
// name has "example" in it, and anything made at or after that moment, so work made on camera appears as it is made.
// Shared by the page and the Worker so both read the rule from one place.

export const HIDE_HEADER = 'X-Hide-Brands';
export const HIDE_KEY = 'cs_hide_brands'; // localStorage: the ISO time the switch was turned on
export const HIDDEN_CODE = 'brands_hidden';
export const HIDDEN_MESSAGE = 'Brands are hidden. Turn off Hide brands to see this.';
export const EXAMPLE = /example/i;

// The header's time in milliseconds; a value that is not a time hides everything but examples.
export function sinceOf(value) {
  const t = Date.parse(value || '');
  return Number.isFinite(t) ? t : Infinity;
}

// Made at or after the switch went on.
export const isNew = (at, since) => Boolean(at) && Date.parse(at) >= since;

// A list item (a project, brand, plan, character, swipe folder or editing project) is shown when its name has
// "example" in it or it was made after the switch went on.
export const isShown = (item, since) => EXAMPLE.test(item?.name || '') || isNew(item?.created_at, since);

// Every list the pages read, each with the single-item address under it. An item's own page and everything under it
// opens only when the item is in the filtered list. A new list route that can show a brand belongs here.
export const LISTS = [
  { list: '/api/projects', item: /^\/api\/projects\/([0-9a-f-]{36})(\/|$)/ },
  { list: '/api/brands', item: /^\/api\/brands\/([0-9a-f-]{36})(\/|$)/ },
  { list: '/api/plans', item: /^\/api\/plans\/([0-9a-f-]{36})(\/|$)/ },
  { list: '/api/characters', item: null },
  { list: '/api/swipe-files', item: /^\/api\/swipe-files\/([0-9a-f-]{36})(\/|$)/ },
  { list: '/api/edits', item: /^\/api\/edits\/([0-9a-f-]{36})(\/|$)/ },
];

// Pages that cannot be filtered because nothing in them can be marked as an example: closed while hiding.
export const CLOSED = [/^\/api\/uploader$/, /^\/api\/meta-stats$/];

// The saved time in this browser, or null (storage can be blocked).
export function savedSince(storage = globalThis.localStorage) {
  try { return storage?.getItem(HIDE_KEY) || null; } catch { return null; }
}
