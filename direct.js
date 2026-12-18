// direct.js
// Page « En direct » du club : la liste des matchs que les arbitres ont choisi d'afficher sur la page du club
// (option dans Partager, désactivée par défaut). Lecture seule, sans compte, numéros uniquement.
// Relue toutes les 15 s ; le chrono de chaque match est recalculé ici chaque seconde.

import * as M from './model.js';
import * as Colors from './colors.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sb = window.supabase?.createClient
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;
const ui = { rows: null, error: null, lastHtml: '' };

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
  return `
    <a class="match-row" href="suivi.html?t=${encodeURIComponent(r.token)}&from=club">
      <span class="lis" aria-hidden="true"><i style="background:${Colors.teamColor(m, 'A')}"></i><i style="background:${Colors.teamColor(m, 'B')}"></i></span>
      <span class="in">
        <span class="t"><span class="teams">${esc(m.teamA.name)} – ${esc(m.teamB.name)}</span><b class="num">${M.hasStarted(m) ? `${sc.a} – ${sc.b}` : ''}</b></span>
        <span class="m"><span class="meta">${esc(pool)}</span>${status(m, s)}</span>
      </span>
    </a>`;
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
    ${body}
    <p class="dr-foot">Les joueurs n'apparaissent que par leur numéro. <a href="confidentialite.html">Confidentialité</a></p>`;
  if (html !== ui.lastHtml) { app.innerHTML = html; ui.lastHtml = html; }
}

Colors.loadClubColors().then(render);
load();
setInterval(load, 15000);
setInterval(render, 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });
