// Samslimmer service worker: keeps the app working offline. Food searches still need the internet.
const CACHE = 'samslimmer-v36';
const SHELL = ['./', './index.html', './css/app.css', './js/app.js', './js/store.js', './js/foods.js', './js/scan.js', './js/stats.js', './js/buddy.js', './js/report.js', './js/body.js', './js/ocr.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // never cache food API calls
  // Network first so updates arrive quickly; fall back to cache when offline.
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
});
