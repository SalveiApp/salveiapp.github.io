// Guarda os arquivos do app no aparelho: abre mesmo sem internet. Os cadernos ficam no IndexedDB.
const VERSION = 'salvei-app-5';
const FILES = ['./', 'index.html', 'textos.js', 'i18n.js', 'app.css', 'app.js', 'drive.js', 'store.js', 'sanitize.js', 'render.js', 'config.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/marca-64.png', 'icons/marca-256.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;   // Google: sempre pela internet
  // primeiro a internet (para receber atualizações do app); sem internet, a cópia guardada
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request.mode === 'navigate' ? './' : e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }))
  );
});
