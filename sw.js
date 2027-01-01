// Just us: service worker (v9).
// Pages and the site's own files: network first (always the latest version), with the last copy as a fallback when there is no connection.
// Versioned libraries from the CDN: cache first. Private photos: the last copy is kept by path (without the signed token) for offline use.
const SHELL = 'jl-shell-v2', LIBS = 'jl-libs-v1', PICS = 'jl-pics-v1';
const J = 'https://cdn.jsdelivr.net/npm/';
const PRE = [J + '@supabase/supabase-js@2.121.0/dist/umd/supabase.js', J + 'leaflet@1.9.4/dist/leaflet.js', J + 'leaflet@1.9.4/dist/leaflet.css',
  J + 'pdfjs-dist@4.10.38/legacy/build/pdf.min.mjs', J + 'pdfjs-dist@4.10.38/legacy/build/pdf.worker.min.mjs'];
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('jl-') && ![SHELL, LIBS, PICS, 'jl-docs-v1'].includes(k)) await caches.delete(k);
  await self.clients.claim();
  // the page itself is kept from the very first visit, so the app opens without internet from then on
  try { const u = new URL('./', self.registration.scope); const c = await caches.open(SHELL); if (!(await c.match(new Request(u.origin + u.pathname)))) { const r = await fetch(u.href, { cache: 'no-cache' }); if (r.ok) await c.put(new Request(u.origin + u.pathname), r); } } catch (err) {}
  // 207: the parts that only load when needed (map, PDF viewer) are kept ready here too, so they still open without internet
  try { const c = await caches.open(LIBS); for (const u of PRE) if (!(await c.match(u))) { const r = await fetch(u, { mode: 'cors' }); if (r.ok) await c.put(u, r); } } catch (err) {}
})()));
const offlinePage = () => new Response(
  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;background:#183c38;color:#fff;display:grid;place-items:center;height:100vh;margin:0;text-align:center"><p>Sem internet / No connection<br><br>♥</p>',
  { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const picKey = url => { const u = new URL(url); return u.origin + u.pathname; };
// a page that opened just before this worker was ready asks to be taken over
self.addEventListener('message', e => { if (e.data === 'claim') e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  const r = e.request;
  // 222: Share → Just us (Android). The shared text and image are kept for a moment in a local cache and the site opens to read them.
  if (r.method === 'POST' && new URL(r.url).searchParams.has('share-target')) {
    e.respondWith((async () => {
      try {
        const fd = await r.formData(); const c = await caches.open('js-share');
        await c.put('/share/text', new Response(JSON.stringify({ title: fd.get('title') || '', text: fd.get('text') || '', url: fd.get('url') || '' }), { headers: { 'Content-Type': 'application/json' } }));
        const f = fd.get('img');
        if (f && f.size) await c.put('/share/img', new Response(f, { headers: { 'Content-Type': f.type || 'image/jpeg', 'x-name': encodeURIComponent(f.name || '') } })); else await c.delete('/share/img');
      } catch (err) {}
      return Response.redirect(new URL('./?shared=1#home', self.registration.scope).href, 303);
    })());
    return;
  }
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (r.mode === 'navigate' || (u.origin === location.origin)) {
    const net = fetch(r, { cache: 'no-cache' }).then(async res => { if (res && res.ok) { const c = await caches.open(SHELL); await c.put(r.mode === 'navigate' ? new Request(u.origin + u.pathname) : r, res.clone()); } return res; });
    const kept = async () => (await caches.open(SHELL)).match(r.mode === 'navigate' ? new Request(u.origin + u.pathname) : r, { ignoreSearch: true });
    e.waitUntil(net.catch(() => {}));
    e.respondWith((async () => {
      // a very weak connection: after 4 s the kept copy opens, and the new one is kept for the next time (the page then says there is a newer version)
      if (r.mode === 'navigate') { const w = await Promise.race([net.catch(() => null), new Promise(k => setTimeout(() => k('slow'), 4000))]); if (w === 'slow') { const hit = await kept(); if (hit) return hit; } }
      try { return await net; }
      catch (err) { return (await kept()) || (r.mode === 'navigate' ? (await (await caches.open(SHELL)).match(new Request(location.origin + location.pathname.replace(/sw\.js$/, ''))) || offlinePage()) : Response.error()); }
    })());
    return;
  }
  if (u.hostname === 'cdn.jsdelivr.net' && /@\d/.test(u.pathname)) {
    e.respondWith((async () => { const c = await caches.open(LIBS); const hit = await c.match(r); if (hit) return hit; const res = await fetch(r); if (res && (res.ok || res.type === 'opaque')) e.waitUntil(c.put(r, res.clone()).catch(() => {})); return res; })());
    return;
  }
  // 215: photos from other sites (the trip guide, Wikimedia): network first, the last good copy when there is no connection
  if (u.origin !== location.origin && !/\.supabase\.co$/.test(u.hostname) && (r.destination === 'image' || /\.(jpe?g|png|webp|gif)$/i.test(u.pathname) || u.pathname.includes('/Special:FilePath/'))) {
    e.respondWith((async () => { const c = await caches.open(PICS);
      try { const res = await fetch(r); if (res && res.ok && res.type !== 'opaque') e.waitUntil(c.put(r.url, res.clone()).catch(() => {})); return res; }
      catch (err) { return (await c.match(r.url)) || Response.error(); } })());
    return;
  }
  if (/\.supabase\.co$/.test(u.hostname) && u.pathname.includes('/storage/v1/object/sign/photos/') && !u.pathname.includes('/photos/docs/')) {
    e.respondWith((async () => { const c = await caches.open(PICS); const key = picKey(r.url);
      if (u.searchParams.has('jloff')) { const hit = await c.match(key); if (hit) return hit; }
      // asked for as cors, so that an error is never kept (or shown) as if it were the photo
      try { const res = await fetch(r.url, { mode: 'cors', credentials: 'omit' }); if (res.ok) { e.waitUntil(c.put(key, res.clone()).catch(() => {})); return res; } return (await c.match(key)) || res; }
      catch (err) { const hit = await c.match(key); if (hit) return hit; try { return await fetch(r); } catch (e2) { return Response.error(); } } })());
  }
});
// 199, 326: the reminders of the day, and what the other one writes, sent by the server. A tap opens what it is about, in the site that is already open if there is one.
const goOk = g => typeof g === 'string' && /^#[\w%.-]+$/.test(g) ? g : '#myturn';
self.addEventListener('push', e => {
  let m = {}; try { m = e.data.json(); } catch (err) {}
  e.waitUntil((async () => {
    // 338: the number on the app's icon (iPhone and computer; Android shows its own dot)
    if (Number.isFinite(m.n)) try { await (m.n > 0 ? self.navigator.setAppBadge(m.n) : self.navigator.clearAppBadge()); } catch (err) {}
    // someone looking at the site already sees the message there (an iPhone must always show something)
    if (m.live && !/iP(hone|ad|od)|Macintosh/.test(navigator.userAgent)) { const l = await self.clients.matchAll({ type: 'window' }); if (l.some(c => c.focused)) return; }
    await self.registration.showNotification(m.t || 'Just us', { body: m.b || '', tag: m.tag || 'day', renotify: !!m.live, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', data: { go: goOk(m.go) } });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const go = goOk((e.notification.data || {}).go);
  e.waitUntil((async () => {
    const l = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); const c = l.find(x => x.url.startsWith(self.registration.scope));
    if (c) { c.postMessage({ go }); return c.focus(); }
    return self.clients.openWindow(self.registration.scope + go);
  })());
});
