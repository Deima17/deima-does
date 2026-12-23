// Service worker: offline cache, push notifications and their buttons.
const VERSION = 'v2';
const CACHE = 'deima-' + VERSION;
const ASSETS = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/main.js', './js/util.js', './js/store.js', './js/logic.js', './js/ui.js', './js/push.js', './js/ical.js',
  './js/views/today.js', './js/views/plan.js', './js/views/wishes.js', './js/views/study.js', './js/views/sport.js',
  './js/views/body.js', './js/views/food.js', './js/views/settings.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/badge-96.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k.startsWith('deima-')).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Network first for app files (so updates arrive), cache as fallback offline.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const sameOrigin = url.origin === location.origin;
  const font = url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com';
  if (!sameOrigin && !font) return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))),
  );
});

// ---------- tiny IndexedDB ----------
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('deima-sw', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('inbox')) d.createObjectStore('inbox', { autoIncrement: true });
      if (!d.objectStoreNames.contains('config')) d.createObjectStore('config');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idb(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, mode);
    const out = fn(tx.objectStore(store));
    tx.oncomplete = () => res(out && out.result);
    tx.onerror = () => rej(tx.error);
  });
}

// ---------- push ----------
const ACTIONS = {
  water: (n) => n.count >= 3 ? [{ action: 'done', title: 'Drank' }] : [{ action: 'done', title: 'Drank' }, { action: 'later', title: 'Remind later' }],
  pill: () => [{ action: 'done', title: 'Taken' }],
  task: () => [{ action: 'done', title: 'Done' }, { action: 'later', title: 'Remind later' }],
  info: () => [],
};

self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data.json(); } catch (_) { n = { title: e.data ? e.data.text() : 'Reminder' }; }
  n.count = n.count || 0;
  const actions = (ACTIONS[n.kind] || ACTIONS.info)(n);
  e.waitUntil(self.registration.showNotification(n.title || 'Reminder', {
    body: n.body || (n.count ? `Reminder ${n.count + 1}` : ''),
    tag: n.kind === 'water' ? 'water' : n.id,
    renotify: true,
    icon: './icons/icon-192.png',
    badge: './icons/badge-96.png',
    data: n,
    actions,
  }));
});

self.addEventListener('notificationclick', (e) => {
  const n = e.notification.data || {};
  e.notification.close();
  if (e.action === 'later') {
    e.waitUntil((async () => {
      const cfg = await idb('config', 'readonly', (s) => s.get('cfg'));
      if (!cfg) return;
      await fetch(cfg.workerUrl + '/snooze', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + cfg.token, 'content-type': 'application/json' },
        body: JSON.stringify({ ...n, minutes: 7, count: (n.count || 0) + 1 }),
      });
    })());
    return;
  }
  if (e.action === 'done') {
    e.waitUntil((async () => {
      await idb('inbox', 'readwrite', (s) => s.add({ id: n.id, action: 'done', at: Date.now() }));
      const cs = await self.clients.matchAll({ type: 'window' });
      cs.forEach((c) => c.postMessage({ type: 'inbox' }));
    })());
    return;
  }
  // Plain tap: open the app on the right page.
  e.waitUntil((async () => {
    const target = new URL('./' + (n.url || ''), self.registration.scope).href;
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of cs) { if ('focus' in c) { await c.focus(); if (c.navigate) await c.navigate(target); return; } }
    await self.clients.openWindow(target);
  })());
});
