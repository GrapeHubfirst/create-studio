// A Download that knows whether it really started (F233). The link's file comes from the Worker's /dl route, which can
// refuse (locked, gone, expired link), so the page asks first with ?probe=1 and only then saves the file and says
// "Download started". The browser still does the saving itself, so a big file streams to disk instead of into memory.

// Asks the route about this link. { ok: true, keptTags } when the file will come (keptTags: too big to clean, so it comes
// with its AI tags), { ok: false, message } when it will not (message is the route's own line, or null).
export async function probeDownload(href, fetchImpl = globalThis.fetch, base = globalThis.location?.href) {
  try {
    const u = new URL(href, base);
    u.searchParams.set('probe', '1');
    const res = await fetchImpl(u.toString(), { cache: 'no-store' });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.ok) return { ok: false, message: body?.message || null };
    return { ok: true, keptTags: body.kept_tags === true };
  } catch {
    return { ok: false, message: null };
  }
}

// Starts the browser's own download of this link, from a fresh link so the page's click handler is not run again.
export function saveFile(href) {
  const a = document.createElement('a');
  a.href = href; a.download = ''; a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
}

// Probe, then save. Calls onStarted(keptTags) only once the file is on its way, onFailed(message) when it is not.
export async function startDownload(href, { onStarted, onFailed, fetchImpl, save = saveFile } = {}) {
  const probe = await probeDownload(href, fetchImpl);
  if (!probe.ok) { onFailed?.(probe.message); return false; }
  save(href);
  onStarted?.(probe.keptTags);
  return true;
}
