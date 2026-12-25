// Contrôle de l'appli en ligne (25/12/2026)
// Lancé par GitHub après chaque envoi (.github/workflows/controle.yml), avec un vrai navigateur et le vrai Supabase.
// Vérifie que les pages s'ouvrent sans erreur, que tous les fichiers du cache existent, que la version est cohérente,
// et que la page des parents réagit correctement à un lien inconnu (le bug de la v55 aurait été repéré ici).
// Aucune donnée n'est créée ni modifiée. Usage : node scripts/controle-en-ligne.mjs [adresse de base]
import { chromium } from 'playwright';

const BASE = (process.argv[2] || 'https://pljsapp.github.io/hockeymatch/').replace(/\/?$/, '/');
const FAUX_LIEN = 'controleAutomatique0000'; // 23 caractères : assez long pour être interrogé, n'existe pas
const problemes = [];
const ok = (m) => console.log('  ✓ ' + m);
const ko = (m) => { console.log('  ✗ ' + m); problemes.push(m); };
const bust = () => `v=${Date.now()}`;

async function texte(url) {
  const r = await fetch(url + (url.includes('?') ? '&' : '?') + bust(), { cache: 'no-store' });
  return { status: r.status, body: r.ok ? await r.text() : '' };
}

console.log(`Contrôle de ${BASE}`);

// 1. Version et fichiers du cache hors ligne
const sw = await texte(BASE + 'sw.js');
const app = await texte(BASE + 'app.js');
const cache = sw.body.match(/hmm-v(\d+)/)?.[1];
const version = app.body.match(/APP_VERSION\s*=\s*(\d+)/)?.[1];
if (cache && cache === version) ok(`version ${version} (sw.js et app.js d'accord)`);
else ko(`version incohérente : sw.js hmm-v${cache} / app.js ${version}`);
const assets = [...sw.body.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter((a) => a !== '');
for (const a of assets) {
  const r = await fetch(BASE + a + '?' + bust(), { method: 'GET', cache: 'no-store' });
  if (!r.ok) ko(`fichier du cache introuvable : ${a} (${r.status}) : l'appli hors ligne ne s'installera pas`);
}
if (!problemes.some((p) => p.startsWith('fichier'))) ok(`${assets.length} fichiers du cache présents`);

// Supabase répond (et n'est pas en pause) : même lecture que la page « En direct » du club
try {
  const cfg = (await texte(BASE + 'config.js')).body;
  const url = cfg.match(/SUPABASE_URL\s*=\s*'([^']+)'/)?.[1], key = cfg.match(/SUPABASE_KEY\s*=\s*'([^']+)'/)?.[1];
  const r = await fetch(`${url}/rest/v1/rpc/list_club_live`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{}' });
  if (r.ok) ok('Supabase répond'); else ko(`Supabase ne répond pas correctement (${r.status}) : projet en pause ?`);
} catch (e) { ko('Supabase injoignable : ' + e.message); }

// 2. Pages dans un vrai navigateur
const browser = await chromium.launch();
async function page(nom, chemin, attendu, interdit) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const erreurs = [];
  p.on('pageerror', (e) => erreurs.push(e.message));
  p.on('requestfailed', (r) => { if (r.url().startsWith(BASE)) erreurs.push('fichier non chargé : ' + r.url().replace(BASE, '')); });
  p.on('response', (r) => { if (r.url().startsWith(BASE) && r.status() >= 400) erreurs.push(`fichier ${r.status()} : ${r.url().replace(BASE, '')}`); });
  try {
    await p.goto(BASE + chemin + (chemin.includes('?') ? '&' : '?') + bust(), { waitUntil: 'load', timeout: 30000 });
    if (attendu) await p.waitForFunction((t) => document.body.innerText.includes(t), attendu, { timeout: 15000 });
    else await p.waitForTimeout(3000);
    const body = await p.innerText('body');
    if (interdit && body.includes(interdit)) erreurs.push(`affiche « ${interdit} »`);
  } catch (e) {
    const body = await p.innerText('body').catch(() => '');
    erreurs.push(attendu ? `« ${attendu} » n'apparaît pas (la page affiche : ${body.replace(/\s+/g, ' ').slice(0, 120)})` : e.message);
  }
  if (erreurs.length) ko(`${nom} : ${erreurs.join(' | ')}`); else ok(nom);
  await ctx.close();
}
await page('appli de l\'arbitre', 'index.html', 'Matchs');
await page('page « En direct » du club (Supabase répond)', 'direct.html', 'En direct', 'Connexion impossible');
await page('page des parents avec un lien inconnu', `suivi.html?t=${FAUX_LIEN}`, "Ce suivi n'est plus disponible", 'Connexion impossible');
await page('tableau avec un lien inconnu', `tableau.html?t=${FAUX_LIEN}`, 'Tableau indisponible');
await page('aide', 'aide.html', 'HockeyMatch');
await page('confidentialité', 'confidentialite.html', 'données');
await browser.close();

console.log(problemes.length ? `\n${problemes.length} problème(s) trouvé(s).` : '\nTout est en ordre.');
process.exit(problemes.length ? 1 : 0);
