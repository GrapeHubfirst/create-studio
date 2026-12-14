// The usage billing agreement an in-house member accepts once, at their first priced click (milestone 2's box), worded
// to Visa's stored-credential rules (research/chargeback_win_facts.md §5.1 and §7, M2-1 and M5-1 to M5-4) in Christian's
// exact words (2026-12-05): the card's last 4, prices in Rendr Dollars, exactly when charges happen (all four cases),
// that a failed generation is never charged, the receipts, how to stop (cancel the plan), support first, and that a bank dispute instead pauses the account and locks
// the files that charge paid for (Christian: "impossible to miss"). The
// browser shows these parts, the Worker records the exact text shown with CONSENT_VERSION, and the member gets the same
// text by email. A change of wording is a new CONSENT_VERSION, so every record names the words it agreed to.
// The charge rule says the same as worker/usage-billing.js (TAB_FLOOR_USD $5, TAB_MAX_AGE_MS a day, TAB_FORCE_AGE_MS 7
// days, LIMITS from $10) and the Terms page section 4A; tests/unit/consent-terms.test.js holds all three together.
// Two forms show these words (r2 billing, 2026-12-06): the "How billing works" window in the studio (4 short lines, the
// full text folded under them, a big Yes, I agree button and a small Not now; the record's method is 'button'), and the
// go-live switch's box (summary, full text and a checkbox; method 'checkbox'). consentLines names each form's words.
// A third form (home_chat_revamp 8.4, 2026-12-09): the Home chat's agreement card, shown in the thread at the member's first
// priced Make; its one button, "I agree, make it", records the consent and runs the card at once (method 'button', form 'chat').
export const CONSENT_VERSION = '2026-12-05g';
// The chat's price rule, one sentence in every form (8.4): no figure, no percent.
export const CHAT_LINE = "Images, videos and voiceovers show their price before you click. AI chat messages cost the model's cost plus the same margin, go on the same tab, and the total is shown per chat in your Usage tab.";
export const STATEMENT_NAME = 'WHOP*TRYRENDR';
export const TERMS_BILLING_URL = '/terms.html#billing';
export const REFUNDS_URL = '/refunds.html#rendr-dollars';

const money = (usd) => `$${Number.isInteger(Number(usd)) ? Number(usd) : Number(usd).toFixed(2)}`;

// The limit ladder in words, as worker/usage-billing.js runs it (tabLimit, nextLimit, onPaid): $5 until the first paid
// charge, then $10; one step up after 3 paid charges in a row at a step, upfront and tab alike (Christian, 2026-12-05;
// the first paid charge counts toward the first 3); back to $10 after a failed charge of either kind.
export const LIMIT_RULE = 'Your limit starts at $5. It goes up to $10 after your first paid charge, then to $25 and then $50 after 3 paid charges in a row at each step. After a failed charge it goes back to $10.';
// What a tab is, said plainly right after the limit line (Christian, 2026-12-05, go-live question 11: keep "tabs", say
// what one is). The Terms section 4A carries the same sentence.
export const TAB_MEANING = 'A tab is the running total of what you made, which we charge to your card in one charge.';

// The agreement's parts. `last4`: the card Whop has saved for the member, when it could be read; `limit`: their tab
// limit in dollars now (worker/usage-billing.js tabLimit: $5 before the first paid charge); `upfront`: the ads still
// charged before they run (accounts.upfront_ads_left, 5 for a new account; 0 for a paying member moved in house at
// go-live, Christian's question 4), and with none the upfront line is left out. The box shows its summary above the
// checkbox and the window shows its 4 lines and small print above the button (card rules: the terms are never hidden);
// the full text sits folded under "See how billing works" in the box and "See every detail" in the window.
export function consentParts({ last4 = null, limit = 5, upfront = 5 } = {}) {
  const ok = /^\d{4}$/.test(String(last4 || ''));
  const card = ok ? `Your card ending ${last4}` : 'The card saved on your Whop account';
  const now = money(Number(limit) > 0 ? limit : 5);
  const ads = Number.isInteger(Number(upfront)) && Number(upfront) > 0 ? Number(upfront) : 0;
  // The words are written for 5 upfront ads; another count only changes the number (so the translations still match).
  const count = (t) => (ads === 5 ? t : t.replace('first 5', 'first ' + ads));
  return {
    title: 'Pay only for what you make',
    summary: ads
      ? count(`${card} is charged for what you make: your first 5 ads before they run, then a small tab (limit now ${now}). If you dispute a charge with your bank instead of emailing us, your account is paused.`)
      : `${card} is charged for what you make, on a small tab (limit now ${now}). If you dispute a charge with your bank instead of emailing us, your account is paused.`,
    more: 'See how billing works',
    intro: `Every image, video and voiceover shows its price in Rendr Dollars before you click. R$1 = $1. ${card} will be charged like this:`,
    bullets: [
      ...(ads ? [count('Your first 5 ads: the full price of each ad, before it runs.')] : []),
      ads
        ? `After that, what you make goes on a tab. We charge it when it reaches your limit (now ${now}), once a day when it is $5 or more, or after 7 days, whichever comes first.`
        : `What you make goes on a tab. We charge it when it reaches your limit (now ${now}), once a day when it is $5 or more, or after 7 days, whichever comes first.`,
      'An ad that costs more than your limit is charged in full before it runs.',
      CHAT_LINE,
    ],
    limitRule: LIMIT_RULE,
    tabMeaning: TAB_MEANING,
    outro: 'A failed generation is never charged, and you get an email receipt for every charge. To stop billing, cancel your plan in your Whop account; anything already on your tab is still charged. Problem with a charge? Email support@tryrendr.com first and we\'ll make it right. If you dispute a charge with your bank instead, your account is paused and the files that charge paid for are locked until it\'s resolved.',
    agree: 'I agree to be charged as described above, and to the Billing Terms and Refund Policy.',
    button: 'Agree and continue',
    // The "How billing works" window (r2, Christian 2026-12-06: "3 or 4 short lines in fifth grade words"). Each line is
    // written whole for each case, so every one of them is translated.
    heading: 'How billing works',
    shortLines: [
      'You only pay for what you make. You see the price before every click.',
      ads
        ? count(ok ? `Your first 5 ads are paid when you start them. After that, what you make goes on a small tab charged to your card ending ${last4}.` : 'Your first 5 ads are paid when you start them. After that, what you make goes on a small tab charged to the card saved on your Whop account.')
        : (ok ? `What you make goes on a small tab charged to your card ending ${last4}.` : 'What you make goes on a small tab charged to the card saved on your Whop account.'),
      `We charge your tab when it reaches your limit (${now} now), once a day when it is $5 or more, or after 7 days.`,
      'An ad that costs more than your limit is paid when you start it.',
      CHAT_LINE,
    ],
    small: 'By pressing Yes, I agree, you agree to be charged as described here, and to the Billing Terms and Refund Policy. If you dispute a charge with your bank instead of emailing us, your account is paused.',
    // The Home chat's agreement card (8.4): its button runs the card the member pressed Make on, so the small print names it.
    agreeMake: 'I agree, make it',
    smallChat: 'By pressing I agree, make it, you agree to be charged as described here, and to the Billing Terms and Refund Policy. If you dispute a charge with your bank instead of emailing us, your account is paused.',
    details: 'See every detail',
    yes: 'Yes, I agree',
    notNow: 'Not now',
    done: "You're set. Go back to your AI chat and say continue.",
  };
}

// The agreement as plain lines, in the order shown: what the record keeps and the email repeats. `form`: 'window' (the
// studio's "How billing works" window, the default), 'switch' (the go-live switch's box) or 'chat' (the Home chat's
// agreement card: the window's words with the card's own small print).
export function consentLines(opts, form = 'window') {
  const p = consentParts(opts);
  const full = [p.intro, ...p.bullets.map((b) => `• ${b}`), p.limitRule, p.tabMeaning, p.outro];
  if (form === 'switch') return [p.title, p.summary, ...full, p.agree];
  if (form === 'chat') return [p.heading, ...p.shortLines, ...full, p.smallChat];
  return [p.heading, ...p.shortLines, ...full, p.small];
}

export const consentText = (opts, form = 'window') => consentLines(opts, form).join('\n');
