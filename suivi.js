// suivi.js
// Page de suivi en direct pour les parents (lecture seule, sans compte).
// Elle reçoit une version du match sans noms (numéros uniquement) :
//  - au chargement et toutes les 30 s depuis la base (fonction get_shared_match),
//  - instantanément par diffusion en direct quand l'arbitre saisit quelque chose.
// Le chrono est recalculé ici à partir de l'heure de départ envoyée par l'arbitre.

import * as Report from './report.js';
import * as ShareImg from './share-image.js';
import { patch } from './patch.js';
import * as M from './model.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import * as Colors from './colors.js';

const app = document.getElementById('app');
const token = new URLSearchParams(location.search).get('t') || '';
// Arrivé depuis la page « En direct » du club : bouton pour revenir à la liste des matchs
const fromClub = new URLSearchParams(location.search).get('from') === 'club';
const backLink = fromClub ? '<a class="sv-back" href="direct.html">‹ Tous les matchs en direct</a>' : '';

const ui = { snap: null, status: 'loading', connected: false, reacts: new Map() };

// MARK: - Réactions des parents (24/12/2026)
// Uniquement des réactions toutes faites, jamais de texte. Pour ajouter une réaction plus tard :
// une ligne ici, avec un code court en minuscules (k) et soit un emoji (e), soit une petite image (img: 'icons/stickers/xxx.png').
// Le serveur n'a pas besoin d'être modifié.
const REACTIONS = [
  { k: 'clap', e: '👏', l: 'Bravo' },
  { k: 'like', e: '👍', l: 'Bien joué' },
  { k: 'fire', e: '🔥', l: 'Ça chauffe' },
  { k: 'strong', e: '💪', l: 'Allez' },
  { k: 'heart', e: '❤️', l: 'Fier' },
];
const RX = new Map(REACTIONS.map((r) => [r.k, r]));
// Phase de test : réactions seulement sur les matchs de test (« test » dans un nom d'équipe).
// Pour les ouvrir à tous les matchs, passer RX_FOR_ALL à true.
const RX_FOR_ALL = true; // ouvert à tous les matchs le 25/12/2026 (v64)
const rxOn = (m) => RX_FOR_ALL || /(^|[^\p{L}])test([^\p{L}]|$)/iu.test(`${m.teamA?.name || ''} ${m.teamB?.name || ''}`);
const rxIcon = (r) => (r.img ? `<img class="rx-img" src="${r.img}" alt="${r.l || ''}">` : r.e);
// identifiant anonyme et aléatoire du téléphone, seulement pour limiter le nombre de réactions
const device = (() => {
  try { let d = localStorage.getItem('hmm.rxdev'); if (!d) { d = 'd' + M.uuid().replace(/-/g, ''); localStorage.setItem('hmm.rxdev', d); } return d; }
  catch { return 'd' + M.uuid().replace(/-/g, ''); }
})();
const rxCount = (t, k) => ui.reacts.get(t)?.get(k) || 0;
const rxTotal = (t) => [...(ui.reacts.get(t)?.values() || [])].reduce((a, b) => a + b, 0);
function rxAdd(t, k, n = 1) {
  if (!RX.has(k)) return;
  if (!ui.reacts.has(t)) ui.reacts.set(t, new Map());
  ui.reacts.get(t).set(k, rxCount(t, k) + n);
}
function rxSet(rows) {
  ui.reacts = new Map();
  for (const r of rows || []) rxAdd(r.t, r.k, r.n);
}
// Petit résumé pour un bouton : la réaction la plus utilisée et le total
function rxSummary(t) {
  const m = ui.reacts.get(t);
  const total = rxTotal(t);
  if (!total) return '👏';
  const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => rxIcon(RX.get(k))).join('');
  return `${top}<b>${total}</b>`;
}
// Animation : l'emoji monte et s'efface (hors de #app pour ne pas être effacé par le rendu)
let floatsThisSecond = 0;
setInterval(() => { floatsThisSecond = 0; }, 1000);
// Animation façon « live » : l'emoji jaillit avec un petit rebond, une gerbe de mini-emojis éclate autour,
// puis il monte en ondulant doucement (léger balancement) et s'efface. mine = réaction envoyée par ce téléphone.
function rxFloat(k, x, y, mine = true) {
  const r = RX.get(k);
  if (!r || floatsThisSecond++ > 6) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const make = (cls, size) => {
    const el = document.createElement('span');
    el.className = cls;
    el.innerHTML = rxIcon(r);
    el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.fontSize = `${size}px`;
    document.body.appendChild(el);
    return el;
  };
  const el = make('rx-float', mine ? 44 : 36);
  if (!el.animate) { setTimeout(() => el.remove(), 2000); return; }
  const rise = Math.round(Math.min(window.innerHeight * 0.55, Math.max(160, y - window.scrollY - 30)));
  const amp = 14 + Math.random() * 14, phase = Math.random() * Math.PI * 2, drift = Math.random() * 50 - 25;
  const frames = [];
  const N = 12;
  for (let n = 0; n <= N; n++) {
    const t = n / N;
    const pop = t < 0.08 ? 0.4 + (t / 0.08) * 1.1 : t < 0.16 ? 1.5 - ((t - 0.08) / 0.08) * 0.5 : 1 - t * 0.25;
    const dx = Math.sin(phase + t * Math.PI * 2.2) * amp * Math.min(1, t * 4) + drift * t;
    const rot = Math.sin(phase + t * Math.PI * 2.2 + 0.6) * 12;
    frames.push({
      offset: t,
      transform: `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% - ${(rise * (1 - Math.pow(1 - t, 1.6))).toFixed(1)}px)) rotate(${rot.toFixed(1)}deg) scale(${pop.toFixed(2)})`,
      opacity: t < 0.06 ? t / 0.06 : t > 0.72 ? Math.max(0, (1 - t) / 0.28) : 1,
    });
  }
  el.animate(frames, { duration: reduce ? 1200 : 2800, easing: 'linear', fill: 'forwards' }).onfinish = () => el.remove();
  // petite gerbe autour du point de départ (seulement pour sa propre réaction)
  if (mine && !reduce) {
    for (let n = 0; n < 6; n++) {
      const p = make('rx-spark', 15);
      const a = (n / 6) * Math.PI * 2 + Math.random() * 0.5, d = 38 + Math.random() * 26;
      p.animate([
        { transform: 'translate(-50%, -50%) scale(.3)', opacity: 0 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * d * 0.6}px), calc(-50% + ${Math.sin(a) * d * 0.6}px)) scale(1)`, opacity: 1, offset: 0.35 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(.6)`, opacity: 0 },
      ], { duration: 700, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' }).onfinish = () => p.remove();
    }
  }
}
// MARK: - Animations des événements (25/12/2026)
// Jouées seulement quand un but, un PC, un stroke ou un carton arrive en direct : jamais à l'ouverture de la page
// ni dans le rapport. Phase de test : seulement sur les matchs de test (même réglage que les réactions).
const fxQueue = [];
let fxBusy = false;
function fxDetect(before, after) {
  if (!before || !after) return;
  const mb = M.matchFromSnapshot(before), ma = M.matchFromSnapshot(after);
  if (!rxOn(ma) || M.isMatchFinished(ma)) return;
  const known = new Set(mb.events.map((e) => e.id));
  const fresh = ma.events.filter((e) => !known.has(e.id) && M.isValidEvent(e)
    && ['goal', 'penaltyCorner', 'stroke', 'cardGreen', 'cardYellow', 'cardRed'].includes(e.type)
    && (!e.wallClock || Date.now() - e.wallClock < 90000)); // pas de rattrapage après une longue coupure
  for (const e of fresh) fxQueue.push({ e, m: ma });
  fxNext();
}
function fxNext() {
  if (fxBusy || !fxQueue.length) return;
  const item = fxQueue.shift();
  fxBusy = true;
  const done = () => { fxBusy = false; setTimeout(fxNext, 150); };
  // Pour un but ou un stroke, l'arbitre choisit souvent le numéro juste après : on attend un instant
  // et on relit la dernière version du match (numéro connu, ou but annulé entre-temps).
  const wait = ['goal', 'stroke'].includes(item.e.type) ? 1400 : 0;
  setTimeout(() => {
    const m = ui.snap ? M.matchFromSnapshot(ui.snap) : item.m;
    const e = m.events.find((x) => x.id === item.e.id) || item.e;
    if (!M.isValidEvent(e) || M.isMatchFinished(m)) { done(); return; }
    fxPlay(m, e, done);
  }, wait);
}
function fxPlay(m, e, done) {
  try {
    if (e.type === 'goal') fxGoal(m, e, done);
    else if (e.type === 'penaltyCorner') fxBanner(m, e, 'pc', done);
    else if (e.type === 'stroke') fxBanner(m, e, 'stroke', done);
    else fxCard(m, e, done);
  } catch (err) { console.warn(err); done(); }
}
const fxReduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const fxColor = (m, e) => Colors.teamColor(m, e.teamId === m.teamA.id ? 'A' : 'B');
function fxEl(cls, html, parent = document.body) {
  const el = document.createElement('div');
  el.className = cls; el.innerHTML = html;
  parent.appendChild(el);
  return el;
}
function fxGoal(m, e, done) {
  const c = fxColor(m, e), side = e.teamId === m.teamA.id ? 'A' : 'B';
  const who = M.whoLabel(m, e) || '#?';
  const tag = e.origin === 'pc' ? '<b class="fx-tag pc">PC</b>' : e.origin === 'stroke' ? '<b class="fx-tag ps">PS</b>' : '';
  const club = Colors.clubOf(M.teamName(m, e.teamId));
  // le chiffre du score saute (état gardé dans ui pour survivre au rendu de chaque seconde)
  ui.bump = { side, until: Date.now() + 1200 };
  render();
  if (fxReduce()) {
    const b = fxEl('fx-banner goal', `<div class="fx-big">BUT</div><div class="fx-sub">${esc(who)} · ${esc(club)}</div>`);
    b.style.setProperty('--c', c);
    setTimeout(() => { b.remove(); done(); }, 1600);
    return;
  }
  const wash = fxEl('fx-wash', '');
  wash.style.setProperty('--c', c);
  wash.animate([{ transform: 'translateX(-100%)', opacity: 0.9 }, { transform: 'translateX(100%)', opacity: 0.9 }], { duration: 900, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' }).onfinish = () => wash.remove();
  const b = fxEl('fx-banner goal', `<div class="fx-big"><span class="fx-ball">${Report.BALL}</span>BUT !${tag}</div><div class="fx-sub">${esc(who)} · ${esc(club)}</div>`);
  b.style.setProperty('--c', c);
  b.animate([
    { transform: 'translate(-50%, -50%) scale(.3)', opacity: 0 },
    { transform: 'translate(-50%, -50%) scale(1.12)', opacity: 1, offset: 0.12 },
    { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.2 },
    { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.82 },
    { transform: 'translate(-50%, -60%) scale(.9)', opacity: 0 },
  ], { duration: 2300, easing: 'ease-out', fill: 'forwards' }).onfinish = () => { b.remove(); done(); };
  // confettis aux couleurs de l'équipe qui marque
  const cols = [c, c, '#FFFFFF', c, '#FFD54A'];
  for (let n = 0; n < 46; n++) {
    const p = fxEl('fx-confetti', '');
    const w = 6 + Math.random() * 6;
    p.style.cssText = `left:${Math.random() * 100}vw;width:${w}px;height:${w * (1.4 + Math.random())}px;background:${cols[n % cols.length]}`;
    const fall = window.innerHeight * (0.55 + Math.random() * 0.45), sway = Math.random() * 120 - 60, spin = Math.random() * 720 - 360;
    p.animate([
      { transform: `translate(0, -20px) rotate(0deg)`, opacity: 1 },
      { transform: `translate(${sway}px, ${fall}px) rotate(${spin}deg)`, opacity: 0.9, offset: 0.85 },
      { transform: `translate(${sway * 1.2}px, ${fall * 1.1}px) rotate(${spin * 1.2}deg)`, opacity: 0 },
    ], { duration: 1700 + Math.random() * 900, delay: Math.random() * 250, easing: 'cubic-bezier(.25,.6,.4,1)', fill: 'forwards' }).onfinish = () => p.remove();
  }
  if (navigator.vibrate) try { navigator.vibrate([60, 40, 60]); } catch {}
}
function fxBanner(m, e, kind, done) {
  const club = Colors.clubOf(M.teamName(m, e.teamId));
  const who = kind === 'stroke' ? M.whoLabel(m, e) : '';
  const reduce = fxReduce();
  let dim = null;
  if (kind === 'stroke' && !reduce) {
    // effet « projecteur » : l'écran s'assombrit un instant autour de la bannière
    dim = fxEl('fx-dim', '');
    dim.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 2200, fill: 'forwards' }).onfinish = () => dim.remove();
  }
  const b = fxEl(`fx-banner ${kind}`, `<div class="fx-big">${kind === 'pc' ? 'PENALTY CORNER' : 'STROKE'}</div><div class="fx-sub">${who ? esc(who) + ' · ' : ''}${esc(club)}</div>`);
  if (reduce) { setTimeout(() => { b.remove(); done(); }, 1500); return; }
  b.animate(kind === 'pc' ? [
    { transform: 'translate(-50%, -260%)', opacity: 0 },
    { transform: 'translate(-50%, -42%)', opacity: 1, offset: 0.16 },
    { transform: 'translate(-50%, -54%)', offset: 0.24 },
    { transform: 'translate(-50%, -50%)', opacity: 1, offset: 0.3 },
    { transform: 'translate(-50%, -50%)', opacity: 1, offset: 0.82 },
    { transform: 'translate(-50%, -50%) scale(.92)', opacity: 0 },
  ] : [
    { transform: 'translate(-50%, -50%) scale(1.6)', opacity: 0, filter: 'blur(6px)' },
    { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, filter: 'blur(0)', offset: 0.18 },
    { transform: 'translate(-50%, -50%) scale(1.04)', offset: 0.5 },
    { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.82 },
    { transform: 'translate(-50%, -50%) scale(.92)', opacity: 0 },
  ], { duration: 2200, easing: 'ease-out', fill: 'forwards' }).onfinish = () => { b.remove(); done(); };
}
function fxCard(m, e, done) {
  const col = Report.EV_COLORS[e.type];
  const who = M.whoLabel(m, e) || '';
  const isA = e.teamId === m.teamA.id;
  const card = fxEl('fx-card', `<span>${esc(who)}</span>`);
  card.style.background = col;
  if (e.type === 'cardYellow') card.style.color = '#3B2F00';
  const lbl = fxEl('fx-cardlbl', `${e.type === 'cardGreen' ? 'Carton vert' : e.type === 'cardYellow' ? 'Carton jaune' : 'Carton rouge'} · ${esc(Colors.clubOf(M.teamName(m, e.teamId)))}`);
  if (fxReduce()) { setTimeout(() => { card.remove(); lbl.remove(); done(); }, 1500); return; }
  const tx = (isA ? -1 : 1) * window.innerWidth * 0.32;
  card.animate([
    { transform: 'translate(-50%, 40vh) rotateY(180deg) rotate(-25deg) scale(.6)', opacity: 0 },
    { transform: 'translate(-50%, -50%) rotateY(0deg) rotate(-6deg) scale(1.1)', opacity: 1, offset: 0.22 },
    { transform: 'translate(-50%, -50%) rotateY(0deg) rotate(0deg) scale(1)', opacity: 1, offset: 0.3 },
    { transform: 'translate(-50%, -50%) rotate(0deg) scale(1)', opacity: 1, offset: 0.7 },
    { transform: `translate(calc(-50% + ${tx}px), -38vh) rotate(${isA ? -12 : 12}deg) scale(.35)`, opacity: 0 },
  ], { duration: 2400, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' }).onfinish = () => { card.remove(); done(); };
  lbl.animate([{ opacity: 0 }, { opacity: 0, offset: 0.2 }, { opacity: 1, offset: 0.3 }, { opacity: 1, offset: 0.66 }, { opacity: 0, offset: 0.76 }, { opacity: 0 }], { duration: 2400, fill: 'forwards' }).onfinish = () => lbl.remove();
}

let lastSent = 0;
let channelRef = null;
async function rxSend(t, k, x, y) {
  const now = Date.now();
  if (now - lastSent < 1100) { rxFloat(k, x, y); return; } // trop rapide : on montre l'animation sans compter
  lastSent = now;
  rxHintDone();
  rxAdd(t, k); rxFloat(k, x, y); render();
  try {
    const { data, error } = await sb.rpc('hmm_react', { p_token: token, p_target: t, p_kind: k, p_device: device });
    if (error || data !== true) { rxAdd(t, k, -1); render(); return; }
    channelRef?.send({ type: 'broadcast', event: 'react', payload: { t, k, d: device } });
  } catch { rxAdd(t, k, -1); render(); }
}
// Choix de la réaction pour une équipe ou un but
function rxPicker(t, anchor) {
  rxClose();
  const box = anchor.getBoundingClientRect();
  const el = document.createElement('div');
  el.id = 'rx-picker';
  el.innerHTML = REACTIONS.map((r) => `<button data-k="${r.k}" aria-label="${r.l || r.k}">${rxIcon(r)}${rxCount(t, r.k) ? `<small>${rxCount(t, r.k)}</small>` : ''}</button>`).join('');
  document.body.appendChild(el);
  const w = el.offsetWidth;
  el.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, box.left + box.width / 2 - w / 2))}px`;
  el.style.top = `${Math.max(8, box.top + window.scrollY - el.offsetHeight - 8)}px`;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    const r = b.getBoundingClientRect();
    rxSend(t, b.dataset.k, r.left + r.width / 2, r.top + window.scrollY);
    rxClose();
  });
}
// Petite astuce affichée jusqu'à la première réaction (ou jusqu'à ce qu'on la ferme)
function rxHint() { try { return !localStorage.getItem('hmm.rxhint'); } catch { return false; } }
function rxHintDone() { try { localStorage.setItem('hmm.rxhint', '1'); } catch {} }
function rxClose() { document.getElementById('rx-picker')?.remove(); }
document.addEventListener('click', (e) => { if (!e.target.closest('#rx-picker, [data-act="rx-pick"]')) rxClose(); });
window.addEventListener('scroll', rxClose, { passive: true });

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const sb = window.supabase?.createClient
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

function apply(snapshot) {
  if (!snapshot) return;
  if (ui.snap && (snapshot.sentAt || 0) < (ui.snap.sentAt || 0)) return; // version plus ancienne
  const before = ui.snap;
  ui.snap = snapshot;
  try { fxDetect(before, snapshot); } catch (e) { console.warn(e); }
  ui.status = 'ok';
}

async function load() {
  if (!sb || token.length < 20) { ui.status = 'gone'; render(); return; }
  try {
    const [{ data, error }, rx] = await Promise.all([
      sb.rpc('get_shared_match', { p_token: token }),
      // la requête Supabase n'a pas de .catch : on l'enveloppe pour qu'une erreur des réactions ne bloque jamais le match
      (async () => { try { return await sb.rpc('hmm_reactions_of', { p_token: token }); } catch { return {}; } })(),
    ]);
    if (error) throw error;
    if (Array.isArray(rx?.data)) rxSet(rx.data);
    if (!data) { ui.snap = null; ui.status = 'gone'; }
    else apply(data);
  } catch (err) {
    console.warn(err);
    if (!ui.snap) ui.status = 'error';
  }
  render();
}

function connect() {
  if (!sb || token.length < 20) return;
  const channel = sb.channel('share-' + token, { config: { presence: { key: M.uuid() } } });
  channelRef = channel;
  channel
    .on('broadcast', { event: 'snap' }, ({ payload }) => { apply(payload); render(); })
    .on('broadcast', { event: 'stop' }, () => { ui.snap = null; ui.status = 'gone'; render(); })
    .on('broadcast', { event: 'react' }, ({ payload }) => {
      if (!payload || payload.d === device || !RX.has(payload.k)) return;
      rxAdd(payload.t, payload.k);
      const bar = document.querySelector('.sv-rbar');
      const r = bar?.getBoundingClientRect();
      if (r) rxFloat(payload.k, r.left + 30 + Math.random() * (r.width - 60), r.top + window.scrollY, false);
      render();
    })
    .subscribe((status) => {
      ui.connected = status === 'SUBSCRIBED';
      if (ui.connected) {
        channel.track({ since: Date.now() });
        load(); // rattrape ce qui a pu être manqué pendant la déconnexion
      }
      render();
    });
}

// MARK: - Rendu (design E)

function logo(url, name, color) {
  const initials = (Colors.clubOf(name) || name).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const fallback = `<span class="sv-logo sv-initials" style="background:${color}">${esc(initials)}</span>`;
  // Logo net (27/12/2026) : copie 200 px du dépôt, sinon original hockey.be ; repli sur l'adresse reçue puis les initiales
  const { src, fallback: fb } = Colors.bestLogo(url, name);
  if (!src) return fallback;
  const last = `this.outerHTML='${fallback.replace(/'/g, '&#39;').replace(/"/g, '&quot;')}'`;
  const onerr = fb ? `if(this.dataset.fb&&!this.dataset.t){this.dataset.t=1;this.src=this.dataset.fb}else{${last}}` : last;
  return `<img class="sv-logo" src="${esc(src)}"${fb ? ` data-fb="${esc(fb)}"` : ''} alt="" referrerpolicy="no-referrer" onerror="${onerr}">`;
}

function cardChip(type) {
  const c = type === 'cardGreen' ? '#16A34A' : type === 'cardYellow' ? '#E0B100' : '#D3392C';
  return `<span class="sv-chip" style="background:${c}"></span>`;
}

function render() {
  if (ui.status === 'loading') { patch(app, backLink + '<div class="msg"><b>Chargement…</b></div>'); return; }
  if (ui.status === 'gone') {
    patch(app, `${backLink}<div class="msg"><b>Ce suivi n'est plus disponible</b>Le partage a été arrêté ou le lien a expiré.</div>`);
    return;
  }
  if (ui.status === 'error' || !ui.snap) {
    patch(app, `${backLink}<div class="msg"><b>Connexion impossible</b>Vérifie ta connexion internet. La page réessaie toute seule.</div>`);
    return;
  }

  const s = ui.snap;
  const m = M.matchFromSnapshot(s);
  const now = Date.now();
  const cA = Colors.teamColor(m, 'A');
  const cB = Colors.teamColor(m, 'B');
  const colorOf = (teamId) => (teamId === m.teamA.id ? cA : cB);
  const score = M.currentScore(m);
  const finished = M.isMatchFinished(m);
  const rxEnabled = rxOn(m);
  const notStarted = M.isNotStarted(m) && !m.events.length;

  // Match terminé : la page devient le rapport de fin de match (20/12/2026), numéros seulement
  if (finished) {
    const hidden = { pc: s.showPC === false, cards: s.showCards === false };
    patch(app, `${backLink}
      <div class="sv-report">
        <div class="sv-rp-title">Rapport de fin de match</div>
        ${Report.reportHtml(m, { hidePC: hidden.pc, hideCards: hidden.cards })}
        ${rxReport(m, cA, cB)}
        <div class="row2">
          <button class="btn primary" data-act="rp-image">Partager l'image</button>
          <button class="btn outline" data-act="rp-copy">Copier le texte</button>
        </div>
        <div class="foot">Joueurs affichés par leur numéro uniquement · <a href="confidentialite.html">Confidentialité</a><br>Ce rapport reste disponible 24 heures après la fin du match.</div>
      </div>`);
    return;
  }
  const clock = `${M.periodLabel(m)} · ${M.formatMMSS(M.clockSeconds(m, now, s.countdown !== false))}`;

  let status;
  if (finished) status = '<span class="sv-status done">Terminé</span>';
  else if (notStarted) status = `<span class="sv-status">${m.info?.time ? 'Coup d\'envoi ' + esc(m.info.time) : 'À venir'}</span>`;
  else if (m.clockIsRunning) status = '<span class="sv-status live"><span class="dot"></span>En direct</span>';
  else if (M.isOnBreak(m)) status = `<span class="sv-status pause">${M.breakLabel(m)}</span>`;
  else status = '<span class="sv-status pause">Pause</span>';

  // Chrono bien visible sous le score (sauf avant le coup d'envoi)
  const brk = !finished && M.isOnBreak(m) ? M.breakRemaining(m, now) : null;
  const clockHtml = notStarted ? '' : brk != null ? `
    <div class="sv-clock pause brk">
      <span class="sv-clock-period">${M.breakLabel(m)}</span>
      <span class="sv-clock-note">${brk > 0 ? M.nextPeriodLabel(m) + ' dans' : 'Reprise imminente'}</span>
      ${brk > 0 ? `<span class="sv-clock-time num">${M.formatMMSS(brk)}</span>` : ''}
    </div>` : `
    <div class="sv-clock ${finished ? 'done' : m.clockIsRunning ? 'live' : 'pause'}">
      <span class="sv-clock-period">${finished ? 'Fin' : M.periodLabel(m)}</span>
      ${finished ? '' : `<span class="sv-clock-time num">${M.formatMMSS(M.clockSeconds(m, now, s.countdown !== false))}</span>`}
    </div>`;

  const pool = m.info?.pool ? m.info.pool.replace(/ (Indoor|Outdoor) - /, ' ').replace(/ - /g, ' ') : '';
  const tabs = M.scorePerPeriod(m).map((p, i) => {
    const cur = i === m.clockPeriodIndex && !finished && !notStarted;
    const future = i > m.clockPeriodIndex || notStarted;
    // un tap sur un quart-temps déjà joué fait défiler la ligne du temps jusqu'à lui
    return future
      ? `<span class="fut"><b>${p.label}</b></span>`
      : `<span class="${cur ? 'cur' : ''}" data-act="q-jump" data-q="${i}" role="button" aria-label="Aller à ${p.label}"><b>${p.label}</b> ${p.a}-${p.b}</span>`;
  }).join('');

  // PC en cours
  let pcHtml = '';
  if (s.showPC && s.pcEnd && s.pcEnd > now) {
    const lastPC = M.sortedEventsNewestFirst(m).find((e) => e.type === 'penaltyCorner');
    const team = lastPC ? Colors.clubOf(M.teamName(m, lastPC.teamId)) : '';
    pcHtml = `<div class="sv-center"><span class="sv-pill ${rxOn(m) ? 'pc-live' : ''}"><span class="dot" style="background:#F97316"></span>Penalty corner en cours${team ? ' · ' + esc(team) : ''}</span></div>`;
  }

  // Gardien sorti : bandeau tant que l'équipe joue sans gardien
  const noGK = [m.teamA, m.teamB].filter((t) => !finished && M.gkIsOut(m, t.id))
    .map((t) => `<div class="sv-center"><span class="sv-pill nogk"><span class="dot" style="background:#B42318"></span>${esc(Colors.clubOf(t.name) || t.name)} joue sans gardien</span></div>`).join('');
  pcHtml += noGK;

  // Suspensions en cours (chaque équipe de son côté)
  let suspHtml = '';
  if (s.showCards) {
    const all = M.activeSuspensions(m, now);
    const side = (teamId) => all.filter((x) => x.teamId === teamId).map((x) => `
      <span class="sv-susp">${cardChip(x.type)}<b>${esc(M.whoLabel(m, x) || '?')}</b><span class="hint">${x.type === 'cardRed' ? 'exclu' : 'suspendu'}</span><b class="num rem">${x.remainingSeconds == null ? '' : M.formatMMSS(x.remainingSeconds)}</b></span>`).join('');
    const a = side(m.teamA.id);
    const b = side(m.teamB.id);
    if (a || b) suspHtml = `<div class="sv-susps"><div>${a}</div><div>${b}</div></div>`;
  }

  // Ligne de temps : par période, la plus récente en haut ; chaque équipe de son côté
  const events = M.sortedEventsNewestFirst(m);
  let running = { a: score.a, b: score.b };
  // chaque quart-temps commencé a son repère (même sans événement), pour pouvoir y sauter depuis les onglets
  const lastP = notStarted ? -1 : Math.max(m.clockPeriodIndex, ...events.map((e) => e.periodIndex));
  const flashing = ui.flashQ && ui.flashQ.until > Date.now() ? ui.flashQ.q : -1;
  const sep = (p) => `<div class="sv-sep ${p === flashing ? 'flash' : ''}" id="sv-q-${p}"><span>${M.periodLabelFromIndex(m, p)}</span></div>`;
  const rowOf = (e) => {
    let html = '';
    const isA = e.teamId === m.teamA.id;
    const c = colorOf(e.teamId);
    const num = M.whoLabel(m, e);
    let content;
    if (e.type === 'goal') {
      const orig = e.origin === 'pc' ? ' (PC)' : e.origin === 'stroke' ? ' (stroke)' : '';
      // pas d'icône tant que personne n'a réagi : on touche le but lui-même pour l'applaudir
      const rx = rxTotal('goal:' + e.id) ? `<span class="rx-btn sm rx-count">${rxSummary('goal:' + e.id)}</span>` : '';
      const pill = `<span class="sv-goal ${rxEnabled ? 'rx-tap' : ''}" ${rxEnabled ? `data-act="rx-pick" data-t="goal:${esc(e.id)}" role="button" aria-label="Applaudir ce but"` : ''} style="background:${c}">${Report.ballIcon(e.origin)}${esc(num || '#?')} <span>· ${running.a}-${running.b}</span></span>`;
      // compteur du côté extérieur, loin de la ligne du temps
      content = !rxEnabled ? pill : isA ? rx + pill : pill + rx;
      if (isA) running.a--; else running.b--;
    } else if (e.type.startsWith('card')) {
      content = isA ? `<span class="sv-ev">${esc(num || 'Carton')}${cardChip(e.type)}</span>` : `<span class="sv-ev">${cardChip(e.type)}${esc(num || 'Carton')}</span>`;
    } else if (M.GK_TYPES.includes(e.type)) {
      content = `<span class="sv-ev sv-gk">${e.type === 'gkOut' ? 'Gardien sorti' : 'Gardien rentré'}</span>`;
    } else {
      const who = e.type === 'stroke' && num ? ' ' + esc(num) : '';
      content = `<span class="sv-ev" style="color:${c};font-weight:700">${e.type === 'penaltyCorner' ? 'Penalty corner' : 'Stroke'}${who}</span>`;
    }
    const time = `<span class="sv-time num">${M.formatMMSS(e.secondsIntoPeriod)}</span>`;
    html += isA
      ? `<div class="sv-row"><span class="l">${content}</span>${time}<span></span></div>`
      : `<div class="sv-row"><span></span>${time}<span class="r">${content}</span></div>`;
    return html;
  };
  let rows = '';
  for (let p = lastP; p >= 0; p--) {
    const evs = events.filter((e) => e.periodIndex === p);
    rows += sep(p) + (evs.length ? evs.map(rowOf).join('') : '<div class="sv-none">Aucun événement</div>');
  }

  // Statistiques
  let stats = '';
  if (s.showPC) {
    const pcs = M.currentPCs(m);
    const st = M.currentStrokes(m);
    const pg = M.convertedFor(m, 'pc');
    const sg = M.convertedFor(m, 'stroke');
    const total = pcs.a + pcs.b;
    stats = `
      <div class="sv-card sv-stats">
        <div class="sv-stat"><b style="color:${cA}">${pg.a}/${pcs.a}</b>
          <div><span class="hint">Penalty corners <small>(convertis / obtenus)</small></span>
            <div class="sv-bar">${total ? `<span style="flex:${pcs.a};background:${cA}"></span><span style="flex:${pcs.b};background:${cB}"></span>` : '<span style="flex:1;background:#E5E7EB"></span>'}</div>
          </div>
          <b style="color:${cB};text-align:right">${pg.b}/${pcs.b}</b></div>
        <div class="sv-stat"><b>${sg.a}/${st.a}</b><span class="hint" style="text-align:center">Strokes<br><small>convertis / obtenus</small></span><b style="text-align:right">${sg.b}/${st.b}</b></div>
      </div>`;
  }

  // Buteurs : même liste que le rapport (une balle par but)
  const sc = Report.scorersBlock({ scorersA: M.scorersSummary(m, m.teamA.id), scorersB: M.scorersSummary(m, m.teamB.id) });
  if (sc) stats = `<div class="sv-card sv-scorers">${sc}</div>` + stats;

  const when = m.info?.date ? `${m.info.date.split('-').reverse().slice(0, 2).join('/')}${m.info.time ? ' ' + m.info.time : ''}` : '';
  const foot = [when, m.info?.venue].filter(Boolean).join(' · ');
  const bumping = ui.bump && ui.bump.until > Date.now();
  const bumpA = bumping && ui.bump.side === 'A', bumpB = bumping && ui.bump.side === 'B';

  patch(app, `${backLink}
    <header class="sv-head">
      <div class="sv-top"><span class="sv-pool">${esc(pool || 'Match de hockey')}</span>${status}</div>
      <div class="sv-teams">
        <div class="sv-team ${rxEnabled ? 'rx-tap' : ''}" ${rxEnabled ? `data-act="rx-pick" data-t="team:A" role="button" aria-label="Encourager ${esc(m.teamA.name)}"` : ''}>${logo(m.info?.logoA, m.teamA.name, cA)}<span>${esc(m.teamA.name)}</span>${rxEnabled && rxTotal('team:A') ? `<span class="rx-btn">${rxSummary('team:A')}</span>` : ''}</div>
        <div class="sv-score num"><span class="${bumpA ? 'bump' : ''}" style="color:${cA}">${score.a}</span><i>:</i><span class="${bumpB ? 'bump' : ''}" style="color:${cB}">${score.b}</span></div>
        <div class="sv-team ${rxEnabled ? 'rx-tap' : ''}" ${rxEnabled ? `data-act="rx-pick" data-t="team:B" role="button" aria-label="Encourager ${esc(m.teamB.name)}"` : ''}>${logo(m.info?.logoB, m.teamB.name, cB)}<span>${esc(m.teamB.name)}</span>${rxEnabled && rxTotal('team:B') ? `<span class="rx-btn">${rxSummary('team:B')}</span>` : ''}</div>
      </div>
      ${clockHtml}
      <div class="sv-tabs" style="grid-template-columns: repeat(${M.totalPeriods(m)}, minmax(0, 1fr))">${tabs}</div>
      <div class="sv-band"><span style="background:${cA}"></span><span style="background:${cB}"></span></div>
    </header>
    ${rxEnabled && rxHint() ? '<div class="rx-hint" data-act="rx-hint-close">Astuce : touchez une équipe ou un but pour l\'applaudir <b>✕</b></div>' : ''}
    ${rxEnabled ? `<div class="sv-rbar" role="group" aria-label="Réagir au match">
      <span class="sv-rbar-l">Réagir</span>
      ${REACTIONS.map((r) => `<button data-act="rx-match" data-k="${r.k}" aria-label="${r.l || r.k}">${rxIcon(r)}${rxCount('match', r.k) ? `<small>${rxCount('match', r.k)}</small>` : ''}</button>`).join('')}
    </div>` : ''}
    <div class="sv-body">
      <div class="sv-main">
        ${pcHtml}
        ${suspHtml}
        <div class="sv-card sv-timeline">${rows || '<div class="sv-empty">Aucune action pour le moment</div>'}</div>
      </div>
      <aside class="sv-side">
        ${stats}
        <div class="sv-card sv-info">
          <span class="sv-info-title">Infos du match</span>
          ${when ? `<div><span class="hint">Date</span><b>${esc(when)}</b></div>` : ''}
          ${m.info?.venue ? `<div><span class="hint">Lieu</span><b>${esc(m.info.venue)}</b></div>` : ''}
          <div><span class="hint">Format</span><b>${esc((M.formatOf(m).indoor ? 'Indoor ' : 'Outdoor ') + M.formatOf(m).label)}</b></div>
          <div><span class="hint">Direct</span><b>${ui.connected ? 'Mise à jour en temps réel' : 'Reconnexion…'}</b></div>
          <div><span class="hint">Confidentialité</span><b>Joueurs par numéro uniquement · <a href="confidentialite.html">en savoir plus</a></b></div>
          <div><span class="hint">Aide</span><b><a href="aide.html#parents">Comment ça marche</a></b></div>
        </div>
        <div class="foot">${esc(foot)}${foot ? '<br>' : ''}${ui.connected ? 'Mise à jour en temps réel' : 'Reconnexion…'} · lecture seule<br><a href="aide.html#parents">Comment ça marche</a> · <a href="confidentialite.html">Confidentialité</a> · joueurs affichés par leur numéro uniquement</div>
      </aside>
    </div>
  `);
}

// Encouragements dans le rapport de fin de match
function rxReport(m, cA, cB) {
  if (!rxOn(m)) return '';
  const all = [...ui.reacts.values()].reduce((n, mm) => n + [...mm.values()].reduce((a, b) => a + b, 0), 0);
  if (!all) return '';
  const byKind = REACTIONS.map((r) => [r, [...ui.reacts.values()].reduce((n, mm) => n + (mm.get(r.k) || 0), 0)]).filter(([, n]) => n);
  const line = (t) => REACTIONS.filter((r) => rxCount(t, r.k)).map((r) => `<span class="rx-c">${rxIcon(r)}<b>${rxCount(t, r.k)}</b></span>`).join('') || '<span class="hint">–</span>';
  const goals = m.events.filter((e) => e.type === 'goal' && M.isValidEvent(e) && rxTotal('goal:' + e.id))
    .sort((a, b) => rxTotal('goal:' + b.id) - rxTotal('goal:' + a.id)).slice(0, 3);
  return `<div class="sv-card rx-report">
    <div class="rx-rt">Encouragements des supporters <b>${all}</b></div>
    <div class="rx-row">${byKind.map(([r, n]) => `<span class="rx-c big">${rxIcon(r)}<b>${n}</b></span>`).join('')}</div>
    <div class="rx-teams">
      <div><span class="rx-dot" style="background:${cA}"></span><span class="rx-tn">${esc(m.teamA.name)}</span><span class="rx-l">${line('team:A')}</span></div>
      <div><span class="rx-dot" style="background:${cB}"></span><span class="rx-tn">${esc(m.teamB.name)}</span><span class="rx-l">${line('team:B')}</span></div>
    </div>
    ${goals.length ? `<div class="rx-sub">Buts les plus applaudis</div>${goals.map((e) => `<div class="rx-goal">${Report.ballIcon(e.origin)}<b>${esc(M.whoLabel(m, e) || '#?')}</b><span class="hint">${esc(M.teamName(m, e.teamId))}</span><span class="rx-l">${line('goal:' + e.id)}</span></div>`).join('')}` : ''}
  </div>`;
}

// Boutons du rapport (page parents)
function reportMatch() {
  const s = ui.snap;
  const m = M.matchFromSnapshot(s);
  m.hiddenStats = { pc: s.showPC === false, cards: s.showCards === false };
  return m;
}
let toastTimer = null;
function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}
app.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || !ui.snap) return;
  if (b.dataset.act === 'rx-pick') { e.stopPropagation(); if (document.getElementById('rx-picker')) rxClose(); else rxPicker(b.dataset.t, b); return; }
  if (b.dataset.act === 'q-jump') {
    const el = document.getElementById('sv-q-' + b.dataset.q);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      // l'état est gardé dans ui : le rendu de chaque seconde (patch) l'effacerait sinon
      ui.flashQ = { q: Number(b.dataset.q), until: Date.now() + 3200 };
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    }
    return;
  }
  if (b.dataset.act === 'rx-hint-close') { rxHintDone(); render(); return; }
  if (b.dataset.act === 'rx-match') { const r = b.getBoundingClientRect(); rxSend('match', b.dataset.k, r.left + r.width / 2, r.top + window.scrollY); return; }
  const m = reportMatch();
  if (b.dataset.act === 'rp-copy') {
    try { await navigator.clipboard.writeText(M.reportText(m, { hidePC: m.hiddenStats.pc, hideCards: m.hiddenStats.cards })); toast('Rapport copié'); }
    catch { toast('Copie impossible sur ce navigateur'); }
  } else if (b.dataset.act === 'rp-image') {
    toast('Préparation de l\'image…');
    try {
      const res = await ShareImg.shareReportImage(m);
      if (res === 'downloaded') toast('Image téléchargée');
    } catch (err) {
      if (err?.name === 'NotAllowedError') toast('Image prête : touche encore « Partager l\'image »');
      else toast('Impossible de créer l\'image');
    }
  }
});

// MARK: - Démarrage

connect();
Colors.loadClubColors().then(() => render()).catch(() => {}); // copies des logos (nettes)
load();
setInterval(load, 30000);
setInterval(() => { if (ui.snap) render(); }, 500);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });
