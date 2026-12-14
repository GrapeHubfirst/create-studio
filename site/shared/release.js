// A studio tab loads its code once and keeps it until it is reloaded, so a fix shipped while a tab is open never reaches
// it: changary (2026-11-24) kept hitting "keep is not a function" for hours after the fix went live at 15:20 UTC.
// When the person switches tabs and a newer release is live, the tab reloads onto the tab they picked, unless a field
// still holds text they typed (nothing in the studio saves a half-typed prompt), and then they are told once instead.

export const RELEASE_TOLD = 'Rendr was just updated. Reload the page when you are ready to get the newest version.';

// What to do on a tab switch: 'reload', 'tell', or null (nothing to do). `loaded` is the version the page started on,
// `live` the one the site serves now; either is null when it could not be read, and then nothing happens.
export function releaseAction({ loaded, live, unsaved, told }) {
  if (!loaded || !live || loaded === live) return null;
  if (!unsaved) return 'reload';
  return told ? null : 'tell';
}

// Whether any field the person typed into is still on the page and holds text: an input or textarea's value, or the
// words of an editable box (the composer's prompt is a contenteditable `.prompt`, with no value).
export function holdsTyped(fields) {
  for (const f of fields) if (f?.isConnected && String(f.value ?? f.textContent ?? '').trim()) return true;
  return false;
}

// The field an input event typed into: the input itself, or the editable box around the caret.
export function typedField(target) {
  if (!target) return null;
  if ('value' in target) return target;
  return target.isContentEditable ? (target.closest?.('[contenteditable]:not([contenteditable="false"])') || target) : null;
}
