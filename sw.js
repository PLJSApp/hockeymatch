// sw.js — fonctionnement hors ligne.
// Stratégie : on sert la copie en cache tout de suite, et on la met à jour en arrière-plan.
// Une nouvelle version de l'appli s'affiche donc au lancement suivant.
// Les fichiers sont toujours relus sur le serveur (pas de copie périmée du navigateur).
// Pense à changer CACHE à chaque mise en ligne d'une nouvelle version,
// et APP_VERSION dans app.js avec le même numéro (il s'affiche en bas de l'écran Compte).

const CACHE = 'hmm-v65';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './model.js',
  './sync.js',
  './calendar.js',
  './colors.js',
  './share-image.js',
  './data/club-colors.json',
  './vendor/fonts/oswald-latin-600-normal.woff2',
  './vendor/fonts/oswald-latin-700-normal.woff2',
  './config.js',
  './suivi.html',
  './direct.html',
  './direct.js',
  './direct.webmanifest',
  './confidentialite.html',
  './aide.html',
  './aide/apercu.jpg',
  './aide/compte.jpg',
  './aide/nouveau-match.jpg',
  './aide/composition.jpg',
  './aide/ecran-numerote.jpg',
  './aide/pendant-le-match.jpg',
  './aide/timeline-rapport.jpg',
  './aide/image-partagee.jpg',
  './aide/partager.jpg',
  './aide/page-parents.jpg',
  './aide/tableau-ipad.jpg',
  './aide/alertes.jpg',
  './aide/page-club.jpg',
  './tableau.html',
  './tableau.js',
  './suivi.js',
  './patch.js',
  './report.js',
  './admin.js',
  './xlsx.js',
  './vendor/supabase.js',
  './vendor/qrcode.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' : on télécharge vraiment chaque fichier, sans reprendre une copie gardée par le navigateur
  // (GitHub Pages autorise le navigateur à garder une page 10 minutes : sans ça, une nouvelle version
  // pouvait contenir d'anciens fichiers, corrigé le 15/12/2026).
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // 25/12/2026 : seulement nos anciens caches (« hmm-v… ») : l'appli de test, sur le même site, a les siens (« hmmt-v… »)
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && /^hmm-v\d+$/.test(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req.url, { cache: 'no-cache' })
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

// Notifications aux parents (page « En direct ») : affichage et ouverture
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'HockeyMatch', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'HockeyMatch', {
    body: d.body || '',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { url: d.url || 'direct.html' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || 'direct.html', self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = all.find((c) => c.url.includes('direct.html') || c.url.includes('suivi.html'));
    if (open) { await open.focus(); return open.navigate ? open.navigate(url) : null; }
    return self.clients.openWindow(url);
  })());
});
