// A script as the member reads it: each hook and the body apart, a bold label over its words, a gap between them.
// The text arrives as "HOOK 1: ... HOOK 2: ... SCRIPT BODY: ..." or "Hook 1: ...\n\nBody: ..."; the labels are found without
// regard to case. Text with no label is shown as it is, its own line breaks kept. Built from DOM nodes and textContent,
// never from markup holding the member's words.
const LABEL = /(^|\s)(hook\s*(\d+)|script\s*body|body)\s*:/gi;

// [{ label, text }] in order; label is null for words before the first label (or all of the words when there is none).
export function parseScript(raw) {
  const s = String(raw ?? '').replace(/\r\n?/g, '\n');
  const found = [];
  for (const m of s.matchAll(LABEL)) {
    const at = m.index + m[1].length;
    found.push({ at, end: m.index + m[0].length, label: m[3] ? `Hook ${Number(m[3])}:` : 'Body:' });
  }
  if (!found.length) return s.trim() ? [{ label: null, text: s.trim() }] : [];
  const out = [];
  const lead = s.slice(0, found[0].at).trim();
  if (lead) out.push({ label: null, text: lead });
  found.forEach((f, i) => out.push({ label: f.label, text: s.slice(f.end, i + 1 < found.length ? found[i + 1].at : s.length).trim() }));
  return out;
}

// The sections as one fragment: a paragraph each, the label in <strong>, the words after it on their own line.
export function scriptNodes(raw, doc = document) {
  const frag = doc.createDocumentFragment();
  for (const sec of parseScript(raw)) {
    const p = doc.createElement('p');
    p.className = 'script-sec';
    if (sec.label) { const k = doc.createElement('strong'); k.className = 'script-k'; k.textContent = sec.label; p.append(k); }
    const t = doc.createElement('span');
    t.className = 'script-t';
    t.textContent = sec.text;
    p.append(t);
    frag.append(p);
  }
  return frag;
}

// The same, as markup for the chat's string renderers; the words go in as text nodes, so the browser escapes them.
export function scriptHtml(raw, doc = document) {
  const box = doc.createElement('div');
  box.append(scriptNodes(raw, doc));
  return box.innerHTML;
}
