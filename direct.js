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
const ui = { rows: null, error: null, lastHtml: '', manage: false, msg: '' };

// MARK: - Notifications (suivre une équipe)
const PUSH_KEY = 'hmm.push.v1';
const push = (() => {
  try { return { teams: [], prefs: { goals: true, cards: true, periods: true }, ...(JSON.parse(localStorage.getItem(PUSH_KEY)) || {}) }; }
  catch { return { teams: [], prefs: { goals: true, cards: true, periods: true } }; }
})();
const pushOn = !!VAPID_PUBLIC_KEY && 'serviceWorker' in navigator;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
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
  const sub = await subscription(push.teams.length > 0);
  if (!sub) return;
  const j = sub.toJSON();
  const { error } = await sb.rpc('push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_teams: push.teams, p_prefs: push.prefs });
  if (error) throw error;
  if (!push.teams.length) { try { await sub.unsubscribe(); } catch { /* rien */ } }
}

async function toggleTeam(team) {
  const before = [...push.teams];
  push.teams = push.teams.includes(team) ? push.teams.filter((t) => t !== team) : [...push.teams, team];
  ui.msg = '';
  try {
    await syncPush();
    savePush();
    ui.msg = push.teams.includes(team) ? `Tu recevras les notifications de ${team}.` : `Tu ne suis plus ${team}.`;
  } catch (err) {
    push.teams = before;
    ui.msg = err?.message || 'Impossible d\'activer les notifications.';
  }
  ui.lastHtml = ''; render();
}

async function togglePref(k) {
  push.prefs[k] = !push.prefs[k];
  savePush();
  try { if (push.teams.length) await syncPush(); } catch (err) { ui.msg = err?.message || 'Réglage non enregistré.'; }
  ui.lastHtml = ''; render();
}

function followChip(team) {
  const on = push.teams.includes(team);
  return `<button class="dr-follow ${on ? 'on' : ''}" data-team="${esc(team)}" aria-pressed="${on}">${on ? '🔔 ' + esc(team) : 'Suivre ' + esc(team)}</button>`;
}

function pushPanel() {
  if (!pushOn) return '';
  const n = push.teams.length;
  const head = `
    <div class="dr-push">
      <span class="dr-bell" aria-hidden="true">🔔</span>
      <span class="dr-push-txt">${n ? `<b>Équipes suivies :</b> ${esc(push.teams.join(', '))}` : 'Touche « Suivre » sous un match pour recevoir les buts et les cartons de cette équipe.'}</span>
      ${n ? `<button class="linkbtn dr-manage" data-act="manage">${ui.manage ? 'Fermer' : 'Gérer'}</button>` : ''}
    </div>`;
  const tg = (k, label) => `<button class="dr-tg" data-pref="${k}" role="switch" aria-checked="${!!push.prefs[k]}"><span>${label}</span><span class="switch ${push.prefs[k] ? 'on' : ''}"></span></button>`;
  const manage = ui.manage && n ? `
    <div class="dr-manage-box">
      <div class="dr-sub">Équipes suivies</div>
      ${push.teams.map((t) => `<div class="dr-team"><span>${esc(t)}</span><button class="linkbtn danger" data-team="${esc(t)}">Retirer</button></div>`).join('')}
      <div class="dr-sub">Me prévenir pour</div>
      ${tg('goals', 'Les buts')}${tg('cards', 'Les cartons')}${tg('periods', 'Début, pauses et fin')}
      <p class="dr-note">Uniquement les matchs affichés sur la page du club. Numéros des joueurs seulement.</p>
    </div>` : '';
  const msg = ui.msg ? `<div class="dr-msg">${esc(ui.msg)}</div>` : '';
  const hint = isIOS && !installed && !n ? '<div class="dr-msg soft">Sur iPhone, les notifications marchent quand cette page est ajoutée à l\'écran d\'accueil (Partager > Sur l\'écran d\'accueil).</div>' : '';
  return head + msg + hint + manage;
}

app.addEventListener('click', (e) => {
  const f = e.target.closest('.dr-follow, .dr-team .linkbtn');
  if (f) { e.preventDefault(); toggleTeam(f.dataset.team); return; }
  const p = e.target.closest('[data-pref]');
  if (p) { togglePref(p.dataset.pref); return; }
  if (e.target.closest('[data-act=manage]')) { ui.manage = !ui.manage; ui.lastHtml = ''; render(); }
});

async function load() {
  if (!sb) { ui.error = 'Page indisponible.'; render(); return; }
  try {
    const { data, error } = await sb.rpc('list_club_live');
    if (error) throw error;
    ui.rows = (data || []).filter((r) => r.snapshot);
    ui.error = null;
  } catch (err) {
    console.warn(err);
    if (!ui.rows) ui.error = navigator.onLine ? 'Liste indisponible pour le moment.' : 'Pas de connexion internet.';
  }
  render();
}

function status(m, s) {
  if (M.isMatchFinished(m)) return '<span class="st">Terminé</span>';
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
  const chips = pushOn ? `<div class="dr-chips">${followChip(m.teamA.name)}${followChip(m.teamB.name)}</div>` : '';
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
