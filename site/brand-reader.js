// The brand file reader (D-173; Christian: after a scan, "the person can't open the 'Website: …' file it made"). Any
// file in a brand opens here, read in full from GET /api/brands/<id>/files/<fid> (in its chunks, following next_from),
// shown as clean text: the page's headings, lists and paragraphs, never its HTML. Edit swaps the text for a box and
// Save replaces the file (POST .../replace); a PDF's text comes from its file, so a PDF has no Edit. Delete hands the
// file back to the Brands tab, which deletes it with its Undo toast.
import { api } from './api.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const X_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
const MAX_PAGES = 12; // a file is at most 200,000 characters, read 30,000 at a time

// The text as reading markup: "# " and "## " lines are headings, "- " lines a list, blank lines end a paragraph, and
// every character is escaped. The person's own words, so the whole block is kept from the site translator.
export function readerHTML(text = '') {
  const out = []; let para = []; let list = [];
  const flush = () => {
    if (para.length) { out.push(`<p>${para.map(esc).join('<br>')}</p>`); para = []; }
    if (list.length) { out.push(`<ul>${list.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`); list = []; }
  };
  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) { flush(); out.push(`<h${h[1].length + 1}>${esc(h[2])}</h${h[1].length + 1}>`); continue; }
    const li = line.match(/^\s*[-*•]\s+(.*)$/);
    if (li) { if (para.length) { out.push(`<p>${para.map(esc).join('<br>')}</p>`); para = []; } list.push(li[1]); continue; }
    if (!line.trim()) { flush(); continue; }
    if (list.length) { out.push(`<ul>${list.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`); list = []; }
    para.push(line);
  }
  flush();
  return out.join('');
}

// The whole text of one file: its chunks read one after another. A PDF still being read, or one that failed, answers
// its state and a note instead of text.
export async function readFileText(brandId, fileId, call = api) {
  let from = 0; let text = '';
  for (let i = 0; i < MAX_PAGES; i += 1) {
    const r = await call('GET', `/api/brands/${brandId}/files/${fileId}${from ? `?from=${from}` : ''}`);
    if (r.state && r.state !== 'ready' && r.text == null) return { state: r.state, note: r.note || '', text: '' };
    text += r.text || '';
    if (r.next_from == null) break;
    from = r.next_from;
  }
  return { state: 'ready', text };
}

let open = null; // the reader showing now

// Opens the reader on one file. `onSaved(view)` gets the brand view after a Save; `onDelete()` is Delete.
export function openReader({ brandId, file, onSaved = () => {}, onDelete = () => {}, call = api }) {
  open?.close();
  const editable = file.kind !== 'pdf';
  const back = Object.assign(document.createElement('div'), { className: 'modal-backdrop reader-back', id: 'reader-modal' });
  back.innerHTML = `<div class="reader" role="dialog" aria-modal="true" aria-labelledby="reader-title">
      <div class="reader-head">
        <div class="reader-titles"><span class="caps reader-kicker">Brand file</span>
          <h2 id="reader-title" translate="no">${esc(file.name)}</h2>
          <span class="reader-meta" id="reader-meta"></span></div>
        <button type="button" class="reader-x" id="reader-x" aria-label="Close">${X_ICON}</button>
      </div>
      <div class="reader-body" id="reader-body"><p class="reader-wait">Opening your file…</p></div>
      <div class="reader-foot" id="reader-foot"></div>
    </div>`;
  document.body.append(back);
  const q = (s) => back.querySelector(s);
  const last = document.activeElement;
  let text = '';
  let editing = false;
  let retryTimer = null;
  // Typed-but-unsaved text asks before it is thrown away (F104): Escape and the X leave through here.
  const dirty = () => editing && q('#reader-area') && q('#reader-area').value !== text;
  const leave = () => { if (dirty() && !confirm('Close without saving? What you typed will be lost.')) return; reader.close(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave(); } };
  const reader = {
    close() {
      clearTimeout(retryTimer);
      document.removeEventListener('keydown', onKey, true);
      back.remove();
      if (open === reader) open = null;
      last?.focus?.({ preventScroll: true });
    },
  };
  open = reader;
  document.addEventListener('keydown', onKey, true);
  back.addEventListener('click', (e) => { if (e.target === back && !editing) reader.close(); });
  q('#reader-x').addEventListener('click', leave);
  q('#reader-x').focus({ preventScroll: true });

  const foot = (html) => { q('#reader-foot').innerHTML = html; };
  const meta = (n) => { q('#reader-meta').textContent = `${Number(n || 0).toLocaleString('en-US')} characters`; };

  const showText = () => {
    editing = false;
    q('#reader-body').innerHTML = text ? `<article class="reader-text" translate="no">${readerHTML(text)}</article>` : '<p class="reader-wait">This file is empty.</p>';
    meta(text.length);
    foot(`<button type="button" class="pill-btn ghost danger" id="reader-delete">Delete</button><span class="spacer"></span>${editable ? '<button type="button" class="pill-btn ghost" id="reader-edit">Edit</button>' : ''}<button type="button" class="pill-btn primary" id="reader-done">Done</button>`);
    q('#reader-delete').addEventListener('click', () => { reader.close(); onDelete(); });
    q('#reader-edit')?.addEventListener('click', showEdit);
    q('#reader-done').addEventListener('click', () => reader.close());
  };

  const showEdit = () => {
    editing = true;
    q('#reader-body').innerHTML = '<textarea class="field area reader-area" id="reader-area" aria-label="The file\'s text" translate="no"></textarea><p class="reader-msg" id="reader-msg" role="status"></p>';
    const area = q('#reader-area');
    area.value = text;
    area.focus();
    foot('<button type="button" class="pill-btn ghost" id="reader-cancel">Cancel</button><span class="spacer"></span><button type="button" class="pill-btn primary" id="reader-save">Save</button>');
    q('#reader-cancel').addEventListener('click', showText);
    q('#reader-save').addEventListener('click', async () => {
      const next = area.value.trim();
      const msg = q('#reader-msg');
      if (!next) { msg.textContent = 'Type some text first, or delete the file.'; return; }
      const save = q('#reader-save'); save.disabled = true; save.textContent = 'Saving…';
      try {
        const v = await call('POST', `/api/brands/${brandId}/files/${file.id}/replace`, { text: next });
        reader.close();
        onSaved(v);
      } catch (e) { save.disabled = false; save.textContent = 'Save'; msg.textContent = e.message; }
    });
  };

  const done = () => { q('#reader-done').addEventListener('click', () => reader.close()); };
  // A PDF still being read is asked again every 5 seconds (the Brands tab polls at the same pace), so the window fills in by itself (F113).
  const load = () => readFileText(brandId, file.id, call).then((r) => {
    if (open !== reader) return;
    if (r.state !== 'ready') {
      const reading = r.state === 'reading';
      q('#reader-body').innerHTML = `<p class="reader-wait">${reading ? 'This PDF is still being read. This window updates by itself.' : "This PDF couldn't be read. Paste its text as a new file instead."}</p>`;
      foot('<button type="button" class="pill-btn ghost danger" id="reader-delete">Delete</button><span class="spacer"></span><button type="button" class="pill-btn primary" id="reader-done">Done</button>');
      q('#reader-delete').addEventListener('click', () => { reader.close(); onDelete(); });
      done();
      if (reading) retryTimer = setTimeout(load, 5000);
      return;
    }
    text = r.text;
    showText();
  }).catch((e) => {
    if (open !== reader) return;
    q('#reader-body').innerHTML = `<p class="reader-wait err">${esc(e.message)}</p>`;
    foot('<span class="spacer"></span><button type="button" class="pill-btn primary" id="reader-done">Done</button>');
    done();
  });
  load();
  return reader;
}
