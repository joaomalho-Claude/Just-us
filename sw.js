// Just us: minimal service worker so the site can be installed as an app.
// It caches nothing, so the installed app always loads the latest version of the site.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).catch(() => new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;background:#183c38;color:#fff;display:grid;place-items:center;height:100vh;margin:0;text-align:center"><p>Sem internet / No connection<br><br>♥</p>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
  }
});
