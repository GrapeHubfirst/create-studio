// The affiliate offer's one shared piece in the browser (PRD trial-growth-affiliate-push §9.2): the member's link from
// GET /api/affiliate, asked once per page load, and Copy my link for the studio strip, the Earn pop-up and the toast
// after a finished-ad download. app.js turns it on for customers; for everyone else it stays off, so the owner and
// editors keep the plain Download toast. A failed copy asks app.js to open the Earn pop-up, which shows the reason.
import { api } from './api.js';
import { toast, DOWNLOADED, EARN_TOAST, runDownload } from './grid.js';

let on = false;
let pending = null;

export const setEarnOn = (value) => { on = Boolean(value); };
export const earnOn = () => on;

// The link and Whop's numbers, fetched once; a failure is not kept, so the next try asks again.
export function affiliateInfo() {
  if (!pending) pending = api('GET', '/api/affiliate').then((a) => { for (const f of listeners) f(a); return a; }).catch((e) => { pending = null; throw e; });
  return pending;
}
// Whoever shows Whop's rate (the strip, the Earn pop-up) is told once the answer is in, so every place says the same number.
const listeners = [];
export const onAffiliate = (f) => { listeners.push(f); };

export const openEarn = (where = 'top') => document.dispatchEvent(new CustomEvent('cs:open-earn', { detail: { where } }));

// Copies the link; the button (when given) says Copied for a moment. Any failure opens the Earn pop-up instead.
export async function copyMyLink(btn) {
  try {
    const { link } = await affiliateInfo();
    await navigator.clipboard.writeText(link);
    if (btn) {
      const was = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = was; }, 1200);
    }
    return true;
  } catch {
    openEarn();
    return false;
  }
}

// The toast after a finished-ad Download (web/edit.js): for a customer it asks them to share their link, with Copy my
// link; for the owner and editors it stays the plain "Downloaded. AI tags removed."
// The toast comes only once the file is really on its way (runDownload in web/grid.js); a refused one shows an error.
export function downloadToast(href) {
  return runDownload(href, null, () => {
    if (!on) return toast(DOWNLOADED);
    return toast(EARN_TOAST, 'Copy my link', async () => { if (await copyMyLink()) toast('Your link is copied. Send it to them.'); });
  });
}
