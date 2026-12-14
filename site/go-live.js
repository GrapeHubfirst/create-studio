// Going live in the browser (PRD inhouse-go-live §9.5 and §9.6, in-house milestone 11): the dated banner an own-keys
// account owner sees once in-house billing is live, and the one-click switch behind it. Only that owner gets
// `inhouse_switch` from /api/me (worker/go-live.js switchView), so for everyone else none of this ever shows.
import { api } from './api.js';
import { toast } from './grid.js';

const $ = (id) => document.getElementById(id);
export const SWITCHED_TEXT = "You're switched. Rendr runs everything now, and your old keys aren't used anymore.";

// The banner's words for /api/me's inhouse_switch ({ends_at, ends_text}), or null when it shows nothing. ends_text is
// the one way the end time is written (worker/go-live-gate.js endsText), so the banner and Christian's email match.
export function bannerText(view) {
  if (!view?.ends_text) return null;
  return `Rendr now runs every model for you. No more paying for credits you don't use. Your own API keys stop on ${view.ends_text}. Until then, use up what's left in your KIE wallet.`;
}

// Draws the banner (#switch-banner) with its Switch now button, or hides it.
export function showSwitch(view) {
  const el = $('switch-banner');
  if (!el) return;
  const text = bannerText(view && typeof view === 'object' ? view : null);
  el.hidden = !text;
  if (!text) { el.replaceChildren(); return; }
  const words = document.createElement('span');
  words.textContent = text;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'pill-btn primary'; btn.id = 'switch-open'; btn.textContent = 'Switch now';
  btn.addEventListener('click', () => openSwitch());
  el.replaceChildren(words, btn);
}

// The switch box (#switch-modal): three lines, then the agreement from GET /api/billing/in-house (milestone 2's words,
// naming the upfront ads the account will have once switched: none for a paying member, a trial keeps its 5). The box
// is never ticked for them and Switch now waits for the tick. Resolves true once the account is in house; the page
// then reloads, so the Usage tab and the R$ prices appear and the banner goes.
export async function openSwitch() {
  const modal = $('switch-modal');
  if (!modal) return false;
  let view;
  try { view = await api('GET', '/api/billing/in-house'); } catch (e) { toast(e.message, null, null, { error: true }); return false; }
  if (view?.switched) { location.reload(); return true; }
  const box = $('switch-box'); const ok = $('switch-ok'); const cancel = $('switch-cancel'); const details = $('switch-details');
  const para = (t) => { const p = document.createElement('p'); p.textContent = t; return p; };
  const ul = document.createElement('ul');
  ul.append(...(view.bullets || []).map((b) => { const li = document.createElement('li'); li.textContent = b; return li; }));
  $('switch-summary').textContent = view.summary || '';
  if (view.more) $('switch-more').textContent = view.more;
  $('switch-text').replaceChildren(para(view.intro || ''), ul, para(view.limitRule || ''), ...(view.tabMeaning ? [para(view.tabMeaning)] : []), para(view.outro || ''));
  // Collapsed by default; whether they opened it is kept with the consent record.
  details.open = false;
  let opened = false;
  details.ontoggle = () => { if (details.open) opened = true; };
  box.checked = false; ok.disabled = true;
  modal.hidden = false;
  return new Promise((resolve) => {
    const done = (v) => { modal.hidden = true; box.onchange = null; ok.onclick = null; cancel.onclick = null; details.ontoggle = null; resolve(v); };
    box.onchange = () => { ok.disabled = !box.checked; };
    cancel.onclick = () => done(false);
    ok.onclick = async () => {
      ok.disabled = true;
      try {
        const r = await api('POST', '/api/billing/in-house', { version: view.version, card_last4: view.card_last4 || null, agreed: box.checked === true, details_opened: opened });
        if (!r?.switched) throw new Error("The switch didn't go through. Try again in a minute.");
        done(true);
        toast(SWITCHED_TEXT);
        setTimeout(() => location.reload(), 1500);
      } catch (e) { toast(e.message, null, null, { error: true }); ok.disabled = false; }
    };
  });
}
