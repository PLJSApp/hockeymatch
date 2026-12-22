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

/// Lignes renvoyées par hmm_admin_matches → matchs utilisables, sans tests ni doublons
export function prepare(rows) {
  const best = new Map();
  for (const r of rows || []) {
    const m = r.data;
    if (!m?.teamA || !m?.teamB || !Array.isArray(m.events)) continue;
    if (isTest(m.teamA.name) || isTest(m.teamB.name)) continue;
    const day = dayOf(m);
    const key = `${day}|${[m.teamA.name, m.teamB.name].sort().join('|')}`;
    const cur = best.get(key);
    if (!cur || m.events.length > cur.m.events.length) best.set(key, { id: r.id, email: r.email, m, day, season: seasonOf(day) });
  }
  return [...best.values()].sort((a, b) => b.day.localeCompare(a.day));
}

export const seasons = (list) => [...new Set(list.map((x) => x.season))].sort().reverse();
export const teamNames = (list) => [...new Set(list.flatMap((x) => [x.m.teamA.name, x.m.teamB.name]))].sort((a, b) => a.localeCompare(b));

const num = (m, e) => {
  const p = [...(m.teamA.players || []), ...(m.teamB.players || [])].find((x) => x.id === e.playerId);
  return p ? `#${p.number}` : '#?';
};
const valid = (m) => m.events.filter((e) => M.isValidEvent(e));
const CARD = { cardGreen: 'v', cardYellow: 'j', cardRed: 'r' };

/// Toutes les statistiques d'une saison (et éventuellement d'une équipe)
export function stats(all, { season, team } = {}) {
  const list = all.filter((x) => (!season || x.season === season)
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
    matches.push({ id: x.id, date: x.day, a: goalsA, b: goalsB, equipeA: m.teamA.name, equipeB: m.teamB.name, score: `${goalsA}-${goalsB}`, arbitre: x.email });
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
        const who = e.staff ? e.staff : e.playerId ? num(m, e) : 'sans numéro';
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
