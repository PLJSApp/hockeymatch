// tableau.js
// Tableau de score pour un iPad (ou un écran) à la table, tourné vers le terrain et le public.
// Il suit le match comme la page parents (lecture seule, numéros uniquement) :
// diffusion en direct + relecture de la base toutes les 30 s. Le chrono est recalculé sur place.

import { patch } from './patch.js';
import * as M from './model.js';
import * as Colors from './colors.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const app = document.getElementById('app');
const startBtn = document.getElementById('tb-start');
const token = new URLSearchParams(location.search).get('t') || '';
const ui = { snap: null, status: 'loading', connected: false, wake: null, lastHtml: '' };
const RETURN_ALERT_SECONDS = 15; // durée d'affichage de « #5 PEUT RENTRER »

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const sb = window.supabase?.createClient
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

// MARK: - Données

function apply(snapshot) {
  if (!snapshot) return;
  if (ui.snap && (snapshot.sentAt || 0) < (ui.snap.sentAt || 0)) return;
  ui.snap = snapshot;
  ui.status = 'ok';
}

async function load() {
  if (!sb || token.length < 20) { ui.status = 'gone'; render(); return; }
  try {
    const { data, error } = await sb.rpc('get_shared_match', { p_token: token });
    if (error) throw error;
    if (!data) { ui.snap = null; ui.status = 'gone'; } else apply(data);
  } catch (err) {
    console.warn(err);
    if (!ui.snap) ui.status = 'error';
  }
  render();
}

function connect() {
  if (!sb || token.length < 20) return;
  const channel = sb.channel('share-' + token, { config: { presence: { key: 'tableau-' + M.uuid() } } });
  channel
    .on('broadcast', { event: 'snap' }, ({ payload }) => { apply(payload); render(); })
    .on('broadcast', { event: 'stop' }, () => { ui.snap = null; ui.status = 'gone'; render(); })
    .subscribe((status) => {
      ui.connected = status === 'SUBSCRIBED';
      if (ui.connected) { channel.track({ since: Date.now(), tableau: true }); load(); }
      render();
    });
}

// MARK: - Écran allumé / plein écran

async function keepAwake() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') {
      ui.wake = await navigator.wakeLock.request('screen');
      ui.wake.addEventListener('release', () => { ui.wake = null; startBtn.hidden = false; });
    }
  } catch { /* refusé : le bouton reste proposé */ }
  startBtn.hidden = !!ui.wake;
}

startBtn.addEventListener('click', async () => {
  const el = document.documentElement;
  try { await (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el); } catch { /* non supporté sur cet appareil */ }
  await keepAwake();
  startBtn.hidden = true;
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { keepAwake(); load(); }
});

// MARK: - Rendu

/// Couleur d'équipe éclaircie pour rester lisible sur fond sombre.
function bright(color) {
  return Colors.tint(color, 0.3);
}

function suspensionChip(m, x) {
  const c = x.type === 'cardGreen' ? '#22C55E' : x.type === 'cardYellow' ? '#FACC15' : '#EF4444';
  const bg = x.type === 'cardGreen' ? '#12261A' : x.type === 'cardYellow' ? '#2A2410' : '#2A1212';
  const rem = x.remainingSeconds == null ? 'EXCLU' : M.formatMMSS(x.remainingSeconds);
  return `<div class="tb-susp" style="background:${bg}"><span class="tb-card" style="background:${c}"></span><span class="tb-num">${esc(M.whoLabel(m, x) || '?')}</span><span class="tb-rem num">${rem}</span></div>`;
}

/// Joueurs dont la suspension vient de se terminer (en temps de jeu) : « #5 PEUT RENTRER ».
function returning(m, now) {
  const played = M.playedSeconds(m, now);
  return m.events
    .filter((e) => M.isValidEvent(e) && (e.type === 'cardGreen' || e.type === 'cardYellow' || (e.type === 'cardRed' && e.staff)))
    .filter((e) => {
      if (M.isSuperseded(m, e)) return false;
      const over = played - (M.playedAtEvent(m, e) + M.cardDuration(m, e));
      return over >= 0 && over < RETURN_ALERT_SECONDS;
    });
}

function render() {
  let html;
  if (ui.status === 'loading') html = '<div class="tb-msg"><b>Chargement…</b></div>';
  else if (ui.status === 'gone') html = `<div class="tb-msg"><b>Tableau indisponible</b>Le partage a été arrêté ou le lien a expiré.</div>`;
  else if (ui.status === 'error' || !ui.snap) html = `<div class="tb-msg"><b>Pas de connexion</b>Vérifie le Wi-Fi ou le partage de connexion. La page réessaie toute seule.</div>`;
  else html = board();
  if (html !== ui.lastHtml) { patch(app, html); ui.lastHtml = html; }
}

function clockPanel(m, now, finished, countdown) {
  if (finished) return '<div class="tb-clock"><span class="tb-period">FIN</span></div>';
  if (M.isOnBreak(m)) {
    const r = M.breakRemaining(m, now);
    return `<div class="tb-clock brk">
      <span class="tb-period">${M.breakLabel(m).toUpperCase()}</span>
      <span class="tb-time num">${r > 0 ? M.formatMMSS(r) : '00:00'}</span>
      <span class="tb-hint">${r > 0 ? M.nextPeriodLabel(m) + ' dans' : 'reprise imminente'}</span>
    </div>`;
  }
  return `<div class="tb-clock">
    <span class="tb-period">${M.periodLabel(m)}</span>
    <span class="tb-time num">${M.formatMMSS(M.clockSeconds(m, now, countdown))}</span>
    <span class="tb-hint">${countdown ? 'temps restant' : 'temps écoulé'}</span>
  </div>`;
}

function board() {
  const s = ui.snap;
  const m = M.matchFromSnapshot(s);
  const now = Date.now();
  const cA = Colors.teamColor(m, 'A');
  const cB = Colors.teamColor(m, 'B');
  const score = M.currentScore(m);
  const finished = M.isMatchFinished(m);
  const countdown = s.countdown !== false;
  const pool = m.info?.pool ? m.info.pool.replace(/ - /g, ' · ').toUpperCase() : 'HOCKEY';

  let status;
  if (finished) status = '<span class="tb-status">TERMINÉ</span>';
  else if (m.clockIsRunning) status = '<span class="tb-status live"><span class="dot"></span>EN DIRECT</span>';
  else if (M.isOnBreak(m)) status = `<span class="tb-status pause">${M.breakLabel(m).toUpperCase()}</span>`;
  else status = '<span class="tb-status pause">PAUSE</span>';

  const teamPanel = (team, sc, color) => `
    <div class="tb-team" style="border-top-color:${color}">
      <span class="tb-name">${esc(team.name.toUpperCase())}</span>
      <span class="tb-score num" style="color:${bright(color)}">${sc}</span>
    </div>`;

  // Bas : suspensions de chaque côté, PC ou compteur de PC au centre
  let left = '';
  let right = '';
  if (s.showCards) {
    const back = returning(m, now);
    const ret = (teamId) => back.filter((e) => e.teamId === teamId)
      .map((e) => `<div class="tb-return">${esc(e.staff && e.type === 'cardRed' ? 'UN JOUEUR' : (M.whoLabel(m, e) || 'JOUEUR').toUpperCase())} PEUT RENTRER</div>`).join('');
    const susp = M.activeSuspensions(m, now);
    left = ret(m.teamA.id) + susp.filter((x) => x.teamId === m.teamA.id).map((x) => suspensionChip(m, x)).join('');
    right = ret(m.teamB.id) + susp.filter((x) => x.teamId === m.teamB.id).map((x) => suspensionChip(m, x)).join('');
  }

  let center = '';
  if (s.showPC && s.pcEnd && s.pcEnd > now && !M.isOnBreak(m)) {
    const lastPC = M.sortedEventsNewestFirst(m).find((e) => e.type === 'penaltyCorner');
    const team = lastPC ? (Colors.clubOf(M.teamName(m, lastPC.teamId)) || M.teamName(m, lastPC.teamId)).toUpperCase() : '';
    const sec = Math.ceil((s.pcEnd - now) / 1000);
    center = `<div class="tb-pc"><span>PC${team ? ' · ' + esc(team) : ''}</span><b class="num">0:${String(sec).padStart(2, '0')}</b></div>`;
  } else if (s.showPC) {
    const pcs = M.currentPCs(m);
    center = `<div class="tb-pcs"><span>PENALTY CORNERS</span><b class="num">${pcs.a} – ${pcs.b}</b></div>`;
  }

  return `
    <div class="tb-top"><span class="tb-pool">${esc(pool)}</span>${status}</div>
    <div class="tb-main">
      ${teamPanel(m.teamA, score.a, cA)}
      ${clockPanel(m, now, finished, countdown)}
      ${teamPanel(m.teamB, score.b, cB)}
    </div>
    <div class="tb-bottom">
      <div class="tb-side">${left}</div>
      <div class="tb-center">${center}</div>
      <div class="tb-side">${right}</div>
    </div>
    ${ui.connected ? '' : '<div class="tb-offline">Reconnexion…</div>'}`;
}

// MARK: - Démarrage

Colors.loadClubColors();
connect();
load();
keepAwake();
setInterval(load, 30000);
setInterval(render, 250);
