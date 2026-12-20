// Rapport de fin de match (20/12/2026) : le même pour l'arbitre (app.js) et pour les parents (suivi.js).
// Numéros seulement ; les noms d'arbitres et de staff n'apparaissent que si l'arbitre les a (jamais dans un partage public).
import * as M from './model.js';
import * as Colors from './colors.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Petite balle de hockey (dessin original) : un cercle et ses alvéoles
export const BALL = '<svg class="ball" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.3" fill="none" stroke="currentColor" stroke-width="1.6"/>'
  + [[12.6, 5.6], [14.6, 7.6], [11.8, 8.4], [14.9, 10.4], [12.4, 11.2], [14.2, 13.2], [11.6, 13.9], [12.6, 16]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="0.85" fill="currentColor"/>`).join('')
  + '</svg>';
/// Balle d'un but, avec « PC » ou « PS » (penalty stroke) en petit en haut à droite si le but vient d'un PC ou d'un stroke
export const ORIGIN_TAG = { pc: 'PC', stroke: 'PS' };
export const ballIcon = (origin) => (ORIGIN_TAG[origin] ? `<span class="ballt ${origin}">${BALL}<b>${ORIGIN_TAG[origin]}</b></span>` : BALL);
const balls = (origins) => (origins.length <= 4 ? origins.map(ballIcon).join('') : `${BALL}<span class="ballx">×${origins.length}</span>`);
export const EV_COLORS = { cardGreen: '#1E9E55', cardYellow: '#E0B100', cardRed: '#D3392C' };
function logoImg(url, cls = 'logo') {
  return url ? `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
}

export function cardChips(c) {
  const out = M.CARD_TYPES.filter((k) => c[k]).map((k) => `<span class="rp-cc"><span class="tl-card" style="background:${EV_COLORS[k]}"></span><span class="num">${c[k]}</span></span>`).join('');
  return out || '<span class="num">0</span>';
}

/// Logo du club, ou ses initiales si le logo manque ou ne charge pas (hors ligne).
export function rpBadge(url, teamName, color) {
  const club = Colors.clubOf(teamName) || teamName;
  const ini = club.split(/\s+/).filter(Boolean).map((x) => x[0]).join('').slice(0, 3).toUpperCase();
  return `<span class="rp-badge" style="color:${color}"><span>${esc(ini)}</span>${logoImg(url, 'logo rp-logo')}</span>`;
}

/// Liste des buteurs de chaque équipe, une balle par but (rapport et page des parents)
export function scorersBlock(d) {
  return d.scorersA.length || d.scorersB.length ? `<div class="rp-top">
    ${[d.scorersA, 'mid', d.scorersB].map((list) => list === 'mid' ? '<span class="mid">Buteurs</span>' : `<span class="rp-sc">${list.map((x) => `<span class="rp-scl"><b${x.num === '#?' ? ' class="rp-q" title="Buteur non indiqué"' : ''}>${esc(x.num)}</b><span class="balls" title="${x.goals} but${x.goals > 1 ? 's' : ''}">${balls(x.origins)}</span></span>`).join('')}</span>`).join('')}
  </div>` : '';
}

export function reportHtml(m, opt = {}) {
  const d = M.reportData(m);
  const cA = Colors.teamColor(m, 'A'), cB = Colors.teamColor(m, 'B');
  const meta = [m.info?.pool, m.info?.date ? m.info.date.split('-').reverse().join('/') + (m.info.time ? ' ' + m.info.time : '') : null, m.info?.venue].filter(Boolean).join(' · ');
  const row = (f) => {
    const color = f.side === 'A' ? cA : cB;
    let mark = '';
    if (f.type === 'goal') mark = `<span class="tl-sc" style="background:${color}">${f.score}</span>`;
    else if (f.type === 'stroke') mark = '<span class="tl-pc">Stroke</span>';
    else if (f.type === 'penaltyCorner') mark = '<span class="tl-pc">PC</span>';
    else if (M.GK_TYPES.includes(f.type)) mark = '<span class="tl-pc gk">GK</span>';
    else mark = `<span class="tl-card" style="background:${EV_COLORS[f.type]}"></span>`;
    const label = (f.type === 'goal' ? `${ballIcon(f.origin)}${f.num ? esc(f.num) : '<b class="rp-q">#?</b>'}` : f.type === 'stroke' || f.type === 'penaltyCorner' ? esc(f.num || '') : esc(M.flowLabel(f.staff ? { ...f, num: f.staff } : f))) + (f.dur ? ` · ${esc(f.dur)}` : '');
    const cell = `<span class="ev ${f.side === 'B' ? 'rt' : ''}">${mark}${label ? `<span class="what">${label}</span>` : ''}</span>`;
    return `<div class="tv">${f.side === 'A' ? cell : '<span></span>'}<span class="t num">${esc(f.time)}</span>${f.side === 'B' ? cell : '<span></span>'}</div>`;
  };
  const flow = d.periods.map((p, i) => {
    const list = d.flow.filter((f) => f.period === i);
    if (!list.length && !(p.a || p.b)) return '';
    return `<div class="tl-ph"><span>${esc(p.label)}</span><span class="num">${p.a} - ${p.b}</span></div>${list.map(row).join('')}`;
  }).join('') || '<div class="rp-none">Aucun événement</div>';
  const stat = (a, label, b) => `<div class="rp-row"><span class="num">${a}</span><span class="mid">${label}</span><span class="num">${b}</span></div>`;
  const lineup = (team, list, color) => `
    <div class="rp-team">
      <div class="rp-team-h" style="background:${color}">${esc(team.name)} · ${list.length} joueur${list.length > 1 ? 's' : ''}</div>
      <div class="rp-chips">${list.map((p) => `<span class="num">${p.number}${p.gk ? '<i>GK</i>' : ''}${p.c ? '<i>C</i>' : ''}</span>`).join('') || '<span class="rp-none">Aucun joueur</span>'}</div>
    </div>`;
  return `
    <div class="rp">
      ${meta ? `<div class="rp-meta">${esc(meta)}</div>` : ''}
      ${d.umpires.length ? `<div class="rp-meta">Arbitres : ${esc(d.umpires.join(', '))}</div>` : ''}
      <div class="rp-score">
        <span class="rp-tm" style="color:${cA}">${rpBadge(m.info?.logoA, m.teamA.name, cA)}${esc(m.teamA.name)}</span>
        <span class="rp-n num">${d.score.a} - ${d.score.b}</span>
        <span class="rp-tm" style="color:${cB}">${rpBadge(m.info?.logoB, m.teamB.name, cB)}${esc(m.teamB.name)}</span>
      </div>
      <table class="rp-qt">
        <tr><th></th>${d.periods.map((p) => `<th>${esc(p.label)}</th>`).join('')}<th>Total</th></tr>
        <tr><td style="color:${cA}">${esc(Colors.clubOf(m.teamA.name) || m.teamA.name)}</td>${d.periods.map((p) => `<td class="num">${p.a}</td>`).join('')}<td class="num"><b>${d.score.a}</b></td></tr>
        <tr><td style="color:${cB}">${esc(Colors.clubOf(m.teamB.name) || m.teamB.name)}</td>${d.periods.map((p) => `<td class="num">${p.b}</td>`).join('')}<td class="num"><b>${d.score.b}</b></td></tr>
      </table>
      ${scorersBlock(d)}
      <div class="rp-sec">Déroulé du match</div>
      <div class="rp-flow">${flow}</div>
      ${opt.hidePC && opt.hideCards ? '' : '<div class="rp-sec">Stats</div>'}
      ${opt.hidePC ? '' : stat(`${d.pcGoals.a}/${d.pcs.a}`, 'Penalty corners<small>convertis / obtenus</small>', `${d.pcGoals.b}/${d.pcs.b}`)}
      ${opt.hidePC ? '' : stat(`${d.strokeGoals.a}/${d.strokes.a}`, 'Strokes<small>convertis / obtenus</small>', `${d.strokeGoals.b}/${d.strokes.b}`)}
      ${opt.hideCards ? '' : `<div class="rp-row"><span>${cardChips(d.cardsA)}</span><span class="mid">Cartons</span><span>${cardChips(d.cardsB)}</span></div>`}
      <div class="rp-sec">Compositions</div>
      ${lineup(m.teamA, d.lineupA, cA)}
      ${lineup(m.teamB, d.lineupB, cB)}
      ${opt.timelineButton ? '<button class="tl-toggle" data-action="timeline">Timeline complète ›</button>' : ''}
    </div>`;
}

