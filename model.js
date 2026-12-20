// model.js
// HockeyMatchManager web — modèle de données et logique de match.
// Traduction de SDModels.swift et MatchHelpers.swift.
// Les dates sont stockées en millisecondes (Date.now()).

// MARK: - Formats

// Durées : Règlement sportif hockey.be 2026-2027 (Outdoor art. 34, Indoor art. 29).
// Cartons : outdoor vert 2 min, jaune 5 min min. ; indoor vert 1 min, jaune 2 ou 4 min (Règles de jeu indoor 14.1).
// Préparation d'un PC : 40 s outdoor, 30 s indoor.
const OUTDOOR = { indoor: false, green: 120, yellow: 300, pc: 40 };
const INDOOR = { indoor: true, green: 60, yellow: 120, pc: 30 };

export const FORMATS = {
  halves35:    { ...OUTDOOR, periods: 2, duration: 35 * 60,      label: '2×35',    hint: 'Outdoor (par défaut)' },
  quarters175: { ...OUTDOOR, periods: 4, duration: 17 * 60 + 30, label: '4×17:30', hint: 'Belgian League' },
  halves30:    { ...OUTDOOR, periods: 2, duration: 30 * 60,      label: '2×30',    hint: 'Gents, Ladies, U14' },
  halves25:    { ...OUTDOOR, periods: 2, duration: 25 * 60,      label: '2×25',    hint: 'U10 à U12' },
  quarters15:  { ...INDOOR,  periods: 4, duration: 15 * 60,      label: '4×15',    hint: 'Indoor (par défaut)' },
  quarters10:  { ...INDOOR,  periods: 4, duration: 10 * 60,      label: '4×10',    hint: 'Indoor Honneur, U9 à U12' },
};

export const OUTDOOR_FORMATS = ['halves35', 'quarters175', 'halves30', 'halves25'];
export const INDOOR_FORMATS = ['quarters15', 'quarters10'];

export function formatOf(m) {
  return FORMATS[m.format] || FORMATS.halves35;
}

export function pcSeconds(m) {
  return formatOf(m).pc;
}
export const MAX_PLAYERS = 16;

// MARK: - Identifiants

export function uuid() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  // Repli pour les contextes non sécurisés (ex. ouverture via file://)
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/// Jeton de partage aléatoire (22 caractères, environ 130 bits).
export function randomToken(length = 22) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

// MARK: - Stockage local

const STORAGE_KEY = 'hmm.matches.v1';

export function loadMatches() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveMatches(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch (err) {
    console.error('Erreur sauvegarde', err);
    return false;
  }
}

// MARK: - Confidentialité : noms et durée de conservation (14/12/2026)

/// Les matchs sont effacés 12 mois après leur date (en ligne par la tâche de nuit Supabase,
/// sur le téléphone au démarrage de l'appli). Même règle des deux côtés.
export const RETENTION_DAYS = 365;

/// Date du match (calendrier hockey.be), sinon date de création.
export function matchDay(m) {
  const d = m?.info?.date;
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const [y, mo, da] = d.split('-').map(Number);
    return new Date(y, mo - 1, da);
  }
  return new Date(m?.createdAt || Date.now());
}

export function isExpired(m, now = Date.now()) {
  const limit = new Date(now);
  limit.setHours(0, 0, 0, 0);
  limit.setDate(limit.getDate() - RETENTION_DAYS);
  return matchDay(m) < limit;
}

/// Copie du match envoyée en ligne : sans les noms des joueurs (numéros et rôles gardés).
export function withoutNames(m) {
  const strip = (team) => (team ? { ...team, players: (team.players || []).map((p) => ({ ...p, name: '' })) } : team);
  return { ...m, teamA: strip(m.teamA), teamB: strip(m.teamB) };
}

/// Match reçu du serveur (sans noms) : on remet les noms connus sur ce téléphone, joueur par joueur.
export function restoreNames(remote, local) {
  if (!local) return remote;
  const known = new Map();
  for (const team of [local.teamA, local.teamB]) {
    for (const p of team?.players || []) if (p.name) known.set(p.id, p.name);
  }
  if (!known.size) return remote;
  const fill = (team) => (team ? { ...team, players: (team.players || []).map((p) => (!p.name && known.has(p.id) ? { ...p, name: known.get(p.id) } : p)) } : team);
  return { ...remote, teamA: fill(remote.teamA), teamB: fill(remote.teamB) };
}

// MARK: - Création

export function defaultSelections(count = 16) {
  const result = [{ number: 1, isGK: true, isCaptain: false, name: '' }];
  for (let n = 2; n <= count; n++) result.push({ number: n, isGK: false, isCaptain: false, name: '' });
  return result;
}

/// Nombre maximum de joueurs sur la feuille de match (règlements sportifs hockey.be 2026-2027) :
/// indoor 12 ; outdoor 16, sauf U10 à U12, Gents et Ladies 12, et 35+ / 45+ 18.
export function maxPlayers(format, pool = '') {
  const f = FORMATS[format] || FORMATS.halves35;
  if (f.indoor) return 12;
  const head = (pool || '').split(' - ')[0];
  if (/\b(35|45)\+/.test(head)) return 18;
  const age = Number((head.match(/\bU(\d+)\b/) || [])[1] || 0);
  if (age >= 10 && age <= 12) return 12;
  if (/Ladies|Gentlem/i.test(head)) return 12;
  if (!pool && format === 'halves25') return 12;
  return 16;
}

export function draftMaxPlayers(d) {
  return maxPlayers(d.format, d.info?.pool);
}

export function newMatchDraft() {
  return {
    teamAName: '',
    teamBName: '',
    format: 'halves35',
    yellowDefaultSeconds: 300,
    halftimeSeconds: 300, // mi-temps outdoor : 5 min, 10 min avec arbitres RBHA
    selections: { A: defaultSelections(16), B: defaultSelections(16) },
    touched: { A: false, B: false }, // composition modifiée à la main ou reprise d'un match précédent
    rosterFrom: { A: null, B: null }, // date du match d'où vient la composition reprise
    info: null, // { date, time, pool, venue, logoA, logoB, source } si importé du calendrier
    colors: null, // { A, B } couleurs d'équipe choisies à la main (sinon calculées d'après les clubs)
    umpire1: '', umpire2: '', // arbitres du match (rapport seulement, jamais sur la page parents)
  };
}

export function draftIsValid(d) {
  const max = draftMaxPlayers(d);
  const fits = d.editId || (d.selections.A.length <= max && d.selections.B.length <= max);
  return d.teamAName.trim() !== '' && d.teamBName.trim() !== ''
    && d.selections.A.length > 0 && d.selections.B.length > 0 && fits;
}

/// Composition de l'équipe du même nom lors de son dernier match (numéros, noms, rôles).
/// Les numéros viennent du dernier match. Un numéro sans nom est complété avec le nom le plus récent
/// trouvé pour ce numéro dans les matchs plus anciens de la même équipe, puis dans les noms importés
/// (`book`). Ces noms complétés portent `guess: true` pour être signalés à l'arbitre.
export function lastRoster(matches, teamName, excludeId = null, book = null) {
  const key = teamKey(teamName);
  if (!key) return null;
  const found = [];
  for (const m of matches) {
    if (m.id === excludeId) continue;
    for (const team of [m.teamA, m.teamB]) {
      if (!team || teamKey(team.name) !== key || !team.players?.length) continue;
      found.push({ when: matchWhen(m), team, date: m.info?.date || null, createdAt: m.createdAt });
    }
  }
  if (!found.length) {
    // Équipe sans match sur ce téléphone : composition reprise du fichier de noms importé
    const names = book?.[key];
    if (!names || !Object.keys(names).length) return null;
    const selections = Object.entries(names)
      .map(([n, name]) => ({ number: Number(n), isGK: false, isCaptain: false, name, guess: true }))
      .sort((a, b) => a.number - b.number);
    return { date: null, fromFile: true, selections, filled: selections.length };
  }
  found.sort((a, b) => b.when - a.when);
  const best = found[0];
  let filled = 0;
  const selections = best.team.players
    .map((p) => ({ number: p.number, isGK: !!p.isGK, isCaptain: !!p.isCaptain, name: p.name || '' }))
    .sort((a, b) => a.number - b.number);
  for (const sel of selections) {
    if (sel.name) continue;
    let name = '';
    for (const older of found.slice(1)) {
      const p = older.team.players.find((x) => x.number === sel.number && x.name);
      if (p) { name = p.name; break; }
    }
    if (!name && book?.[key]?.[sel.number]) name = book[key][sel.number];
    if (name) { sel.name = name; sel.guess = true; filled += 1; }
  }
  return {
    date: best.date || new Date(best.createdAt).toISOString().slice(0, 10),
    selections,
    filled,
  };
}

function matchWhen(m) {
  const d = m.info?.date ? Date.parse(m.info.date + (m.info.time ? 'T' + m.info.time : '')) : NaN;
  return Number.isFinite(d) ? d : (m.createdAt || 0);
}

export function teamKey(name) {
  return (name || '').trim().toLowerCase();
}

// MARK: - Noms des joueurs : sauvegarde et import (restent sur le téléphone, jamais en ligne)

/// Noms connus sur ce téléphone : pour chaque équipe et chaque numéro, le nom le plus récent.
/// Retourne { teams: Map(key -> { name, players: Map(number -> name) }) }.
export function namesOnDevice(matches) {
  const teams = new Map();
  const sorted = [...matches].sort((a, b) => matchWhen(b) - matchWhen(a));
  for (const m of sorted) {
    for (const team of [m.teamA, m.teamB]) {
      if (!team) continue;
      const key = teamKey(team.name);
      if (!key) continue;
      for (const p of team.players || []) {
        if (!p.name) continue;
        if (!teams.has(key)) teams.set(key, { name: team.name.trim(), players: new Map() });
        const t = teams.get(key);
        if (!t.players.has(p.number)) t.players.set(p.number, p.name);
      }
    }
  }
  return teams;
}

/// Clés « équipe|numéro|nom » : sert à compter les noms ajoutés depuis la dernière sauvegarde.
export function namesSignature(teams) {
  const out = [];
  for (const [key, t] of teams) for (const [n, name] of t.players) out.push(`${key}|${n}|${name}`);
  return out;
}

export function namesCount(teams) {
  let n = 0;
  for (const t of teams.values()) n += t.players.size;
  return n;
}

/// Contenu du fichier d'export.
export function namesExport(teams, now = Date.now()) {
  return {
    app: 'HockeyMatch',
    type: 'noms-joueurs',
    version: 1,
    exportedAt: new Date(now).toISOString(),
    note: 'Noms des joueurs saisis par l\'arbitre. Fichier privé : contient des noms d\'enfants.',
    teams: [...teams.values()]
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
      .map((t) => ({
        team: t.name,
        players: [...t.players].sort((a, b) => a[0] - b[0]).map(([number, name]) => ({ number, name })),
      })),
  };
}

/// Lit un fichier d'export. Lève une erreur lisible si ce n'est pas un fichier de noms HockeyMatch.
export function parseNamesFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Ce fichier n\'est pas un fichier de noms HockeyMatch.'); }
  if (!data || data.type !== 'noms-joueurs' || !Array.isArray(data.teams)) throw new Error('Ce fichier n\'est pas un fichier de noms HockeyMatch.');
  const teams = [];
  for (const t of data.teams) {
    const name = String(t?.team || '').trim().slice(0, 80);
    if (!name || !Array.isArray(t.players)) continue;
    const players = [];
    for (const p of t.players) {
      const number = Number(p?.number);
      const pname = String(p?.name || '').trim().slice(0, 40);
      if (Number.isInteger(number) && number >= 1 && number <= 99 && pname) players.push({ number, name: pname });
    }
    if (players.length) teams.push({ team: name, players });
  }
  if (!teams.length) throw new Error('Ce fichier ne contient aucun nom.');
  return { exportedAt: data.exportedAt || null, teams };
}

/// Compare un fichier importé avec les noms du téléphone.
/// Retourne { teams: [{ team, key, added, same }], conflicts: [{ team, key, number, local, file }], added }.
export function planNamesImport(file, onDevice) {
  const teams = [];
  const conflicts = [];
  let added = 0;
  for (const t of file.teams) {
    const key = teamKey(t.team);
    const local = onDevice.get(key)?.players || new Map();
    let a = 0; let same = 0;
    for (const p of t.players) {
      const cur = local.get(p.number);
      if (!cur) a += 1;
      else if (cur === p.name) same += 1;
      else conflicts.push({ team: t.team, key, number: p.number, local: cur, file: p.name });
    }
    added += a;
    teams.push({ team: t.team, key, added: a, same, total: t.players.length });
  }
  return { teams, conflicts, added };
}

/// Applique un import aux matchs du téléphone.
/// - numéros sans nom : reçoivent le nom du fichier (dans tous les matchs de l'équipe) ;
/// - conflits gardés « téléphone » (`keepLocal`) : le nom du fichier est ignoré ;
/// - conflits où l'arbitre a choisi le fichier : le nom change dans le dernier match de l'équipe,
///   celui qui sert de modèle aux prochains matchs.
/// Retourne { changedIds, book } : `book` garde tous les noms du fichier, utilisés en dernier recours
/// pour compléter une composition (numéro absent des matchs du téléphone, équipe sans match).
export function applyNamesImport(matches, file, takeFile = new Set(), keepLocal = new Set()) {
  const changed = new Set();
  const byKey = new Map(file.teams.map((t) => [teamKey(t.team), new Map(t.players.map((p) => [p.number, p.name]))]));
  // Conflit où l'arbitre garde son nom : le nom du fichier n'est utilisé nulle part
  for (const id of keepLocal) {
    const [key, num] = id.split('#');
    byKey.get(key)?.delete(Number(num));
  }
  const latest = new Map();
  for (const m of [...matches].sort((a, b) => matchWhen(b) - matchWhen(a))) {
    for (const team of [m.teamA, m.teamB]) {
      const key = teamKey(team?.name);
      if (key && !latest.has(key) && team.players?.length) latest.set(key, { m, team });
    }
  }
  for (const m of matches) {
    for (const team of [m.teamA, m.teamB]) {
      const names = byKey.get(teamKey(team?.name));
      if (!names) continue;
      for (const p of team.players || []) {
        if (!p.name && names.has(p.number)) { p.name = names.get(p.number); changed.add(m.id); }
      }
    }
  }
  for (const id of takeFile) {
    const [key, num] = id.split('#');
    const l = latest.get(key);
    const name = byKey.get(key)?.get(Number(num));
    if (!l || !name) continue;
    const p = l.team.players.find((x) => x.number === Number(num));
    if (p && p.name !== name) { p.name = name; changed.add(l.m.id); }
  }
  const book = {};
  for (const [key, names] of byKey) book[key] = Object.fromEntries(names);
  return { changedIds: [...changed], book };
}

function buildTeam(name, selections) {
  return {
    id: uuid(),
    name: name.trim(),
    players: [...selections]
      .sort((a, b) => a.number - b.number)
      .map((s) => ({
        id: uuid(),
        number: s.number,
        name: (s.name || '').trim(),
        isGK: !!s.isGK,
        isCaptain: !!s.isCaptain,
      })),
  };
}

export function createMatchFromDraft(d, now = Date.now()) {
  const match = {
    id: uuid(),
    createdAt: now,
    format: d.format,
    yellowDefaultSeconds: d.yellowDefaultSeconds,
    halftimeSeconds: d.halftimeSeconds || 300,
    teamA: buildTeam(d.teamAName, d.selections.A),
    teamB: buildTeam(d.teamBName, d.selections.B),
    events: [],
    clockPeriodIndex: 0,
    clockAccumulatedSeconds: 0,
    clockIsRunning: false,
    clockStartedAt: null,
    info: d.info || null,
    colors: d.colors || null,
    umpires: umpiresOf(d),
  };
  match.events.push(makeEvent(match, 'periodStart', {}, now));
  return match;
}

// MARK: - Durées et chrono

export function periodDuration(m) {
  return formatOf(m).duration;
}

export function totalPeriods(m) {
  return formatOf(m).periods;
}

export function formatMMSS(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

export function displayedSeconds(m, now = Date.now()) {
  const max = periodDuration(m);
  if (m.clockIsRunning && m.clockStartedAt != null) {
    const delta = Math.max(0, Math.floor((now - m.clockStartedAt) / 1000));
    return Math.min(max, m.clockAccumulatedSeconds + delta);
  }
  return Math.min(max, m.clockAccumulatedSeconds);
}

/// Secondes de jeu sautées quand une période a été terminée avant la fin du chrono, avant la période `index`.
function skippedBefore(m, index) {
  let total = 0;
  for (const [k, v] of Object.entries(m.periodSkips || {})) if (Number(k) < index) total += v;
  return total;
}

/// Temps réellement joué au moment d'un événement (sans le temps sauté des périodes terminées en avance).
export function playedAtEvent(m, e) {
  return e.runningGameSeconds - skippedBefore(m, e.periodIndex ?? 0);
}

/// Temps réellement joué maintenant.
export function playedSeconds(m, now = Date.now()) {
  return runningGameSeconds(m, now) - skippedBefore(m, m.clockPeriodIndex);
}

export function runningGameSeconds(m, now = Date.now()) {
  return m.clockPeriodIndex * periodDuration(m) + displayedSeconds(m, now);
}

export function isLastPeriod(m) {
  return m.clockPeriodIndex >= totalPeriods(m) - 1;
}

export function isMatchFinished(m) {
  return isLastPeriod(m) && !m.clockIsRunning && m.clockAccumulatedSeconds >= periodDuration(m);
}

/// Temps affiché sur le chrono : décompte (temps restant) ou progressif (temps écoulé).
export function clockSeconds(m, now = Date.now(), countdown = true) {
  const shown = displayedSeconds(m, now);
  return countdown ? periodDuration(m) - shown : shown;
}

/// Le match a-t-il commencé (chrono lancé, période passée ou événement saisi) ?
export function hasStarted(m) {
  return !isNotStarted(m) || m.events.some((e) => e.type !== 'periodStart');
}

/// Joueurs déjà présents dans la timeline (but, carton) : on ne peut pas les retirer de l'équipe.
export function usedPlayerIds(m) {
  return new Set(m.events.filter((e) => e.playerId).map((e) => e.playerId));
}

export function draftFromMatch(m) {
  const sel = (team) => team.players
    .map((p) => ({ id: p.id, number: p.number, isGK: !!p.isGK, isCaptain: !!p.isCaptain, name: p.name || '' }))
    .sort((a, b) => a.number - b.number);
  return {
    editId: m.id,
    teamAName: m.teamA.name,
    teamBName: m.teamB.name,
    format: m.format,
    yellowDefaultSeconds: m.yellowDefaultSeconds,
    halftimeSeconds: m.halftimeSeconds || 300,
    selections: { A: sel(m.teamA), B: sel(m.teamB) },
    touched: { A: true, B: true },
    rosterFrom: { A: null, B: null },
    info: m.info || null,
    colors: m.colors ? { ...m.colors } : null,
    umpire1: m.umpires?.[0] || '',
    umpire2: m.umpires?.[1] || '',
  };
}

/// Noms des arbitres saisis dans le formulaire (vides retirés)
export function umpiresOf(d) {
  return [d.umpire1, d.umpire2].map((x) => (x || '').trim()).filter(Boolean);
}

/// Applique les modifications de l'écran « Modifier le match ». Les joueurs gardent leur identifiant.
export function applyDraftToMatch(m, d, colors) {
  const players = (selections) => [...selections]
    .sort((a, b) => a.number - b.number)
    .map((s) => ({ id: s.id || uuid(), number: s.number, name: (s.name || '').trim(), isGK: !!s.isGK, isCaptain: !!s.isCaptain }));
  m.teamA.name = d.teamAName.trim();
  m.teamB.name = d.teamBName.trim();
  m.teamA.players = players(d.selections.A);
  m.teamB.players = players(d.selections.B);
  m.colors = colors;
  m.umpires = umpiresOf(d);
  m.halftimeSeconds = d.halftimeSeconds || 300;
  if (!hasStarted(m)) {
    m.format = d.format;
    m.yellowDefaultSeconds = d.yellowDefaultSeconds;
  }
}

export function isNotStarted(m) {
  return m.clockAccumulatedSeconds === 0 && !m.clockIsRunning && m.clockPeriodIndex === 0;
}

export function periodLabelFromIndex(m, index) {
  return (totalPeriods(m) === 4 ? 'Q' : 'H') + (index + 1);
}

export function periodLabel(m) {
  return periodLabelFromIndex(m, m.clockPeriodIndex);
}

// MARK: - Actions sur le chrono

export function startClock(m, now = Date.now()) {
  if (m.clockIsRunning || isMatchFinished(m)) return false;
  endBreak(m);
  m.clockIsRunning = true;
  m.clockStartedAt = now;
  return true;
}

export function pauseClock(m, now = Date.now()) {
  if (!m.clockIsRunning) return false;
  m.clockAccumulatedSeconds = displayedSeconds(m, now);
  m.clockIsRunning = false;
  m.clockStartedAt = null;
  return true;
}

export function addManualSeconds(m, delta, now = Date.now()) {
  const max = periodDuration(m);
  const value = Math.min(max, Math.max(0, displayedSeconds(m, now) + delta));
  m.clockAccumulatedSeconds = value;
  if (m.clockIsRunning) m.clockStartedAt = now;
}

export function nextPeriod(m, now = Date.now()) {
  pauseClock(m, now);
  if (m.clockPeriodIndex + 1 < totalPeriods(m)) {
    // Période terminée avant la fin du chrono : ce temps n'a pas été joué, les suspensions continuent
    const left = periodDuration(m) - m.clockAccumulatedSeconds;
    if (left > 0) m.periodSkips = { ...(m.periodSkips || {}), [m.clockPeriodIndex]: left };
    m.clockPeriodIndex += 1;
    m.clockAccumulatedSeconds = 0;
    m.clockIsRunning = false;
    m.clockStartedAt = null;
    return true;
  }
  return false;
}

/// Si le chrono a atteint la fin de période, on l'arrête. Retourne true si c'est le cas.
export function clampPeriodEnd(m, now = Date.now()) {
  if (!m.clockIsRunning) return false;
  const max = periodDuration(m);
  if (displayedSeconds(m, now) < max) return false;
  m.clockAccumulatedSeconds = max;
  m.clockIsRunning = false;
  m.clockStartedAt = null;
  return true;
}

// MARK: - Pauses entre les périodes (règlement hockey.be 2026-27)
// Indoor : 1 min entre les quarts, 3 min à la mi-temps.
// Outdoor : mi-temps 5 min (10 min avec arbitres RBHA, réglable dans le match) ;
// Belgian League en quarts : 2 min entre les quarts.

/// Durée de la pause qui suit la période d'index `index` (0 après la dernière).
export function breakSecondsAfter(m, index = m.clockPeriodIndex) {
  const n = totalPeriods(m);
  if (index >= n - 1) return 0;
  const half = n === 4 ? index === 1 : true;
  if (formatOf(m).indoor) return half ? 180 : 60;
  return half ? (m.halftimeSeconds || 300) : 120;
}

/// Libellé de la pause : « Mi-temps » ou « Pause ».
export function breakLabel(m) {
  const n = totalPeriods(m);
  const after = m.breakAfter ?? m.clockPeriodIndex;
  return n === 2 || after === 1 ? 'Mi-temps' : 'Pause';
}

/// Démarre la pause qui suit la période en cours (sans effet après la dernière période).
export function startBreak(m, now = Date.now()) {
  const secs = breakSecondsAfter(m);
  if (!secs) return false;
  m.breakAfter = m.clockPeriodIndex;
  m.breakEndsAt = now + secs * 1000;
  return true;
}

export function isOnBreak(m) {
  return m.breakEndsAt != null;
}

/// Secondes restantes de pause (négatif quand la pause est dépassée).
export function breakRemaining(m, now = Date.now()) {
  if (m.breakEndsAt == null) return 0;
  return Math.ceil((m.breakEndsAt - now) / 1000);
}

export function extendBreak(m, seconds, now = Date.now()) {
  if (m.breakEndsAt == null) return;
  m.breakEndsAt = Math.max(now, m.breakEndsAt) + seconds * 1000;
}

export function endBreak(m) {
  m.breakEndsAt = null;
  m.breakAfter = null;
}

/// Période qui suivra la pause (« Q2 », « H2 »).
export function nextPeriodLabel(m) {
  const after = m.breakAfter ?? m.clockPeriodIndex;
  return periodLabelFromIndex(m, Math.min(after + 1, totalPeriods(m) - 1));
}

// MARK: - Événements

export function makeEvent(m, type, opts = {}, now = Date.now()) {
  return {
    id: uuid(),
    type,
    teamId: opts.teamId ?? null,
    playerId: opts.playerId ?? null,
    periodIndex: m.clockPeriodIndex,
    secondsIntoPeriod: displayedSeconds(m, now),
    runningGameSeconds: runningGameSeconds(m, now),
    wallClock: now,
    durationSeconds: opts.durationSeconds ?? null,
    voidedByEventId: null,
    note: opts.note ?? null,
    ...(opts.staff ? { staff: opts.staff, staffName: opts.staffName || '' } : {}),
  };
}

export function addEvent(m, type, opts = {}, now = Date.now()) {
  const e = makeEvent(m, type, opts, now);
  m.events.push(e);
  return e;
}

export function isValidEvent(e) {
  return e.type !== 'void' && e.voidedByEventId == null;
}

// À temps de jeu et heure égaux, l'ordre d'enregistrement départage.
export function sortedEventsOldestFirst(m) {
  return m.events
    .map((e, i) => ({ e, i }))
    .sort((x, y) =>
      (x.e.runningGameSeconds - y.e.runningGameSeconds)
      || (x.e.wallClock - y.e.wallClock)
      || (x.i - y.i))
    .map((x) => x.e);
}

export function sortedEventsNewestFirst(m) {
  return sortedEventsOldestFirst(m).reverse();
}

/// Annule le dernier événement valide (hors début de période). Retourne l'événement annulé.
export function undoLastEvent(m) {
  const last = sortedEventsNewestFirst(m).find((e) => isValidEvent(e) && e.type !== 'periodStart');
  if (!last) return null;
  last.voidedByEventId = uuid();
  return last;
}

/// Corrections depuis la timeline (15/12/2026) : déplacer un événement à un autre moment du match.
/// Le moment est le temps écoulé dans la période (comme dans la timeline). On ne peut pas dépasser le chrono actuel.
export function maxSecondsFor(m, periodIndex, now = Date.now()) {
  if (periodIndex < m.clockPeriodIndex || isMatchFinished(m)) return periodDuration(m);
  return displayedSeconds(m, now);
}

export function setEventMoment(e, m, periodIndex, seconds) {
  const p = Math.max(0, Math.min(periodIndex, totalPeriods(m) - 1));
  const s = Math.max(0, Math.min(Math.round(seconds), periodDuration(m)));
  e.periodIndex = p;
  e.secondsIntoPeriod = s;
  e.runningGameSeconds = p * periodDuration(m) + s;
}

/// Historique des corrections (15/12/2026) : e.history = [{ at, action, from? }]
/// action : 'added' (ajouté après coup), 'edited' (from = l'événement avant correction), 'voided', 'restored'.
export function eventSnapshot(e) {
  return { type: e.type, teamId: e.teamId, playerId: e.playerId, periodIndex: e.periodIndex, secondsIntoPeriod: e.secondsIntoPeriod, durationSeconds: e.durationSeconds ?? null };
}

export function sameSnapshot(a, b) {
  return ['type', 'teamId', 'playerId', 'periodIndex', 'secondsIntoPeriod', 'durationSeconds'].every((k) => (a[k] ?? null) === (b[k] ?? null));
}

export function logEventChange(e, action, from = null, at = Date.now()) {
  e.history = e.history || [];
  e.history.push(from ? { at, action, from } : { at, action });
}

/// « corrigé » ou « ajouté » pour la timeline, sinon null.
export function editMark(e) {
  const h = e.history || [];
  if (h.some((x) => x.action === 'added')) return 'ajouté';
  if (h.some((x) => x.action === 'edited' || x.action === 'restored')) return 'corrigé';
  return null;
}

/// Types qu'on peut corriger ou ajouter depuis la timeline.
export const EDITABLE_TYPES = ['goal', 'penaltyCorner', 'stroke', 'cardGreen', 'cardYellow', 'cardRed'];

// MARK: - Comptages

function countFor(m, type) {
  const valid = m.events.filter(isValidEvent);
  return {
    a: valid.filter((e) => e.type === type && e.teamId === m.teamA.id).length,
    b: valid.filter((e) => e.type === type && e.teamId === m.teamB.id).length,
  };
}

export const currentScore = (m) => countFor(m, 'goal');
export const currentPCs = (m) => countFor(m, 'penaltyCorner');
export const currentStrokes = (m) => countFor(m, 'stroke');

// But sur PC / sur stroke (19/12/2026) : champ « origin » du but ('pc', 'stroke', absent = jeu)
export const GOAL_ORIGINS = { play: 'Jeu', pc: 'Sur PC', stroke: 'Sur stroke' };
export function convertedFor(m, origin) {
  const r = { a: 0, b: 0 };
  for (const e of m.events) {
    if (!isValidEvent(e) || e.type !== 'goal' || e.origin !== origin) continue;
    if (e.teamId === m.teamA.id) r.a++; else if (e.teamId === m.teamB.id) r.b++;
  }
  return r;
}
/// Origine probable d'un but qu'on vient d'enregistrer :
/// PC si le décompte du PC de l'équipe est en cours (ou PC de l'équipe il y a moins de 40 s de jeu, sans but depuis),
/// stroke si l'équipe a eu un stroke il y a moins de 2 min de jeu, sans but depuis.
export function guessGoalOrigin(m, goal, pcActiveForTeam = false) {
  if (pcActiveForTeam) return 'pc';
  const before = sortedEventsOldestFirst(m).filter((e) => isValidEvent(e) && e.teamId === goal.teamId && e.id !== goal.id
    && e.runningGameSeconds <= goal.runningGameSeconds);
  for (let i = before.length - 1; i >= 0; i--) {
    const e = before[i];
    if (e.type === 'goal') return 'play';
    const gap = goal.runningGameSeconds - e.runningGameSeconds;
    if (e.type === 'stroke' && gap <= 120) return 'stroke';
    if (e.type === 'penaltyCorner' && gap <= 40) return 'pc';
    if (gap > 120) return 'play';
  }
  return 'play';
}
/// Dernier stroke de l'équipe juste avant ce but (pour reprendre le tireur comme buteur)
export function strokeBefore(m, goal) {
  const list = sortedEventsOldestFirst(m).filter((e) => isValidEvent(e) && e.teamId === goal.teamId && e.type === 'stroke'
    && e.runningGameSeconds <= goal.runningGameSeconds);
  return list[list.length - 1] || null;
}

// Gardien sorti (19/12/2026) : événements gkOut / gkIn par équipe
export const GK_TYPES = ['gkOut', 'gkIn'];
export function gkIsOut(m, teamId) {
  const list = m.events.filter((e) => isValidEvent(e) && e.teamId === teamId && GK_TYPES.includes(e.type));
  return list.length ? sortedEventsOldestFirst({ events: list }).pop().type === 'gkOut' : false;
}

export function scorePerPeriod(m) {
  const out = [];
  for (let i = 0; i < totalPeriods(m); i++) {
    const goals = m.events.filter((e) => isValidEvent(e) && e.type === 'goal' && e.periodIndex === i);
    out.push({
      label: periodLabelFromIndex(m, i),
      a: goals.filter((e) => e.teamId === m.teamA.id).length,
      b: goals.filter((e) => e.teamId === m.teamB.id).length,
    });
  }
  return out;
}

/// Résumé des buteurs d'une équipe (20/12/2026) : numéros seulement, du plus de buts au moins, « ? » pour les buts sans buteur
export function scorersSummary(m, teamId) {
  // origins : l'origine de chaque but, dans l'ordre du match ('pc', 'stroke' ou null) pour dessiner la bonne balle
  const by = new Map();
  for (const e of sortedEventsOldestFirst(m)) {
    if (!isValidEvent(e) || e.type !== 'goal' || e.teamId !== teamId) continue;
    const num = (e.playerId && numOnly(m, teamId, e.playerId)) || '#?';
    if (!by.has(num)) by.set(num, []);
    by.get(num).push(e.origin === 'pc' || e.origin === 'stroke' ? e.origin : null);
  }
  const list = [...by].filter(([num]) => num !== '#?')
    .sort((x, y) => y[1].length - x[1].length || Number(x[0].slice(1)) - Number(y[0].slice(1)))
    .map(([num, origins]) => ({ num, goals: origins.length, origins }));
  if (by.has('#?')) list.push({ num: '#?', goals: by.get('#?').length, origins: by.get('#?') });
  return list;
}
export const scorersText = (list) => list.map((x) => `${x.num} (${x.goals} but${x.goals > 1 ? 's' : ''})`).join(', ');

// MARK: - Suspensions

export function cardDuration(m, e) {
  if (e.type === 'cardGreen') return formatOf(m).green;
  if (e.type === 'cardYellow') return e.durationSeconds ?? m.yellowDefaultSeconds;
  if (e.type === 'cardRed' && e.staff) return STAFF_RED_SECONDS; // rouge staff : 4 min à un de moins (art. 34 RBHA)
  return null;
}

// Cartons au staff (20/12/2026) : e.staff = fonction (« Coach »…), e.staffName = nom facultatif (rapport seulement).
// Jaune : 2 min par défaut, l'équipe joue à un de moins. Rouge : 4 min à un de moins, la personne quitte la salle.
// Pas de vert pour le staff. Deux jaunes se comptent par personne (fonction + nom).
export const STAFF_ROLES = ['Coach', 'Coach adjoint', 'Manager', 'Kiné', 'Médecin'];
export const STAFF_YELLOW_SECONDS = 120;
export const STAFF_RED_SECONDS = 240;
export const staffKey = (e) => `${(e.staff || '').trim().toLowerCase()}|${(e.staffName || '').trim().toLowerCase()}`;
/// Libellé court d'un carton (événement ou suspension) : « #5 » pour un joueur, « Coach » pour le staff
export function whoLabel(m, x) {
  if (x.staff) return x.staff;
  return playerNumberLabel(m, x.teamId, x.playerId);
}
/// Libellé complet pour le rapport et l'écran de l'arbitre : « Coach Dupont »
export const staffFull = (e) => [e.staff, e.staffName].filter(Boolean).join(' ');
/// Membres du staff déjà sanctionnés dans ce match pour cette équipe (pour retrouver la même personne)
export function staffCarded(m, teamId) {
  const seen = new Map();
  for (const e of sortedEventsOldestFirst(m)) {
    if (!isValidEvent(e) || !e.staff || e.teamId !== teamId || !CARD_TYPES.includes(e.type)) continue;
    const k = staffKey(e);
    const cur = seen.get(k) || { staff: e.staff, staffName: e.staffName || '', cards: [] };
    cur.cards.push(e.type);
    seen.set(k, cur);
  }
  return [...seen.values()];
}

export function activeSuspensions(m, now = Date.now()) {
  const nowPlayed = playedSeconds(m, now);
  const result = [];
  for (const e of m.events) {
    if (!isValidEvent(e)) continue;
    if (e.type === 'cardGreen' || e.type === 'cardYellow') {
      if (isSuperseded(m, e)) continue;
      const remaining = playedAtEvent(m, e) + cardDuration(m, e) - nowPlayed;
      if (remaining > 0) result.push({ id: e.id, teamId: e.teamId, playerId: e.playerId, staff: e.staff || null, type: e.type, remainingSeconds: remaining });
    } else if (e.type === 'cardRed' && e.staff) {
      const remaining = playedAtEvent(m, e) + STAFF_RED_SECONDS - nowPlayed;
      if (remaining > 0) result.push({ id: e.id, teamId: e.teamId, playerId: null, staff: e.staff, type: e.type, remainingSeconds: remaining });
    } else if (e.type === 'cardRed') {
      result.push({ id: e.id, teamId: e.teamId, playerId: e.playerId, type: e.type, remainingSeconds: null });
    }
  }
  return result.sort((x, y) => (x.remainingSeconds ?? Infinity) - (y.remainingSeconds ?? Infinity));
}

const CARD_LEVEL = { cardGreen: 1, cardYellow: 2, cardRed: 3 };

/// Un vert ou un jaune est remplacé par un carton plus sévère donné ensuite au même joueur
/// (2e vert transformé en jaune, 2e jaune en rouge) : sa suspension s'arrête, seule la nouvelle compte.
export function isSuperseded(m, e) {
  if (!CARD_LEVEL[e.type]) return false;
  const at = playedAtEvent(m, e);
  if (e.staff) {
    const k = staffKey(e);
    return m.events.some((x) => x !== e && isValidEvent(x) && x.teamId === e.teamId && x.staff && staffKey(x) === k
      && (CARD_LEVEL[x.type] || 0) > CARD_LEVEL[e.type] && playedAtEvent(m, x) >= at);
  }
  if (!e.playerId) return false;
  return m.events.some((x) => x !== e && isValidEvent(x) && x.teamId === e.teamId && x.playerId === e.playerId
    && (CARD_LEVEL[x.type] || 0) > CARD_LEVEL[e.type] && playedAtEvent(m, x) >= at);
}

/// Carton déjà reçu par ce joueur, du même type, dans ce match (vert ou jaune ; jamais pour « sans joueur »).
export function previousSameCard(m, teamId, playerId, type, staff = null) {
  if (type !== 'cardGreen' && type !== 'cardYellow') return null;
  if (staff) {
    const k = staffKey(staff);
    return m.events.find((e) => isValidEvent(e) && e.type === type && e.teamId === teamId && e.staff && staffKey(e) === k) || null;
  }
  if (!playerId) return null;
  return m.events.find((e) => isValidEvent(e) && e.type === type && e.teamId === teamId && e.playerId === playerId) || null;
}

/// Cartons verts/jaunes déjà terminés (pour ne pas re-sonner à la réouverture d'un match).
export function finishedTimedCardIds(m, now = Date.now()) {
  const nowPlayed = playedSeconds(m, now);
  return m.events
    .filter((e) => isValidEvent(e) && (e.type === 'cardGreen' || e.type === 'cardYellow' || (e.type === 'cardRed' && e.staff)))
    .filter((e) => isSuperseded(m, e) || nowPlayed >= playedAtEvent(m, e) + cardDuration(m, e))
    .map((e) => e.id);
}

// MARK: - Libellés

export function teamById(m, teamId) {
  if (teamId === m.teamA.id) return m.teamA;
  if (teamId === m.teamB.id) return m.teamB;
  return null;
}

export function teamName(m, teamId) {
  return teamById(m, teamId)?.name ?? '';
}

export function playerLabel(m, teamId, playerId) {
  const p = teamById(m, teamId)?.players.find((x) => x.id === playerId);
  if (!p) return '';
  return p.name ? `#${p.number} ${p.name}` : `#${p.number}`;
}

export function playerNumberLabel(m, teamId, playerId) {
  const p = teamById(m, teamId)?.players.find((x) => x.id === playerId);
  return p ? `#${p.number}` : '';
}

export function eventTitle(e) {
  switch (e.type) {
    case 'periodStart':   return 'Début période';
    case 'goal':          return 'But';
    case 'cardGreen':     return 'Carton vert';
    case 'cardYellow':    return 'Carton jaune';
    case 'cardRed':       return 'Carton rouge';
    case 'penaltyCorner': return 'Penalty corner';
    case 'stroke':        return 'Stroke';
    case 'gkOut':         return 'Gardien sorti';
    case 'gkIn':          return 'Gardien rentré';
    case 'void':          return 'Annulation';
    case 'matchEdit':     return 'Modification du match';
    default:              return e.type;
  }
}

export function eventTimeLabel(m, e) {
  return `${periodLabelFromIndex(m, e.periodIndex)} ${formatMMSS(e.secondsIntoPeriod)}`;
}

export function goalHistory(m, teamId) {
  return m.events
    .filter((e) => isValidEvent(e) && e.type === 'goal' && e.teamId === teamId)
    .sort((a, b) => a.runningGameSeconds - b.runningGameSeconds)
    .map((e) => ({
      eventId: e.id,
      timeLabel: eventTimeLabel(m, e),
      scorerLabel: playerLabel(m, teamId, e.playerId) || '—',
      origin: e.origin === 'pc' || e.origin === 'stroke' ? e.origin : null,
    }));
}

// MARK: - Rapport (V4, 14/12/2026)
// Le rapport ne contient jamais de noms : numéros seulement. Les annulations n'y figurent pas.

/// Numéro seul (« #9 »), ou null si pas de joueur.
function numOnly(m, teamId, playerId) {
  const p = teamById(m, teamId)?.players.find((x) => x.id === playerId);
  return p ? `#${p.number}` : null;
}

/// Buts valides, du plus ancien au plus récent, avec le score juste après chaque but.
export function goalsWithScore(m) {
  let a = 0, b = 0;
  const out = [];
  for (const e of sortedEventsOldestFirst(m)) {
    if (!isValidEvent(e) || e.type !== 'goal') continue;
    if (e.teamId === m.teamA.id) a++; else if (e.teamId === m.teamB.id) b++; else continue;
    out.push({ e, side: e.teamId === m.teamA.id ? 'A' : 'B', score: `${a}-${b}` });
  }
  return out;
}

export const CARD_TYPES = ['cardGreen', 'cardYellow', 'cardRed'];

/// 300 -> « 5' », 150 -> « 2'30 »
export function minutesLabel(sec) {
  const mm = Math.floor(sec / 60), ss = Math.round(sec % 60);
  return ss ? `${mm}'${String(ss).padStart(2, '0')}` : `${mm}'`;
}

export function cardShort(m, e) {
  if (e.type === 'cardGreen') return `V ${minutesLabel(cardDuration(m, e))}`;
  if (e.type === 'cardYellow') return `J ${minutesLabel(cardDuration(m, e))}`;
  return 'R';
}

export function reportData(m) {
  const side = (e) => (e.teamId === m.teamA.id ? 'A' : 'B');
  const valid = sortedEventsOldestFirst(m).filter(isValidEvent);
  const cards = valid.filter((e) => CARD_TYPES.includes(e.type));
  const byType = (t) => Object.fromEntries(CARD_TYPES.map((k) => [k, cards.filter((e) => e.teamId === t.id && e.type === k).length]));
  const lineup = (team) => [...team.players].sort((x, y) => x.number - y.number)
    .map((p) => ({ number: p.number, gk: !!p.isGK, c: !!p.isCaptain }));
  const scoreAfter = new Map(goalsWithScore(m).map((g) => [g.e.id, g.score]));
  // Déroulé : buts, cartons, strokes et PC dans l'ordre du match (V5, 14/12/2026 ; PC ajoutés à la demande de Piet).
  const flow = valid
    .filter((e) => e.teamId && (e.type === 'goal' || e.type === 'stroke' || e.type === 'penaltyCorner' || CARD_TYPES.includes(e.type) || GK_TYPES.includes(e.type)))
    .map((e) => ({
      period: e.periodIndex, side: side(e), type: e.type, time: formatMMSS(e.secondsIntoPeriod),
      num: e.staff || numOnly(m, e.teamId, e.playerId), // staff : la fonction seulement (texte et image partagés)
      score: e.type === 'goal' ? scoreAfter.get(e.id) : null,
      staff: e.staff ? staffFull(e) : null,
      origin: e.type === 'goal' && (e.origin === 'pc' || e.origin === 'stroke') ? e.origin : null,
      dur: CARD_TYPES.includes(e.type) && e.type !== 'cardRed' ? minutesLabel(cardDuration(m, e)) : null,
    }));
  return {
    score: currentScore(m),
    periods: scorePerPeriod(m),
    scorersA: scorersSummary(m, m.teamA.id),
    scorersB: scorersSummary(m, m.teamB.id),
    pcs: currentPCs(m),
    strokes: currentStrokes(m),
    pcGoals: convertedFor(m, 'pc'),
    strokeGoals: convertedFor(m, 'stroke'),
    umpires: m.umpires || [],
    cardsA: byType(m.teamA),
    cardsB: byType(m.teamB),
    flow,
    lineupA: lineup(m.teamA),
    lineupB: lineup(m.teamB),
  };
}

const FLOW_WORD = { goal: 'But', stroke: 'Stroke', penaltyCorner: 'PC', cardGreen: 'Vert', cardYellow: 'Jaune', cardRed: 'Rouge', gkOut: 'Gardien sorti', gkIn: 'Gardien rentré' };
const ORIGIN_WORD = { pc: 'PC', stroke: 'stroke' };

/// Numéro + origine d'un but, sans le mot « But » (la balle le remplace à l'écran) : « #9 (PC) », « #? »
export const goalLabel = (f) => `${f.num || '#?'}${f.origin ? ` (${ORIGIN_WORD[f.origin]})` : ''}`;
/// « But #9 », « Jaune #4 », « Stroke », « But #? »
export function flowLabel(f) {
  if (f.type === 'goal') return `But ${f.num || '#?'}${f.origin ? ` (${ORIGIN_WORD[f.origin]})` : ''}`;
  return f.num ? `${FLOW_WORD[f.type]} ${f.num}` : FLOW_WORD[f.type];
}

/// Texte copié / partagé (WhatsApp) : numéros seulement, sans annulations, dans l'ordre du match.
export function reportText(m, opt = {}) {
  const d = reportData(m);
  const A = m.teamA.name, B = m.teamB.name;
  const L = [];
  L.push(`${A} ${d.score.a}-${d.score.b} ${B}`);
  const meta = [m.info?.pool, m.info?.date ? m.info.date.split('-').reverse().join('/') + (m.info.time ? ' ' + m.info.time : '') : null, m.info?.venue].filter(Boolean);
  if (meta.length) L.push(meta.join(' · '));
  if (d.umpires.length) L.push(`Arbitres : ${d.umpires.join(', ')}`);
  L.push(`Par période : ${d.periods.map((p) => `${p.label} ${p.a}-${p.b}`).join(' · ')}`);
  if (d.scorersA.length) L.push(`Buteurs ${A} : ${scorersText(d.scorersA)}`);
  if (d.scorersB.length) L.push(`Buteurs ${B} : ${scorersText(d.scorersB)}`);
  d.periods.forEach((p, i) => {
    const list = d.flow.filter((f) => f.period === i);
    if (!list.length && !(p.a || p.b)) return;
    L.push('');
    L.push(`${p.label} (${p.a}-${p.b})`);
    for (const f of list) {
      const team = f.side === 'A' ? A : B;
      const extra = f.score ? ` (${f.score})` : f.dur ? ` ${f.dur}` : '';
      L.push(`${f.time}  ${team} : ${flowLabel(f)}${extra}`);
    }
  });
  if (!d.flow.length) { L.push(''); L.push('Aucun événement'); }
  L.push('');
  const cardTxt = (c) => [['cardGreen', 'V'], ['cardYellow', 'J'], ['cardRed', 'R']].filter(([k]) => c[k]).map(([k, l]) => `${c[k]}${l}`).join(' ') || '0';
  const statTxt = [
    opt.hidePC ? null : `PC ${d.pcs.a}-${d.pcs.b} (convertis ${d.pcGoals.a}-${d.pcGoals.b}) · Strokes ${d.strokes.a}-${d.strokes.b} (convertis ${d.strokeGoals.a}-${d.strokeGoals.b})`,
    opt.hideCards ? null : `Cartons ${cardTxt(d.cardsA)} / ${cardTxt(d.cardsB)}`,
  ].filter(Boolean).join(' · ');
  if (statTxt) L.push(statTxt);
  const lu = (arr) => arr.map((p) => `${p.number}${p.gk ? ' GK' : ''}${p.c ? ' C' : ''}`).join(', ');
  if (d.lineupA.length || d.lineupB.length) {
    L.push('');
    L.push('Compositions');
    L.push(`${A} : ${lu(d.lineupA) || '-'}`);
    L.push(`${B} : ${lu(d.lineupB) || '-'}`);
  }
  return L.join('\n');
}

// MARK: - Vue publique (parents)
// Les parents ne reçoivent jamais les noms : uniquement les numéros.
// Seuls les événements valides et autorisés par les réglages du partage sont envoyés.

export function publicSnapshot(m, opts = {}) {
  const share = m.share || {};
  const showCards = share.showCards !== false;
  const showPC = share.showPC !== false;
  const allowed = new Set(['goal', ...GK_TYPES]);
  if (showCards) ['cardGreen', 'cardYellow', 'cardRed'].forEach((t) => allowed.add(t));
  if (showPC) ['penaltyCorner', 'stroke'].forEach((t) => allowed.add(t));

  const strip = (team) => ({
    id: team.id,
    name: team.name,
    players: team.players.map((p) => ({ id: p.id, number: p.number, name: '', isGK: false, isCaptain: false })),
  });

  return {
    v: 1,
    sentAt: opts.now ?? Date.now(),
    showCards,
    showPC,
    format: m.format,
    yellowDefaultSeconds: m.yellowDefaultSeconds,
    teamA: strip(m.teamA),
    teamB: strip(m.teamB),
    clockPeriodIndex: m.clockPeriodIndex,
    clockAccumulatedSeconds: m.clockAccumulatedSeconds,
    clockIsRunning: m.clockIsRunning,
    clockStartedAt: m.clockStartedAt,
    breakEndsAt: m.breakEndsAt ?? null,
    periodSkips: m.periodSkips || null,
    breakAfter: m.breakAfter ?? null,
    halftimeSeconds: m.halftimeSeconds || 300,
    pcEnd: showPC ? (opts.pcEnd ?? null) : null,
    countdown: !!opts.countdown,
    colors: m.colors || null,
    info: m.info ? { date: m.info.date, time: m.info.time, pool: m.info.pool, venue: m.info.venue, logoA: m.info.logoA, logoB: m.info.logoB } : null,
    events: m.events
      .filter((e) => isValidEvent(e) && allowed.has(e.type))
      .map((e) => ({ ...e, note: null, staffName: null, origin: showPC ? (e.origin || null) : null })),
  };
}

export function matchFromSnapshot(s) {
  return {
    id: 'shared',
    createdAt: 0,
    format: s.format,
    yellowDefaultSeconds: s.yellowDefaultSeconds,
    teamA: s.teamA,
    teamB: s.teamB,
    events: s.events || [],
    clockPeriodIndex: s.clockPeriodIndex,
    clockAccumulatedSeconds: s.clockAccumulatedSeconds,
    clockIsRunning: s.clockIsRunning,
    clockStartedAt: s.clockStartedAt,
    breakEndsAt: s.breakEndsAt ?? null,
    periodSkips: s.periodSkips || null,
    breakAfter: s.breakAfter ?? null,
    halftimeSeconds: s.halftimeSeconds || 300,
    info: s.info || null,
    colors: s.colors || null,
  };
}
