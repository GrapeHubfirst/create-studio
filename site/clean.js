// The Clean tab: removes hidden data from files on this computer with the same cleaner every Download uses.
// Nothing is uploaded. Each file gets a row with what was removed and a Download link for the clean copy.
import { scrub } from './shared/scrub.js';
import { LIMITS } from './shared/edit-spec.js';

const MAX_BYTES = LIMITS.uploadBytes;
const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function mountClean(root) {
  const drop = root.querySelector('#clean-drop');
  const input = root.querySelector('#clean-input');
  const list = root.querySelector('#clean-list');
  const urls = [];

  root.querySelector('#clean-choose').addEventListener('click', () => input.click());
  input.addEventListener('change', () => { add([...input.files]); input.value = ''; });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); add([...e.dataTransfer.files]); });
  window.addEventListener('pagehide', () => urls.forEach((u) => URL.revokeObjectURL(u)));

  function add(files) {
    for (const file of files) list.prepend(row(file));
  }

  function row(file) {
    const el = document.createElement('div');
    el.className = 'clean-row';
    el.innerHTML = '<div class="clean-info"><strong></strong><span class="clean-size"></span><div class="clean-msg">Cleaning…</div></div>';
    el.querySelector('strong').setAttribute('translate', 'no'); el.querySelector('strong').textContent = file.name;
    el.querySelector('.clean-size').textContent = size(file.size);
    const msg = el.querySelector('.clean-msg');
    (async () => {
      if (file.size > MAX_BYTES) throw new Error(`It is larger than ${LIMITS.uploadCapText}.`);
      const r = scrub(await file.arrayBuffer());
      msg.textContent = r.removed.length ? `Removed: ${r.removed.join(', ')}` : 'No hidden data found. It still gets a new file hash.';
      const url = URL.createObjectURL(new Blob([r.bytes], { type: file.type || 'application/octet-stream' }));
      urls.push(url);
      const a = document.createElement('a');
      a.className = 'pill-btn ghost'; a.href = url; a.download = file.name; a.textContent = 'Download';
      el.append(a);
    })().catch((e) => { el.classList.add('refused'); msg.textContent = `Can't clean this file: ${e.message}`; });
    return el;
  }
}
