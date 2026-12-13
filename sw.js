// Offline shell for the Weiss Capital web app. Generated per build: the list of
// files and the version below are filled in by vite.web.config.js.
// It stores only the app's own files. Your records are not kept here (they are
// in the device's app storage) and requests to other sites are left alone.
const BUILD = {"version":"202612132134","assets":["assets/index-CJVIy-2k.js","assets/SyncPanel-ClSe14F2.js","assets/boot-D1t__gwD.js","assets/chunk-DseTPa7n.js","assets/exceljs.min-BjLJBnaz.js","assets/jsx-runtime-DoX_j2ns.js","assets/main-BI-mKBOv.js","assets/marketFeed-CVV7_4Rc.js","assets/platform-mFhUS3Ht.js","assets/preload-helper-BBm8Qf_M.js","assets/sync-YdQ7vHe2.js","assets/vault-C3W5byV6.js","assets/weiss-capital-mark-U2yMRf5C.png","apple-touch-icon.png","favicon.svg","icon.png","icons.svg","manifest.webmanifest","pwa-192.png","pwa-512.png","pwa-maskable-512.png","weiss-capital-logo.png"]};
const CACHE = `weiss-capital-${BUILD.version}`;
const SHELL = ['./', './index.html', ...BUILD.assets.map((file) => `./${file}`)];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((name) => name.startsWith('weiss-capital-') && name !== CACHE).map((name) => caches.delete(name))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  if (request.mode === 'navigate') {
    // Newest page when online; the saved copy when offline or the network stalls.
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const fresh = await Promise.race([fetch(request), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))]);
        if (fresh.ok) cache.put('./index.html', fresh.clone());
        return fresh;
      } catch {
        return (await cache.match('./index.html')) ?? (await cache.match('./')) ?? Response.error();
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request);
    if (hit) return hit;
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') cache.put(request, response.clone());
    return response;
  })());
});
