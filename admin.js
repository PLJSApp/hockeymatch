// Écran Administration (21/12/2026) : statistiques sur les matchs de tous les arbitres.
// Réservé aux comptes inscrits dans hmm_admins (voir supabase/admin.sql). Numéros seulement : les noms
// des joueurs ne sont jamais envoyés en ligne.
// Règles : matchs de test exclus ; même match encodé par deux arbitres (même jour, mêmes équipes) compté une fois
// (on garde la version la plus complète) ; événements annulés ignorés.
import * as M from './model.js';
import * as Colors from './colors.js';

const isTest = (n) => /(^|[^\p{L}])test([^\p{L}]|$)/iu.test(n || '');
export const dayOf = (d) => d.info?.date || new Date(d.createdAt || 0).toISOString().slice(0, 10);
export function seasonOf(day) {
  const [y, mo] = day.split('-').map(Number);
  const s = mo >= 8 ? y : y - 1;
  return `${s}-${s + 1}`;
}
export const currentSeason = () => seasonOf(new Date().toISOString().slice(0, 10));

// MARK: - Corrections de l'administrateur (22/12/2026)
// Les corrections (table hmm_admin_fixes) ne touchent jamais le match de l'arbitre : elles sont appliquées ici,
// sur une copie, uniquement pour les statistiques. Événement de correction : { type, side: 'A'|'B', number, origin, staff }.

const norm = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const clone = (o) => JSON.parse(JSON.stringify(o));

/// Fusions de noms : « de » → « vers » (en suivant les chaînes A → B → C)
export function renameMap(fixes) {
  const map = new Map((fixes || []).filter((f) => f.kind === 'rename' && f.data?.from && f.data?.to).map((f) => [f.data.from, f.data.to]));
  return (name) => { let n = name, k = 0; while (map.has(n) && k++ < 10) n = map.get(n); return n; };
}

/// Noms qui ne diffèrent que par les espaces, tirets, accents ou majuscules : candidats à une fusion
export function similarNames(names) {
  const groups = new Map();
  for (const n of names) { const k = norm(n); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); }
  return [...groups.values()].filter((g) => g.length > 1);
}

// minute : minute de jeu (1 = première minute). Sans minute, une correction garde le temps de l'événement d'origine.
function toEvent(m, ev, id, base) {
  const min = Number.parseInt(ev.minute, 10);
  const secs = min > 0 ? (min - 1) * 60 : base?.runningGameSeconds ?? null;
  return { id, type: ev.type, runningGameSeconds: secs, periodIndex: min > 0 ? null : base?.periodIndex ?? null, teamId: ev.side === 'B' ? m.teamB.id : m.teamA.id, playerId: null,
    number: ev.staff ? null : String(ev.number ?? '').trim(), origin: ev.type === 'goal' ? ev.origin || null : null,
    staff: ev.type.startsWith('card') ? ev.staff || null : null, fixAdded: true, voidedByEventId: null };
}

/// Applique les corrections d'un match à une copie
function applyFixes(m, fixes, rename) {
  const c = clone(m);
  for (const f of fixes) {
    if (f.kind === 'match_edit') {
      if (f.data.date) c.info = { ...(c.info || {}), date: f.data.date };
      if (f.data.teamA) c.teamA.name = f.data.teamA;
      if (f.data.teamB) c.teamB.name = f.data.teamB;
    } else if (f.kind === 'event_add' && f.data.event) {
      c.events.push(toEvent(c, f.data.event, f.id));
    } else if (f.kind === 'event_edit') {
      const i = c.events.findIndex((e) => e.id === f.data.eventId);
      if (i >= 0) { const e = toEvent(c, f.data.patch, c.events[i].id, c.events[i]); e.fixAdded = !!c.events[i].fixAdded; e.fixEdited = true; c.events[i] = e; }
    } else if (f.kind === 'event_delete') {
      const e = c.events.find((x) => x.id === f.data.eventId);
      if (e) e.fixDeleted = true;
    }
  }
  c.teamA.name = rename(c.teamA.name); c.teamB.name = rename(c.teamB.name);
  return c;
}

/// Résumé comparable d'une version, par nom d'équipe (un arbitre peut avoir inversé domicile et visiteurs)
const DIFF_FIELDS = ['score', 'scorers', 'cards', 'pc', 'strokes'];
export function versionSummary(x) {
  const m = x.m, ev = valid(m);
  const name = (e) => (e.teamId === m.teamB.id ? m.teamB.name : m.teamA.name);
  const teams = [m.teamA.name, m.teamB.name].sort();
  const per = (filter, label) => Object.fromEntries(teams.map((t) => [t, ev.filter((e) => filter(e) && name(e) === t).map(label).sort()]));
  const count = (type) => teams.map((t) => ev.filter((e) => e.type === type && name(e) === t).length);
  return {
    teams,
    score: count('goal'),
    scorers: per((e) => e.type === 'goal', (e) => num(m, e)),
    cards: per((e) => e.type.startsWith('card'), (e) => `${e.type}:${e.staff || num(m, e)}`),
    pc: count('penaltyCorner'),
    strokes: count('stroke'),
  };
}

/// Lignes de hmm_admin_matches + corrections → matchs utilisables, sans tests ni doublons.
/// Les matchs exclus restent dans la liste (excluded: true) pour pouvoir annuler l'exclusion, mais ne comptent pas.
export function prepare(rows, fixes = []) {
  const rename = renameMap(fixes);
  const byMatch = new Map();
  for (const f of fixes) if (f.match_id) { if (!byMatch.has(f.match_id)) byMatch.set(f.match_id, []); byMatch.get(f.match_id).push(f); }
  const added = fixes.filter((f) => f.kind === 'match_add' && f.data?.match)
    .map((f) => ({ id: f.match_id, email: f.data.match.arbitre || 'Ajouté par l\u2019admin', data: f.data.match, added: true }));
  const best = new Map(), excluded = [], groups = new Map();
  for (const r of [...(rows || []), ...added]) {
    if (!r.data?.teamA || !r.data?.teamB || !Array.isArray(r.data.events)) continue;
    if (isTest(r.data.teamA.name) || isTest(r.data.teamB.name)) continue;
    const fx = (byMatch.get(r.id) || []).filter((f) => f.kind !== 'match_add');
    const m = applyFixes(r.data, fx, rename);
    const day = dayOf(m);
    const x = { id: r.id, email: r.email, m, original: r.data, day, season: seasonOf(day), fixes: fx, added: !!r.added,
      excluded: fx.some((f) => f.kind === 'exclude') };
    if (x.excluded) { excluded.push(x); continue; }
    const key = `${day}|${[m.teamA.name, m.teamB.name].sort().join('|')}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(x);
    const cur = best.get(key);
    // un match ajouté ou corrigé par l'admin l'emporte sur un doublon ; sinon la version la plus complète
    const score = (y) => (y.added || y.fixes.length ? 1e6 : 0) + y.m.events.length;
    if (!cur || score(x) > score(cur)) best.set(key, x);
  }
  // Doublons qui ne disent pas la même chose (score, buteurs, cartons, PC, strokes) : à vérifier par l'admin
  for (const [key, list] of groups) {
    const x = best.get(key);
    if (list.length < 2) continue;
    x.versions = [x, ...list.filter((y) => y !== x)];
    const sums = x.versions.map(versionSummary);
    x.diff = DIFF_FIELDS.filter((f) => new Set(sums.map((v) => JSON.stringify(v[f]))).size > 1);
    x.conflict = x.diff.length > 0;
  }
  return [...best.values(), ...excluded].sort((a, b) => b.day.localeCompare(a.day));
}

export const seasons = (list) => [...new Set(list.map((x) => x.season))].sort().reverse();
export const teamNames = (list) => [...new Set(list.flatMap((x) => [x.m.teamA.name, x.m.teamB.name]))].sort((a, b) => a.localeCompare(b));

export const num = (m, e) => {
  if (e.number != null) return e.number ? `#${e.number}` : '#?';
  const p = [...(m.teamA.players || []), ...(m.teamB.players || [])].find((x) => x.id === e.playerId);
  return p ? `#${p.number}` : '#?';
};
export const valid = (m) => m.events.filter((e) => M.isValidEvent(e) && !e.fixDeleted);
const CARD = { cardGreen: 'v', cardYellow: 'j', cardRed: 'r' };

/// Toutes les statistiques d'une saison (et éventuellement d'une équipe)
export function stats(all, { season, team } = {}) {
  const list = all.filter((x) => !x.excluded && (!season || x.season === season)
    && (!team || x.m.teamA.name === team || x.m.teamB.name === team));
  const umpires = new Map(), teams = new Map(), scorers = new Map(), cards = new Map(), matches = [];
  const T = (name) => {
    if (!teams.has(name)) teams.set(name, { equipe: name, color: null, logo: null, matchs: 0, g: 0, n: 0, p: 0, bp: 0, bc: 0, pc: 0, pcb: 0, st: 0, stb: 0, v: 0, j: 0, r: 0 });
    return teams.get(name);
  };
  for (const x of list) {
    const m = x.m, evs = valid(m);
    const side = (e) => (e.teamId === m.teamA.id ? m.teamA.name : m.teamB.name);
    // arbitres
    const u = umpires.get(x.email) || { arbitre: x.email, matchs: 0, premier: x.day, dernier: x.day, buts: 0, pc: 0, strokes: 0, v: 0, j: 0, r: 0 };
    u.matchs++; if (x.day < u.premier) u.premier = x.day; if (x.day > u.dernier) u.dernier = x.day;
    // score
    const goalsA = evs.filter((e) => e.type === 'goal' && e.teamId === m.teamA.id).length;
    const goalsB = evs.filter((e) => e.type === 'goal' && e.teamId === m.teamB.id).length;
    matches.push({ id: x.id, date: x.day, a: goalsA, b: goalsB, fixed: x.fixes.length > 0, added: x.added, equipeA: m.teamA.name, equipeB: m.teamB.name, score: `${goalsA}-${goalsB}`, arbitre: x.email });
    for (const [t, bp, bc, key] of [[m.teamA, goalsA, goalsB, 'A'], [m.teamB, goalsB, goalsA, 'B']]) {
      const s = T(t.name);
      // couleur et logo du match le plus récent (la liste est triée du plus récent au plus ancien)
      if (!s.color) s.color = Colors.teamColor(m, key);
      if (!s.logo) s.logo = (key === 'A' ? m.info?.logoA : m.info?.logoB) || Colors.localLogo(t.name);
      s.matchs++; s.bp += bp; s.bc += bc;
      if (bp > bc) s.g++; else if (bp === bc) s.n++; else s.p++;
    }
    for (const e of evs) {
      if (!e.teamId) continue;
      const s = T(side(e));
      if (e.type === 'goal') {
        u.buts++;
        if (e.origin === 'pc') s.pcb++;
        if (e.origin === 'stroke') s.stb++;
        const k = `${side(e)}|${num(m, e)}`;
        const sc = scorers.get(k) || { equipe: side(e), numero: num(m, e), buts: 0, pc: 0, stroke: 0, ids: new Set() };
        sc.buts++; if (e.origin === 'pc') sc.pc++; if (e.origin === 'stroke') sc.stroke++; sc.ids.add(x.id);
        scorers.set(k, sc);
      } else if (e.type === 'penaltyCorner') { u.pc++; s.pc++; }
      else if (e.type === 'stroke') { u.strokes++; s.st++; }
      else if (CARD[e.type]) {
        const c = CARD[e.type];
        u[c]++; s[c]++;
        const who = e.staff ? e.staff : e.number ? `#${e.number}` : e.playerId ? num(m, e) : 'sans numéro';
        const k = `${side(e)}|${who}`;
        const cc = cards.get(k) || { equipe: side(e), qui: who, v: 0, j: 0, r: 0, dates: new Set() };
        cc[c]++; cc.dates.add(x.day);
        cards.set(k, cc);
      }
    }
    umpires.set(x.email, u);
  }
  const byTeam = (rows) => (team ? rows.filter((r) => r.equipe === team) : rows);
  return {
    count: list.length,
    umpires: [...umpires.values()].map((u) => ({ ...u, parMatch: (u.v + u.j + u.r) / u.matchs }))
      .sort((a, b) => b.matchs - a.matchs || a.arbitre.localeCompare(b.arbitre)),
    teams: byTeam([...teams.values()]).sort((a, b) => a.equipe.localeCompare(b.equipe)),
    scorers: byTeam([...scorers.values()].map((s) => ({ ...s, matchs: s.ids.size })))
      .sort((a, b) => a.equipe.localeCompare(b.equipe) || b.buts - a.buts || (a.numero === '#?') - (b.numero === '#?')),
    cards: byTeam([...cards.values()].map((c) => ({ ...c, dates: [...c.dates].sort() })))
      .sort((a, b) => b.r - a.r || b.j - a.j || b.v - a.v || a.equipe.localeCompare(b.equipe)),
    matches,
  };
}

/// Tout pour Excel : un onglet par tableau, toutes saisons et toutes équipes, avec la saison en première colonne
export function toSheets(all) {
  const by = seasons(all).map((season) => ({ season, s: stats(all, { season }) }));
  const rows = (head, pick) => [['Saison', ...head], ...by.flatMap(({ season, s }) => pick(s).map((r) => [season, ...r]))];
  const r1 = (x) => Math.round(x * 10) / 10;
  return [
    { name: 'Équipes', rows: rows(['Équipe', 'Matchs', 'Gagnés', 'Nuls', 'Perdus', 'Buts pour', 'Buts contre', 'Différence', 'PC obtenus', 'PC convertis', 'Strokes obtenus', 'Strokes convertis', 'Verts', 'Jaunes', 'Rouges'],
      (s) => s.teams.map((t) => [t.equipe, t.matchs, t.g, t.n, t.p, t.bp, t.bc, t.bp - t.bc, t.pc, t.pcb, t.st, t.stb, t.v, t.j, t.r])) },
    { name: 'Arbitres', rows: rows(['Arbitre', 'Matchs', 'Premier match', 'Dernier match', 'Buts', 'PC', 'Strokes', 'Verts', 'Jaunes', 'Rouges', 'Cartons par match'],
      (s) => s.umpires.map((u) => [u.arbitre, u.matchs, u.premier, u.dernier, u.buts, u.pc, u.strokes, u.v, u.j, u.r, r1(u.parMatch)])) },
    { name: 'Buteurs', rows: rows(['Équipe', 'Numéro', 'Buts', 'Dont PC', 'Dont stroke', 'Matchs avec but'],
      (s) => s.scorers.map((b) => [b.equipe, b.numero, b.buts, b.pc, b.stroke, b.matchs])) },
    { name: 'Cartons', rows: rows(['Équipe', 'Qui', 'Verts', 'Jaunes', 'Rouges', 'Dates'],
      (s) => s.cards.map((c) => [c.equipe, c.qui, c.v, c.j, c.r, c.dates.join(', ')])) },
    { name: 'Matchs', rows: rows(['Date', 'Équipe A', 'Équipe B', 'Buts A', 'Buts B', 'Arbitre'],
      (s) => s.matches.map((x) => [x.date, x.equipeA, x.equipeB, x.a, x.b, x.arbitre])) },
  ];
}
