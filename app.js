// app.js
// HockeyMatchManager web — écrans et interactions.
// Équivalent de MatchesHomeView, NewMatchView, LiveMatchView et des sheets associées.

import * as Admin from './admin.js';
import * as Xlsx from './xlsx.js';
import * as Report from './report.js';
import * as M from './model.js';
import * as Sync from './sync.js';
import * as Cal from './calendar.js';
import * as Colors from './colors.js';
import * as ShareImg from './share-image.js';

const app = document.getElementById('app');
const sheetRoot = document.getElementById('sheet');
const toastEl = document.getElementById('toast');

let matches = M.loadMatches();

// Matchs de plus de 12 mois : effacés de ce téléphone au démarrage (en ligne, la tâche de nuit Supabase s'en charge)
{
  const kept = matches.filter((m) => !M.isExpired(m));
  if (kept.length !== matches.length) {
    matches = kept;
    M.saveMatches(matches);
  }
}

// Réglages de l'appli (sur cet appareil)
const PREFS_KEY = 'hmm.prefs.v1';
const prefs = (() => {
  try { return { countdown: true, ...(JSON.parse(localStorage.getItem(PREFS_KEY)) || {}) }; } catch { return { countdown: true }; }
})();
function savePrefs() {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* rien */ }
}
const clockText = (m, now = Date.now()) => M.formatMMSS(M.clockSeconds(m, now, prefs.countdown));

const ui = {
  route: { view: 'home' },
  sheet: null,          // feuille ouverte : { kind, ... }
  draft: null,          // brouillon "Nouveau match"
  pcEnd: null,          // fin du chrono PC (ms)
  periodAlerted: false, // alerte fin de période déjà jouée
  alertedCards: new Set(),
  tickTimer: null,
  wakeLock: null,
  lastScoresHtml: '',
};

// MARK: - Utilitaires

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Noms importés pour des équipes sans match sur ce téléphone (effacés après 12 mois, comme les matchs)
const BOOK_KEY = 'hmm.namesbook.v1';
const BACKUP_KEY = 'hmm.namesbackup.v1';
function readJSON(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* stockage plein ou bloqué */ }
}
function namesBook() {
  const b = readJSON(BOOK_KEY);
  if (!b || !b.teams) return {};
  if (Date.now() - (b.savedAt || 0) > M.RETENTION_DAYS * 86400000) { localStorage.removeItem(BOOK_KEY); return {}; }
  return b.teams;
}
function namesStatus() {
  const teams = M.namesOnDevice(matches);
  const count = M.namesCount(teams);
  const backup = readJSON(BACKUP_KEY);
  const saved = new Set(backup?.sig || []);
  const unsaved = M.namesSignature(teams).filter((k) => !saved.has(k)).length;
  return { teams, count, teamCount: teams.size, backupAt: backup?.at || null, unsaved };
}

function save() {
  if (!M.saveMatches(matches)) toast('Erreur de sauvegarde sur cet appareil');
}

/// Enregistre une modification d'un match : sur le téléphone, puis en ligne (si connecté).
function commit(m) {
  m.updatedAt = Date.now();
  save();
  Sync.matchChanged(m);
}

function currentMatch() {
  return ui.route.view === 'live' ? matches.find((m) => m.id === ui.route.id) : null;
}

let toastTimer = null;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

const ICON = {
  lock: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>',
  lockOn: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  cloud: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18a4.6 4.4 0 0 1 0-9 5 4.5 0 0 1 11 2h1a3.5 3.5 0 0 1 0 7h-1"/><path d="M9 15l3-3 3 3M12 12v9"/></svg>',
  pencil: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  plus: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  share: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v13"/></svg>',
  trash: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>',
  calendar: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  user: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  flag: '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#0B6E4F" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 22V4"/><path d="M4 4h13l-2 4 2 4H4"/></svg>',
};

// MARK: - Alertes (son, vibration, écran allumé)

const Alerts = {
  ctx: null,
  unlock() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (C) this.ctx = new C();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },
  beep(freq, start, dur) {
    const c = this.ctx;
    if (!c) return;
    const t0 = c.currentTime + start;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.6, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(c.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  },
  periodEnd() {
    [0, 0.6, 1.2].forEach((t) => this.beep(880, t, 0.45));
    navigator.vibrate?.([400, 200, 400, 200, 400]);
    showFlash(flashPeriodEnd());
  },
  breakSoon() {
    this.beep(990, 0, 0.3);
    navigator.vibrate?.([200]);
    showFlash(flashBreak(true));
  },
  breakEnd() {
    [0, 0.4, 0.8].forEach((t) => this.beep(1100, t, 0.3));
    navigator.vibrate?.([300, 150, 300]);
    showFlash(flashBreak(false));
  },
  cardEnd(ids = []) {
    [0, 0.25].forEach((t) => this.beep(1320, t, 0.15));
    navigator.vibrate?.([150, 100, 150]);
    showFlash(flashCardEnd(ids));
  },
};

// Safari n'autorise le son qu'après un geste de l'utilisateur
document.addEventListener('pointerdown', () => Alerts.unlock(), { capture: true });

async function keepScreenOn() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible' && !ui.wakeLock) {
      ui.wakeLock = await navigator.wakeLock.request('screen');
      ui.wakeLock.addEventListener('release', () => { ui.wakeLock = null; });
    }
  } catch { /* non supporté ou refusé : pas bloquant */ }
}

function releaseScreen() {
  ui.wakeLock?.release?.();
  ui.wakeLock = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && ui.route.view === 'live') {
    keepScreenOn();
    tick();
  }
  if (document.visibilityState === 'hidden') save();
});

// MARK: - Navigation

function parseRoute() {
  const h = location.hash || '#/';
  if (h.startsWith('#/match/')) return { view: 'live', id: decodeURIComponent(h.slice(8)) };
  if (h === '#/new') return { view: 'new' };
  if (h.startsWith('#/edit/')) return { view: 'new', editId: decodeURIComponent(h.slice(7)) };
  if (h === '#/compte') return { view: 'account' };
  if (h === '#/admin') return { view: 'admin' };
  if (h === '#/administration') return { view: 'administration' };
  if (h === '#/admins') return { view: 'admins' };
  if (h === '#/page-club') return { view: 'clubpage' };
  return { view: 'home' };
}

function go(hash) {
  if (location.hash === hash) onRoute();
  else location.hash = hash;
}

function onRoute() {
  leaveLive();
  ui.route = parseRoute();
  ui.sheet = null;
  if (ui.route.view === 'live' && !currentMatch()) { go('#/'); return; }
  if (ui.route.view === 'new' && ui.route.editId) {
    const m = matches.find((x) => x.id === ui.route.editId);
    if (!m) { go('#/'); return; }
    if (ui.draft?.editId !== m.id) ui.draft = M.draftFromMatch(m);
  } else if (ui.route.view === 'new' && (!ui.draft || ui.draft.editId)) ui.draft = freshDraft();
  render();
  if (ui.route.view === 'live') enterLive();
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', onRoute);

// MARK: - Rendu principal

// MARK: - Alerte flash plein écran (fin de période, de suspension, de pause)

const flashEl = document.createElement('div');
flashEl.id = 'flash';
flashEl.hidden = true;
flashEl.setAttribute('role', 'alert');
document.body.appendChild(flashEl);
let flashTimer = null;
function hideFlash() {
  flashEl.hidden = true;
  flashEl.className = '';
  clearTimeout(flashTimer);
}
// Le tap qui ferme le flash n'enregistre rien en dessous
flashEl.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); hideFlash(); });
flashEl.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });

function showFlash(f) {
  if (!f || document.visibilityState !== 'visible') { if (f) toast(f.title.replace(/\n/g, ' ')); return; }
  flashEl.innerHTML = `
    ${f.top ? `<span class="fl-sub">${esc(f.top)}</span>` : ''}
    <span class="fl-big">${esc(f.title).replace(/\n/g, '<br>')}</span>
    ${f.sub ? `<span class="fl-sub fl-note">${esc(f.sub)}</span>` : ''}
    <span class="fl-tap">Toucher pour fermer</span>`;
  flashEl.className = 'flash-' + f.kind;
  flashEl.hidden = false;
  void flashEl.offsetWidth; // relance l'animation si un flash est déjà affiché
  flashEl.classList.add('run');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(hideFlash, 3000);
}

function scoreLine(m) {
  const sc = M.currentScore(m);
  return `${m.teamA.name} ${sc.a} – ${sc.b} ${m.teamB.name}`;
}

function flashPeriodEnd() {
  const m = currentMatch();
  if (!m) return null;
  if (M.isLastPeriod(m)) return { kind: 'period', top: scoreLine(m), title: 'FIN DU\nMATCH' };
  const brk = M.isOnBreak(m) ? M.breakSecondsAfter(m, m.breakAfter ?? m.clockPeriodIndex) : 0;
  const pause = brk ? `${M.breakLabel(m)} ${brk % 60 === 0 ? brk / 60 + ' min' : M.formatMMSS(brk)}` : '';
  return { kind: 'period', top: scoreLine(m), title: `FIN\nDE ${M.periodLabel(m)}`, sub: pause };
}

function flashBreak(soon) {
  const m = currentMatch();
  if (!m) return null;
  return {
    kind: 'break',
    top: M.breakLabel(m),
    title: soon ? 'REPRISE\nDANS 30 s' : 'REPRISE',
    sub: soon ? `${M.nextPeriodLabel(m)} dans 30 secondes` : `Démarrer ${M.nextPeriodLabel(m)}`,
  };
}

function flashCardEnd(ids) {
  const m = currentMatch();
  if (!m) return null;
  const evs = m.events.filter((e) => ids.includes(e.id));
  if (!evs.length) return null;
  // Rouge staff : la personne ne revient pas, mais l'équipe peut compléter après 4 min
  // Fin d'un carton staff : c'est un joueur qui peut rentrer (l'équipe se complète) ; au jaune, le coach revient au banc
  const nums = evs.map((e) => (e.staff ? 'UN JOUEUR' : M.playerNumberLabel(m, e.teamId, e.playerId) || 'BANC'));
  const teams = [...new Set(evs.map((e) => M.teamName(m, e.teamId)))];
  const kinds = [...new Set(evs.map((e) => (e.type === 'cardGreen' ? 'vert' : e.type === 'cardRed' ? 'rouge (staff, 4 min)' : 'jaune')))];
  return {
    kind: 'card',
    top: teams.join(' · '),
    title: `${nums.join(' ET ')}\n${nums.length > 1 ? 'PEUVENT' : 'PEUT'} RENTRER`,
    sub: `Fin du carton ${kinds.join(' et ')}${evs.some((e) => e.staff && e.type === 'cardYellow') ? ` · ${evs.filter((e) => e.staff && e.type === 'cardYellow').map((e) => e.staff).join(', ')} revient au banc` : ''}`,
  };
}

function recordCard(m, team, type, playerId, duration, staff = null) {
  M.addEvent(m, type, { teamId: team.id, playerId, durationSeconds: duration, staff: staff?.staff, staffName: staff?.staffName });
  // Carton remplacé (2e vert → jaune, 2e jaune → rouge) : pas d'alerte « peut rentrer » pour l'ancien
  for (const id of M.finishedTimedCardIds(m)) ui.alertedCards?.add(id);
  commit(m);
  const who = staff ? M.staffFull(staff) : M.playerNumberLabel(m, team.id, playerId);
  toast(`${M.eventTitle({ type })}${who ? ' ' + who : ''} · ${Colors.clubOf(team.name) || team.name}`);
  ui.sheet = null;
  renderSheet();
  tick();
}

// Carton au staff : choix de la personne (fonction + nom facultatif)
function staffCardBody(m, team, s) {
  const yellow = s.type === 'cardYellow';
  const already = M.staffCarded(m, team.id);
  const count = (c) => { const y = c.cards.filter((t) => t === 'cardYellow').length, r = c.cards.includes('cardRed'); return r ? 'rouge' : y ? `${y} jaune${y > 1 ? 's' : ''}` : ''; };
  return `
    <div class="topbar">
      <div class="side"><button class="linkbtn" data-action="card-staff-back">‹ Retour</button></div>
      <h1>${yellow ? 'Jaune' : 'Rouge'} · staff</h1>
      <div class="side right"></div>
    </div>
    <span class="hint" style="text-align:center">${esc(team.name)}</span>
    ${yellow ? `
      <div class="panel stepper">
        <span class="val">Durée : <b class="num">${M.formatMMSS(s.staffDur)}</b> · l'équipe joue à un de moins</span>
        <span class="ctrl">
          <button data-action="card-staff-dur" data-d="-30" aria-label="Moins 30 secondes" ${s.staffDur <= 120 ? 'disabled' : ''}>−</button>
          <button data-action="card-staff-dur" data-d="30" aria-label="Plus 30 secondes">+</button>
        </span>
      </div>` : `<div class="rule-note">Rouge staff (art. 34 RBHA) : la personne quitte la salle et l'équipe joue 4 minutes à un de moins.</div>`}
    ${already.length ? `
      <div class="step-title">Déjà sanctionné dans ce match</div>
      ${already.map((c, i) => `<button class="btn block staff-prev" data-action="card-staff-prev" data-i="${i}"><b>${esc(M.staffFull(c))}</b><span class="hint">${count(c)}</span></button>`).join('')}` : ''}
    <div class="step-title">${already.length ? 'Ou une autre personne' : 'Qui ?'} · le tap enregistre le carton</div>
    <input class="input" id="staff-name" placeholder="Nom (facultatif, seulement dans ton rapport)" autocomplete="off" value="${esc(s.staffName || '')}">
    <div class="staff-roles">
      ${M.STAFF_ROLES.map((r) => `<button class="btn" data-action="card-staff-pick" data-role="${esc(r)}">${esc(r)}</button>`).join('')}
    </div>`;
}

// MARK: - Verrou anti-poche

function giveStaffCard(staff) {
  const m = currentMatch();
  const sh = ui.sheet;
  if (!sh?.team || sh.type === 'cardGreen') return;
  const team = sh.team === 'A' ? m.teamA : m.teamB;
  // Deux jaunes pour la même personne (fonction + nom) = rouge
  const prev = M.previousSameCard(m, team.id, null, sh.type, staff);
  if (prev) {
    ui.sheet = { kind: 'second-card', team: sh.team, type: sh.type, playerId: null, staff, duration: sh.staffDur, prev, upDuration: 120 };
    renderSheet();
    return;
  }
  recordCard(m, team, sh.type, null, sh.type === 'cardYellow' ? sh.staffDur : null, staff);
}

const LOCK_ALLOWED = new Set(['lock-help']); // seule action possible écran verrouillé (le déverrouillage se fait par appui long)
function setLocked(on) {
  ui.locked = on;
  if (on) { ui.sheet = null; renderSheet(); }
  render();
  toast(on ? 'Écran verrouillé' : 'Écran déverrouillé');
}
function lockBar() {
  return `
    <button class="unlock-btn" type="button" aria-label="Maintenir une seconde pour déverrouiller">
      <svg width="30" height="30" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" fill="none" stroke="#3A5378" stroke-width="4"/><circle class="ring" cx="18" cy="18" r="15" fill="none" stroke="#FDBA74" stroke-width="4" stroke-dasharray="94.25" stroke-dashoffset="94.25" transform="rotate(-90 18 18)"/></svg>
      <span>Maintenir pour déverrouiller</span>
    </button>
    <div class="unlock-hint">Écran verrouillé · le chrono continue</div>`;
}
// Verrouiller : garder le doigt deux secondes n'importe où sur l'écran du match (même sur un bouton, qui n'est
// alors pas déclenché). Déverrouiller : une seconde sur le grand bouton du bas uniquement (anti-poche).
const holdHint = document.createElement('div');
holdHint.id = 'hold-hint';
holdHint.hidden = true;
holdHint.innerHTML = '<span>Verrouillage…</span><i></i>';
document.body.appendChild(holdHint);
let hold = null; // { x, y, unlock, btn, shown }
let suppressClick = false; // le clic qui suit l'appui long (doigt levé) ne déclenche rien
function endHold() {
  if (!hold) return;
  clearTimeout(hold.timer);
  clearTimeout(hold.showTimer);
  hold.btn?.classList.remove('holding');
  holdHint.hidden = true;
  holdHint.classList.remove('run');
  hold = null;
}
document.addEventListener('pointerdown', (e) => {
  suppressClick = false;
  if (ui.route.view !== 'live' || !currentMatch()) return;
  if (e.target.closest?.('#flash, #sheet')) return;
  const unlockBtn = e.target.closest?.('.unlock-btn');
  if (ui.locked && !unlockBtn) return;
  if (!ui.locked && ui.sheet) return;
  endHold();
  if (unlockBtn) e.preventDefault();
  hold = { x: e.clientX, y: e.clientY, unlock: !!unlockBtn, btn: unlockBtn || null };
  if (unlockBtn) unlockBtn.classList.add('holding');
  else hold.showTimer = setTimeout(() => { holdHint.hidden = false; void holdHint.offsetWidth; holdHint.classList.add('run'); }, 250);
  hold.timer = setTimeout(() => {
    const unlock = hold?.unlock;
    endHold();
    suppressClick = true; // le bouton sous le doigt n'est pas déclenché
    setLocked(!unlock);
  }, unlockBtn ? 1000 : 2000); // verrouiller : 2 s ; déverrouiller : 1 s
}, true);
document.addEventListener('pointermove', (e) => {
  if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12) endHold(); // le doigt glisse : défilement, pas un appui long
}, true);
['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, endHold, true));
document.addEventListener('click', (e) => {
  if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); }
}, true);
document.addEventListener('contextmenu', (e) => { if (ui.route.view === 'live') e.preventDefault(); });

function render() {
  if (ui.route.view === 'home') app.innerHTML = homeView();
  else if (ui.route.view === 'new') app.innerHTML = newMatchView();
  else if (ui.route.view === 'account') app.innerHTML = accountView();
  else if (ui.route.view === 'admin') app.innerHTML = adminView();
  else if (ui.route.view === 'administration') app.innerHTML = adminHubView();
  else if (ui.route.view === 'admins') app.innerHTML = adminsView();
  else if (ui.route.view === 'clubpage') app.innerHTML = clubPageView();
  else if (ui.route.view === 'live') {
    const m = currentMatch();
    app.innerHTML = m ? liveView(m) : '';
    ui.lastInfoA = '';
    ui.lastInfoB = '';
    if (m) updateLiveDynamic(m, Date.now());
  }
  app.classList.toggle('locked', ui.route.view === 'live' && !!ui.locked);
  renderSheet();
}

// MARK: - Écran Matchs

const FOLD_KEY = 'hmm.homefold.v1';
function homeFold() { try { return JSON.parse(localStorage.getItem(FOLD_KEY)) || {}; } catch { return {}; } }

function homeView() {
  const today = isoDay(new Date());
  const groups = { live: [], today: [], next: [], done: [], test: [] };
  for (const m of matches) {
    if (isTestMatch(m)) { groups.test.push(m); continue; } // « test » dans un nom d'équipe : section Tests, tout en bas
    const day = matchDayIso(m);
    const finished = M.isMatchFinished(m);
    const started = M.hasStarted(m) && !finished;
    if (started) groups.live.push(m); // commencé et pas terminé : reste dans En cours, quel que soit le jour
    else if (finished || started || day < today) groups.done.push(m);
    else if (day === today) groups.today.push(m);
    else groups.next.push(m);
  }
  const asc = (a, b) => matchSortKey(a) - matchSortKey(b);
  groups.live.sort(asc); groups.today.sort(asc); groups.next.sort(asc);
  groups.done.sort((a, b) => matchSortKey(b) - matchSortKey(a));
  groups.test.sort((a, b) => matchSortKey(b) - matchSortKey(a));
  const DONE_SHOWN = 10;
  const doneList = ui.showAllDone ? groups.done : groups.done.slice(0, DONE_SHOWN);
  const hidden = groups.done.length - doneList.length;
  const edit = !!ui.homeEdit && matches.length > 0;

  // Sections pliables (19/12/2026) : Aujourd'hui, À venir, Terminés, Tests ; En cours reste toujours ouvert
  const section = (title, list, extra = '', key = null) => {
    if (!list.length) return '';
    if (!key) return `<div class="section-title">${esc(title)}</div><div class="match-list">${list.map((m) => matchRow(m, edit)).join('')}</div>${extra}`;
    const open = !homeFold()[key];
    return `<button class="section-title fold ${open ? 'open' : ''}" data-action="home-fold" data-k="${key}" aria-expanded="${open}">
        <span>${esc(title)}</span><span class="fold-n">${list.length}</span><span class="chev" aria-hidden="true">›</span></button>
      ${open ? `<div class="match-list">${list.map((m) => matchRow(m, edit)).join('')}</div>${extra}` : ''}`;
  };
  const todayLabel = `Aujourd'hui · ${new Date().toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric' })}`;

  return `
    <div class="topbar">
      <div class="side">${edit ? '' : `<button class="iconbtn" data-action="account" aria-label="Compte et synchronisation">${ICON.user}</button>`}</div>
      <h1>Matchs</h1>
      <div class="side right">
        ${matches.length ? `<button class="linkbtn ${edit ? 'bold' : ''}" data-action="home-edit">${edit ? 'OK' : 'Modifier'}</button>` : ''}
        ${edit ? '' : `<button class="iconbtn" data-action="new" aria-label="Nouveau match">${ICON.plus}</button>`}
      </div>
    </div>
    <div id="home-sync">${homeSyncNote()}</div>
    ${edit ? '<div class="hint" style="text-align:center">Touche la corbeille pour supprimer un match.</div>' : ''}
    ${matches.length ? `
      ${section('En cours', groups.live)}
      ${section(todayLabel, groups.today, '', 'today')}
      ${section('À venir', groups.next, '', 'next')}
      ${section('Terminés', ui.showAllDone || homeFold().done ? groups.done : doneList, !homeFold().done && hidden > 0 ? `<button class="linkbtn more-done" data-action="show-all-done">Voir les ${hidden} plus anciens</button>` : '', 'done')}
      ${section('Tests', groups.test, '', 'test')}`
      : '<div class="empty"><b>Aucun match</b>Appuie sur + pour créer un match.</div>'}
  `;
}

// Match de test : le mot « test » dans le nom d'une des deux équipes (« Arlon Test », « test 2 »…)
function isTestMatch(m) {
  return /(^|[^\p{L}])test([^\p{L}]|$)/iu.test(`${m.teamA?.name || ''} ${m.teamB?.name || ''}`);
}

function isoDay(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/// Jour du match : celui du calendrier, sinon le jour de création.
function matchDayIso(m) {
  return m.info?.date || isoDay(new Date(m.createdAt));
}

function matchSortKey(m) {
  if (m.info?.date) {
    const t = Date.parse(`${m.info.date}T${m.info.time || '00:00'}`);
    if (Number.isFinite(t)) return t;
  }
  return m.createdAt || 0;
}

function matchRow(m, edit) {
  const s = M.currentScore(m);
  const finished = M.isMatchFinished(m);
  const started = M.hasStarted(m);
  const today = isoDay(new Date());
  const day = matchDayIso(m);
  let right;
  let status;
  if (finished) { right = `${s.a} – ${s.b}`; status = '<span class="st">Terminé</span>'; }
  else if (started) { right = `${s.a} – ${s.b}`; status = `<span class="st live" data-live="${esc(m.id)}">${liveStatusText(m)}</span>`; }
  else if (day === today) { right = m.info?.time || ''; status = '<span class="st">À venir</span>'; }
  else if (day > today) {
    right = shortDay(day);
    status = `<span class="st">${esc(m.info?.time || '')}</span>`;
  } else { right = ''; status = '<span class="st">Non commencé</span>'; }
  const pool = m.info?.pool ? m.info.pool.replace(/ (Indoor|Outdoor) - /, ' ').replace(/ - /g, ' · ') : `${M.formatOf(m).indoor ? 'Indoor' : 'Outdoor'} ${M.formatOf(m).label}`;
  const venue = m.info?.venue ? Cal.shortVenue?.(m.info.venue) || '' : '';
  const when = (finished || (started && day < today)) ? shortDay(day) : '';
  const meta = [when, pool, venue].filter(Boolean).join(' · ');
  const shared = m.share?.enabled && Sync.state.user ? '<span class="tag-shared">Partagé</span>' : '';
  return `
    <div class="match-row ${edit ? 'editing' : ''}">
      <a href="#/match/${esc(m.id)}" ${edit ? 'tabindex="-1"' : ''}>
        <span class="lis" aria-hidden="true"><i style="background:${Colors.teamColor(m, 'A')}"></i><i style="background:${Colors.teamColor(m, 'B')}"></i></span>
        <span class="in">
          <span class="t"><span class="teams">${esc(m.teamA.name)} – ${esc(m.teamB.name)}</span><b class="num">${esc(right)}</b></span>
          <span class="m"><span class="meta">${esc(meta)}</span>${status}</span>
          ${shared ? `<span>${shared}</span>` : ''}
        </span>
      </a>
      ${edit ? `<button class="del" data-action="ask-delete" data-id="${esc(m.id)}" aria-label="Supprimer le match ${esc(m.teamA.name)} – ${esc(m.teamB.name)}">${ICON.trash}</button>` : ''}
    </div>`;
}

function liveStatusText(m) {
  return `● ${M.isOnBreak(m) ? M.breakLabel(m) : M.periodLabel(m) + ' ' + clockText(m)}`;
}

// Chrono des matchs en cours sur l'écran Matchs : mis à jour chaque seconde
setInterval(() => {
  if (ui.route.view !== 'home') return;
  document.querySelectorAll('[data-live]').forEach((el) => {
    const m = matches.find((x) => x.id === el.dataset.live);
    if (m) el.textContent = liveStatusText(m);
  });
}, 1000);

function shortDay(iso) {
  const [y, mo, d] = iso.split('-').map(Number);
  const dt = new Date(y, mo - 1, d);
  // Jour + mois toujours ; l'année seulement si le match est à plus de 6 mois (ou passé depuis plus de 6 mois)
  const far = Math.abs(dt - new Date()) > 183 * 864e5;
  const s = dt.toLocaleDateString('fr-BE', { weekday: 'short', day: 'numeric', month: 'short', ...(far ? { year: 'numeric' } : {}) });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/// Écran Matchs : bandeau quand il n'y a pas de compte, ligne discrète quand des matchs attendent d'être envoyés.
function clockLeftText(m) {
  return M.formatMMSS(M.periodDuration(m) - M.displayedSeconds(m));
}

function homeSyncNote() {
  const s = Sync.state;
  if (!s.available || !matches.length) return '';
  if (!s.user) {
    const n = matches.length;
    return `
      <div class="nosync-banner" role="status">
        <b>Pas de compte : ${n} match${n > 1 ? 's' : ''} seulement sur ce téléphone</b>
        <span>${n > 1 ? 'Ils ne sont pas sauvegardés et ne peuvent pas être partagés' : 'Il n\'est pas sauvegardé et ne peut pas être partagé'} avec les parents.</span>
        <button class="btn block" data-action="account">Créer un compte ou se connecter</button>
        <small>Code du club : hockeymatchapp@icloud.com</small>
      </div>`;
  }
  const pending = Sync.pendingCount();
  if (!pending) return '';
  const why = !s.online ? ' (pas de réseau)' : s.syncing ? ' (envoi en cours)' : '';
  return `<div class="pending-note">${ICON.cloud}<span>${pending} match${pending > 1 ? 's' : ''} en attente d'envoi${why}</span></div>`;
}

// MARK: - Écran Nouveau match

function editedMatch() {
  return ui.draft?.editId ? matches.find((x) => x.id === ui.draft.editId) : null;
}

// Noms d'arbitres déjà utilisés (ce téléphone seulement), proposés dans le formulaire
const UMPIRES_KEY = 'hmm.umpires.v1';
function umpireNames() { try { return JSON.parse(localStorage.getItem(UMPIRES_KEY)) || []; } catch { return []; } }
// Nouveau match : Arbitre 1 reprend l'arbitre 1 du dernier match créé (en général soi-même)
function freshDraft() {
  const d = M.newMatchDraft();
  try { d.umpire1 = localStorage.getItem('hmm.umpire.me') || ''; } catch { /* rien */ }
  return d;
}
function rememberUmpires(list) {
  if (!list.length) return;
  const all = [...list, ...umpireNames().filter((n) => !list.includes(n))].slice(0, 12);
  try { localStorage.setItem(UMPIRES_KEY, JSON.stringify(all)); } catch { /* rien */ }
}

function newMatchView() {
  const d = ui.draft;
  const em = editedMatch();
  const locked = em ? M.hasStarted(em) : false;
  return `
    <div class="topbar">
      <div class="side"><button class="linkbtn" data-action="cancel-new">Annuler</button></div>
      <h1>${em ? 'Modifier le match' : 'Nouveau match'}</h1>
      <div class="side right"><button class="linkbtn bold" id="create-btn" data-action="create" ${M.draftIsValid(d) ? '' : 'disabled'}>${em ? 'Enregistrer' : 'Créer'}</button></div>
    </div>

    ${em ? '' : `<button class="btn outline block import-btn" data-action="cal-open">${ICON.calendar} Choisir dans le calendrier hockey.be</button>`}
    ${d.info ? `
      <div class="panel info-card">
        <div class="info-teams">${logoImg(d.info.logoA, 'logo', d.teamAName)}<b>${esc(d.teamAName)}</b><span class="hint">vs</span><b>${esc(d.teamBName)}</b>${logoImg(d.info.logoB, 'logo', d.teamBName)}</div>
        <span class="hint">${esc(Cal.dayLabel(d.info.date))} · ${esc(d.info.time)}</span>
        <span class="hint">${esc(d.info.pool)}</span>
        ${d.info.venue ? `<span class="hint">${esc(d.info.venue)}</span>` : ''}
        ${em ? '' : '<button class="linkbtn" style="align-self:flex-start;padding:0" data-action="draft-clear-info">Délier du calendrier (garder les équipes)</button>'}
      </div>` : ''}

    <div class="section">
      <div class="section-title">Format</div>
      <div class="panel ${locked ? 'locked' : ''}">
        ${locked ? '<div class="hint" style="color:var(--orange-text)">Format verrouillé : le match a commencé.</div>' : ''}
        <div class="hint">Outdoor</div>
        <div class="seg" role="group" aria-label="Formats outdoor">
          ${M.OUTDOOR_FORMATS.map((k) => `<button data-action="set-format" data-v="${k}" class="${d.format === k ? 'on' : ''}" ${locked ? 'disabled' : ''}>${M.FORMATS[k].label}</button>`).join('')}
        </div>
        <div class="hint">Indoor</div>
        <div class="seg" role="group" aria-label="Formats indoor">
          ${M.INDOOR_FORMATS.map((k) => `<button data-action="set-format" data-v="${k}" class="${d.format === k ? 'on' : ''}" ${locked ? 'disabled' : ''}>${M.FORMATS[k].label}</button>`).join('')}
        </div>
        <div class="hint">${esc(M.FORMATS[d.format].hint)} · vert ${M.formatMMSS(M.FORMATS[d.format].green)} · PC ${M.FORMATS[d.format].pc} s</div>
        <div class="stepper">
          <span class="val">Jaune par défaut : <b class="num" id="yellow-val">${M.formatMMSS(d.yellowDefaultSeconds)}</b></span>
          <span class="ctrl">
            <button data-action="draft-yellow" data-d="-30" aria-label="Moins 30 secondes" ${locked ? 'disabled' : ''}>−</button>
            <button data-action="draft-yellow" data-d="30" aria-label="Plus 30 secondes" ${locked ? 'disabled' : ''}>+</button>
          </span>
        </div>
        ${M.FORMATS[d.format].indoor
          ? '<div class="hint">Pauses : 1 min entre les quarts, 3 min à la mi-temps.</div>'
          : `<div class="hint">Mi-temps${d.format === 'quarters175' ? ' (2 min entre les autres quarts)' : ''}</div>
        <div class="seg" role="group" aria-label="Durée de la mi-temps">
          <button data-action="set-halftime" data-v="300" class="${(d.halftimeSeconds || 300) === 300 ? 'on' : ''}">5 min</button>
          <button data-action="set-halftime" data-v="600" class="${d.halftimeSeconds === 600 ? 'on' : ''}">10 min (RBHA)</button>
        </div>`}
      </div>
    </div>

    ${teamSection('A', 'Équipe A', d.teamAName)}
    ${teamSection('B', 'Équipe B', d.teamBName)}

    <div class="section">
      <div class="section-title">Arbitres</div>
      <div class="panel">
        <input class="input" data-field="umpire1" value="${esc(d.umpire1 || '')}" placeholder="Arbitre 1" autocomplete="off" list="umpire-names">
        <input class="input" data-field="umpire2" value="${esc(d.umpire2 || '')}" placeholder="Arbitre 2" autocomplete="off" list="umpire-names">
        <datalist id="umpire-names">${umpireNames().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
        <div class="hint">Facultatif. Uniquement dans ton rapport, jamais sur la page des parents.</div>
      </div>
    </div>
  `;
}

function teamSection(key, label, name) {
  return `
    <div class="section">
      <div class="section-title">${label}</div>
      <div class="panel">
        <label class="hint" for="team-${key}">Nom de l'équipe</label>
        <input class="input" id="team-${key}" data-field="team${key}Name" value="${esc(name)}" placeholder="Nom équipe ${key}" autocomplete="off">
        <div class="hint">Couleur de l'équipe</div>
        <div class="swatches" id="swatches-${key}">${swatches(key)}</div>
        <div class="seg" role="group" aria-label="Mode de la grille">
          <button data-action="grid-mode" data-team="${key}" data-v="pick" class="${namesMode(key) ? '' : 'on'}">Choisir les numéros</button>
          <button data-action="grid-mode" data-team="${key}" data-v="names" class="${namesMode(key) ? 'on' : ''}">Noms et rôles</button>
        </div>
        <div class="hint" id="grid-hint-${key}">${gridHint(key)}</div>
        <div class="grid" id="grid-${key}">${gridCells(key)}</div>
      </div>
    </div>`;
}

const maxP = () => M.draftMaxPlayers(ui.draft);

function markTouched(key) {
  ui.draft.touched = { ...(ui.draft.touched || {}), [key]: true };
}

/// Reprend la composition du dernier match de l'équipe du même nom ; sinon numéros 1 à N.
function applyRoster(key) {
  const d = ui.draft;
  const name = key === 'A' ? d.teamAName : d.teamBName;
  const r = M.lastRoster(matches, name, d.editId, namesBook());
  d.rosterFrom = { ...(d.rosterFrom || {}) };
  d.rosterFilled = { ...(d.rosterFilled || {}) };
  if (r) {
    d.selections[key] = r.selections;
    d.rosterFrom[key] = r.fromFile ? 'fichier' : r.date;
    d.rosterFilled[key] = r.filled;
    markTouched(key);
  } else if (!d.touched?.[key]) {
    d.selections[key] = M.defaultSelections(maxP());
    d.rosterFrom[key] = null;
    d.rosterFilled[key] = 0;
  }
}

function namesMode(key) {
  return !!ui.draft?.namesMode?.[key];
}

function gridHint(key) {
  const d = ui.draft;
  const n = d.selections[key].length;
  const max = maxP();
  if (n > max && !d.editId) {
    return `<span style="color:var(--red-text);font-weight:700"><b id="count-${key}">${n}</b>/${max} joueurs : retire ${n - max} joueur${n - max > 1 ? 's' : ''} (maximum ${max} sur la feuille de match).</span>`;
  }
  const guessed = d.selections[key].filter((x) => x.guess).length;
  const filledNote = guessed
    ? ` <b>${guessed} nom${guessed > 1 ? 's' : ''} complété${guessed > 1 ? 's' : ''}</b> depuis des matchs plus anciens (en italique) : vérifie-les.`
    : '';
  const from = d.rosterFrom?.[key]
    ? `<span class="roster-note">${d.rosterFrom[key] === 'fichier'
      ? 'Composition reprise du fichier de noms importé (noms en italique) : vérifie les numéros présents.'
      : `Composition reprise du match du ${esc(d.rosterFrom[key].split('-').reverse().join('/'))}.${filledNote}`} <button class="linkbtn" style="min-height:0;padding:0;font-size:12px" data-action="roster-reset" data-team="${key}">Repartir des numéros 1 à ${max}</button></span><br>`
    : '';
  return from + (namesMode(key)
    ? `<b id="count-${key}">${n}</b>/${maxP()} joueurs · touche un numéro pour lui donner un nom et un rôle (GK, capitaine). Les noms restent sur ce téléphone.`
    : `<b id="count-${key}">${n}</b>/${maxP()} joueurs · touche un numéro pour l'ajouter ou le retirer`);
}

function draftColors() {
  const d = ui.draft;
  const auto = Colors.pickTeamColors(d.teamAName, d.teamBName);
  return { A: d.colors?.A || auto.A, B: d.colors?.B || auto.B };
}

function swatches(key) {
  const d = ui.draft;
  const current = draftColors()[key];
  const manual = !!d.colors?.[key];
  const auto = Colors.pickTeamColors(d.teamAName, d.teamBName)[key];
  const list = [{ v: '', c: auto, label: 'Auto' }, ...Colors.PRESETS.filter((c) => c !== auto).map((c) => ({ v: c, c }))];
  return list.map((o) => {
    const on = manual ? o.v === current : o.v === '';
    return `<button class="swatch ${on ? 'on' : ''}" data-action="set-color" data-team="${key}" data-v="${o.v}" style="--c:${o.c}" aria-label="${o.label ? 'Couleur automatique (logo du club)' : 'Couleur ' + o.c}" aria-pressed="${on}">${o.label ? '<span>Auto</span>' : ''}</button>`;
  }).join('');
}

function gridCells(key) {
  const sels = ui.draft.selections[key];
  const cap = sels.length >= maxP();
  let html = '';
  for (let n = 1; n <= 99; n++) {
    const s = sels.find((x) => x.number === n);
    const cls = s ? 'on' : (cap ? 'off' : '');
    let role = '';
    if (s && (s.isGK || s.isCaptain)) role = s.isGK && s.isCaptain ? 'GK·C' : (s.isGK ? 'GK' : 'C');
    html += `<button class="cell ${cls}" data-num="${n}" data-team="${key}" aria-pressed="${s ? 'true' : 'false'}">
      <span>${n}</span>${s && s.name ? `<span class="nm ${s.guess ? 'guess' : ''}">${esc(s.name)}</span>` : ''}${role ? `<span class="role">${role}</span>` : ''}
    </button>`;
  }
  return html;
}

function refreshGrid(key) {
  const g = document.getElementById('grid-' + key);
  if (g) { const top = g.scrollTop; g.innerHTML = gridCells(key); g.scrollTop = top; }
  const h = document.getElementById('grid-hint-' + key);
  if (h) h.innerHTML = gridHint(key);
  refreshCreateButton();
}

function refreshCreateButton() {
  const b = document.getElementById('create-btn');
  if (b) b.disabled = !M.draftIsValid(ui.draft);
}

function toggleNumber(key, n) {
  const sels = ui.draft.selections[key];
  const i = sels.findIndex((x) => x.number === n);
  const em = editedMatch();
  if (i >= 0 && em && sels[i].id && M.usedPlayerIds(em).has(sels[i].id)) {
    toast(`#${n} est déjà dans la timeline (but ou carton) : impossible de le retirer`);
    return;
  }
  markTouched(key);
  if (i >= 0) sels.splice(i, 1);
  else {
    if (sels.length >= maxP()) { toast(`Maximum ${maxP()} joueurs`); return; }
    sels.push({ number: n, isGK: false, isCaptain: false, name: '' });
    sels.sort((a, b) => a.number - b.number);
  }
  refreshGrid(key);
}

function openPlayerEditor(key, n) {
  const sels = ui.draft.selections[key];
  let s = sels.find((x) => x.number === n);
  if (!s) {
    if (sels.length >= maxP()) { toast(`Maximum ${maxP()} joueurs`); return; }
    s = { number: n, isGK: false, isCaptain: false, name: '' };
    sels.push(s);
    sels.sort((a, b) => a.number - b.number);
    refreshGrid(key);
  }
  const role = s.isGK && s.isCaptain ? 'gkc' : s.isGK ? 'gk' : s.isCaptain ? 'c' : 'none';
  ui.sheet = { kind: 'player-edit', key, number: n, name: s.name || '', role };
  renderSheet();
}

// Appui court / appui long sur la grille de numéros
let press = null;
document.addEventListener('pointerdown', (e) => {
  const cell = e.target.closest('[data-num]');
  if (!cell) return;
  press = { cell, x: e.clientX, y: e.clientY, fired: false };
  press.timer = setTimeout(() => {
    if (!press) return;
    press.fired = true;
    navigator.vibrate?.(15);
    openPlayerEditor(cell.dataset.team, Number(cell.dataset.num));
  }, 450);
});
document.addEventListener('pointermove', (e) => {
  if (press && (Math.abs(e.clientX - press.x) > 10 || Math.abs(e.clientY - press.y) > 10)) {
    clearTimeout(press.timer);
    press = null;
  }
});
document.addEventListener('pointerup', (e) => {
  if (!press) return;
  clearTimeout(press.timer);
  const same = e.target.closest('[data-num]') === press.cell;
  if (!press.fired && same) {
    const c = press.cell;
    if (namesMode(c.dataset.team)) openPlayerEditor(c.dataset.team, Number(c.dataset.num));
    else if (!c.classList.contains('off')) toggleNumber(c.dataset.team, Number(c.dataset.num));
    else toast(`Maximum ${maxP()} joueurs`);
  }
  press = null;
});
document.addEventListener('pointercancel', () => { if (press) clearTimeout(press.timer); press = null; });
document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-num]')) e.preventDefault(); });

document.addEventListener('change', (e) => {
  const f = e.target.dataset?.field;
  if (!ui.draft || ui.draft.editId || (f !== 'teamAName' && f !== 'teamBName')) return;
  const key = f === 'teamAName' ? 'A' : 'B';
  if (ui.draft.touched?.[key] && !ui.draft.rosterFrom?.[key]) return; // composition déjà faite à la main
  const before = ui.draft.rosterFrom?.[key];
  applyRoster(key);
  refreshGrid(key);
  if (ui.draft.rosterFrom?.[key] && ui.draft.rosterFrom[key] !== before) toast('Composition reprise du dernier match de cette équipe');
});

document.addEventListener('input', (e) => {
  const f = e.target.dataset?.field;
  if (f && ui.draft) {
    ui.draft[f] = e.target.value;
    refreshCreateButton();
    for (const k of ['A', 'B']) {
      const el = document.getElementById('swatches-' + k);
      if (el) el.innerHTML = swatches(k);
    }
  }
  if (e.target.id === 'player-name' && ui.sheet?.kind === 'player-edit') ui.sheet.name = e.target.value;
});

// MARK: - Calendrier

function logoImg(url, cls = 'logo', team = '') {
  return Colors.logoTag(url, team, cls);
}

function saveCalFilter() {
  try { localStorage.setItem('hmm.calfilter', JSON.stringify({ indoor: ui.sheet.indoor, cat: ui.sheet.cat })); } catch { /* rien */ }
}

async function loadCalendarSheet(force) {
  try {
    const cal = await Cal.loadCalendar(force);
    if (ui.sheet?.kind !== 'calendar') return;
    ui.sheet.items = cal.matches;
    ui.sheet.generated = cal.generated;
    if (ui.sheet.indoor == null) {
      // Saison en cours : celle qui a le plus de matchs dans les 7 prochains jours
      const soon = new Date(Date.now() + 7 * 86400000).toLocaleDateString('sv-SE');
      const near = cal.matches.filter((m) => m.date <= soon);
      const indoorCount = near.filter((m) => m.indoor).length;
      ui.sheet.indoor = indoorCount >= near.length - indoorCount;
    }
  } catch (err) {
    if (ui.sheet?.kind !== 'calendar') return;
    ui.sheet.error = navigator.onLine ? err.message : 'Pas de connexion internet.';
  }
  ui.sheet.loading = false;
  renderSheet();
}

function calendarSheetBody(s) {
  const head = `
    <div class="topbar">
      <div class="side"><button class="linkbtn" data-action="close-sheet">Annuler</button></div>
      <h1>Calendrier</h1>
      <div class="side right"></div>
    </div>`;
  if (s.loading) return head + '<div class="empty" style="padding:40px 0"><b>Chargement…</b>Lecture du calendrier hockey.be</div>';
  if (s.error) return head + `<div class="empty" style="padding:40px 0"><b>Calendrier indisponible</b>${esc(s.error)}</div><button class="btn primary block" data-action="cal-retry">Réessayer</button>`;

  const season = s.items.filter((m) => m.indoor === s.indoor);
  const cats = Cal.categoriesIn(season);
  if (s.cat !== 'Tous' && !cats.includes(s.cat)) s.cat = 'Tous';
  const byCat = s.cat === 'Tous' ? season : season.filter((m) => m.category === s.cat);
  // Semaines : celle-ci et la suivante toujours proposées, puis celles qui ont des matchs
  const thisWeek = Cal.weekOf(new Date().toLocaleDateString('sv-SE'));
  const nextWeek = Cal.weekOf(new Date(Date.now() + 7 * 86400000).toLocaleDateString('sv-SE'));
  const weeks = [...new Set([thisWeek, nextWeek, ...byCat.map((m) => Cal.weekOf(m.date))])].sort();
  if (!s.week || !weeks.includes(s.week)) s.week = thisWeek;
  const visible = byCat.filter((m) => Cal.weekOf(m.date) === s.week);
  s.visible = visible;

  let lastDay = '';
  const rows = visible.map((m, i) => {
    const day = m.date !== lastDay ? `<div class="cal-day">${esc(Cal.dayLabel(m.date))}</div>` : '';
    lastDay = m.date;
    return `${day}
      <button class="cal-row" data-action="cal-pick" data-i="${i}">
        <span class="cal-time num">${esc(m.time || '–')}</span>
        <span class="cal-main">
          <span class="cal-team">${logoImg(m.logoA, 'logo sm', m.a)}${esc(m.a)}</span>
          <span class="cal-team">${logoImg(m.logoB, 'logo sm', m.b)}${esc(m.b)}</span>
          <small>${esc(m.pool.replace(/ (Indoor|Outdoor)/, ''))}${m.venue ? ' · ' + esc(Cal.shortVenue(m.venue)) : ''}</small>
        </span>
      </button>`;
  }).join('');

  const updated = s.generated ? new Date(s.generated).toLocaleString('fr-BE', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return `${head}
    <div class="seg">
      <button data-action="cal-indoor" data-v="0" class="${s.indoor ? '' : 'on'}">Outdoor</button>
      <button data-action="cal-indoor" data-v="1" class="${s.indoor ? 'on' : ''}">Indoor</button>
    </div>
    <div class="fchips weeks" id="cal-weeks">
      ${weeks.map((w) => `<button class="fchip ${s.week === w ? 'on' : ''}" data-action="cal-week" data-v="${w}">${esc(Cal.weekLabel(w))}</button>`).join('')}
    </div>
    <div class="fchips">
      ${['Tous', ...cats].map((c) => `<button class="fchip ${s.cat === c ? 'on' : ''}" data-action="cal-cat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}
    </div>
    <div class="cal-list">${rows || `<div class="empty" style="padding:30px 0">Aucun match ${s.week === thisWeek ? 'cette semaine' : 'cette semaine-là'}${s.cat !== 'Tous' ? ' pour ' + esc(s.cat) : ''}</div>`}</div>
    <div class="hint" style="text-align:center">Calendrier hockey.be, toute la saison${updated ? ` · mis à jour ${esc(updated)}` : ''}</div>`;
}

// MARK: - Écran Compte

// MARK: - Administration (21/12/2026) : visible seulement si le serveur reconnaît le compte comme administrateur
const adminState = { ok: false, checkedFor: null, rows: null, fixes: [], list: null, loading: false, error: '', tab: 'equipes', season: null, team: '', edit: null, form: null, addMatch: false, merge: false, busy: false };
function checkAdmin() {
  const uid = Sync.state.user?.id || null;
  if (adminState.checkedFor === uid) return;
  adminState.checkedFor = uid;
  adminState.ok = false;
  adminState.rows = adminState.list = null;
  if (!uid) return;
  Sync.isAdmin().then((ok) => { adminState.ok = ok; if (ok && ['account', 'administration', 'admins'].includes(ui.route.view)) render(); });
}
async function loadAdmin() {
  adminState.loading = true; adminState.error = '';
  render();
  try {
    const [rows, fixes] = await Promise.all([Sync.adminMatches(), Sync.adminFixes().catch(() => null)]);
    adminState.rows = rows;
    adminState.fixes = fixes || [];
    adminState.fixesOk = !!fixes; // false tant que admin-corrections.sql n'a pas été lancé
    adminState.list = Admin.prepare(rows, adminState.fixes);
    if (!adminState.season) adminState.season = Admin.seasons(adminState.list)[0] || Admin.currentSeason();
  } catch (e) {
    adminState.error = e?.message || 'Chargement impossible';
  }
  adminState.loading = false;
  render();
}
// Corrections : enregistrées à part (hmm_admin_fixes), jamais dans le match de l'arbitre
async function adminAddFix(kind, matchId, data) {
  const A = adminState;
  if (A.busy) return null;
  A.busy = true;
  try {
    const row = await Sync.adminFixAdd(kind, matchId, data);
    A.fixes.push(row);
    A.list = Admin.prepare(A.rows, A.fixes);
    return row;
  } catch (e) {
    toast(e?.message || 'Correction impossible');
    return null;
  } finally { A.busy = false; render(); }
}
async function adminUndoFix(id) {
  const A = adminState;
  if (A.busy) return;
  A.busy = true;
  try {
    await Sync.adminFixDelete(id);
    const f = A.fixes.find((x) => x.id === id);
    A.fixes = A.fixes.filter((x) => x.id !== id && !(f?.kind === 'match_add' && x.match_id === f.match_id));
    A.list = Admin.prepare(A.rows, A.fixes);
  } catch (e) {
    toast(e?.message || 'Annulation impossible');
  } finally { A.busy = false; render(); }
}
const ADM_TYPES = { goal: 'But', penaltyCorner: 'PC', stroke: 'Stroke', cardGreen: 'Carton vert', cardYellow: 'Carton jaune', cardRed: 'Carton rouge' };
let adminTeamCache = { list: null, map: null };
function adminBadge(name, size = '') {
  if (adminTeamCache.list !== adminState.list) adminTeamCache = { list: adminState.list, map: new Map(Admin.stats(adminState.list || [], {}).teams.map((t) => [t.equipe, t])) };
  const t = adminTeamCache.map.get(name) || {};
  return `<span class="adm-badge ${size}">${Report.rpBadge(t.logo, name, t.color || Colors.DEFAULT_A)}</span>`;
}
function adminEvIcon(e) {
  if (e.type === 'goal') return `<span class="adm-evi">${Report.ballIcon(e.origin)}</span>`;
  if (e.type === 'penaltyCorner') return '<span class="adm-evi"><span class="adm-tag pc">PC</span></span>';
  if (e.type === 'stroke') return '<span class="adm-evi"><span class="adm-tag stroke">PS</span></span>';
  return `<span class="adm-evi"><span class="tl-card" style="background:${Report.EV_COLORS[e.type]}"></span></span>`;
}
function adminScore(m) {
  const g = Admin.valid(m).filter((e) => e.type === 'goal');
  return [g.filter((e) => e.teamId === m.teamA.id).length, g.filter((e) => e.teamId === m.teamB.id).length];
}
function adminDescribe(f, x) {
  const m = x?.m;
  const side = (ev) => (m ? (ev.side === 'B' ? m.teamB.name : m.teamA.name) : '');
  const who = (ev) => (ev.staff || (ev.type === 'goal' || ev.type?.startsWith('card') ? (ev.number ? `#${ev.number}` : '#?') : ''));
  if (f.kind === 'exclude') return 'Match exclu des stats';
  if (f.kind === 'match_edit') return ['Modifié :', f.data.date && `date ${f.data.date.split('-').reverse().join('/')}`, f.data.teamA && `équipe A « ${f.data.teamA} »`, f.data.teamB && `équipe B « ${f.data.teamB} »`].filter(Boolean).join(' ');
  const mn = (ev) => (ev.minute ? ` · ${ev.minute}'` : '');
  if (f.kind === 'event_add') { const ev = f.data.event; return `Ajouté : ${ADM_TYPES[ev.type] || ev.type} ${who(ev)} · ${side(ev)}${mn(ev)}`; }
  if (f.kind === 'event_edit') { const ev = f.data.patch; return `Corrigé en : ${ADM_TYPES[ev.type] || ev.type} ${who(ev)} · ${side(ev)}${mn(ev)}`; }
  if (f.kind === 'event_delete') return 'Événement retiré des stats';
  return f.kind;
}

function adminAddMatchView() {
  const names = Admin.teamNames(adminState.list || []);
  return `
    <div class="topbar">
      <div class="side"><button class="linkbtn" data-action="admin-add-cancel">Annuler</button></div>
      <h1>Ajouter un match</h1>
      <div class="side right"></div>
    </div>
    <div class="adm-note">Pour un match qui n'a pas été encodé dans l'appli. Il ne compte que dans ces statistiques ; aucun arbitre ne le voit.</div>
    <div class="adm-form">
      <label>Date<input class="input" type="date" id="adm-new-date" value="${new Date().toISOString().slice(0, 10)}"></label>
      <label>Équipe A (à domicile)<input class="input" id="adm-new-a" list="adm-names" autocomplete="off" placeholder="ex. Old Club U14B-1"></label>
      <label>Équipe B<input class="input" id="adm-new-b" list="adm-names" autocomplete="off"></label>
      <label>Arbitre <small>(facultatif)</small><input class="input" id="adm-new-ump" autocomplete="off" placeholder="e-mail ou nom"></label>
      <datalist id="adm-names">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <button class="btn block primary" data-action="admin-add-create">Créer le match</button>
      <p class="hint">Ensuite, ajoute les buts, PC et cartons dans l'écran du match.</p>
    </div>`;
}

function adminEventForm(x) {
  const f = adminState.form, m = x.m;
  const seg = (k, opts) => `<div class="seg adm-seg">${opts.map(([v, l]) => `<button data-action="admin-f" data-k="${k}" data-v="${esc(v)}" class="${f[k] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const isCard = f.type === 'card';
  const needNum = f.type === 'goal' || (isCard && f.who === 'player');
  return `<div class="adm-evform">
    <div class="adm-evform-h">${f.mode === 'add' ? 'Ajouter un événement' : 'Corriger l\u2019événement'}</div>
    ${seg('type', [['goal', 'But'], ['penaltyCorner', 'PC'], ['stroke', 'Stroke'], ['card', 'Carton']])}
    ${isCard ? seg('color', [['cardGreen', 'Vert'], ['cardYellow', 'Jaune'], ['cardRed', 'Rouge']]) : ''}
    ${seg('side', [['A', esc(m.teamA.name)], ['B', esc(m.teamB.name)]])}
    ${f.type === 'goal' ? seg('origin', [['', 'Jeu'], ['pc', 'Sur PC'], ['stroke', 'Sur stroke']]) : ''}
    ${isCard ? seg('who', [['player', 'Joueur'], ['staff', 'Coach / staff']]) : ''}
    ${needNum ? `<label class="adm-num">Numéro du ${f.type === 'goal' ? 'buteur' : 'joueur'}<input class="input" id="admf-num" inputmode="numeric" autocomplete="off" value="${esc(f.number)}" placeholder="vide = #?"></label>` : ''}
    <label class="adm-num">Minute de jeu <small>(facultatif)</small><input class="input" id="admf-min" inputmode="numeric" autocomplete="off" value="${esc(f.minute)}" placeholder="ex. 23"></label>
    ${isCard && f.who === 'staff' ? `<label class="adm-num">Fonction<select class="input" id="admf-staff">${M.STAFF_ROLES.map((r) => `<option ${r === f.staff ? 'selected' : ''}>${r}</option>`).join('')}</select></label>` : ''}
    <div class="adm-evform-b"><button class="btn" data-action="admin-f-cancel">Annuler</button><button class="btn primary" data-action="admin-f-save">Enregistrer</button></div>
    ${f.mode === 'edit' ? '<button class="linkbtn danger adm-del" data-action="admin-ev-delete">Retirer cet événement des stats</button>' : ''}
  </div>`;
}

function adminMatchView() {
  const A = adminState;
  const x = A.list.find((y) => y.id === A.edit);
  const top = `
    <div class="topbar">
      <div class="side"><button class="linkbtn" data-action="admin-edit-close">‹ Matchs</button></div>
      <h1>Match</h1>
      <div class="side right"></div>
    </div>`;
  if (!x) return top + '<div class="panel"><span class="hint">Ce match n\'est plus dans la liste (doublon ou supprimé).</span></div>';
  const m = x.m, [a, b] = adminScore(m);
  const dm = (d) => d.split('-').reverse().join('/');
  const tags = [x.added ? '<span class="adm-pill add">ajouté</span>' : '', x.fixes.length && !x.added ? '<span class="adm-pill fix">corrigé</span>' : '', x.excluded ? '<span class="adm-pill excl">exclu des stats</span>' : ''].join('');
  const shown = m.events.filter((e) => ADM_TYPES[e.type] && e.voidedByEventId == null && e.type !== 'void')
    .sort((p, q) => (p.runningGameSeconds ?? 1e9) - (q.runningGameSeconds ?? 1e9));
  const names = Admin.teamNames(A.list);
  const delFix = (e) => x.fixes.find((f) => f.kind === 'event_delete' && f.data.eventId === e.id);
  const evRow = (e) => {
    const team = e.teamId === m.teamB.id ? m.teamB.name : m.teamA.name;
    const who = e.type === 'goal' || e.type.startsWith('card') ? (e.staff || Admin.num(m, e)) : '';
    const t = e.runningGameSeconds != null ? `${Math.floor(e.runningGameSeconds / 60) + 1}'` : '';
    const tag = e.fixDeleted ? '' : e.fixAdded ? '<span class="adm-pill add">ajouté</span>' : e.fixEdited ? '<span class="adm-pill fix">corrigé</span>' : '';
    return `<div class="adm-row adm-ev ${e.fixDeleted ? 'del' : 'click'}" ${e.fixDeleted ? '' : `data-action="admin-ev-edit" data-id="${esc(e.id)}"`}>
      ${adminEvIcon(e)}
      <div class="adm-main"><div class="adm-l1"><b>${ADM_TYPES[e.type]}${who ? ` <span class="num">${esc(who)}</span>` : ''}</b>${tag}</div>
        <div class="adm-l2"><span class="ell">${esc(team)}</span><span>${t}</span></div></div>
      ${e.fixDeleted ? `<button class="linkbtn" data-action="admin-undo" data-id="${esc(delFix(e)?.id || '')}">Rétablir</button>` : '<span class="chev">›</span>'}
    </div>`;
  };
  return `${top}
    <div class="adm-mhead">
      <div class="adm-mdate">${dm(x.day)} · ${esc(x.email)}</div>
      <div class="adm-mteams">
        <span>${adminBadge(m.teamA.name, 'lg')}<b>${esc(m.teamA.name)}</b></span>
        <strong class="num">${a}-${b}</strong>
        <span>${adminBadge(m.teamB.name, 'lg')}<b>${esc(m.teamB.name)}</b></span>
      </div>
      ${tags ? `<div class="adm-mtags">${tags}</div>` : ''}
    </div>
    <div class="adm-note">Les corrections ne comptent que dans ces statistiques : le match et le rapport de l'arbitre ne changent pas.</div>
    ${x.conflict ? adminVersions(x) : ''}

    <div class="adm-h">Buts, PC et cartons <button class="linkbtn" data-action="admin-ev-add">+ Ajouter</button></div>
    ${A.form ? adminEventForm(x) : ''}
    <div class="adm-list">${shown.map(evRow).join('') || '<div class="adm-empty">Aucun événement</div>'}</div>

    ${A.editInfo ? `<div class="adm-h">Date et équipes <button class="linkbtn" data-action="admin-info">Fermer</button></div>
    <div class="adm-form">
      <label>Date<input class="input" type="date" id="adm-ed-date" value="${esc(x.day)}"></label>
      <label>Équipe A<input class="input" id="adm-ed-a" list="adm-names" value="${esc(m.teamA.name)}" autocomplete="off"></label>
      <label>Équipe B<input class="input" id="adm-ed-b" list="adm-names" value="${esc(m.teamB.name)}" autocomplete="off"></label>
      <datalist id="adm-names">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <button class="btn block primary" data-action="admin-ed-save">Enregistrer</button>
    </div>` : '<button class="adm-tool" data-action="admin-info">Modifier la date ou les équipes<span class="chev">›</span></button>'}

    ${x.added
      ? `<button class="btn block danger" data-action="admin-undo" data-id="${esc(A.fixes.find((f) => f.kind === 'match_add' && f.match_id === x.id)?.id || '')}">Supprimer ce match ajouté</button>`
      : x.excluded
        ? `<button class="btn block" data-action="admin-undo" data-id="${esc(x.fixes.find((f) => f.kind === 'exclude')?.id || '')}">Remettre ce match dans les stats</button>`
        : '<button class="btn block danger" data-action="admin-exclude">Exclure ce match des stats</button>'}

    ${x.fixes.length ? `<div class="adm-h">Corrections (${x.fixes.length})</div>
    <div class="adm-list">${x.fixes.map((f) => `<div class="adm-row"><div class="adm-main"><div class="adm-l1"><span>${esc(adminDescribe(f, x))}</span></div>
      <div class="adm-l2"><span>${new Date(f.created_at).toLocaleDateString('fr-BE')}</span></div></div>
      <button class="linkbtn" data-action="admin-undo" data-id="${esc(f.id)}">Annuler</button></div>`).join('')}</div>` : ''}`;
}

// Doublons qui ne disent pas la même chose : les versions côte à côte, pour garder la bonne
function adminVersions(x) {
  const names = [x.m.teamA.name, x.m.teamB.name];
  const LBL = { score: 'le score', scorers: 'les buteurs', cards: 'les cartons', pc: 'les PC', strokes: 'les strokes' };
  const byName = (sum, f) => names.map((n) => (Array.isArray(sum[f]) ? sum[f][sum.teams.indexOf(n)] : sum[f][n]));
  const chip = (c) => { const [t, who] = c.split(':'); return `<span class="adm-vchip"><i style="background:${Report.EV_COLORS[t]}"></i>${esc(who)}</span>`; };
  const card = (v) => {
    const sum = Admin.versionSummary(v);
    const row = (f, label, html) => `<div class="adm-vrow ${x.diff.includes(f) ? 'diff' : ''}"><span>${label}</span><div>${html}</div></div>`;
    const sc = byName(sum, 'score'), pc = byName(sum, 'pc'), st = byName(sum, 'strokes');
    const scorers = byName(sum, 'scorers'), cards = byName(sum, 'cards');
    const perTeam = (lists, fmt) => lists.map((l, i) => `<div class="adm-vt"><small>${esc(names[i])}</small>${l.length ? l.map(fmt).join(' ') : '<span class="hint">–</span>'}</div>`).join('');
    return `<div class="adm-vcard ${v === x ? 'used' : ''}">
      <div class="adm-vh"><b class="ell">${esc(v.email)}</b>${v === x ? '<span class="adm-pill add">compte</span>' : ''}</div>
      ${row('score', 'Score', `<strong class="num">${sc[0]}-${sc[1]}</strong>`)}
      ${row('scorers', 'Buteurs', perTeam(scorers, (n) => `<b class="num">${esc(n)}</b>`))}
      ${row('cards', 'Cartons', perTeam(cards, chip))}
      ${row('pc', 'PC', `<span class="num">${pc[0]}-${pc[1]}</span>`)}
      ${row('strokes', 'Strokes', `<span class="num">${st[0]}-${st[1]}</span>`)}
      <button class="btn block ${v === x ? '' : 'primary'}" data-action="admin-keep" data-id="${esc(v.id)}">Garder cette version</button>
    </div>`;
  };
  return `<div class="adm-h">${x.versions.length} versions différentes</div>
    <div class="adm-note warn">Les arbitres ne sont pas d'accord sur ${x.diff.map((f) => LBL[f]).join(', ')}. En attendant ton choix, la version la plus complète compte (« compte »).</div>
    <div class="adm-vers">${x.versions.map(card).join('')}</div>`;
}

function adminMergePanel() {
  const A = adminState;
  const renames = A.fixes.filter((f) => f.kind === 'rename');
  const names = Admin.teamNames(A.list);
  const groups = Admin.similarNames(names);
  return `<div class="adm-merge">
    <div class="adm-evform-h">Fusionner des noms d'équipe</div>
    <p class="hint">Quand le même club ou la même équipe a été encodé sous deux noms, choisis le nom à garder : tout est regroupé dans les stats.</p>
    ${groups.length ? `<div class="adm-h2">Noms qui se ressemblent</div>${groups.map((g) => `<div class="adm-sug">
      ${g.map((n) => `<span class="adm-sugn">${esc(n)}</span>`).join('<span class="hint"> / </span>')}
      <div class="adm-sugb">${g.map((n) => `<button class="btn small" data-action="admin-merge-to" data-to="${esc(n)}" data-from="${esc(JSON.stringify(g.filter((y) => y !== n)))}">Garder « ${esc(n)} »</button>`).join('')}</div></div>`).join('')}` : ''}
    <div class="adm-h2">Fusion manuelle</div>
    <div class="adm-form tight">
      <label>Remplacer<select class="input" id="adm-mg-from"><option value="">Choisir un nom…</option>${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select></label>
      <label>par<input class="input" id="adm-mg-to" list="adm-names" autocomplete="off" placeholder="nom à garder"></label>
      <datalist id="adm-names">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <button class="btn block" data-action="admin-merge-manual">Fusionner</button>
    </div>
    ${renames.length ? `<div class="adm-h2">Fusions actives</div>${renames.map((f) => `<div class="adm-sug row"><span>${esc(f.data.from)} <b>→</b> ${esc(f.data.to)}</span><button class="linkbtn" data-action="admin-undo" data-id="${esc(f.id)}">Annuler</button></div>`).join('')}` : ''}
  </div>`;
}

function adminView() {
  const A = adminState;
  if (A.list && A.addMatch) return adminAddMatchView();
  if (A.list && A.edit) return adminMatchView();
  const top = `
    <div class="topbar">
      <div class="side"><button class="linkbtn" data-action="admin-back">‹ Compte</button></div>
      <h1>Administration</h1>
      <div class="side right">${A.list ? '<button class="linkbtn" data-action="admin-reload">Actualiser</button>' : ''}</div>
    </div>`;
  if (!A.ok) return top + '<div class="panel"><span class="hint">Réservé à l\'administrateur de l\'appli.</span></div>';
  if (A.loading || !A.list) return top + `<div class="panel"><span class="hint">${A.error ? esc(A.error) : 'Chargement des matchs de tous les arbitres…'}</span></div>`;
  const st = Admin.stats(A.list, { season: A.season, team: A.team });
  const all = A.team ? Admin.stats(A.list, { season: A.season }) : st;
  const info = new Map(all.teams.map((t) => [t.equipe, t]));
  const seasons = Admin.seasons(A.list);
  const teams = Admin.teamNames(A.list.filter((x) => x.season === A.season));
  const tabs = [['equipes', 'Équipes'], ['arbitres', 'Arbitres'], ['buteurs', 'Buteurs'], ['cartons', 'Cartons'], ['matchs', 'Matchs']];
  const tab = tabs.some(([k]) => k === A.tab) ? A.tab : 'equipes';
  const dm = (d) => d.split('-').reverse().slice(0, 2).join('/');
  const dec = (x) => x.toFixed(1).replace('.', ',');
  const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
  const badge = (name) => { const t = info.get(name) || {}; return `<span class="adm-badge">${Report.rpBadge(t.logo, name, t.color || Colors.DEFAULT_A)}</span>`; };
  const chips = (x) => Report.cardChips({ cardGreen: x.v, cardYellow: x.j, cardRed: x.r });
  const bar = (v, max, color) => `<span class="adm-bar"><i style="width:${max ? Math.max(3, Math.round((100 * v) / max)) : 0}%;${color ? `background:${color}` : ''}"></i></span>`;
  const empty = (t) => `<div class="adm-empty">${t}</div>`;

  // Chiffres clés de la sélection
  const sum = (k) => st.teams.reduce((n, t) => n + t[k], 0);
  const one = A.team ? info.get(A.team) : null;
  const goals = A.team ? one?.bp || 0 : sum('bp');
  const pc = A.team ? one?.pc || 0 : sum('pc'), pcb = A.team ? one?.pcb || 0 : sum('pcb');
  const cards = A.team ? { v: one?.v || 0, j: one?.j || 0, r: one?.r || 0 } : { v: sum('v'), j: sum('j'), r: sum('r') };
  const nCards = cards.v + cards.j + cards.r;
  const kpi = (big, label, sub) => `<div class="adm-kpi"><b>${big}</b><span>${label}</span><small>${sub}</small></div>`;
  const kpis = `<div class="adm-kpis">
    ${A.team
      ? kpi(`${one?.g || 0}-${one?.n || 0}-${one?.p || 0}`, 'bilan G-N-P', `${st.count} match${st.count > 1 ? 's' : ''}`)
      : kpi(st.count, `match${st.count > 1 ? 's' : ''}`, `${st.umpires.length} arbitre${st.umpires.length > 1 ? 's' : ''}`)}
    ${kpi(A.team ? `${goals}-${one?.bc || 0}` : goals, 'buts', `${st.count ? dec(goals / st.count) : '0'} par match`)}
    ${kpi(pc ? `${pct(pcb, pc)} %` : '–', 'PC convertis', pc ? `${pcb} sur ${pc}` : 'aucun PC')}
    ${kpi(nCards ? `<span class="adm-kc">${chips(cards)}</span>` : '0', 'cartons', `${st.count ? dec(nCards / st.count) : '0'} par match`)}
  </div>`;

  let body = '', pre = '';
  if (tab === 'equipes') {
    const maxG = Math.max(1, ...st.teams.map((t) => t.bp + t.bc));
    const nSim = Admin.similarNames(Admin.teamNames(A.list)).length;
    pre = A.merge ? adminMergePanel() : `<button class="adm-tool" data-action="admin-merge">Fusionner des noms d'équipe${nSim ? ` <span class="adm-pill fix">${nSim} doublon${nSim > 1 ? 's' : ''} probable${nSim > 1 ? 's' : ''}</span>` : ''}<span class="chev">›</span></button>`;
    body = st.teams.map((t) => `
      <div class="adm-row ${A.team ? '' : 'click'}" ${A.team ? '' : `data-action="admin-team" data-team="${esc(t.equipe)}"`}>
        ${badge(t.equipe)}
        <div class="adm-main">
          <div class="adm-l1"><b>${esc(t.equipe)}</b><span class="adm-score num">${t.bp}-${t.bc}</span></div>
          <div class="adm-l2"><span>${t.matchs} m · <span class="wdl"><i class="w">${t.g}</i><i class="d">${t.n}</i><i class="l">${t.p}</i></span></span><span class="adm-cards">${t.v + t.j + t.r ? chips(t) : ''}</span></div>
          <div class="adm-l3"><span class="adm-split" title="Buts pour / contre"><i style="width:${(100 * t.bp) / maxG}%;background:${t.color}"></i><i class="c" style="width:${(100 * t.bc) / maxG}%"></i></span>
            <span class="adm-pc">PC ${t.pcb}/${t.pc}${t.st ? ` · PS ${t.stb}/${t.st}` : ''}</span></div>
        </div>
        ${A.team ? '' : '<span class="chev">›</span>'}
      </div>`).join('') || empty('Aucun match');
  } else if (tab === 'arbitres') {
    const maxC = Math.max(0.1, ...st.umpires.map((u) => u.parMatch));
    body = st.umpires.map((u) => `
      <div class="adm-row">
        <span class="adm-av">${esc(u.arbitre.slice(0, 2).toUpperCase())}</span>
        <div class="adm-main">
          <div class="adm-l1"><b class="ell">${esc(u.arbitre)}</b><span class="adm-score num">${u.matchs}<small> m</small></span></div>
          <div class="adm-l2"><span>dernier ${dm(u.dernier)} · ${u.buts} but${u.buts > 1 ? 's' : ''} · ${u.pc} PC</span><span class="adm-cards">${u.v + u.j + u.r ? chips(u) : ''}</span></div>
          <div class="adm-l3">${bar(u.parMatch, maxC, '#E0B100')}<span class="adm-pc">${dec(u.parMatch)} carton${u.parMatch >= 2 ? 's' : ''}/match</span></div>
        </div>
      </div>`).join('') || empty('Aucun match');
  } else if (tab === 'buteurs') {
    const list = [...st.scorers].sort((a, b) => b.buts - a.buts || (a.numero === '#?') - (b.numero === '#?') || a.equipe.localeCompare(b.equipe));
    const max = Math.max(1, ...list.map((b) => b.buts));
    let rank = 0, prev = null;
    body = list.map((b, i) => {
      if (b.buts !== prev) { rank = i + 1; prev = b.buts; }
      const tags = [b.pc ? `<span class="tg pc">PC ${b.pc}</span>` : '', b.stroke ? `<span class="tg stroke">PS ${b.stroke}</span>` : ''].join('');
      return `
      <div class="adm-row">
        <span class="adm-rank num">${rank}</span>
        ${badge(b.equipe)}
        <div class="adm-main">
          <div class="adm-l1"><b class="${b.numero === '#?' ? 'rp-q' : ''}">${b.numero}</b><span class="adm-goals num">${b.buts}${Report.BALL}</span></div>
          <div class="adm-l2"><span class="ell">${esc(b.equipe)} · ${b.matchs} match${b.matchs > 1 ? 's' : ''}</span><span>${tags}</span></div>
          <div class="adm-l3">${bar(b.buts, max, info.get(b.equipe)?.color)}</div>
        </div>
      </div>`;
    }).join('') || empty('Aucun but');
  } else if (tab === 'cartons') {
    body = st.cards.map((c) => `
      <div class="adm-row">
        ${badge(c.equipe)}
        <div class="adm-main">
          <div class="adm-l1"><b>${esc(c.qui)}</b><span class="adm-cards">${chips(c)}</span></div>
          <div class="adm-l2"><span class="ell">${esc(c.equipe)}</span><span>${c.dates.map(dm).join(', ')}</span></div>
        </div>
      </div>`).join('') || empty('Aucun carton');
  } else {
    const rows = A.list.filter((x) => x.season === A.season && (!A.team || x.m.teamA.name === A.team || x.m.teamB.name === A.team) && (!A.onlyConf || x.conflict));
    pre = (A.onlyConf ? '<div class="adm-sel"><b>Matchs à vérifier</b><button class="adm-x" data-action="admin-conf-off" aria-label="Voir tous les matchs">✕</button></div>' : '')
      + '<button class="adm-tool" data-action="admin-add-open">+ Ajouter un match qui n\'a pas été encodé<span class="chev">›</span></button>';
    body = rows.map((x) => {
      const [a, b] = adminScore(x.m);
      const tag = x.excluded ? '<span class="adm-pill excl">exclu</span>' : x.conflict ? `<span class="adm-pill conf">${x.versions.length} versions</span>` : x.added ? '<span class="adm-pill add">ajouté</span>' : x.fixes.length ? '<span class="adm-pill fix">corrigé</span>' : '';
      return `
      <div class="adm-row adm-match click ${x.excluded ? 'excluded' : ''}" data-action="admin-edit" data-id="${esc(x.id)}">
        <span class="adm-date num">${dm(x.day)}</span>
        <div class="adm-main">
          <div class="adm-vs"><span class="${a > b ? 'win' : ''}">${badge(x.m.teamA.name)}${esc(x.m.teamA.name)}</span><b class="num">${a}-${b}</b><span class="${b > a ? 'win' : ''}">${badge(x.m.teamB.name)}${esc(x.m.teamB.name)}</span></div>
          <div class="adm-l2"><span class="ell">${esc(x.email)}</span>${tag}</div>
        </div>
        <span class="chev">›</span>
      </div>`;
    }).join('') || empty('Aucun match');
  }
  return `${top}
    <div class="adm-filters">
      ${seasons.length > 1 ? `<select class="input" data-admin="season" aria-label="Saison">${seasons.map((x) => `<option value="${x}" ${x === A.season ? 'selected' : ''}>Saison ${x.slice(0, 5)}${x.slice(7)}</option>`).join('')}</select>` : `<span class="adm-season">Saison ${A.season.slice(0, 5)}${A.season.slice(7)}</span>`}
      <select class="input" data-admin="team" aria-label="Équipe"><option value="">Toutes les équipes</option>${teams.map((t) => `<option ${t === A.team ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
    </div>
    ${A.team ? `<div class="adm-sel">${badge(A.team)}<b class="ell">${esc(A.team)}</b><button class="adm-x" data-action="admin-team" data-team="" aria-label="Revenir à toutes les équipes">✕</button></div>` : ''}
    ${kpis}
    ${(() => { const n = A.list.filter((x) => x.season === A.season && x.conflict).length;
      return n && !A.onlyConf ? `<button class="adm-alert" data-action="admin-conf"><b>${n} match${n > 1 ? 's' : ''} à vérifier</b><span>Deux arbitres n'ont pas encodé la même chose</span><span class="chev">›</span></button>` : ''; })()}
    <div class="seg adm-tabs">${tabs.map(([k, l]) => `<button data-action="admin-tab" data-v="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${A.fixesOk === false ? '<div class="adm-note warn">Corrections indisponibles : lance d\'abord admin-corrections.sql dans Supabase.</div>' : ''}
    ${pre}
    <div class="adm-list">${body}</div>
    <p class="hint adm-foot">Tous les arbitres · matchs de test et doublons exclus · numéros et fonctions seulement${tab === 'equipes' && !A.team ? ' · touche une équipe pour son détail' : ''}</p>
    <button class="btn block adm-xls" data-action="admin-xlsx">Exporter tout en Excel<small>Un onglet par tableau · toutes les saisons et toutes les équipes</small></button>`;
}

// Compte et administration réorganisés (28/12/2026)
function acInitials(n) {
  return String(n || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
}
/// Ligne cliquable façon Réglages : attrs = 'href="…"' (lien) ou 'data-action="…"' (bouton)
function acRow(attrs, title, sub = '', val = '', icon = '') {
  const tag = attrs.startsWith('href') ? 'a' : 'button';
  return `<${tag} class="rw" ${attrs}>${icon}<span class="tx">${title}${sub ? `<small>${sub}</small>` : ''}</span>${val ? `<span class="val">${val}</span>` : ''}<span class="chev" aria-hidden="true">›</span></${tag}>`;
}
const adminsState = { list: null, error: '', loading: false };
function adminHubView() {
  checkAdmin();
  const head = `<div class="topbar"><div class="side"><a class="linkbtn" href="#/compte">${ICON.back} Compte</a></div><h1>Administration</h1><div class="side right"></div></div>`;
  if (!adminState.ok) return `${head}<div class="empty">Réservé aux administrateurs généraux.</div>`;
  if (!adminState.list && !adminState.loading && !adminState.error) loadAdmin();
  const A = adminState;
  const nConf = A.list ? A.list.filter((x) => x.season === A.season && x.conflict).length : null;
  return `${head}
    <span class="hint" style="padding:0 4px">Réservé aux administrateurs généraux de HockeyMatch.</span>
    <div class="grp">
      ${acRow('data-action="admin-open"', 'Stats des arbitres', 'Matchs, cartons, buts · export Excel', '', '<span class="ic" style="background:#17663E">▤</span>')}
      ${acRow('data-action="admin-conf-open"', 'Matchs à vérifier', 'Doublons à départager', nConf === null ? '…' : String(nConf), '<span class="ic" style="background:#C93A33">⚑</span>')}
      ${acRow('href="#/admins"', 'Admins généraux', 'Lecture seule · se gère dans Supabase', adminsState.list ? String(adminsState.list.length) : '', '<span class="ic" style="background:#6B4FA3">★</span>')}
    </div>`;
}
// Page « En direct » du club : un lien permanent, déplacé du partage d'un match vers Compte (28/12/2026)
function clubPageView() {
  return `<div class="topbar"><div class="side"><a class="linkbtn" href="#/compte">${ICON.back} Compte</a></div><h1>Page En direct</h1><div class="side right"></div></div>
    <div class="panel" style="align-items:center;text-align:center">
      <b>Page « En direct » du club</b>
      <span class="hint">Elle montre tous les matchs du club partagés en ce moment (option « Afficher sur la page du club » dans Partager). Les parents la scannent une fois et l'ajoutent à leur écran d'accueil : ils retrouvent ensuite chaque match tout seuls.</span>
      <div class="qr" role="img" aria-label="QR code de la page En direct du club">${qrSvg(Sync.clubUrl())}</div>
      <div class="share-url">${esc(Sync.clubUrl())}</div>
      <div class="row2" style="width:100%">
        <button class="btn primary" data-action="share-club-copy">Copier le lien</button>
        <button class="btn outline" data-action="share-club-send">Envoyer…</button>
      </div>
    </div>
    <span class="hint" style="padding:0 4px">À mettre une fois dans le groupe WhatsApp des parents ou sur une affiche au club. Le lien ne change jamais.</span>`;
}

function adminsView() {
  checkAdmin();
  const head = `<div class="topbar"><div class="side"><a class="linkbtn" href="#/administration">${ICON.back} Admin</a></div><h1>Admins généraux</h1><div class="side right"></div></div>`;
  if (!adminState.ok) return `${head}<div class="empty">Réservé aux administrateurs généraux.</div>`;
  if (!adminsState.list && !adminsState.loading && !adminsState.error) {
    adminsState.loading = true;
    Sync.adminsList().then((l) => { adminsState.list = l || []; }).catch((e) => { adminsState.error = /function|schema cache|not find/i.test(e.message) ? 'La liste n\'est pas encore installée : lance admins-liste.sql dans Supabase.' : e.message; })
      .finally(() => { adminsState.loading = false; if (['admins', 'administration'].includes(ui.route.view)) render(); });
  }
  const rows = adminsState.error ? `<div class="rw-err">${esc(adminsState.error)}</div>`
    : !adminsState.list ? '<div class="rw"><span class="hint">Chargement…</span></div>'
      : adminsState.list.map((a) => `<div class="rw"><span class="me-av sm">${esc(acInitials(a.name || a.email))}</span><span class="tx">${esc(a.name || a.email)}<small>${esc(a.email)}${a.since ? ' · depuis le ' + new Date(a.since).toLocaleDateString('fr-BE') : ''}</small></span></div>`).join('');
  return `${head}
    <div class="grp">${rows}</div>
    <span class="hint" style="padding:0 4px">Un admin général voit les stats de tous les arbitres et peut corriger les matchs${''}. Pour en nommer ou en retirer un, passe par le SQL Editor de Supabase (table hmm_admins). Garde cette liste très courte.</span>`;
}

function accountView() {
  checkAdmin();
  const s = Sync.state;
  const pending = Sync.pendingCount();
  let body;
  if (!s.available) {
    body = `<div class="panel"><b>Synchronisation indisponible</b><span class="hint">La bibliothèque Supabase ne s'est pas chargée. L'appli fonctionne quand même sur ce téléphone.</span></div>`;
  } else if (s.user) {
    // Compte réorganisé (28/12/2026) : groupes de lignes ; l'administration a sa propre page
    let status = 'Tout est synchronisé';
    if (!s.online) status = `Hors ligne · ${pending} modification(s) en attente`;
    else if (s.syncing) status = 'Synchronisation en cours…';
    else if (pending) status = `${pending} modification(s) en attente d'envoi`;
    const who = s.user.email;
    body = `
      <div class="grp">
        <div class="me"><span class="me-av">${esc(acInitials(who))}</span>
          <div class="me-tx"><b>${esc(who)}</b><small class="st ${!s.online || pending ? 'warn' : 'ok'}">● ${esc(status)}</small></div>
          <button class="linkbtn me-sync" data-action="sync-now">Synchroniser</button></div>
        ${s.lastError ? `<div class="rw-err">${esc(s.lastError)}</div>` : ''}
        ${acRow('data-action="ask-password"', 'Mot de passe')}
      </div>
      ${adminState.ok ? `<div class="section-title">Administration</div>
      <div class="grp">${acRow('href="#/administration"', 'Administration générale', 'Stats des arbitres, matchs à vérifier, admins', '', '<span class="ic" style="background:#1D4F91">★</span>')}</div>` : ''}
      <div class="hint" style="padding:0 4px">Tes matchs sont sauvegardés en ligne et retrouvés sur un autre téléphone en te connectant avec le même compte.</div>`;
  } else {
    body = `
      <div class="panel">
        <label class="hint" for="acc-email">E-mail</label>
        <input class="input" id="acc-email" type="email" autocomplete="username" inputmode="email" autocapitalize="off" value="${esc(ui.accEmail || '')}">
        <label class="hint" for="acc-pass">Mot de passe</label>
        <input class="input" id="acc-pass" type="password" autocomplete="current-password">
        <span class="hint" id="acc-msg" style="color:var(--red-text)"></span>
      </div>
      <button class="btn primary block" data-action="login">Se connecter</button>
      <div class="panel">
        <b>Pas encore de compte ?</b>
        <span class="hint">Remplis ton e-mail et un mot de passe de 8 caractères minimum ci-dessus, ajoute le code du club, puis crée ton compte.</span>
        <label class="hint" for="acc-code">Code du club</label>
        <input class="input" id="acc-code" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(ui.accCode || '')}">
        <button class="btn outline block" data-action="signup">Créer un compte</button>
        <span class="hint">Pas de code ? <a href="mailto:hockeymatchapp@icloud.com?subject=${encodeURIComponent('Demande de code HockeyMatch')}">Demande-le à hockeymatchapp@icloud.com</a></span>
      </div>
      <div class="hint" style="padding:0 4px">Le compte sert à sauvegarder tes matchs en ligne et à les partager avec les parents. Les parents n'ont pas besoin de compte. Sans compte, l'appli marche sur ce téléphone.</div>`;
  }
  return `
    <div class="topbar">
      <div class="side"><a class="linkbtn" href="#/">${ICON.back} Matchs</a></div>
      <h1>Compte et réglages</h1>
      <div class="side right"></div>
    </div>
    ${body}
    ${s.available && s.user ? `<div class="section-title">Pour les parents</div>
    <div class="grp">${acRow('href="#/page-club"', 'Page « En direct » du club', 'Tous les matchs du club en direct · à donner une fois aux parents', '', '<span class="ic" style="background:#C93A33">●</span>')}</div>` : ''}
    ${namesSection()}
    <div class="section-title">Réglages</div>
    <div class="panel" style="padding:0;gap:0">
      <button class="toggle-row" data-action="toggle-countdown" role="switch" aria-checked="${prefs.countdown}">
        <span>Chrono en décompte<small class="hint" style="display:block;font-weight:500">${prefs.countdown ? 'Affiche le temps restant (15:00 → 00:00)' : 'Affiche le temps écoulé (00:00 → 15:00)'}</small></span>
        <span class="switch ${prefs.countdown ? 'on' : ''}"></span>
      </button>
    </div>
    <div class="hint" style="padding:0 4px">Les parents voient le chrono de la même façon que toi. Les temps de la timeline et du rapport restent en temps écoulé.</div>
    <div class="section-title">Aide et confidentialité</div>
    <div class="grp">
      ${acRow('href="aide.html"', "Mode d'emploi", 'Arbitrer, partager, page des parents, tableau iPad')}
      ${acRow('href="confidentialite.html"', 'Tes données et celles des joueurs', 'Ce qui est enregistré, où, et combien de temps')}
    </div>
    <div class="hint" style="padding:0 4px">Les noms des joueurs restent sur ce téléphone. Les matchs sont effacés 12 mois après leur date.</div>
    ${s.available && s.user ? `
    <div class="grp"><button class="rw out" data-action="logout">Se déconnecter</button></div>
    <button class="linkbtn del-link" data-action="ask-delete-account">Supprimer mon compte</button>` : ''}
    <div class="hint app-version" id="app-version">${versionLabel()}</div>`;
}

function namesSection() {
  const st = namesStatus();
  const when = st.backupAt ? new Date(st.backupAt).toLocaleDateString('fr-BE', { day: 'numeric', month: 'short' }) : 'jamais';
  const warn = st.count && st.unsaved
    ? `<div class="names-warn">${st.unsaved} nom${st.unsaved > 1 ? 's' : ''} ${st.backupAt ? `ajouté${st.unsaved > 1 ? 's' : ''} ou modifié${st.unsaved > 1 ? 's' : ''} depuis la dernière sauvegarde` : 'pas encore sauvegardé' + (st.unsaved > 1 ? 's' : '')}</div>`
    : '';
  return `
    <div class="section-title">Noms des joueurs</div>
    <div class="panel">
      <div class="kv"><span>Sur ce téléphone</span><b>${st.count} nom${st.count > 1 ? 's' : ''} · ${st.teamCount} équipe${st.teamCount > 1 ? 's' : ''}</b></div>
      <div class="kv"><span>Dernière sauvegarde</span><span>${esc(when)}</span></div>
      ${warn}
      <button class="btn primary block" data-action="names-export" ${st.count ? '' : 'disabled'}>Exporter les noms</button>
      <button class="btn outline block" data-action="names-import">Importer un fichier</button>
      <input type="file" id="names-file" accept=".json,application/json" hidden>
      <span class="hint">Les noms ne partent jamais en ligne. Garde le fichier dans ton iCloud pour les retrouver sur un autre téléphone. Il contient des noms d'enfants : garde-le pour toi.</span>
    </div>`;
}

function namesImportSheet(s) {
  const p = s.plan;
  const rows = p.teams.map((t) => `<div class="kv"><span>${esc(t.team)}</span><b>${t.added ? `${t.added} nouveau${t.added > 1 ? 'x' : ''}` : 'déjà là'}${t.same ? ` · ${t.same} identique${t.same > 1 ? 's' : ''}` : ''}</b></div>`).join('');
  const conflicts = p.conflicts.map((c) => {
    const id = `${c.key}#${c.number}`;
    const take = s.take.has(id);
    return `
      <div class="panel conflict">
        <b>${esc(c.team)} · n° ${c.number}</b>
        <div class="kv"><span>Sur le téléphone</span><span>${esc(c.local)}</span></div>
        <div class="kv"><span>Dans le fichier</span><span>${esc(c.file)}</span></div>
        <div class="seg" role="group" aria-label="Nom à garder pour le numéro ${c.number}">
          <button data-action="names-pick" data-id="${esc(id)}" data-v="local" class="${take ? '' : 'on'}">Garder ${esc(c.local)}</button>
          <button data-action="names-pick" data-id="${esc(id)}" data-v="file" class="${take ? 'on' : ''}">Prendre ${esc(c.file)}</button>
        </div>
      </div>`;
  }).join('');
  return `
    <div class="topbar">
      <div class="side"><button class="linkbtn" data-action="close-sheet">Annuler</button></div>
      <h1>Importer</h1>
      <div class="side right"><button class="linkbtn bold" data-action="names-apply">Appliquer</button></div>
    </div>
    <div class="panel">
      <span class="hint">${esc(s.fileName)}${s.file.exportedAt ? ' · exporté le ' + esc(new Date(s.file.exportedAt).toLocaleDateString('fr-BE')) : ''}</span>
      ${rows}
    </div>
    ${p.conflicts.length ? `<div class="section-title">${p.conflicts.length} conflit${p.conflicts.length > 1 ? 's' : ''}</div>${conflicts}` : ''}
    <div class="hint" style="padding:0 4px">Les noms déjà présents ne sont pas remplacés sans ton choix. Les numéros sans nom reçoivent celui du fichier.</div>`;
}

async function exportNames() {
  const st = namesStatus();
  if (!st.count) return;
  const data = M.namesExport(st.teams);
  const day = new Date().toISOString().slice(0, 10);
  const file = new File([JSON.stringify(data, null, 2)], `HockeyMatch-noms-${day}.json`, { type: 'application/json' });
  const done = () => {
    writeJSON(BACKUP_KEY, { at: Date.now(), sig: M.namesSignature(st.teams) });
    render();
  };
  // Téléphone et tablette : feuille de partage (« Enregistrer dans Fichiers »).
  // Ordinateur : téléchargement direct, la feuille de partage du Mac ne propose pas d'enregistrer.
  const touch = window.matchMedia?.('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Noms des joueurs HockeyMatch' });
      done();
      toast('Noms exportés');
    } catch (e) {
      if (e?.name !== 'AbortError') toast('Export impossible sur ce navigateur');
    }
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  done();
  toast('Fichier enregistré dans Téléchargements');
}

async function readNamesFile(f) {
  try {
    const text = await f.text();
    const file = M.parseNamesFile(text);
    const plan = M.planNamesImport(file, M.namesOnDevice(matches));
    ui.sheet = { kind: 'names-import', file, plan, fileName: f.name, take: new Set() };
    renderSheet();
  } catch (err) {
    toast(err?.message || 'Fichier illisible');
  }
}

// Numéro de version affiché en bas de l'écran Compte.
// À changer à chaque mise en ligne, en même temps que CACHE dans sw.js (même numéro).
const APP_VERSION = 69;
function versionLabel() {
  return `HockeyMatch Web · version ${APP_VERSION}`;
}

async function accountSubmit(mode) {
  const email = document.getElementById('acc-email')?.value || '';
  const pass = document.getElementById('acc-pass')?.value || '';
  const code = (document.getElementById('acc-code')?.value || '').trim();
  const msg = document.getElementById('acc-msg');
  ui.accEmail = email;
  ui.accCode = code;
  // 8 caractères minimum pour un nouveau compte ; les comptes créés avant (6 caractères) se connectent toujours
  if (!email.includes('@') || !pass) {
    msg.textContent = 'Indique ton e-mail et ton mot de passe.';
    return;
  }
  if (mode === 'up' && pass.length < 8) {
    msg.textContent = 'Pour un nouveau compte, le mot de passe doit contenir au moins 8 caractères.';
    return;
  }
  if (mode === 'up' && !code) {
    msg.textContent = 'Indique le code du club pour créer un compte.';
    return;
  }
  msg.textContent = mode === 'in' ? 'Connexion…' : 'Création du compte…';
  try {
    if (mode === 'in') {
      await Sync.signIn(email, pass);
      toast('Connecté');
      const back = ui.afterLogin;
      ui.afterLogin = null;
      go(back || '#/compte');
    } else {
      const needsConfirm = await Sync.signUp(email, pass, code);
      msg.style.color = 'var(--green-dark)';
      msg.textContent = needsConfirm
        ? "Compte créé. Ouvre l'e-mail de confirmation, clique sur le lien, puis reviens ici et connecte-toi."
        : 'Compte créé et connecté.';
      if (!needsConfirm) render();
    }
  } catch (err) {
    msg.style.color = 'var(--red-text)';
    msg.textContent = err.message;
  }
}

// MARK: - Écran Match en direct

function syncPill(m) {
  const s = Sync.state;
  if (!s.available || !s.user) return '<span class="pill local">Sur cet appareil</span>';
  if (!s.online) return '<span class="pill warn">Hors ligne</span>';
  if (m.share?.enabled) {
    const n = s.viewers;
    const who = n === 0 ? '' : ` · ${n} ${n > 1 ? 'suivent' : 'suit'}`;
    return `<span class="pill live"><span class="dot"></span>En direct${who}</span>`;
  }
  if (Sync.pendingCount() || s.syncing) return '<span class="pill local">Synchro…</span>';
  return '<span class="pill ok">Synchronisé</span>';
}

function refreshSyncUi() {
  if (ui.route.view === 'live') {
    const m = currentMatch();
    const el = document.getElementById('sync-pill');
    if (m && el) el.innerHTML = syncPill(m);
    if (ui.sheet?.kind === 'share') {
      const v = document.getElementById('share-viewers');
      if (v) v.textContent = viewersLabel();
    }
  } else if (ui.route.view === 'home') {
    const el = document.getElementById('home-sync');
    if (el) el.innerHTML = homeSyncNote();
  } else if (ui.route.view === 'account') {
    // Ne pas effacer un champ en cours de saisie
    const typing = document.activeElement && document.activeElement.tagName === 'INPUT';
    if (!typing) app.innerHTML = accountView();
  }
}

function viewersLabel() {
  const n = Sync.state.viewers;
  if (!Sync.state.liveJoined) return 'Connexion au direct…';
  return n === 0 ? 'Personne ne suit encore ce match' : `${n} personne${n > 1 ? 's suivent' : ' suit'} ce match`;
}

function qrSvg(text) {
  if (typeof window.qrcode !== 'function') return '';
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
}

function liveView(m) {
  const finished = M.isMatchFinished(m);
  const last = M.isLastPeriod(m);
  const fmt = M.formatOf(m);
  const sub = [`${fmt.indoor ? 'Indoor' : 'Outdoor'} ${fmt.label}`, m.info?.pool ? m.info.pool.replace(/^(.*?) (Indoor|Outdoor) - /, '$1 ').replace(/ - /g, ' ') : ''].filter(Boolean).join(' · ');
  return `
    <div class="topbar">
      <div class="side"><a class="iconbtn" href="#/" aria-label="Retour aux matchs">${ICON.back}</a></div>
      <span id="sync-pill" class="lv-status">${syncPill(m)}</span>
      <div class="side right">
        <button class="iconbtn lock-btn ${ui.locked ? 'on' : ''}" type="button" data-action="lock-help" aria-label="${ui.locked ? 'Écran verrouillé' : 'Verrouiller : garder le doigt deux secondes n\'importe où'}" aria-pressed="${!!ui.locked}">${ui.locked ? ICON.lockOn : ICON.lock}</button>
        <button class="iconbtn" data-action="edit-match" aria-label="Modifier le match (équipes, joueurs, noms)">${ICON.pencil}</button>
        <button class="iconbtn" data-action="share-match" aria-label="Partager le match">${ICON.share}</button>
      </div>
    </div>

    ${M.isOnBreak(m) ? breakBlock(m) : `<div class="lv-clock">
      <div class="lv-clock-top"><span class="lv-period">${M.periodLabel(m)}</span><span class="lv-sub">${esc(sub)}</span></div>
      <span class="lv-time num" id="clock">${clockText(m)}</span>
      <div class="lv-controls">
        <button class="lv-c-small" data-action="sec" data-d="-10" aria-label="Retirer 10 secondes">-10</button>
        <button class="lv-c-main" data-action="toggle-clock" ${finished ? 'disabled' : ''}>${m.clockIsRunning ? 'Pause' : 'Start'}</button>
        <button class="lv-c-next" data-action="next-period" ${last ? 'disabled' : ''}>${last ? 'Fin' : 'Période +'}</button>
        <button class="lv-c-small" data-action="sec" data-d="10" aria-label="Ajouter 10 secondes">+10</button>
      </div>
    </div>`}

    ${finished ? '<div class="banner-finished">Match terminé</div>' : ''}

    <div class="lv-pc" id="pc-banner" hidden>
      <span class="lv-pc-label">PC</span>
      <span class="lv-pc-team" id="pc-team"></span>
      <span class="lv-pc-sec num" id="pc-text"></span>
      <button data-action="pc-close" aria-label="Fermer le chrono PC">✕</button>
    </div>

    <div class="lv-teams">
      ${teamColumn(m, 'A')}
      ${teamColumn(m, 'B')}
    </div>

    <div class="lv-links">
      <button data-action="timeline">Timeline</button>
      <button data-action="report">Rapport</button>
      <button class="danger" data-action="undo-ask">Annuler le dernier</button>
    </div>
    ${ui.locked ? lockBar() : ''}
  `;
}

function teamColumn(m, key) {
  const c = Colors.teamColor(m, key);
  const team = key === 'A' ? m.teamA : m.teamB;
  const short = Colors.clubOf(team.name) || team.name;
  return `
    <div class="lv-col" style="--team:${c};--team-tint:${Colors.tint(c, 0.9)}">
      <div id="team-info-${key}"></div>
      <button class="lv-gk ${M.gkIsOut(m, team.id) ? 'on' : ''}" data-action="gk" data-team="${key}">${M.gkIsOut(m, team.id) ? 'Gardien rentré' : 'Gardien sorti'}</button>
      <div class="lv-spacer"></div>
      <button class="lv-goal" data-action="goal" data-team="${key}" aria-label="But ${esc(short)}">BUT</button>
      <div class="lv-pair">
        <button class="lv-act" data-action="team-direct" data-type="penaltyCorner" data-team="${key}" aria-label="Penalty corner ${esc(short)}">PC</button>
        <button class="lv-act" data-action="team-direct" data-type="stroke" data-team="${key}" aria-label="Stroke ${esc(short)}">Stroke</button>
      </div>
      <button class="lv-act" data-action="card" data-team="${key}" aria-label="Carton ${esc(short)}">Carton</button>
    </div>`;
}

function teamInfoHtml(m, key, now) {
  const team = key === 'A' ? m.teamA : m.teamB;
  const score = M.currentScore(m)[key.toLowerCase()];
  const pcs = M.currentPCs(m)[key.toLowerCase()];
  const str = M.currentStrokes(m)[key.toLowerCase()];
  const goals = M.goalHistory(m, team.id);
  const visible = goals.slice(-3);
  const hidden = goals.length - visible.length;
  const logo = key === 'A' ? m.info?.logoA : m.info?.logoB;
  const susp = M.activeSuspensions(m, now).filter((x) => x.teamId === team.id).map((x) => {
    const cls = x.type === 'cardGreen' ? 'cb-green' : x.type === 'cardYellow' ? 'cb-yellow' : 'cb-red';
    const rem = x.remainingSeconds == null ? '∞' : M.formatMMSS(x.remainingSeconds);
    return `<div class="cardbadge ${cls}"><span class="chip"></span><b>${esc(M.whoLabel(m, x))}</b><span class="rem num">${rem}</span></div>`;
  }).join('');
  return `
    <div class="lv-card">
      <span class="lv-name">${logoImg(logo, 'logo md', team.name)}${esc(team.name)}</span>
      ${M.gkIsOut(m, team.id) ? '<span class="lv-nogk">Sans gardien</span>' : ''}
      <span class="lv-score num">${score}</span>
      ${hidden > 0 ? `<span class="lv-more">+${hidden} but${hidden > 1 ? 's' : ''} (Timeline)</span>` : ''}
      ${visible.map((g) => `<div class="lv-goalrow"><span class="num">${esc(g.timeLabel)}</span><span class="lv-scorer">${Report.ballIcon(g.origin)}${g.scorerLabel === '—' ? '<b class="lv-missing">#?</b>' : `<b>${esc(g.scorerLabel)}</b>`}</span></div>`).join('')}
      <div class="lv-stats"><span>PC <b class="num">${pcs}</b></span><span>Stroke <b class="num">${str}</b></span></div>
    </div>
    ${susp ? `<div class="lv-susp">${susp}</div>` : ''}`;
}

// Mise à jour légère (toutes les 250 ms) : on ne remplace jamais les boutons ici,
// sinon un tap en cours peut être perdu.
function shareTargetUrl(token) {
  return ui.shareTarget === 'board' ? Sync.boardUrl(token) : Sync.shareUrl(token);
}

function breakText(m, now = Date.now()) {
  const r = M.breakRemaining(m, now);
  return r >= 0 ? M.formatMMSS(r) : '+' + M.formatMMSS(-r);
}

function breakBlock(m) {
  const over = M.breakRemaining(m) < 0;
  const next = M.nextPeriodLabel(m);
  const total = M.breakSecondsAfter(m, m.breakAfter ?? m.clockPeriodIndex);
  return `
    <div class="lv-clock lv-break ${over ? 'over' : ''}" id="break-block">
      <div class="lv-clock-top"><span class="lv-period">${M.breakLabel(m).toUpperCase()}</span><span class="lv-sub">après ${M.periodLabelFromIndex(m, m.breakAfter ?? m.clockPeriodIndex)} · ${M.formatMMSS(total)} prévues</span></div>
      <span class="lv-time num" id="break-time">${breakText(m)}</span>
      <span class="lv-break-hint" id="break-hint">${over ? 'Pause dépassée' : 'avant la reprise'}</span>
      <div class="lv-controls">
        <button class="lv-c-small" data-action="break-plus" aria-label="Ajouter une minute de pause">+1 min</button>
        <button class="lv-c-main" data-action="break-start">Démarrer ${next}</button>
        <button class="lv-c-small" data-action="break-stop" aria-label="Arrêter le décompte de la pause">Stop</button>
      </div>
    </div>`;
}

function updateLiveDynamic(m, now) {
  const bt = document.getElementById('break-time');
  if (bt) {
    bt.textContent = breakText(m, now);
    const over = M.breakRemaining(m, now) < 0;
    document.getElementById('break-block')?.classList.toggle('over', over);
    const hint = document.getElementById('break-hint');
    if (hint) hint.textContent = over ? 'Pause dépassée' : 'avant la reprise';
  }

  const clock = document.getElementById('clock');
  if (clock) clock.textContent = clockText(m, now);

  const banner = document.getElementById('pc-banner');
  if (banner) {
    const remaining = ui.pcEnd ? Math.ceil((ui.pcEnd - now) / 1000) : 0;
    if (remaining > 0) {
      banner.hidden = false;
      document.getElementById('pc-text').textContent = `${remaining} s`;
      document.getElementById('pc-team').textContent = ui.pcTeam || '';
    } else {
      ui.pcEnd = null;
      banner.hidden = true;
    }
  }

  for (const key of ['A', 'B']) {
    const el = document.getElementById('team-info-' + key);
    if (!el) continue;
    const html = teamInfoHtml(m, key, now);
    if (html !== ui['lastInfo' + key]) {
      el.innerHTML = html;
      ui['lastInfo' + key] = html;
    }
  }
}

function tick() {
  const m = currentMatch();
  if (!m) return;
  const now = Date.now();

  if (M.clampPeriodEnd(m, now)) {
    if (M.startBreak(m, now)) { ui.breakSoonAlerted = false; ui.breakEndAlerted = false; }
    commit(m);
    if (!ui.periodAlerted) {
      ui.periodAlerted = true;
      Alerts.periodEnd();
      if (M.isLastPeriod(m)) ui.sheet = { kind: 'end' };
    }
    render();
    return;
  }

  if (M.isOnBreak(m)) {
    const r = M.breakRemaining(m, now);
    if (r <= 30 && r > 0 && !ui.breakSoonAlerted) { ui.breakSoonAlerted = true; Alerts.breakSoon(); }
    if (r <= 0 && !ui.breakEndAlerted) { ui.breakSoonAlerted = true; ui.breakEndAlerted = true; Alerts.breakEnd(); }
  }

  // Fin de suspension (vert / jaune)
  const ended = [];
  for (const id of M.finishedTimedCardIds(m, now)) {
    if (!ui.alertedCards.has(id)) {
      ui.alertedCards.add(id);
      ended.push(id);
    }
  }
  if (ended.length) Alerts.cardEnd(ended);

  updateLiveDynamic(m, now);
}

function enterLive() {
  const m = currentMatch();
  if (!m) return;
  ui.pcEnd = null;
  ui.periodAlerted = false;
  ui.breakSoonAlerted = M.isOnBreak(m) && M.breakRemaining(m) <= 30;
  ui.breakEndAlerted = M.isOnBreak(m) && M.breakRemaining(m) <= 0;
  ui.alertedCards = new Set(M.finishedTimedCardIds(m)); // pas d'alerte pour les cartons déjà terminés
  clearInterval(ui.tickTimer);
  ui.tickTimer = setInterval(tick, 250);
  keepScreenOn();
  if (m.share?.enabled) Sync.openLive(m.share.token);
  tick();
}

function leaveLive() {
  clearInterval(ui.tickTimer);
  ui.tickTimer = null;
  releaseScreen();
  if (ui.pcEnd) {
    // Le chrono PC s'arrête en quittant l'écran : on prévient les parents
    ui.pcEnd = null;
    const m = currentMatch();
    if (m?.share?.enabled) Sync.matchChanged(m, { dataChanged: false });
  }
  Sync.closeLive();
}

// MARK: - Feuilles (sheets)

/// Grands boutons joueurs (3 colonnes) aux couleurs de l'équipe.
function bigPlayerGrid(m, key, action, extraAttrs = '', selectedId = null) {
  const team = key === 'A' ? m.teamA : m.teamB;
  const c = Colors.teamColor(m, key);
  return `<div class="bigplayers" style="--team:${c}">
    ${[...team.players].sort((a, b) => a.number - b.number).map((p) => {
      const tags = [p.isCaptain ? 'C' : '', p.isGK ? 'GK' : ''].filter(Boolean).map((t) => `<b class="tag">${t}</b>`).join('');
      return `<button class="bp ${selectedId && p.id === selectedId ? 'sel' : ''}" data-action="${action}" data-id="${esc(p.id)}" ${extraAttrs}>
        <span class="n">${p.number}</span><span class="s">${esc(p.name || '')}${tags}</span>
      </button>`;
    }).join('')}
  </div>`;
}

// MARK: - Timeline et rapport (V4, 14/12/2026)

const EV_COLORS = Report.EV_COLORS;
const rpBadge = Report.rpBadge;

function timelineSheetBody(m) {
  const showAll = !!ui.timelineAll;
  const cA = Colors.teamColor(m, 'A'), cB = Colors.teamColor(m, 'B');
  const scoreAfter = new Map(M.goalsWithScore(m).map((g) => [g.e.id, g.score]));
  const hiddenCount = m.events.filter((e) => e.type !== 'periodStart' && (!M.isValidEvent(e) || e.type === 'matchEdit')).length;
  const show = (e) => {
    if (e.type === 'periodStart') return false;
    if (!M.isValidEvent(e) || e.type === 'matchEdit') return showAll;
    return true;
  };
  const evs = M.sortedEventsOldestFirst(m).filter(show);
  const started = new Set(m.events.filter((e) => e.type === 'periodStart').map((e) => e.periodIndex));
  const perScore = M.scorePerPeriod(m);
  const periods = [];
  for (let i = 0; i < M.totalPeriods(m); i++) {
    const list = evs.filter((e) => e.periodIndex === i);
    if (list.length || started.has(i)) periods.push({ i, list });
  }

  const row = (e) => {
    const valid = M.isValidEvent(e);
    const mk = M.editMark(e);
    const time = `<span class="t num">${esc(M.formatMMSS(e.secondsIntoPeriod))}${mk ? `<small class="tl-mk">${mk}</small>` : ''}</span>`;
    if (!e.teamId) {
      const note = e.type === 'matchEdit' && e.note ? ` (${e.note})` : '';
      return `<div class="tv mid"><span class="what">${esc(M.eventTitle(e) + note)}</span>${time}<span></span></div>`;
    }
    const side = e.teamId === m.teamA.id ? 'A' : 'B';
    const color = side === 'A' ? cA : cB;
    const who = e.staff ? M.staffFull(e) : M.playerLabel(m, e.teamId, e.playerId);
    let mark = '', text = '';
    if (e.type === 'goal') {
      mark = valid ? `<span class="tl-sc" style="background:${color}">${scoreAfter.get(e.id) || ''}</span>` : '<span class="tl-tag">But</span>';
      text = Report.ballIcon(e.origin) + (who ? esc(who) : (valid ? `<button class="tl-missing" data-action="attach-scorer" data-id="${esc(e.id)}">#?</button>` : '#?'));
    } else if (M.CARD_TYPES.includes(e.type)) {
      mark = `<span class="tl-card" style="background:${EV_COLORS[e.type]}"></span>`;
      const kind = { cardGreen: 'Vert', cardYellow: 'Jaune', cardRed: 'Rouge' }[e.type];
      const dur = e.type === 'cardRed' ? '' : ' ' + M.minutesLabel(M.cardDuration(m, e));
      text = `${kind}${dur}${who ? `<small>${esc(who)}</small>` : ''}`;
    } else if (e.type === 'penaltyCorner') {
      mark = '<span class="tl-pc">PC</span>';
    } else if (e.type === 'stroke') {
      mark = '<span class="tl-pc">Stroke</span>';
      if (who) text = esc(who);
    } else if (M.GK_TYPES.includes(e.type)) {
      mark = '<span class="tl-pc gk">GK</span>';
      text = e.type === 'gkOut' ? 'Gardien sorti' : 'Gardien rentré';
    } else {
      text = esc(M.eventTitle(e));
    }
    const cell = `<span class="ev ${side === 'B' ? 'rt' : ''}">${mark}${text ? `<span class="what">${text}</span>` : ''}</span>`;
    // Corrections (15/12/2026) : toucher une ligne ouvre la fenêtre de correction (ou « Rétablir » si annulée)
    const editable = M.EDITABLE_TYPES.includes(e.type);
    const attrs = editable ? ` data-action="ev-open" data-id="${esc(e.id)}" role="button"` : '';
    const cls = ['tv', valid ? '' : 'void', editable ? 'tap' : '', ui.flashId === e.id ? 'flash' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}"${attrs}>${side === 'A' ? cell : '<span></span>'}${time}${side === 'B' ? cell : '<span></span>'}${editable ? '<span class="tl-chev" aria-hidden="true">›</span>' : ''}</div>`;
  };

  const score = M.currentScore(m);
  const blocks = periods.reverse().map(({ i, list }) => `
    <div class="tl-ph"><span>${esc(M.periodLabelFromIndex(m, i))}</span><span class="num">${perScore[i].a} - ${perScore[i].b}</span></div>
    ${list.length ? list.slice().reverse().map(row).join('') : '<div class="tv mid"><span class="what hint">Aucun événement</span></div>'}`).join('');
  const shortA = Colors.clubOf(m.teamA.name) || m.teamA.name;
  const shortB = Colors.clubOf(m.teamB.name) || m.teamB.name;
  return `
    <div class="topbar">
      <div class="side"></div>
      <h1>Timeline</h1>
      <div class="side right"><button class="linkbtn bold" data-action="close-sheet">OK</button></div>
    </div>
    <div class="tl2">
      <div class="tl-head"><span class="tl-tm" style="color:${cA}">${rpBadge(m.info?.logoA, m.teamA.name, cA)}${esc(shortA)}</span><span class="num">${score.a} - ${score.b}</span><span class="tl-tm rt" style="color:${cB}">${esc(shortB)}${rpBadge(m.info?.logoB, m.teamB.name, cB)}</span></div>
      <button class="tl-add" data-action="ev-add">+ Ajouter un événement oublié</button>
      ${blocks || '<div class="tv mid"><span class="what hint">Le match n\'a pas commencé</span></div>'}
      ${blocks ? '<div class="tl-hint">Touche un événement pour le corriger</div>' : ''}
      ${hiddenCount ? `<button class="tl-toggle" data-action="timeline-all">${showAll ? 'Cacher' : 'Voir'} les annulations et modifications (${hiddenCount})</button>` : ''}
    </div>`;
}

// MARK: - Corriger / ajouter un événement (15/12/2026)

const EV_TYPE_LABEL = { goal: 'But', penaltyCorner: 'PC', stroke: 'Stroke', cardGreen: 'Vert', cardYellow: 'Jaune', cardRed: 'Rouge' };

function evEditBody(m) {
  const s = ui.sheet;
  const e = s.eventId ? m.events.find((x) => x.id === s.eventId) : null;
  const isNew = !e;
  const voided = e && !M.isValidEvent(e);
  const team = s.team === 'A' ? m.teamA : m.teamB;
  const color = Colors.teamColor(m, s.team);
  const title = isNew ? 'Ajouter' : `${EV_TYPE_LABEL[e.type]} · ${M.eventTimeLabel(m, e)}`;
  const top = `
    <div class="topbar">
      <div class="side"><button class="linkbtn" data-action="ev-close">Fermer</button></div>
      <h1>${esc(title)}</h1>
      <div class="side right"></div>
    </div>`;

  if (voided) {
    const who = M.whoLabel(m, e);
    return `${top}
      <div class="ev-void">
        <b>${esc(M.eventTitle(e))} annulé</b>
        <span>${esc(Colors.clubOf(team.name) || team.name)}${who ? ' ' + esc(who) : ''} · ${esc(M.eventTimeLabel(m, e))}</span>
      </div>
      <button class="btn primary block" data-action="ev-restore">Rétablir</button>
      ${evHistoryHtml(m, e)}`;
  }

  const types = M.EDITABLE_TYPES.map((t) => {
    const chip = EV_COLORS[t] ? `<span class="tl-card" style="background:${EV_COLORS[t]}"></span>` : '';
    return `<button class="${s.type === t ? 'on' : ''}" data-action="ev-type" data-v="${t}">${chip}${EV_TYPE_LABEL[t]}</button>`;
  }).join('');
  const players = [...team.players].sort((a, b) => a.number - b.number).map((p) =>
    `<button class="${s.playerId === p.id ? 'on' : ''}" data-action="ev-player" data-id="${esc(p.id)}"><span class="num">${p.number}</span>${p.name ? `<small>${esc(p.name)}</small>` : ''}</button>`).join('');
  const noPlayer = s.type === 'goal' ? 'Buteur inconnu' : 'Sans joueur';
  const fmt = M.formatOf(m);
  let dur = '';
  if (s.type === 'cardYellow') {
    dur = `<div class="panel stepper">
      <span class="val">Durée du jaune : <b class="num">${M.formatMMSS(s.duration)}</b></span>
      <span class="ctrl"><button data-action="ev-dur" data-d="-30" aria-label="Moins 30 secondes">−</button><button data-action="ev-dur" data-d="30" aria-label="Plus 30 secondes">+</button></span>
    </div>`;
  } else if (s.type === 'cardGreen') {
    dur = `<div class="hint">Durée du vert : ${M.formatMMSS(fmt.green)} (fixée par le format du match)</div>`;
  }
  const maxP = Math.min(m.clockPeriodIndex, M.totalPeriods(m) - 1);
  const live = e && M.CARD_TYPES.includes(e.type) && M.activeSuspensions(m).some((x) => x.eventId === e.id || x.id === e.id);
  const verb = { goal: 'le but', penaltyCorner: 'le PC', stroke: 'le stroke', cardGreen: 'le carton', cardYellow: 'le carton', cardRed: 'le carton' }[s.type];
  return `${top}
    <div class="ev-form">
      <div class="ev-l">Quoi</div>
      <div class="ev-types">${types}</div>
      ${dur}
      <div class="ev-l">Équipe</div>
      <div class="seg">
        <button class="${s.team === 'A' ? 'on' : ''}" data-action="ev-team" data-team="A">${esc(m.teamA.name)}</button>
        <button class="${s.team === 'B' ? 'on' : ''}" data-action="ev-team" data-team="B">${esc(m.teamB.name)}</button>
      </div>
      <div class="ev-l">${s.type === 'goal' ? 'Buteur' : 'Joueur'}${s.type === 'penaltyCorner' ? ' (facultatif)' : ''}</div>
      <div class="ev-players" style="--team:${color}">${players}<button class="wide ${s.playerId ? '' : 'on'}" data-action="ev-player" data-id="">${noPlayer}</button></div>
      <div class="ev-l">Moment</div>
      <div class="ev-moment">
        <div class="ev-box">
          <button data-action="ev-period" data-d="-1" aria-label="Période précédente" ${s.period <= 0 ? 'disabled' : ''}>‹</button>
          <b class="num">${esc(M.periodLabelFromIndex(m, s.period))}</b>
          <button data-action="ev-period" data-d="1" aria-label="Période suivante" ${s.period >= maxP ? 'disabled' : ''}>›</button>
        </div>
        <div class="ev-box grow">
          <button class="ev-step" data-step="-1" aria-label="Moins une seconde">−</button>
          <input id="ev-time" class="num" inputmode="numeric" value="${M.formatMMSS(s.sec)}" aria-label="Temps écoulé dans la période">
          <button class="ev-step" data-step="1" aria-label="Plus une seconde">+</button>
        </div>
      </div>
      <div class="hint" id="ev-time-hint">${evTimeHint(m)}</div>
      ${live ? '<div class="ev-warn">Carton en cours : le temps restant change aussi chez les parents et sur le tableau.</div>' : ''}
    </div>
    <button class="btn primary block" data-action="ev-save">${isNew ? `Ajouter ${verb}` : 'Enregistrer'}</button>
    ${isNew ? '' : `<button class="btn block ev-cancel" data-action="ev-void">Annuler ${verb}</button>`}
    ${evHistoryHtml(m, e)}`;
}

function evSnapText(m, x) {
  const team = x.teamId === m.teamB.id ? m.teamB : m.teamA;
  const who = M.whoLabel(m, x);
  const dur = x.type === 'cardYellow' && x.durationSeconds ? ' ' + M.minutesLabel(x.durationSeconds) : '';
  return `${EV_TYPE_LABEL[x.type] || x.type}${dur} ${Colors.clubOf(team.name) || team.name}${who ? ' ' + who : ''} · ${M.periodLabelFromIndex(m, x.periodIndex)} ${M.formatMMSS(x.secondsIntoPeriod)}`;
}

/// Historique des corrections, le plus récent en haut.
function evHistoryHtml(m, e) {
  const h = (e?.history || []).slice().reverse();
  if (!h.length) return '';
  const hour = (t) => new Date(t).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' });
  const line = (x) => {
    if (x.action === 'added') return 'Ajouté après coup';
    if (x.action === 'voided') return 'Annulé';
    if (x.action === 'restored') return 'Rétabli';
    return `Corrigé · avant : ${esc(evSnapText(m, x.from))}`;
  };
  return `<div class="ev-hist"><div class="ev-l">Corrections</div>${h.map((x) => `<div><span class="num">${hour(x.at)}</span>${line(x)}</div>`).join('')}</div>`;
}

/// « Temps écoulé · chrono : 03:04 restant » (le chrono de l'arbitre est souvent en décompte).
function evTimeHint(m) {
  const s = ui.sheet;
  const left = M.periodDuration(m) - s.sec;
  return `Temps écoulé dans la période${prefs.countdown ? ` · chrono : ${M.formatMMSS(left)} restant` : ''}`;
}

/// « 756 », « 7:56 », « 07.56 » -> 476 secondes
function parseMMSS(txt) {
  const t = String(txt).trim();
  let mm, ss;
  const parts = t.split(/[^0-9]+/).filter(Boolean);
  if (parts.length >= 2) { mm = +parts[0]; ss = +parts[1]; }
  else if (parts.length === 1) {
    const d = parts[0];
    if (d.length <= 2) { mm = 0; ss = +d; } else { mm = +d.slice(0, -2); ss = +d.slice(-2); }
  } else return null;
  if (ss > 59) return null;
  return mm * 60 + ss;
}

function evClampSec(m) {
  const s = ui.sheet;
  s.sec = Math.max(0, Math.min(s.sec, M.maxSecondsFor(m, s.period)));
}

function evRefreshTime(m) {
  const inp = document.getElementById('ev-time');
  if (inp && document.activeElement !== inp) inp.value = M.formatMMSS(ui.sheet.sec);
  const h = document.getElementById('ev-time-hint');
  if (h) h.textContent = evTimeHint(m);
}

function reportSheetBody(m) {
  return `
    <div class="topbar">
      <div class="side"></div>
      <h1>Rapport</h1>
      <div class="side right"><button class="linkbtn bold" data-action="close-sheet">OK</button></div>
    </div>
    ${Report.reportHtml(m, { timelineButton: true })}
    <div class="row2">
      <button class="btn primary" data-action="share-image">Partager l'image</button>
      <button class="btn outline" data-action="copy-report">Copier le texte</button>
    </div>`;
}

function renderSheet() {
  const s = ui.sheet;
  if (!s) { sheetRoot.innerHTML = ''; return; }
  const m = currentMatch();
  let body = '';

  switch (s.kind) {
    case 'password':
      body = `
        <h2 style="padding-top:12px">Nouveau mot de passe</h2>
        <div class="panel">
          <label class="hint" for="pw-1">Nouveau mot de passe (8 caractères minimum)</label>
          <input class="input" id="pw-1" type="password" autocomplete="new-password">
          <label class="hint" for="pw-2">Le même, une deuxième fois</label>
          <input class="input" id="pw-2" type="password" autocomplete="new-password">
          <span class="hint" id="pw-msg" style="color:var(--red-text)"></span>
        </div>
        <button class="btn primary block" style="height:48px" data-action="save-password">Enregistrer</button>
        <button class="btn block" data-action="close-sheet">Annuler</button>`;
      break;

    case 'confirm-account':
      body = `
        <h2 style="padding-top:12px">Supprimer ton compte ?</h2>
        <div class="hint" style="font-size:15px;line-height:1.4">Ton compte et tous tes matchs en ligne seront effacés définitivement, avec les liens de partage envoyés aux parents.<br><br>Les matchs de ce téléphone restent sur ce téléphone.</div>
        <span class="hint" id="del-acc-msg" style="color:var(--red-text)"></span>
        <button class="btn danger block" style="height:48px" data-action="confirm-delete-account">Supprimer mon compte</button>
        <button class="btn block" data-action="close-sheet">Annuler</button>`;
      break;

    case 'second-card': {
      const team = s.team === 'A' ? m.teamA : m.teamB;
      const num = s.staff ? M.staffFull(s.staff) : M.playerNumberLabel(m, team.id, s.playerId);
      const green = s.type === 'cardGreen';
      const when = `${M.periodLabelFromIndex(m, s.prev.periodIndex ?? 0)} à ${M.formatMMSS(s.prev.secondsIntoPeriod ?? 0)}`;
      body = green ? `
        <h2 style="padding-top:12px"><span class="sc-card y"></span>Jaune pour ${esc(num)}</h2>
        <span class="hint">${esc(team.name)} · deuxième vert (le premier en ${when})</span>
        <div class="rule-note">Règle RBHA : un deuxième vert = un jaune. Durée au choix, 2 minutes minimum.</div>
        <div class="panel stepper">
          <span class="val">Durée du jaune : <b class="num">${M.formatMMSS(s.upDuration)}</b></span>
          <span class="ctrl">
            <button data-action="second-card-dur" data-d="-30" aria-label="Moins 30 secondes" ${s.upDuration <= 120 ? 'disabled' : ''}>−</button>
            <button data-action="second-card-dur" data-d="30" aria-label="Plus 30 secondes">+</button>
          </span>
        </div>
        <button class="btn block sc-up y" style="height:50px" data-action="second-card-go" data-v="upgrade">Donner le jaune</button>
        <button class="linkbtn sc-same" data-action="second-card-go" data-v="same">Vert quand même</button>
        <button class="btn block" data-action="close-sheet">Annuler</button>` : `
        <h2 style="padding-top:12px"><span class="sc-card r"></span>Rouge pour ${esc(num)}</h2>
        <span class="hint">${esc(team.name)} · deuxième jaune (le premier en ${when})</span>
        <div class="rule-note">${s.staff ? 'Deuxième jaune pour la même personne = rouge : elle quitte la salle et l\'équipe joue 4 minutes à un de moins.' : 'Règle RBHA : un deuxième jaune = rouge, le joueur est exclu et quitte les installations.'}</div>
        <button class="btn block sc-up r" style="height:50px" data-action="second-card-go" data-v="upgrade">Donner le rouge</button>
        ${s.staff ? '' : '<button class="linkbtn sc-same" data-action="second-card-go" data-v="same">Jaune quand même (exception : jaune capitaine + jaune personnel)</button>'}
        <button class="btn block" data-action="close-sheet">Annuler</button>`;
      break;
    }

    case 'names-import':
      body = namesImportSheet(s);
      break;

    case 'confirm-period': {
      const susp = M.activeSuspensions(m).filter((x) => x.remainingSeconds != null);
      const next = M.periodLabelFromIndex(m, m.clockPeriodIndex + 1);
      const brk = M.breakSecondsAfter(m);
      body = `
        <h2 style="padding-top:12px">Terminer ${M.periodLabel(m)} maintenant ?</h2>
        <span class="hint" style="font-size:14px">Il reste <b class="num">${clockLeftText(m)}</b> au chrono.${brk ? ` La pause de ${brk >= 60 && brk % 60 === 0 ? brk / 60 + ' min' : M.formatMMSS(brk)} démarrera.` : ''}</span>
        ${susp.length ? `
          <div class="hint">Suspensions en cours</div>
          ${susp.map((x) => `<div class="period-susp" data-type="${x.type}"><span class="chip-card"></span><b>${esc(M.whoLabel(m, x) || 'Banc')}</b><span>${esc(M.teamName(m, x.teamId))}</span><span class="num" style="margin-left:auto">${M.formatMMSS(x.remainingSeconds)}</span></div>`).join('')}
          <div class="hint">Elles continuent en ${next} avec leur temps restant.</div>` : ''}
        <button class="btn primary block" style="height:48px" data-action="next-period-confirm">Terminer ${M.periodLabel(m)}</button>
        <button class="btn block" data-action="close-sheet">Continuer ${M.periodLabel(m)}</button>`;
      break;
    }

    case 'confirm':
      body = `
        <h2 style="padding-top:12px">${esc(s.title)}</h2>
        <button class="btn danger block" style="height:48px" data-action="${s.action}" data-id="${esc(s.id || '')}">${esc(s.confirmLabel)}</button>
        <button class="btn block" data-action="close-sheet">Fermer</button>`;
      break;

    case 'player-edit': {
      const roles = [['none', 'Aucun'], ['gk', 'GK'], ['c', 'C'], ['gkc', 'GK + C']];
      body = `
        <div class="topbar">
          <div class="side"><button class="linkbtn" data-action="close-sheet">Annuler</button></div>
          <h1>Joueur #${s.number}</h1>
          <div class="side right"><button class="linkbtn bold" data-action="player-save">OK</button></div>
        </div>
        <div class="panel">
          <label class="hint" for="player-name">Nom du joueur (optionnel). Il reste sur ce téléphone : jamais envoyé en ligne ni montré aux parents.</label>
          <input class="input" id="player-name" value="${esc(s.name)}" placeholder="Laisser vide pour « #${s.number} »" autocomplete="off">
          <div class="hint">Rôle</div>
          <div class="seg" role="group" aria-label="Rôle">
            ${roles.map(([v, l]) => `<button data-action="player-role" data-v="${v}" class="${s.role === v ? 'on' : ''}">${l}</button>`).join('')}
          </div>
        </div>`;
      break;
    }

    case 'picker': {
      const team = s.team === 'A' ? m.teamA : m.teamB;
      body = `
        <div class="topbar">
          <div class="side"><button class="linkbtn" data-action="close-sheet">Annuler</button></div>
          <h1>${esc(s.title)}</h1>
          <div class="side right"></div>
        </div>
        <div class="hint" style="text-align:center">${esc(team.name)}</div>
        <div class="players">
          ${[...team.players].sort((a, b) => a.number - b.number).map((p) => {
            const tag = [p.isGK ? 'GK' : '', p.isCaptain ? 'C' : ''].filter(Boolean).join('·');
            const small = [p.name, tag].filter(Boolean).join(' · ');
            return `<button class="pbtn" data-action="pick" data-id="${esc(p.id)}"><span class="n">${p.number}</span>${small ? `<span class="s">${esc(small)}</span>` : ''}</button>`;
          }).join('')}
        </div>
        <button class="btn block" data-action="pick" data-id="">Sans joueur</button>`;
      break;
    }

    case 'scorer': {
      const e = m.events.find((x) => x.id === s.eventId);
      const team = s.team === 'A' ? m.teamA : m.teamB;
      const club = Colors.clubOf(team.name) || team.name;
      const sc = M.currentScore(m);
      // But sur stroke avec tireur connu : le tireur est forcément le buteur, pas de grille (19/12/2026)
      const taker = e && e.origin === 'stroke' ? M.strokeBefore(m, e)?.playerId : null;
      const strokeScorer = !!(taker && e.playerId === taker);
      body = `
        ${s.fresh ? `<div class="confirm-banner">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
          <div><b>But ${esc(club)} enregistré · ${sc.a}-${sc.b}</b><span>${Sync.state.user && m.share?.enabled ? 'Les parents le voient déjà' : 'Tu peux choisir le buteur maintenant ou plus tard'}</span></div>
        </div>` : ''}
        <div class="seg origin-seg" role="group" aria-label="Type de but">
          ${Object.entries(M.GOAL_ORIGINS).map(([k, l]) => `<button data-action="goal-origin" data-v="${k}" class="${(e?.origin || 'play') === k ? 'on' : ''}">${l}</button>`).join('')}
        </div>
        ${strokeScorer && !s.showGrid ? `
        <div class="sheet-title"><b>Buteur : ${esc(M.playerLabel(m, e.teamId, e.playerId))}</b><span>Le tireur du stroke</span></div>
        <button class="btn primary block" style="height:56px;font-size:16px" data-action="close-sheet">OK</button>
        <button class="btn block" style="border:0;background:transparent;height:40px" data-action="show-scorer-grid">Changer le buteur</button>` : `
        <div class="sheet-title"><b>Qui a marqué ?</b><span>${esc(team.name)}${e && !s.fresh ? ' · ' + esc(M.eventTimeLabel(m, e)) : ''} · touche le numéro</span></div>
        ${bigPlayerGrid(m, s.team, 'pick-scorer', '', e?.playerId)}
        <button class="btn primary block" style="height:56px;font-size:16px" data-action="close-sheet">${e?.playerId ? `OK · buteur ${esc(M.playerNumberLabel(m, e.teamId, e.playerId))}` : s.fresh ? 'Plus tard (sans buteur)' : 'Fermer'}</button>`}
        ${s.fresh ? '<button class="btn block" style="border:0;background:transparent;color:#C4001F;height:40px" data-action="goal-cancel">Annuler ce but</button>' : ''}`;
      break;
    }

    case 'taker': {
      const team = s.team === 'A' ? m.teamA : m.teamB;
      body = `
        <div class="confirm-banner stroke">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
          <div><b>Stroke ${esc(Colors.clubOf(team.name) || team.name)} · chrono arrêté</b><span>Relance le chrono après le stroke</span></div>
        </div>
        <div class="sheet-title"><b>Qui tire le stroke ?</b><span>${esc(team.name)} · touche le numéro</span></div>
        ${bigPlayerGrid(m, s.team, 'pick-taker')}
        <button class="btn primary block" style="height:56px;font-size:16px" data-action="close-sheet">Plus tard</button>`;
      break;
    }

    case 'team':
      body = `
        <div class="topbar">
          <div class="side"><button class="linkbtn" data-action="close-sheet">Annuler</button></div>
          <h1>${esc(s.title)}</h1>
          <div class="side right"></div>
        </div>
        <div class="team-choice">
          <button class="btn primary" data-action="team-choose" data-team="A">${esc(m.teamA.name)}</button>
          <button class="btn primary" data-action="team-choose" data-team="B">${esc(m.teamB.name)}</button>
        </div>`;
      break;

    case 'card': {
      const team = s.team === 'A' ? m.teamA : s.team === 'B' ? m.teamB : null;
      if (team && s.staffStep) { body = staffCardBody(m, team, s); break; }
      const fmt = M.formatOf(m);
      const types = [
        ['cardGreen', 'Vert · ' + M.formatMMSS(fmt.green).replace(/^0/, ''), '#16A34A'],
        ['cardYellow', 'Jaune', '#E0B100'],
        ['cardRed', 'Rouge', '#D3392C'],
      ];
      body = `
        <div class="topbar">
          <div class="side"><button class="linkbtn" data-action="close-sheet">Annuler</button></div>
          <h1>Carton${team ? ' · ' + esc(Colors.clubOf(team.name) || team.name) : ''}</h1>
          <div class="side right"></div>
        </div>
        ${team ? '' : `
          <div class="seg">
            <button data-action="card-team" data-team="A">${esc(m.teamA.name)}</button>
            <button data-action="card-team" data-team="B">${esc(m.teamB.name)}</button>
          </div>`}
        <div class="step-title">1. Couleur</div>
        <div class="cardtypes">
          ${types.map(([v, l, c]) => `<button class="ct ${s.type === v ? 'on' : ''}" data-action="card-type" data-v="${v}" style="--c:${c}"><span class="chipbig"></span>${l}</button>`).join('')}
        </div>
        ${s.type === 'cardYellow' ? `
          <div class="panel stepper">
            <span class="val">Durée du jaune : <b class="num">${M.formatMMSS(s.duration)}</b></span>
            <span class="ctrl">
              <button data-action="card-dur" data-d="-30" aria-label="Moins 30 secondes">−</button>
              <button data-action="card-dur" data-d="30" aria-label="Plus 30 secondes">+</button>
            </span>
          </div>` : ''}
        ${team ? `
          <div class="step-title">2. Joueur · le tap enregistre le carton</div>
          ${bigPlayerGrid(m, s.team, 'card-pick')}
          ${s.type !== 'cardGreen' ? '<button class="btn block staff-btn" style="height:54px" data-action="card-staff">Coach / staff</button>' : '<div class="hint" style="text-align:center">Pas de carton vert pour le staff.</div>'}
          <button class="linkbtn" style="display:block;margin:4px auto" data-action="card-pick" data-id="">Joueur sans numéro</button>` : '<div class="hint" style="text-align:center">Choisis d\'abord l\'équipe.</div>'}`;
      break;
    }

    case 'timeline': {
      body = timelineSheetBody(m);
      break;
    }

    case 'evedit':
      body = evEditBody(m);
      break;

    case 'report':
      body = reportSheetBody(m);
      break;

    case 'calendar':
      body = calendarSheetBody(s);
      break;

    case 'share': {
      const sh = m.share;
      const board = ui.shareTarget === 'board';
      const url = shareTargetUrl(sh.token);
      const check = (k, label) => `
        <button class="toggle-row" data-action="share-toggle" data-k="${k}" role="switch" aria-checked="${sh[k] !== false}">
          <span>${label}</span><span class="switch ${sh[k] !== false ? 'on' : ''}"></span>
        </button>`;
      body = `
        <div class="topbar">
          <div class="side"></div>
          <h1>Partager</h1>
          <div class="side right"><button class="linkbtn bold" data-action="close-sheet">OK</button></div>
        </div>
        ${sh.enabled ? `
          <div class="seg" role="group" aria-label="Destinataire du lien">
            <button data-action="share-target" data-v="parents" class="${board ? '' : 'on'}">Parents</button>
            <button data-action="share-target" data-v="board" class="${board ? 'on' : ''}">Tableau iPad</button>
          </div>
          <div class="panel" style="align-items:center;text-align:center">
            <span class="hint">${board
              ? 'Scanne ce code avec l\'iPad de la table : il affiche le score, le temps, les suspensions et le PC, en grand, pour le terrain et le public. Il faut du réseau (Wi-Fi de la salle ou partage de connexion de ton iPhone).'
              : 'Les parents scannent le code ou ouvrent le lien. Pas d\'appli ni de compte à installer.'}</span>
            <div class="qr" role="img" aria-label="QR code du lien">${qrSvg(url)}</div>
            <div class="share-url">${esc(url)}</div>
            <div class="row2" style="width:100%">
              <button class="btn primary" data-action="share-copy">Copier le lien</button>
              <button class="btn outline" data-action="share-send">Envoyer…</button>
            </div>
          </div>
          ${board ? '' : `<div class="section-title">Ce que voient les spectateurs</div>
          <div class="panel" style="padding:0;gap:0">
            ${check('showCards', 'Cartons et suspensions')}
            ${check('showPC', 'Penalty corners et strokes')}
            <button class="toggle-row" data-action="share-club" role="switch" aria-checked="${sh.clubPage !== false}">
              <span>Afficher sur la page du club<small class="hint" style="display:block;font-weight:500">Visible par tous sur la page « En direct »</small></span><span class="switch ${sh.clubPage !== false ? 'on' : ''}"></span>
            </button>
          </div>
          ${sh.clubPage !== false ? '<span class="hint" style="padding:0 4px">Le lien de la page « En direct » du club se trouve dans Compte ▸ Page En direct du club : à donner une fois aux parents, en début de saison.</span>' : ''}`}
          <div class="hint" style="padding:0 4px">Les joueurs apparaissent uniquement par leur numéro. Le lien expire 24 h après la dernière action sur le match.</div>
          <div class="pill live" style="justify-content:center;padding:10px"><span class="dot"></span><span id="share-viewers">${viewersLabel()}</span></div>
          <button class="btn danger block" data-action="share-stop">Arrêter le partage</button>
        ` : `
          <div class="panel"><b>Partage arrêté</b><span class="hint">Les parents ne voient plus ce match.</span></div>
          <button class="btn primary block" data-action="share-restart">Relancer le partage (même lien)</button>
        `}`;
      break;
    }

    case 'end': {
      const sc = M.currentScore(m);
      body = `
        <div class="end-sheet" style="display:flex;flex-direction:column;gap:14px;padding-top:16px">
          <div>${ICON.flag}</div>
          <div class="final">${esc(m.teamA.name)}  <span class="num">${sc.a} – ${sc.b}</span>  ${esc(m.teamB.name)}</div>
          <div class="hint">Match terminé</div>
          <button class="btn primary block" style="height:50px" data-action="report">Voir le rapport</button>
          <button class="btn block" data-action="close-sheet">Fermer</button>
        </div>`;
      break;
    }
  }

  if (!sheetRoot.firstChild) ui.sheetOpenedAt = Date.now();
  sheetRoot.innerHTML = `<div class="backdrop" data-action="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true">${body}</div>`;
}

// MARK: - Actions

const actions = {
  // Liste
  'home-fold': (d) => {
    const f = homeFold();
    f[d.k] = !f[d.k];
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(f)); } catch { /* rien */ }
    render();
  },
  'admin-open': () => { go('#/admin'); if (!adminState.list) loadAdmin(); },
  'admin-back': () => { adminState.edit = null; adminState.addMatch = false; go('#/administration'); },
  'admin-conf-open': () => { adminState.onlyConf = true; adminState.tab = 'matchs'; go('#/admin'); if (!adminState.list) loadAdmin(); },
  'admin-reload': () => loadAdmin(),
  'admin-tab': (d) => { adminState.tab = d.v; render(); },
  'admin-team': (d) => { adminState.team = d.team || ''; adminState.tab = d.team ? 'matchs' : 'equipes'; render(); window.scrollTo(0, 0); },
  'admin-edit': (d) => { adminState.edit = d.id; adminState.form = null; adminState.editInfo = false; render(); window.scrollTo(0, 0); },
  'admin-edit-close': () => { adminState.edit = null; adminState.form = null; render(); },
  'admin-undo': (d) => { if (d.id) adminUndoFix(d.id); },
  'admin-conf': () => { adminState.onlyConf = true; adminState.tab = 'matchs'; render(); },
  'admin-conf-off': () => { adminState.onlyConf = false; render(); },
  'admin-keep': async (d) => {
    const x = adminState.list.find((y) => y.id === adminState.edit);
    if (!x?.versions) return;
    for (const v of x.versions) if (v.id !== d.id) await adminAddFix('exclude', v.id, { reason: 'doublon' });
    adminState.edit = d.id; render(); toast('Version gardée, les autres sont exclues des stats');
  },
  'admin-exclude': () => adminAddFix('exclude', adminState.edit, {}),
  'admin-merge': () => { adminState.merge = !adminState.merge; render(); },
  'admin-merge-to': async (d) => { for (const from of JSON.parse(d.from)) await adminAddFix('rename', null, { from, to: d.to }); },
  'admin-merge-manual': () => {
    const from = document.getElementById('adm-mg-from')?.value, to = document.getElementById('adm-mg-to')?.value.trim();
    if (!from || !to) return toast('Choisis le nom à remplacer et le nom à garder');
    if (from === to) return toast('Les deux noms sont identiques');
    adminAddFix('rename', null, { from, to });
  },
  'admin-add-open': () => { adminState.addMatch = true; render(); window.scrollTo(0, 0); },
  'admin-add-cancel': () => { adminState.addMatch = false; render(); },
  'admin-add-create': async () => {
    const v = (id) => document.getElementById(id)?.value.trim() || '';
    const date = v('adm-new-date'), a = v('adm-new-a'), b = v('adm-new-b');
    if (!date || !a || !b) return toast('Date et deux équipes obligatoires');
    if (a === b) return toast('Les deux équipes doivent être différentes');
    const id = crypto.randomUUID();
    const match = { teamA: { id: 'A', name: a, players: [] }, teamB: { id: 'B', name: b, players: [] }, info: { date }, events: [], arbitre: v('adm-new-ump') || 'Ajouté par l\u2019admin', createdAt: Date.now() };
    const row = await adminAddFix('match_add', id, { match });
    if (row) { adminState.addMatch = false; adminState.edit = id; render(); window.scrollTo(0, 0); }
  },
  'admin-info': () => { adminState.editInfo = !adminState.editInfo; render(); },
  'admin-ed-save': () => {
    const x = adminState.list.find((y) => y.id === adminState.edit);
    const v = (id) => document.getElementById(id)?.value.trim() || '';
    const data = {};
    if (v('adm-ed-date') && v('adm-ed-date') !== x.day) data.date = v('adm-ed-date');
    if (v('adm-ed-a') && v('adm-ed-a') !== x.m.teamA.name) data.teamA = v('adm-ed-a');
    if (v('adm-ed-b') && v('adm-ed-b') !== x.m.teamB.name) data.teamB = v('adm-ed-b');
    if (!Object.keys(data).length) return toast('Rien n\u2019a changé');
    adminAddFix('match_edit', x.id, data).then((r) => { if (r) { adminState.editInfo = false; render(); } });
  },
  'admin-ev-add': () => { adminState.form = { mode: 'add', type: 'goal', color: 'cardYellow', side: 'A', origin: '', who: 'player', staff: M.STAFF_ROLES[0], number: '', minute: '', minute0: '' }; render(); },
  'admin-ev-edit': (d) => {
    const x = adminState.list.find((y) => y.id === adminState.edit);
    const e = x.m.events.find((y) => y.id === d.id);
    const card = e.type.startsWith('card');
    adminState.form = { mode: 'edit', eventId: e.id, added: !!e.fixAdded, type: card ? 'card' : e.type, color: card ? e.type : 'cardYellow',
      side: e.teamId === x.m.teamB.id ? 'B' : 'A', origin: e.origin || '', who: e.staff ? 'staff' : 'player', staff: e.staff || M.STAFF_ROLES[0],
      number: e.staff ? '' : Admin.num(x.m, e).replace(/^#\??/, '') };
    const min = e.runningGameSeconds != null ? String(Math.floor(e.runningGameSeconds / 60) + 1) : '';
    adminState.form.minute = adminState.form.minute0 = min;
    render();
  },
  'admin-f': (d) => {
    const f = adminState.form;
    const n = document.getElementById('admf-num'), st = document.getElementById('admf-staff'), mn = document.getElementById('admf-min');
    if (n) f.number = n.value; if (st) f.staff = st.value; if (mn) f.minute = mn.value;
    f[d.k] = d.v; render();
  },
  'admin-f-cancel': () => { adminState.form = null; render(); },
  'admin-f-save': async () => {
    const f = adminState.form;
    const n = document.getElementById('admf-num'), st = document.getElementById('admf-staff');
    const mn = document.getElementById('admf-min');
    if (n) f.number = n.value.replace(/\D/g, ''); if (st) f.staff = st.value; if (mn) f.minute = mn.value.replace(/\D/g, '');
    const card = f.type === 'card';
    const ev = { type: card ? f.color : f.type, side: f.side };
    // la minute n'est envoyée que si elle a été tapée ou changée : sinon le temps exact d'origine est gardé
    if (f.minute && f.minute !== f.minute0) ev.minute = Number(f.minute);
    if (f.type === 'goal') { ev.number = f.number; if (f.origin) ev.origin = f.origin; }
    if (card) { if (f.who === 'staff') ev.staff = f.staff; else ev.number = f.number; }
    const row = f.mode === 'add'
      ? await adminAddFix('event_add', adminState.edit, { event: ev })
      : await adminAddFix('event_edit', adminState.edit, { eventId: f.eventId, patch: ev });
    if (row) { adminState.form = null; render(); }
  },
  'admin-ev-delete': async () => {
    const f = adminState.form;
    if (f.added) { await adminUndoFix(f.eventId); adminState.form = null; render(); return; }
    const row = await adminAddFix('event_delete', adminState.edit, { eventId: f.eventId });
    if (row) { adminState.form = null; render(); }
  },
  'admin-xlsx': async () => {
    const name = `HockeyMatch-stats-${new Date().toISOString().slice(0, 10)}.xlsx`;
    const file = new File([Xlsx.workbook(Admin.toSheets(adminState.list))], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const touch = window.matchMedia?.('(pointer: coarse)').matches;
    if (touch && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); } catch (e) { if (e?.name !== 'AbortError') toast('Export impossible sur ce navigateur'); }
      return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('Fichier enregistré dans Téléchargements');
  },
  'new': () => { ui.draft = freshDraft(); go('#/new'); },
  'home-edit': () => { ui.homeEdit = !ui.homeEdit; render(); },
  'show-all-done': () => { ui.showAllDone = true; render(); },
  'ask-delete': (d) => {
    ui.sheet = { kind: 'confirm', title: 'Supprimer ce match ?', confirmLabel: 'Supprimer', action: 'confirm-delete', id: d.id };
    renderSheet();
  },
  'ask-password': () => {
    ui.sheet = { kind: 'password' };
    renderSheet();
    setTimeout(() => document.getElementById('pw-1')?.focus(), 50);
  },
  'save-password': async () => {
    const p1 = document.getElementById('pw-1')?.value || '';
    const p2 = document.getElementById('pw-2')?.value || '';
    const msg = document.getElementById('pw-msg');
    if (p1.length < 8) { msg.textContent = 'Le mot de passe doit contenir au moins 8 caractères.'; return; }
    if (p1 !== p2) { msg.textContent = 'Les deux mots de passe ne sont pas identiques.'; return; }
    msg.textContent = 'Enregistrement…';
    try {
      await Sync.changePassword(p1);
      ui.sheet = null;
      renderSheet();
      toast('Mot de passe changé');
    } catch (err) {
      msg.textContent = err.message;
    }
  },
  'ask-delete-account': () => {
    ui.sheet = { kind: 'confirm-account' };
    renderSheet();
  },
  'confirm-delete-account': async () => {
    const msg = document.getElementById('del-acc-msg');
    if (msg) msg.textContent = 'Suppression…';
    try {
      await Sync.deleteAccount();
      ui.sheet = null;
      renderSheet();
      render();
      toast('Compte supprimé');
    } catch (err) {
      if (msg) msg.textContent = err.message;
    }
  },
  'confirm-delete': (d) => {
    matches = matches.filter((m) => m.id !== d.id);
    if (!matches.length) ui.homeEdit = false;
    save();
    Sync.matchDeleted(d.id);
    ui.sheet = null;
    render();
  },

  // Nouveau match
  'cancel-new': () => {
    const id = ui.draft?.editId;
    ui.draft = null;
    go(id ? '#/match/' + encodeURIComponent(id) : '#/');
  },
  'grid-mode': (d) => {
    ui.draft.namesMode = { ...(ui.draft.namesMode || {}), [d.team]: d.v === 'names' };
    render();
  },
  'edit-match': () => {
    const m = currentMatch();
    ui.draft = M.draftFromMatch(m);
    go('#/edit/' + encodeURIComponent(m.id));
  },
  'set-format': (d) => {
    ui.draft.format = d.v;
    ui.draft.yellowDefaultSeconds = M.FORMATS[d.v].yellow;
    for (const k of ['A', 'B']) if (!ui.draft.touched?.[k]) ui.draft.selections[k] = M.defaultSelections(maxP());
    render();
  },
  'roster-reset': (d) => {
    ui.draft.selections[d.team] = M.defaultSelections(maxP());
    ui.draft.rosterFrom = { ...(ui.draft.rosterFrom || {}), [d.team]: null };
    ui.draft.touched = { ...(ui.draft.touched || {}), [d.team]: false };
    refreshGrid(d.team);
  },
  'draft-clear-info': () => { ui.draft.info = null; render(); },
  'set-color': (d) => {
    const dr = ui.draft;
    dr.colors = { ...(dr.colors || {}) };
    if (d.v) dr.colors[d.team] = d.v; else delete dr.colors[d.team];
    for (const k of ['A', 'B']) {
      const el = document.getElementById('swatches-' + k);
      if (el) el.innerHTML = swatches(k);
    }
  },

  // Calendrier hockey.be
  'cal-open': () => {
    const saved = (() => { try { return JSON.parse(localStorage.getItem('hmm.calfilter')) || {}; } catch { return {}; } })();
    ui.sheet = { kind: 'calendar', loading: true, error: null, items: [], indoor: saved.indoor ?? null, cat: saved.cat ?? 'Tous' };
    renderSheet();
    loadCalendarSheet(false);
  },
  'cal-retry': () => { ui.sheet.loading = true; ui.sheet.error = null; renderSheet(); loadCalendarSheet(true); },
  'cal-indoor': (d) => { ui.sheet.indoor = d.v === '1'; ui.sheet.cat = 'Tous'; saveCalFilter(); renderSheet(); },
  'cal-cat': (d) => { ui.sheet.cat = d.v; saveCalFilter(); renderSheet(); },
  'cal-week': (d) => {
    ui.sheet.week = d.v;
    const x = document.getElementById('cal-weeks')?.scrollLeft;
    renderSheet();
    const w = document.getElementById('cal-weeks');
    if (w && x != null) w.scrollLeft = x;
  },
  'cal-pick': (d) => {
    const it = ui.sheet.visible[Number(d.i)];
    if (!it) return;
    const dr = ui.draft;
    dr.teamAName = it.a;
    dr.teamBName = it.b;
    dr.format = it.format;
    dr.yellowDefaultSeconds = M.FORMATS[it.format].yellow;
    dr.info = { date: it.date, time: it.time, pool: it.pool, venue: it.venue, logoA: it.logoA, logoB: it.logoB, source: 'hockey.be' };
    dr.colors = null; // couleurs automatiques d'après les logos des clubs
    dr.touched = { A: false, B: false };
    applyRoster('A');
    applyRoster('B');
    ui.sheet = null;
    render();
    const reused = ['A', 'B'].filter((k) => dr.rosterFrom?.[k]).length;
    toast(`Format proposé : ${M.FORMATS[it.format].label}. Vérifie-le.${reused ? ` Composition reprise pour ${reused} équipe${reused > 1 ? 's' : ''}.` : ''}`);
  },
  'set-halftime': (d) => {
    ui.draft.halftimeSeconds = Number(d.v);
    render();
  },
  'draft-yellow': (d) => {
    ui.draft.yellowDefaultSeconds = Math.min(900, Math.max(60, ui.draft.yellowDefaultSeconds + Number(d.d)));
    document.getElementById('yellow-val').textContent = M.formatMMSS(ui.draft.yellowDefaultSeconds);
  },
  'create': () => {
    if (!M.draftIsValid(ui.draft)) return;
    const em = editedMatch();
    if (em) {
      M.applyDraftToMatch(em, ui.draft, draftColors());
      rememberUmpires(em.umpires || []);
      commit(em);
      ui.draft = null;
      toast('Match modifié');
      go('#/match/' + encodeURIComponent(em.id));
      return;
    }
    ui.draft.colors = draftColors();
    const m = M.createMatchFromDraft(ui.draft);
    rememberUmpires(m.umpires || []);
    try { if (ui.draft.umpire1?.trim()) localStorage.setItem('hmm.umpire.me', ui.draft.umpire1.trim()); } catch { /* rien */ }
    matches.push(m);
    commit(m);
    ui.draft = null;
    go('#/');
  },
  'player-role': (d) => { ui.sheet.role = d.v; renderSheet(); },
  'names-export': () => { exportNames(); },
  'names-import': () => {
    const input = document.getElementById('names-file');
    if (!input) return;
    input.value = '';
    input.onchange = () => { if (input.files?.[0]) readNamesFile(input.files[0]); };
    input.click();
  },
  'names-pick': (d) => {
    const s = ui.sheet;
    if (d.v === 'file') s.take.add(d.id); else s.take.delete(d.id);
    renderSheet();
  },
  'names-apply': () => {
    const s = ui.sheet;
    const keep = new Set(s.plan.conflicts.map((c) => `${c.key}#${c.number}`).filter((id) => !s.take.has(id)));
    const { changedIds, book } = M.applyNamesImport(matches, s.file, s.take, keep);
    if (Object.keys(book).length) {
      const old = namesBook();
      writeJSON(BOOK_KEY, { savedAt: Date.now(), teams: { ...old, ...book } });
    }
    save();
    ui.sheet = null;
    renderSheet();
    render();
    const n = s.plan.added + s.take.size;
    toast(n ? `${n} nom${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''}` : 'Rien de nouveau dans ce fichier');
    void changedIds;
  },
  'player-save': () => {
    const s = ui.sheet;
    const sels = ui.draft.selections[s.key];
    const isGK = s.role === 'gk' || s.role === 'gkc';
    const isCaptain = s.role === 'c' || s.role === 'gkc';
    if (isCaptain) sels.forEach((x) => { x.isCaptain = false; }); // un seul capitaine par équipe
    const p = sels.find((x) => x.number === s.number);
    if (p) { p.name = s.name.trim(); p.isGK = isGK; p.isCaptain = isCaptain; p.guess = false; }
    markTouched(s.key);
    ui.sheet = null;
    renderSheet();
    refreshGrid(s.key);
    const h = document.getElementById('grid-hint-' + s.key);
    if (h) h.innerHTML = gridHint(s.key);
  },

  // Chrono
  'break-plus': () => {
    const m = currentMatch();
    M.extendBreak(m, 60);
    if (M.breakRemaining(m) > 30) ui.breakSoonAlerted = false;
    ui.breakEndAlerted = false;
    commit(m);
    render();
  },
  'break-stop': () => {
    const m = currentMatch();
    M.endBreak(m);
    commit(m);
    render();
  },
  'break-start': () => {
    const m = currentMatch();
    const after = m.breakAfter ?? m.clockPeriodIndex;
    if (m.clockPeriodIndex === after) {
      M.nextPeriod(m);
      ui.alertedCards = new Set(M.finishedTimedCardIds(m));
    }
    M.startClock(m);
    ui.periodAlerted = false;
    commit(m);
    render();
  },
  'toggle-clock': () => {
    const m = currentMatch();
    if (m.clockIsRunning) M.pauseClock(m);
    else if (M.startClock(m)) ui.periodAlerted = false;
    commit(m);
    render();
  },
  'sec': (d) => {
    // Les boutons agissent sur le temps affiché : en décompte, +10 rend 10 s au temps restant
    const m = currentMatch();
    const delta = Number(d.d);
    M.addManualSeconds(m, prefs.countdown ? -delta : delta);
    commit(m);
    tick();
  },
  'toggle-countdown': () => {
    prefs.countdown = !prefs.countdown;
    savePrefs();
    render();
    toast(prefs.countdown ? 'Chrono en décompte' : 'Chrono progressif');
  },
  'next-period': () => {
    const m = currentMatch();
    if (!M.isLastPeriod(m) && M.displayedSeconds(m) < M.periodDuration(m) && !M.isNotStarted(m)) {
      ui.sheet = { kind: 'confirm-period' };
      renderSheet();
      return;
    }
    actions['next-period-confirm']();
  },
  'next-period-confirm': () => {
    const m = currentMatch();
    ui.sheet = null;
    renderSheet();
    if (!M.isOnBreak(m) && !M.isLastPeriod(m) && M.startBreak(m)) { ui.breakSoonAlerted = false; ui.breakEndAlerted = false; }
    if (M.nextPeriod(m)) {
      ui.periodAlerted = false;
      ui.alertedCards = new Set(M.finishedTimedCardIds(m));
    }
    commit(m);
    render();
  },

  // Événements
  // But : enregistré tout de suite, le buteur se choisit ensuite (ou plus tard)
  'goal': (d) => {
    const m = currentMatch();
    const team = d.team === 'A' ? m.teamA : m.teamB;
    const e = M.addEvent(m, 'goal', { teamId: team.id });
    // But sur PC / sur stroke : deviné, corrigeable d'une touche dans la feuille du buteur
    const origin = M.guessGoalOrigin(m, e, !!(ui.pcEnd && ui.pcEnd > Date.now() && ui.pcTeam === team.name));
    if (origin !== 'play') e.origin = origin;
    if (origin === 'stroke') { const st = M.strokeBefore(m, e); if (st?.playerId) e.playerId = st.playerId; }
    commit(m);
    tick();
    ui.sheet = { kind: 'scorer', team: d.team, eventId: e.id, fresh: true };
    renderSheet();
  },
  'pick-scorer': (d) => {
    const m = currentMatch();
    const e = m.events.find((x) => x.id === ui.sheet?.eventId);
    if (e) {
      e.playerId = d.id || null;
      commit(m);
      toast(`Buteur : ${M.playerLabel(m, e.teamId, e.playerId)}`);
    }
    ui.sheet = null;
    renderSheet();
    tick();
  },
  'goal-origin': (d) => {
    const m = currentMatch();
    const e = m.events.find((x) => x.id === ui.sheet?.eventId);
    if (!e) return;
    if (d.v === 'play') delete e.origin; else e.origin = d.v;
    if (d.v === 'stroke' && !e.playerId) { const st = M.strokeBefore(m, e); if (st?.playerId) e.playerId = st.playerId; }
    commit(m);
    renderSheet();
    tick();
  },
  'show-scorer-grid': () => { if (ui.sheet) { ui.sheet.showGrid = true; renderSheet(); } },
  'pick-taker': (d) => {
    const m = currentMatch();
    const e = m.events.find((x) => x.id === ui.sheet?.eventId);
    if (e) { e.playerId = d.id || null; commit(m); toast(`Tireur : ${M.playerLabel(m, e.teamId, e.playerId)}`); }
    ui.sheet = null;
    renderSheet();
    tick();
  },
  'gk': (d) => {
    const m = currentMatch();
    const team = d.team === 'A' ? m.teamA : m.teamB;
    const out = M.gkIsOut(m, team.id);
    M.addEvent(m, out ? 'gkIn' : 'gkOut', { teamId: team.id });
    commit(m);
    navigator.vibrate?.(20);
    toast(`${out ? 'Gardien rentré' : 'Gardien sorti'} · ${team.name}`);
    render();
  },
  'goal-cancel': () => {
    const m = currentMatch();
    const e = m.events.find((x) => x.id === ui.sheet?.eventId);
    if (e) {
      e.voidedByEventId = M.uuid();
      commit(m);
      toast('But annulé');
    }
    ui.sheet = null;
    renderSheet();
    tick();
  },
  'attach-scorer': (d) => {
    const m = currentMatch();
    const e = m.events.find((x) => x.id === d.id);
    if (!e) return;
    ui.sheet = { kind: 'scorer', team: e.teamId === m.teamA.id ? 'A' : 'B', eventId: e.id, fresh: false };
    renderSheet();
  },
  // PC / stroke : bouton dans la colonne de l'équipe, pas d'écran de choix d'équipe
  'team-direct': (d) => {
    const m = currentMatch();
    const team = d.team === 'A' ? m.teamA : m.teamB;
    const ev = M.addEvent(m, d.type, { teamId: team.id });
    if (d.type === 'penaltyCorner') {
      ui.pcEnd = Date.now() + M.pcSeconds(m) * 1000;
      ui.pcTeam = team.name;
    }
    // Stroke : le temps est arrêté pendant le stroke (19/12/2026) ; l'arbitre relance lui-même
    const stopped = d.type === 'stroke' && m.clockIsRunning;
    if (stopped) M.pauseClock(m);
    commit(m);
    navigator.vibrate?.(20);
    if (d.type === 'stroke') {
      if (stopped) render(); else tick();
      ui.sheet = { kind: 'taker', team: d.team, eventId: ev.id };
      renderSheet();
      return;
    }
    toast(`PC · ${team.name}`);
    tick();
  },
  'pc-close': () => {
    ui.pcEnd = null;
    const m = currentMatch();
    if (m) Sync.matchChanged(m, { dataChanged: false });
    tick();
  },
  'card': (d) => {
    const m = currentMatch();
    ui.sheet = { kind: 'card', team: d.team || null, type: 'cardYellow', duration: m.yellowDefaultSeconds, playerId: null };
    renderSheet();
  },
  'card-team': (d) => { ui.sheet.team = d.team; ui.sheet.playerId = null; renderSheet(); },
  'card-type': (d) => { ui.sheet.type = d.v; renderSheet(); },
  'second-card-dur': (d) => { ui.sheet.upDuration = Math.min(900, Math.max(120, ui.sheet.upDuration + Number(d.d))); renderSheet(); },
  'card-dur': (d) => { ui.sheet.duration = Math.min(900, Math.max(60, ui.sheet.duration + Number(d.d))); renderSheet(); },
  'lock-help': () => {
    toast(ui.locked ? 'Maintiens le bouton du bas 1 seconde pour déverrouiller' : 'Garde le doigt 2 secondes n\'importe où pour verrouiller');
  },
  'card-pick': (d) => {
    const m = currentMatch();
    const sh = ui.sheet;
    if (!sh?.team) return;
    const team = sh.team === 'A' ? m.teamA : m.teamB;
    const playerId = d.id || null;
    // Règle RBHA : 2e vert = jaune, 2e jaune = rouge (sauf jaune capitaine + jaune personnel)
    const prev = M.previousSameCard(m, team.id, playerId, sh.type);
    if (prev) {
      ui.sheet = { kind: 'second-card', team: sh.team, type: sh.type, playerId, duration: sh.duration, prev, upDuration: 120 };
      renderSheet();
      return;
    }
    recordCard(m, team, sh.type, playerId, sh.type === 'cardYellow' ? sh.duration : null);
  },
  'card-staff': () => {
    if (!ui.sheet) return;
    ui.sheet.staffStep = true;
    ui.sheet.staffDur = M.STAFF_YELLOW_SECONDS;
    renderSheet();
  },
  'card-staff-back': () => { if (ui.sheet) { ui.sheet.staffStep = false; renderSheet(); } },
  'card-staff-dur': (d) => {
    if (!ui.sheet) return;
    ui.sheet.staffName = document.getElementById('staff-name')?.value || '';
    ui.sheet.staffDur = Math.max(120, Math.min(600, ui.sheet.staffDur + Number(d.d)));
    renderSheet();
  },
  'card-staff-pick': (d) => giveStaffCard({ staff: d.role, staffName: (document.getElementById('staff-name')?.value || '').trim() }),
  'card-staff-prev': (d) => {
    const m = currentMatch();
    const team = ui.sheet.team === 'A' ? m.teamA : m.teamB;
    const c = M.staffCarded(m, team.id)[Number(d.i)];
    if (c) giveStaffCard({ staff: c.staff, staffName: c.staffName });
  },
  'second-card-go': (d) => {
    const m = currentMatch();
    const s = ui.sheet;
    if (!s || s.kind !== 'second-card') return;
    const team = s.team === 'A' ? m.teamA : m.teamB;
    let type = s.type;
    if (d.v === 'upgrade') type = s.type === 'cardGreen' ? 'cardYellow' : 'cardRed';
    const duration = type === 'cardYellow' ? (s.type === 'cardYellow' ? s.duration : s.upDuration) : null;
    recordCard(m, team, type, s.playerId, duration, s.staff || null);
  },

  // Annulation
  'undo-ask': () => {
    ui.sheet = { kind: 'confirm', title: 'Annuler le dernier événement ?', confirmLabel: "Annuler l'événement", action: 'undo-confirm' };
    renderSheet();
  },
  'undo-confirm': () => {
    const m = currentMatch();
    const e = M.undoLastEvent(m);
    if (e) M.logEventChange(e, 'voided');
    commit(m);
    ui.sheet = null;
    renderSheet();
    if (e) toast(`Annulé : ${M.eventTitle(e)}`);
    tick();
  },

  // Timeline / rapport
  'timeline': () => { ui.timelineAll = false; ui.sheet = { kind: 'timeline' }; renderSheet(); },
  'timeline-all': () => { ui.timelineAll = !ui.timelineAll; renderSheet(); },

  // Corriger / ajouter depuis la timeline (15/12/2026)
  'ev-open': (d) => {
    const m = currentMatch();
    const e = m?.events.find((x) => x.id === d.id);
    if (!e) return;
    ui.sheet = {
      kind: 'evedit', eventId: e.id, type: e.type,
      team: e.teamId === m.teamB.id ? 'B' : 'A', playerId: e.playerId || null,
      period: e.periodIndex, sec: e.secondsIntoPeriod,
      duration: e.type === 'cardYellow' ? M.cardDuration(m, e) : m.yellowDefaultSeconds,
    };
    renderSheet();
  },
  'ev-add': () => {
    const m = currentMatch();
    if (!m) return;
    const period = Math.min(m.clockPeriodIndex, M.totalPeriods(m) - 1);
    ui.sheet = { kind: 'evedit', eventId: null, type: 'goal', team: 'A', playerId: null, period, sec: M.displayedSeconds(m), duration: m.yellowDefaultSeconds };
    renderSheet();
  },
  'ev-close': () => { ui.sheet = { kind: 'timeline' }; renderSheet(); },
  'ev-type': (d) => { ui.sheet.type = d.v; renderSheet(); },
  'ev-team': (d) => {
    if (ui.sheet.team !== d.team) { ui.sheet.team = d.team; ui.sheet.playerId = null; }
    renderSheet();
  },
  'ev-player': (d) => { ui.sheet.playerId = d.id || null; renderSheet(); },
  'ev-dur': (d) => { ui.sheet.duration = Math.min(900, Math.max(60, ui.sheet.duration + Number(d.d))); renderSheet(); },
  'ev-period': (d) => {
    const m = currentMatch();
    const maxP = Math.min(m.clockPeriodIndex, M.totalPeriods(m) - 1);
    ui.sheet.period = Math.max(0, Math.min(maxP, ui.sheet.period + Number(d.d)));
    evClampSec(m);
    renderSheet();
  },
  'ev-save': () => {
    const m = currentMatch();
    const sh = ui.sheet;
    if (!m || sh?.kind !== 'evedit') return;
    const inp = document.getElementById('ev-time');
    if (inp) {
      const v = parseMMSS(inp.value);
      if (v == null) { toast('Temps invalide : écris par exemple 7:56'); return; }
      sh.sec = v;
    }
    const max = M.maxSecondsFor(m, sh.period);
    if (sh.sec > max) { toast(`Au plus ${M.formatMMSS(max)} dans cette période`); sh.sec = max; renderSheet(); return; }
    const team = sh.team === 'A' ? m.teamA : m.teamB;
    let e = sh.eventId ? m.events.find((x) => x.id === sh.eventId) : null;
    const isNew = !e;
    if (isNew) {
      e = M.makeEvent(m, sh.type, { teamId: team.id });
      m.events.push(e);
    }
    const before = M.eventSnapshot(e);
    e.type = sh.type;
    e.teamId = team.id;
    e.playerId = sh.playerId && team.players.some((p) => p.id === sh.playerId) ? sh.playerId : null;
    e.durationSeconds = sh.type === 'cardYellow' ? sh.duration : null;
    M.setEventMoment(e, m, sh.period, sh.sec);
    if (isNew) M.logEventChange(e, 'added');
    else if (!M.sameSnapshot(before, M.eventSnapshot(e))) M.logEventChange(e, 'edited', before);
    else { ui.sheet = { kind: 'timeline' }; renderSheet(); return; } // rien n'a changé
    commit(m);
    ui.flashId = e.id;
    setTimeout(() => { if (ui.flashId === e.id) { ui.flashId = null; if (ui.sheet?.kind === 'timeline') renderSheet(); } }, 2500);
    toast(isNew ? `Ajouté : ${EV_TYPE_LABEL[e.type]} · ${M.eventTimeLabel(m, e)}` : 'Corrigé');
    ui.sheet = { kind: 'timeline' };
    renderSheet();
    tick();
  },
  'ev-void': () => {
    const m = currentMatch();
    const e = m?.events.find((x) => x.id === ui.sheet?.eventId);
    if (!e) return;
    e.voidedByEventId = M.uuid();
    M.logEventChange(e, 'voided');
    commit(m);
    toast(`Annulé : ${M.eventTitle(e)}`);
    ui.sheet = { kind: 'timeline' };
    renderSheet();
    tick();
  },
  'ev-restore': () => {
    const m = currentMatch();
    const e = m?.events.find((x) => x.id === ui.sheet?.eventId);
    if (!e) return;
    e.voidedByEventId = null;
    M.logEventChange(e, 'restored');
    commit(m);
    ui.flashId = e.id;
    setTimeout(() => { if (ui.flashId === e.id) { ui.flashId = null; if (ui.sheet?.kind === 'timeline') renderSheet(); } }, 2500);
    toast(`Rétabli : ${M.eventTitle(e)}`);
    ui.sheet = { kind: 'timeline' };
    renderSheet();
    tick();
  },
  'report': () => {
    ui.sheet = { kind: 'report' };
    renderSheet();
    const m = currentMatch();
    if (m) ShareImg.prepare(m).catch(() => {}); // image prête avant le tap (Safari)
  },
  'copy-report': async () => {
    try {
      await navigator.clipboard.writeText(M.reportText(currentMatch()));
      toast('Rapport copié');
    } catch {
      toast('Copie impossible sur ce navigateur');
    }
  },
  'share-report': async () => {
    const m = currentMatch();
    const text = M.reportText(m);
    if (navigator.share) {
      try { await navigator.share({ title: `${m.teamA.name} vs ${m.teamB.name}`, text }); } catch { /* annulé */ }
    } else {
      actions['copy-report']();
    }
  },
  'share-image': async () => {
    const m = currentMatch();
    if (!m) return;
    toast('Préparation de l\'image…');
    try {
      const res = await ShareImg.shareReportImage(m);
      if (res === 'downloaded') toast('Image téléchargée');
      else if (res === 'shared') toast('Image partagée');
    } catch (err) {
      console.error(err);
      // Safari refuse le partage s'il arrive trop longtemps après le tap : l'image est prête maintenant.
      if (err?.name === 'NotAllowedError') toast('Image prête : touche encore « Partager l\'image »');
      else toast('Impossible de créer l\'image');
    }
  },

  // Partage spectateurs
  'share-match': () => {
    const m = currentMatch();
    if (!Sync.state.available) { toast('Synchronisation indisponible'); return; }
    if (!Sync.state.user) {
      toast('Connecte-toi pour partager le match');
      ui.afterLogin = location.hash;
      go('#/compte');
      return;
    }
    if (!m.share) {
      m.share = { token: M.randomToken(), enabled: true, showCards: true, showPC: true, clubPage: true };
      commit(m);
      Sync.openLive(m.share.token);
    }
    ui.sheet = { kind: 'share' };
    renderSheet();
  },
  'share-target': (d) => {
    ui.shareTarget = d.v;
    renderSheet();
  },
  'share-club': () => {
    const m = currentMatch();
    m.share.clubPage = m.share.clubPage === false; // oui par défaut (21/12/2026) : seul un « non » explicite le retire
    commit(m);
    renderSheet();
  },
  'share-club-send': async () => {
    if (navigator.share) {
      try { await navigator.share({ title: 'Hockey en direct', text: 'Les matchs en direct du club', url: Sync.clubUrl() }); } catch { /* annulé */ }
    } else actions['share-club-copy']();
  },
  'share-club-copy': async () => {
    try { await navigator.clipboard.writeText(Sync.clubUrl()); toast('Lien de la page copié'); } catch { toast('Copie impossible sur ce navigateur'); }
  },
  'share-toggle': (d) => {
    const m = currentMatch();
    m.share[d.k] = !(m.share[d.k] !== false);
    commit(m);
    renderSheet();
  },
  'share-copy': async () => {
    try {
      await navigator.clipboard.writeText(shareTargetUrl(currentMatch().share.token));
      toast('Lien copié');
    } catch {
      toast('Copie impossible sur ce navigateur');
    }
  },
  'share-send': async () => {
    const m = currentMatch();
    const url = shareTargetUrl(m.share.token);
    if (navigator.share) {
      try { await navigator.share({ title: `${m.teamA.name} vs ${m.teamB.name} en direct`, url }); } catch { /* annulé */ }
    } else {
      actions['share-copy']();
    }
  },
  'share-stop': () => {
    const m = currentMatch();
    m.share.enabled = false;
    commit(m);
    renderSheet();
    render();
    toast('Partage arrêté');
  },
  'share-restart': () => {
    const m = currentMatch();
    m.share.enabled = true;
    commit(m);
    Sync.openLive(m.share.token);
    renderSheet();
    render();
  },

  // Compte
  'account': () => go('#/compte'),
  'login': () => accountSubmit('in'),
  'signup': () => accountSubmit('up'),
  'logout': async () => {
    await Sync.signOut();
    toast('Déconnecté. Les matchs restent sur ce téléphone.');
    render();
  },
  'sync-now': async () => {
    await Sync.fullSync();
    toast(Sync.state.lastError ? Sync.state.lastError : 'Synchronisé');
  },

  'close-sheet': () => { ui.sheet = null; renderSheet(); },
};

// Correction d'un événement : − / + d'une seconde, appui long pour aller vite (sans redessiner la feuille)
let evStepTimer = null;
function evStep(dir) {
  const m = currentMatch();
  if (!m || ui.sheet?.kind !== 'evedit') return;
  const inp = document.getElementById('ev-time');
  if (inp && document.activeElement === inp) { const v = parseMMSS(inp.value); if (v != null) ui.sheet.sec = v; inp.blur(); }
  ui.sheet.sec += dir;
  evClampSec(m);
  evRefreshTime(m);
}
function evStepStop() { clearTimeout(evStepTimer); clearInterval(evStepTimer); evStepTimer = null; }
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('.ev-step');
  if (!b) return;
  e.preventDefault();
  const dir = Number(b.dataset.step);
  evStep(dir);
  evStepStop();
  evStepTimer = setTimeout(() => { evStepTimer = setInterval(() => evStep(dir * 5), 120); }, 450);
});
['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => document.addEventListener(t, evStepStop));
document.addEventListener('change', (e) => {
  if (e.target.id !== 'ev-time') return;
  const m = currentMatch();
  const v = parseMMSS(e.target.value);
  if (v == null || !m) { toast('Temps invalide : écris par exemple 7:56'); e.target.value = M.formatMMSS(ui.sheet.sec); return; }
  ui.sheet.sec = v;
  evClampSec(m);
  evRefreshTime(m);
  e.target.value = M.formatMMSS(ui.sheet.sec);
});

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  // Après un appui long, iOS envoie parfois un "click" sur le fond de la feuille qui vient de s'ouvrir
  if (el.classList.contains('backdrop') && Date.now() - (ui.sheetOpenedAt || 0) < 500) return;
  const fn = actions[el.dataset.action];
  if (ui.locked && ui.route.view === 'live' && !LOCK_ALLOWED.has(el.dataset.action)) {
    e.preventDefault();
    return;
  }
  if (fn) {
    e.preventDefault();
    fn(el.dataset, el);
  }
});

// MARK: - Démarrage

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service worker', err));
}

Colors.loadClubColors().then(() => { if (ui.route.view === 'new') render(); });

Sync.onChange(refreshSyncUi);
Sync.init({
  getMatches: () => matches,
  setMatches: (list) => { matches = list; },
  persist: save,
  getPcEnd: (id) => (currentMatch()?.id === id && ui.pcEnd && ui.pcEnd > Date.now() ? ui.pcEnd : null),
  getCountdown: () => prefs.countdown,
  onRemoteChange: () => {
    // Matchs reçus d'un autre appareil : on rafraîchit sans fermer une feuille ouverte
    if (ui.route.view === 'home') render();
    else if (ui.route.view === 'live' && !currentMatch()) go('#/');
  },
});

onRoute();

// Filtres de l'écran Administration (saison, équipe)
document.addEventListener('change', (e) => {
  const k = e.target.dataset?.admin;
  if (!k) return;
  if (k === 'season') { adminState.season = e.target.value; adminState.team = ''; }
  if (k === 'team') { adminState.team = e.target.value; if (!adminState.team && adminState.tab === 'matchs') adminState.tab = 'equipes'; }
  render();
});
