// What an in-house member reads (Christian, 2026-12-05: "We got to remove Kai and Ravana tags from anywhere in the
// software ... Everything should be in Render dollars"). A member on Rendr's AI (accounts.billing_mode 'in_house')
// never sees a provider or reseller name (KIE, Sume), "credits", cents or a raw provider cost: prices are Rendr Dollars
// (web/shared/pricing.js) and models keep their own brand names (Seedance, Kling, GPT Image), with the reseller's name
// taken off the two that carry it ("KIE Video Upscale" reads "Video Upscale"). Own-keys members keep today's words: every
// function here returns its input untouched unless the mode is 'in_house'. Shared by the browser, the Worker and the
// connector; tests/unit/inhouse-words.test.js scans what an in-house member is served against PROVIDER_WORDS.
import { MODELS } from './models.js';
import { rdText, rdFromCost, costUsdFromCredits } from './pricing.js';

// Words an in-house member must never be shown. "credit" alone (a refund credit) is allowed; "credits" and per-credit
// prices are not. Model keys (kie-video-upscale) are ids, not words, and are checked apart (see the test).
export const PROVIDER_WORDS = /\bKIE\b|\bKie\b|kie\.ai|\bSume\b|\bsume\b|sume\.ai|\bcredits\b|\bper credit\b|\d\s*¢|\b\d+\s*cents?\b/;

// A model's name for this member: the reseller's name comes off the front ("KIE Image Upscale" → "Image Upscale").
export function modelLabel(key, mode) {
  const label = MODELS[key]?.label || key || '';
  return mode === 'in_house' ? label.replace(/^KIE\s+/, '') : label;
}

// A member reads one price on a card, the R$ the card draws (round 5, A12). The AI sometimes types the provider's dollar
// figure into a card's summary ("for $10.43", "US$5", "USD 10.43", "10 dollars"). Taking the figure alone out left broken
// sentences ("This will cost per clip."), so the whole sentence that holds a dollar figure goes; an R$ figure is the card's
// own kind of number and its sentence stays. When nothing is left the card says ONE_MONEY_FALLBACK instead of reading empty.
const DOLLAR_RE = /(?<!R)\$\s?\d|\bUSD?\s*\$?\s?\d|\d\s*(?:USD|dollars?)\b/i;
export const ONE_MONEY_FALLBACK = 'Press the button to go ahead.';
export function oneMoney(text, fallback = ONE_MONEY_FALLBACK) {
  if (typeof text !== 'string' || !DOLLAR_RE.test(text)) return text;
  const kept = text.trim().split(/(?<=[.!?])\s+/).filter((sentence) => !DOLLAR_RE.test(sentence));
  return kept.join(' ').trim() || fallback;
}

// A provider's own words on an in-house clip (a failure message, a refusal) with its name taken out: "KIE: the
// prompt was refused" reads "The prompt was refused", and a name left inside reads "Rendr".
export function rendrMessage(msg) {
  if (msg == null) return msg;
  const s = String(msg).replace(/^\s*(Sume|KIE)\s*:\s*/i, '');
  const out = s.replace(/https?:\/\/(www\.)?(kie\.ai|sume\.ai)[^\s)]*/gi, '').replace(/\b(Sume|KIE|Kie)\b('s)?/g, (m, n, poss) => (poss ? "Rendr's" : 'Rendr')).replace(/\s{2,}/g, ' ').trim();
  return out ? out[0].toUpperCase() + out.slice(1) : out;
}

// A long text the in-house member's AI reads (the rulebook, a style's recipe, a prompt skill, the quality check, a
// plan's recipe): a count of credits reads what it costs in Rendr Dollars ("16 credits a second" reads "about R$0.10 a
// second"), any other "credits" reads "Rendr Dollars", and a provider's name reads "Rendr". The texts stay written once.
export function rendrText(text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(/(\d[\d,]*(?:\.\d+)?)\s+(?:free\s+)?(?:KIE\s+)?credits\b/g, (m, num) => `about ${rdText(rdFromCost(costUsdFromCredits(Number(num.replace(/,/g, '')))))}`)
    .replace(/https?:\/\/(www\.)?(kie\.ai|sume\.ai)[^\s)]*/gi, 'Rendr')
    .replace(/\b(Sume|KIE|Kie)\b('s)?/g, (m, n, poss) => (poss ? "Rendr's" : 'Rendr'))
    .replace(/\bcredits\b/g, 'Rendr Dollars');
}

// What one result cost an in-house member, for the viewer's Cost row and a failed tile: the R$ charged (R$0.00 for a
// failure), "Free" for a free start or the team's own work, and "Not charged by Rendr" for a result made on the
// member's own key before Rendr paid for their work. Never a provider's credits or dollars.
// The Regenerate window's price line and button for an in-house member (F11): what the redo costs, or that it is free.
export function regenWords({ redo_rd, redo_free } = {}) {
  if (redo_free) return { line: 'This redo is free. It uses part of your free ad.', button: 'Regenerate' };
  if (Number.isFinite(redo_rd) && redo_rd > 0) return { line: `Your AI makes a new version. You pay ${rdText(redo_rd)} only if it finishes.`, button: `Regenerate · ${rdText(redo_rd)}` };
  return { line: '', button: 'Regenerate' };
}

export function inHouseCost(tile) {
  if (tile?.charged_rd != null) return rdText(tile.charged_rd);
  if (tile?.state === 'failed') return 'Not charged';
  if (tile?.charge_basis === 'free_start' || tile?.charge_basis === 'team' || tile?.charge_basis === 'plan_included' || tile?.charge_basis === 'free_repair') return 'Free';
  if (tile?.charge_basis === 'priced') return 'Running, charged only if it finishes';
  return 'Not charged by Rendr';
}
