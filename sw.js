// sw.js — fonctionnement hors ligne.
// Stratégie : on sert la copie en cache tout de suite, et on la met à jour en arrière-plan.
// Une nouvelle version de l'appli s'affiche donc au lancement suivant.
// Les fichiers sont toujours relus sur le serveur (pas de copie périmée du navigateur).
// Pense à changer CACHE à chaque mise en ligne d'une nouvelle version,
// et APP_VERSION dans app.js avec le même numéro (il s'affiche en bas de l'écran Compte).

const CACHE = 'hmm-v35';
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
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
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
