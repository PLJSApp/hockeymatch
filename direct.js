// direct.js
// Page « En direct » du club : la liste des matchs que les arbitres ont choisi d'afficher sur la page du club
// (option dans Partager, désactivée par défaut). Lecture seule, sans compte, numéros uniquement.
// Relue toutes les 15 s ; le chrono de chaque match est recalculé ici chaque seconde.

import { patch } from './patch.js';
import * as M from './model.js';
import * as Colors from './colors.js';
import { SUPABASE_URL, SUPABASE_KEY, VAPID_PUBLIC_KEY } from './config.js';

const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sb = window.supabase?.createClient
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;
const SHOW_TESTS = new URLSearchParams(location.search).has('tests');
const isTestSnap = (sn) => /(^|[^\p{L}])test([^\p{L}]|$)/iu.test(`${sn.teamA?.name || ''} ${sn.teamB?.name || ''}`);
const ui = { rows: null, error: null, lastHtml: '', manage: false, msg: '', open: null };

// MARK: - Notifications (suivre une équipe pour la saison, ou un seul match)
const PUSH_KEY = 'hmm.push.v1';
const DEF_PREFS = { goals: true, cards: true, periods: true };
const push = (() => {
  try { return { teams: [], matches: [], prefs: { ...DEF_PREFS }, ...(JSON.parse(localStorage.getItem(PUSH_KEY)) || {}) }; }
  catch { return { teams: [], matches: [], prefs: { ...DEF_PREFS } }; }
})();
if (!Array.isArray(push.matches)) push.matches = [];
const pushOn = !!VAPID_PUBLIC_KEY && 'serviceWorker' in navigator;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const followsAny = () => push.teams.length > 0 || push.matches.length > 0;
const followsMatch = (token) => push.matches.some((x) => x.t === token);
function savePush() { try { localStorage.setItem(PUSH_KEY, JSON.stringify(push)); } catch { /* rien */ } }
function keyBytes(b64) {
  const s = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
let swReg = null;
if (pushOn) navigator.serviceWorker.register('sw.js').then((r) => { swReg = r; }).catch((e) => console.warn(e));

async function subscription(ask) {
  if (!('PushManager' in window) || !('Notification' in window)) {
    throw new Error(isIOS && !installed
      ? 'Sur iPhone, ajoute d\'abord cette page à l\'écran d\'accueil (Partager > Sur l\'écran d\'accueil), ouvre-la depuis l\'icône, puis touche Suivre.'
      : 'Ce navigateur ne permet pas les notifications.');
  }
  const reg = swReg || await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub && ask) {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Notifications refusées. Tu peux les autoriser dans Réglages > Notifications > En direct.');
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
  }
  return sub;
}

async function syncPush() {
  const sub = await subscription(followsAny());
  if (!sub) return;
  const j = sub.toJSON();
  const { error } = await sb.rpc('push_subscribe', {
    p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth,
    p_teams: push.teams, p_prefs: push.prefs, p_matches: push.matches.map((x) => x.t),
  });
  if (error) throw error;
  if (!followsAny()) { try { await sub.unsubscribe(); } catch { /* rien */ } }
}

// Change ce qui est suivi, enregistre en ligne ; en cas d'échec, revient en arrière
async function change(mutate, okMsg) {
  const before = { teams: [...push.teams], matches: push.matches.map((x) => ({ ...x })) };
  mutate();
  ui.msg = '';
  try { await syncPush(); savePush(); ui.msg = okMsg; }
  catch (err) { push.teams = before.teams; push.matches = before.matches; ui.msg = err?.message || 'Impossible d\'activer les notifications.'; }
  ui.lastHtml = ''; render();
}
function toggleTeam(team) {
  const on = push.teams.includes(team);
  change(() => { push.teams = on ? push.teams.filter((t) => t !== team) : [...push.teams, team]; },
    on ? `Tu ne suis plus ${team}.` : `Tu recevras les notifications de tous les matchs de ${team}.`);
}
function toggleMatch(token, label) {
  const on = followsMatch(token);
  change(() => { push.matches = on ? push.matches.filter((x) => x.t !== token) : [...push.matches, { t: token, label, at: Date.now() }]; },
    on ? `Tu ne suis plus ${label}.` : `Tu recevras les notifications de ${label} jusqu'à la fin du match.`);
}

async function togglePref(k) {
  push.prefs[k] = !push.prefs[k];
  savePush();
  try { if (followsAny()) await syncPush(); } catch (err) { ui.msg = err?.message || 'Réglage non enregistré.'; }
  ui.lastHtml = ''; render();
}

// Les matchs suivis terminés (ou de plus de 20 h) disparaissent de la liste locale ; le serveur les a déjà retirés
function pruneMatches() {
  const done = new Set((ui.rows || []).filter((r) => M.isMatchFinished(M.matchFromSnapshot(r.snapshot))).map((r) => r.token));
  const keep = push.matches.filter((x) => !done.has(x.t) && Date.now() - (x.at || 0) < 20 * 3600 * 1000);
  if (keep.length !== push.matches.length) { push.matches = keep; savePush(); }
}

function followChip(m, token) {
  const parts = [];
  if (followsMatch(token)) parts.push('Ce match');
  for (const t of [m.teamA.name, m.teamB.name]) if (push.teams.includes(t)) parts.push(t);
  const on = parts.length > 0;
  return `<button class="dr-follow ${on ? 'on' : ''}" data-act="pick" data-token="${esc(token)}" aria-expanded="${ui.open === token}">🔔 ${on ? esc(parts.join(' · ')) : 'Suivre'}</button>`;
}

function pickPanel(m, token) {
  if (ui.open !== token) return '';
  const label = `${m.teamA.name} – ${m.teamB.name}`;
  const opt = (attrs, title, sub, on) => `<button class="dr-opt ${on ? 'on' : ''}" ${attrs} role="checkbox" aria-checked="${on}"><span class="tx">${title}<small>${sub}</small></span><span class="ck">${on ? '✓' : ''}</span></button>`;
  return `
    <div class="dr-pick">
      <div class="dr-pick-head"><span>Me prévenir pour</span><button class="dr-x" data-act="pick-close" aria-label="Fermer">✕</button></div>
      ${opt(`data-kind="match" data-token="${esc(token)}" data-label="${esc(label)}"`, 'Ce match seulement', 'S\'arrête tout seul à la fin du match', followsMatch(token))}
      ${opt(`data-kind="team" data-team="${esc(m.teamA.name)}"`, esc(m.teamA.name), 'Tous ses matchs, toute la saison', push.teams.includes(m.teamA.name))}
      ${opt(`data-kind="team" data-team="${esc(m.teamB.name)}"`, esc(m.teamB.name), 'Tous ses matchs, toute la saison', push.teams.includes(m.teamB.name))}
      <p class="dr-note">Tu reçois les buts et cartons des deux équipes du match.</p>
    </div>`;
}

function pushPanel() {
  if (!pushOn) return '';
  const n = push.teams.length + push.matches.length;
  const names = [...push.matches.map((x) => `${x.label} (ce match)`), ...push.teams];
  const head = `
    <div class="dr-push">
      <span class="dr-bell" aria-hidden="true">🔔</span>
      <span class="dr-push-txt">${n ? `<b>Suivis :</b> ${esc(names.join(', '))}` : 'Touche « Suivre » sous un match pour recevoir les buts et les cartons, pour ce match ou pour toute la saison d\'une équipe.'}</span>
      ${n ? `<button class="linkbtn dr-manage" data-act="manage">${ui.manage ? 'Fermer' : 'Gérer'}</button>` : ''}
    </div>`;
  const tg = (k, label) => `<button class="dr-tg" data-pref="${k}" role="switch" aria-checked="${!!push.prefs[k]}"><span>${label}</span><span class="switch ${push.prefs[k] ? 'on' : ''}"></span></button>`;
  const manage = ui.manage && n ? `
    <div class="dr-manage-box">
      ${push.matches.length ? `<div class="dr-sub">Matchs suivis (jusqu'à la fin)</div>
      ${push.matches.map((x) => `<div class="dr-team"><span>${esc(x.label)}</span><button class="linkbtn danger" data-kind="match" data-token="${esc(x.t)}" data-label="${esc(x.label)}">Retirer</button></div>`).join('')}` : ''}
      ${push.teams.length ? `<div class="dr-sub">Équipes suivies (toute la saison)</div>
      ${push.teams.map((t) => `<div class="dr-team"><span>${esc(t)}</span><button class="linkbtn danger" data-kind="team" data-team="${esc(t)}">Retirer</button></div>`).join('')}` : ''}
      <div class="dr-sub">Me prévenir pour</div>
      ${tg('goals', 'Les buts')}${tg('cards', 'Les cartons')}${tg('periods', 'Début, pauses et fin')}
      <p class="dr-note">Uniquement les matchs affichés sur la page du club. Numéros des joueurs seulement.</p>
    </div>` : '';
  const msg = ui.msg ? `<div class="dr-msg">${esc(ui.msg)}</div>` : '';
  const hint = isIOS && !installed && !n ? '<div class="dr-msg soft">Sur iPhone, les notifications marchent quand cette page est ajoutée à l\'écran d\'accueil (Partager > Sur l\'écran d\'accueil).</div>' : '';
  return head + msg + hint + manage;
}

app.addEventListener('click', (e) => {
  const k = e.target.closest('[data-kind]');
  if (k) {
    e.preventDefault();
    if (k.dataset.kind === 'team') toggleTeam(k.dataset.team);
    else toggleMatch(k.dataset.token, k.dataset.label);
    return;
  }
  const pick = e.target.closest('[data-act=pick]');
  if (pick) { ui.open = ui.open === pick.dataset.token ? null : pick.dataset.token; ui.msg = ''; ui.lastHtml = ''; render(); return; }
  if (e.target.closest('[data-act=pick-close]')) { ui.open = null; ui.lastHtml = ''; render(); return; }
  const p = e.target.closest('[data-pref]');
  if (p) { togglePref(p.dataset.pref); return; }
  if (e.target.closest('[data-act=manage]')) { ui.manage = !ui.manage; ui.lastHtml = ''; render(); }
});

async function load() {
  if (!sb) { ui.error = 'Page indisponible.'; render(); return; }
  try {
    const { data, error } = await sb.rpc('list_club_live');
    if (error) throw error;
    // Matchs de test (« test » dans un nom d'équipe) : cachés aux parents, visibles avec direct.html?tests
    ui.rows = (data || []).filter((r) => r.snapshot && (SHOW_TESTS || !isTestSnap(r.snapshot)));
    ui.error = null;
    pruneMatches();
  } catch (err) {
    console.warn(err);
    if (!ui.rows) ui.error = navigator.onLine ? 'Liste indisponible pour le moment.' : 'Pas de connexion internet.';
  }
  render();
}

function status(m, s) {
  if (M.isMatchFinished(m)) return '<span class="st">Terminé · Rapport ›</span>';
  if (M.isOnBreak(m)) return `<span class="st pause">${M.breakLabel(m)}</span>`;
  if (!M.hasStarted(m)) return `<span class="st">${esc(m.info?.time || 'À venir')}</span>`;
  const t = M.formatMMSS(M.clockSeconds(m, Date.now(), s.countdown !== false));
  return `<span class="st ${m.clockIsRunning ? 'live' : 'pause'}">${m.clockIsRunning ? '● ' : ''}${M.periodLabel(m)} ${t}</span>`;
}

function row(r) {
  const s = r.snapshot;
  const m = M.matchFromSnapshot(s);
  const sc = M.currentScore(m);
  const pool = m.info?.pool ? m.info.pool.replace(/ (Indoor|Outdoor) - /, ' ').replace(/ - /g, ' · ') : '';
  const chips = pushOn && !M.isMatchFinished(m) ? `<div class="dr-chips">${followChip(m, r.token)}</div>${pickPanel(m, r.token)}` : '';
  return `
    <div class="dr-item">
    <a class="match-row" href="suivi.html?t=${encodeURIComponent(r.token)}&from=club">
      <span class="lis" aria-hidden="true"><i style="background:${Colors.teamColor(m, 'A')}"></i><i style="background:${Colors.teamColor(m, 'B')}"></i></span>
      <span class="in">
        <span class="t"><span class="teams">${esc(m.teamA.name)} – ${esc(m.teamB.name)}</span><b class="num">${M.hasStarted(m) ? `${sc.a} – ${sc.b}` : ''}</b></span>
        <span class="m"><span class="meta">${esc(pool)}</span>${status(m, s)}</span>
      </span>
    </a>${chips}
    </div>`;
}

function render() {
  let body;
  if (ui.error && !ui.rows) body = `<div class="msg"><b>${esc(ui.error)}</b>La page réessaie toute seule.</div>`;
  else if (!ui.rows) body = '<div class="msg"><b>Chargement…</b></div>';
  else {
    const live = ui.rows.filter((r) => !M.isMatchFinished(M.matchFromSnapshot(r.snapshot)));
    const done = ui.rows.filter((r) => M.isMatchFinished(M.matchFromSnapshot(r.snapshot)));
    body = live.length || done.length
      ? `${live.length ? `<div class="section-title">En direct</div><div class="match-list">${live.map(row).join('')}</div>` : ''}
         ${done.length ? `<div class="section-title">Terminés aujourd'hui</div><div class="match-list">${done.map(row).join('')}</div>` : ''}`
      : '<div class="msg"><b>Aucun match en direct</b>Les matchs apparaissent ici quand un arbitre les partage sur la page du club.</div>';
  }
  const html = `
    <header class="dr-head">
      <h1>En direct</h1>
      <p>Matchs partagés par les arbitres · mis à jour en temps réel</p>
    </header>
    ${pushPanel()}
    ${body}
    <p class="dr-foot">Les joueurs n'apparaissent que par leur numéro. <a href="confidentialite.html">Confidentialité</a></p>`;
  if (html !== ui.lastHtml) { patch(app, html); ui.lastHtml = html; }
}

Colors.loadClubColors().then(render);
load();
setInterval(load, 15000);
setInterval(render, 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });
