// "@Image N" mentions. prompt_raw keeps the literal tokens; KIE receives plain "image N".
import { applyStyle } from './styles.js';

const TOKEN = /@+Image (\d+)/g;

export function mentionNumbers(raw) {
  return [...raw.matchAll(TOKEN)].map((m) => Number(m[1]));
}

export function toPromptSent(raw) {
  return raw.replace(TOKEN, 'image $1');
}

export function buildPromptSent(raw, styleId) {
  return applyStyle(toPromptSent(raw.trim()), styleId);
}

// Pasted text may carry mentions in other apps' formats, for example Higgsfield's "[@Image 1](image_1)",
// or "@image1", "@image_1", "@Image 1". Each becomes the canonical "@Image N".
const PASTED = /@*\[@?\s*image[\s_-]*(\d+)\s*\]\([^)]*\)|@+\s*image[\s_-]*(\d+)/gi;
export function normalizePastedMentions(text) {
  return text.replace(PASTED, (_, a, b) => `@Image ${Number(a || b)}`);
}
