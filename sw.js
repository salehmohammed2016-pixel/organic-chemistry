/* Service worker: lets the app open and work without a connection after the first visit.
   - App shell and lessons: network first, falling back to the cached copy (so updates arrive when online).
   - Exam bundles (ciphertext, /exams/N.json?v=V): cache first. The URL contains the version, so a new version is a new entry.
   - manifest.json: network only, with the cached copy as fallback. */
var VERSION = 'oc-4.2.0';
var SHELL_CACHE = VERSION + '-shell';
var DATA_CACHE = VERSION + '-data';
var SHELL = [
  './',
  './index.html',
  './config.js',
  './js/app.js',
  './js/bundle-crypto.js',
  './js/offline.js',
  './js/content.js',
  './lessons/organic_chemistry_lessons.html'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(SHELL_CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== SHELL_CACHE && k !== DATA_CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function cacheFirst(name, req) {
  return caches.open(name).then(function (c) {
    return c.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res.ok) c.put(req, res.clone());
        return res;
      });
    });
  });
}

function networkFirst(req) {
  return fetch(req).then(function (res) {
    if (res.ok) caches.open(SHELL_CACHE).then(function (c) { c.put(req, res.clone()); });
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || Response.error(); });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/\/exams\/\d+\.json$/.test(url.pathname)) return e.respondWith(cacheFirst(DATA_CACHE, req));
  if (/\/manifest\.json$/.test(url.pathname)) {
    return e.respondWith(fetch(req).catch(function () { return caches.match(req); }));
  }
  e.respondWith(networkFirst(req));
});
