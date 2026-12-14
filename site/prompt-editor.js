// The prompt box. Typing @ opens a picker of the attached images; picking one inserts a highlighted
// "@Image N" tag. The value is plain text with literal "@Image N" tokens (the server turns them into "image N").
import { normalizePastedMentions } from './shared/mentions.js';
const TOKEN = /(@+Image \d+)/;

export class PromptEditor {
  constructor({ getRefs, onChange, onSubmit, onPasteFiles, onHoverMention }) {
    Object.assign(this, { getRefs, onChange, onSubmit, onPasteFiles, onHoverMention });
    this.wrap = document.createElement('div');
    this.wrap.className = 'prompt-wrap';
    this.wrap.setAttribute('translate', 'no');   // the prompt is the user's words (web/i18n.js never changes it)
    this.el = document.createElement('div');
    this.el.className = 'prompt';
    this.el.contentEditable = 'true';
    this.el.setAttribute('role', 'textbox');
    this.el.setAttribute('aria-multiline', 'true');
    this.el.setAttribute('aria-label', 'Prompt');
    this.menu = document.createElement('div');
    this.menu.className = 'menu mention-menu';
    this.menu.hidden = true;
    this.menu.setAttribute('role', 'listbox');
    this.wrap.append(this.menu, this.el);
    this.active = 0;
    this.el.addEventListener('keydown', (e) => this.keydown(e));
    this.el.addEventListener('input', () => { this.maybeOpenMenu(); this.onChange(); });
    this.el.addEventListener('paste', (e) => this.paste(e));
    this.el.addEventListener('blur', () => setTimeout(() => this.closeMenu(), 150));
    // Hovering an @Image tag highlights the thumbnail it points to, so a mixed-up order is easy to spot.
    this.el.addEventListener('mouseover', (e) => { const c = e.target.closest?.('.mention'); if (c) this.onHoverMention?.(Number(c.dataset.n)); });
    this.el.addEventListener('mouseout', (e) => { if (e.target.closest?.('.mention')) this.onHoverMention?.(null); });
  }

  mount(placeholder) { this.el.dataset.placeholder = placeholder; return this.wrap; }
  focus() { this.el.focus(); placeCaretAtEnd(this.el); }

  value() {
    const walk = (node) => {
      let out = '';
      for (const n of node.childNodes) {
        if (n.nodeType === Node.TEXT_NODE) out += n.textContent;
        else if (n.classList?.contains('mention')) out += `@Image ${n.dataset.n}`;
        else if (n.nodeName === 'BR') out += '\n';
        else if (n.nodeName === 'DIV' || n.nodeName === 'P') out += (out && !out.endsWith('\n') ? '\n' : '') + walk(n);
        else out += walk(n);
      }
      return out;
    };
    return walk(this.el).replace(/ /g, ' ').replace(/\n$/, '');
  }

  setValue(raw) {
    this.el.replaceChildren();
    for (const part of (raw || '').split(TOKEN)) {
      if (!part) continue;
      const m = part.match(/^@+Image (\d+)$/);
      if (m) this.el.append(chip(Number(m[1])));
      else this.el.append(document.createTextNode(part));
    }
  }

  renumberAfterRemoval(n) {
    for (const c of [...this.el.querySelectorAll('.mention')]) {
      const k = Number(c.dataset.n);
      if (k === n) c.remove();
      else if (k > n) { c.dataset.n = String(k - 1); c.textContent = `@Image ${k - 1}`; }
    }
  }

  keydown(e) {
    if (!this.menu.hidden) {
      const items = [...this.menu.children];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.active = (this.active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach((x, i) => x.classList.toggle('on', i === this.active));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); this.pick(this.active + 1); return; }
      if (e.key === 'Escape') { e.preventDefault(); this.closeMenu(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.onSubmit(); }
  }

  maybeOpenMenu() {
    const refs = this.getRefs().filter((r) => r.status === 'ready');
    const before = textBeforeCaret(this.el);
    if (!refs.length || !/(^|\s)@$/.test(before)) return this.closeMenu();
    this.menu.replaceChildren();
    this.getRefs().forEach((r, i) => {
      if (r.status !== 'ready') return;
      const b = document.createElement('button');
      b.className = `option${i === 0 ? ' on' : ''}`;
      b.setAttribute('role', 'option');
      b.innerHTML = `<img alt=""><span>Image ${i + 1}</span>`;
      b.querySelector('img').src = r.local || r.preview_url;
      b.addEventListener('mousedown', (e) => { e.preventDefault(); this.pick(i + 1); });
      this.menu.append(b);
    });
    this.active = 0;
    this.menu.hidden = false;
  }

  closeMenu() { this.menu.hidden = true; }

  pick(n) {
    this.closeMenu();
    const sel = getSelection();
    if (!sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    const node = range.startContainer;
    if (node.nodeType === Node.TEXT_NODE && range.startOffset > 0 && node.textContent[range.startOffset - 1] === '@') {
      range.setStart(node, range.startOffset - 1);
      range.deleteContents();
    }
    const c = chip(n);
    const space = document.createTextNode(' ');
    range.insertNode(space);
    range.insertNode(c);
    range.setStartAfter(space); range.collapse(true);
    sel.removeAllRanges(); sel.addRange(range);
    this.onChange();
  }

  paste(e) {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    e.preventDefault();
    if (files.length) return this.onPasteFiles(files);
    const text = normalizePastedMentions((e.clipboardData?.getData('text/plain') || '').replace(/\r\n?/g, '\n'));
    const sel = getSelection();
    if (!sel.rangeCount || !this.el.contains(sel.anchorNode)) { this.el.focus(); placeCaretAtEnd(this.el); }
    const range = getSelection().getRangeAt(0);
    range.deleteContents();
    const frag = document.createDocumentFragment();
    let last = null;
    for (const part of text.split(TOKEN)) {
      if (!part) continue;
      const m = part.match(/^@Image (\d+)$/);
      last = m ? chip(Number(m[1])) : document.createTextNode(part);
      frag.append(last);
    }
    if (!last) return;
    range.insertNode(frag);
    range.setStartAfter(last); range.collapse(true);
    const s2 = getSelection(); s2.removeAllRanges(); s2.addRange(range);
    this.onChange();
  }
}

function chip(n) {
  const s = document.createElement('span');
  s.className = 'mention';
  s.contentEditable = 'false';
  s.dataset.n = String(n);
  s.textContent = `@Image ${n}`;
  return s;
}

function textBeforeCaret(root) {
  const sel = getSelection();
  if (!sel.rangeCount || !root.contains(sel.anchorNode)) return '';
  const r = sel.getRangeAt(0).cloneRange();
  r.selectNodeContents(root);
  r.setEnd(sel.anchorNode, sel.anchorOffset);
  return r.toString().slice(-40);
}

function placeCaretAtEnd(el) {
  const r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}
