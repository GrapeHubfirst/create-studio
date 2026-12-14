// Local-only additions to the studio page (served as /__clone.js; the site files stay untouched).
// First run: ask the person what to call them. Double-click the name in the header to change it later.
(() => {
  const ask = (current) => new Promise((done) => {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);font:15px/1.4 system-ui,sans-serif';
    wrap.innerHTML = `<form style="background:#fff;color:#111;border-radius:16px;padding:28px;width:min(380px,90vw);box-shadow:0 20px 60px rgba(0,0,0,.3)">
      <h2 style="margin:0 0 6px;font-size:20px">${current ? 'Change your name' : 'Welcome! What’s your name?'}</h2>
      <p style="margin:0 0 16px;color:#555">It’s shown in the top bar. It stays on this computer.</p>
      <input name="n" maxlength="60" required autocomplete="name" placeholder="Your name" style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #ccc;border-radius:10px;font:inherit">
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
        ${current ? '<button type="button" data-x style="padding:9px 16px;border-radius:10px;border:1px solid #ccc;background:#fff;font:inherit;cursor:pointer">Cancel</button>' : ''}
        <button style="padding:9px 16px;border-radius:10px;border:0;background:#111;color:#fff;font:inherit;cursor:pointer">Save</button>
      </div></form>`;
    const form = wrap.querySelector('form');
    const input = form.n;
    input.value = current || '';
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      const r = await fetch('/api/local/profile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
      if (r.ok) { wrap.remove(); done(name); }
    });
    wrap.querySelector('[data-x]')?.addEventListener('click', () => { wrap.remove(); done(null); });
    document.body.appendChild(wrap);
    input.focus();
  });

  const show = (name) => {
    const who = document.getElementById('who');
    const av = document.getElementById('avatar');
    if (who) who.textContent = name;
    if (av) av.textContent = name.trim()[0];
  };

  const start = async () => {
    let name = null;
    try { name = (await (await fetch('/api/local/profile')).json()).name; } catch { return; }
    if (!name) { const n = await ask(null); if (n) show(n); }
    document.getElementById('who')?.addEventListener('dblclick', async () => {
      const cur = (await (await fetch('/api/local/profile')).json()).name;
      const n = await ask(cur);
      if (n) show(n);
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
