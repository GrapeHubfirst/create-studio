// The note a browser keeps once the payment terms are accepted, so no page asks again (Christian, 2026-12-08: "the pop-up
// for the terms only needs to pop up once"). The truth is the account's billing_consent_at on the server; this cookie is
// only a shortcut for pages that run before anyone is signed in. It is written when this browser agrees on a public page,
// and whenever /api/me or the consent endpoint says the signed-in account has agreed (any device, any tab).
import { CONSENT_VERSION } from './consent-text.js';

export const MARK = 'cs_terms_ok';
const DAYS = 365;
export const isMarked = () => { try { return document.cookie.split(/;\s*/).some((c) => c === `${MARK}=${CONSENT_VERSION}`); } catch { return false; } };
export const setMark = () => { try { document.cookie = [`${MARK}=${CONSENT_VERSION}`, 'Path=/', `Max-Age=${DAYS * 86400}`, 'SameSite=Lax', 'Secure'].join(';'); } catch { /* the window just asks again */ } };
