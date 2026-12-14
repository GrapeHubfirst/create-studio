// A clamped paragraph (the words of a saved ad, theme.css .sf-body shows 4 lines) that has more to show gets a visible
// Show all / Show less button after it, so a phone, which never hovers, can open it (F64). Nothing is drawn when the
// words already fit. Call it once the paragraph is in the page: the browser can only measure what it has laid out.
export function showMore(body, { more = 'Show all', less = 'Show less' } = {}) {
  const needed = () => body.classList.contains('open') || body.scrollHeight > body.clientHeight;
  const draw = () => {
    if (!body.isConnected || body.nextElementSibling?.classList.contains('sf-more') || !needed()) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'link-btn sf-more';
    const sync = () => { b.textContent = body.classList.contains('open') ? less : more; b.setAttribute('aria-expanded', String(body.classList.contains('open'))); };
    sync();
    b.addEventListener('click', () => { body.classList.toggle('open'); sync(); });
    // A tap on the words opens them too (as it always did); the button follows.
    body.addEventListener('click', sync);
    body.after(b);
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(draw); else draw();
}
