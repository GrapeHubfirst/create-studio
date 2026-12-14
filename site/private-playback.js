// Only intercept Rendr's signed media URLs. The customer's private key stays on the trusted device.
self.addEventListener('install', (e) => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith('/dl/'))
    return;
  e.respondWith(
    (async () => {
      // Request a key challenge even for direct downloads, whose browser fetch mode is navigation.
      const firstHeaders = new Headers(e.request.headers);
      firstHeaders.set('X-Rendr-Key-Challenge', '1');
      // Media requests arrive in no-cors mode, which strips custom key headers from a cloned Request.
      // An explicit same-origin fetch keeps the headers, including the browser's byte range.
      const first = await fetch(url, { headers: firstHeaders, mode: 'same-origin', cache: 'no-store' });
      if (first.status !== 423) return first;
      const client = e.clientId && (await self.clients.get(e.clientId));
      if (!client || new URL(client.url).origin !== self.location.origin) {
        return e.request.mode === 'navigate'
          ? Response.redirect(
              new URL('/video-access/?play=' + encodeURIComponent(url.pathname + url.search), url.origin).href,
              302,
            )
          : first;
      }
      const port = new MessageChannel();
      const answer = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), 10000);
        port.port1.onmessage = (ev) => {
          clearTimeout(timer);
          resolve(ev.data);
        };
        client.postMessage({ type: 'rendr-playback', path: decodeURIComponent(url.pathname.slice(4)) }, [
          port.port2,
        ]);
      });
      port.port1.close();
      if (!answer?.key) return first;
      const headers = new Headers(e.request.headers);
      headers.set('X-Rendr-Video-Key', answer.key);
      return fetch(url, { headers, mode: 'same-origin', cache: 'no-store', redirect: 'error' });
    })(),
  );
});
