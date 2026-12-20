// share-image.js
// Image du rapport à partager (V4, 14/12/2026) : dessinée dans un canvas, donc sans bibliothèque
// et sans réseau. Numéros seulement, jamais de noms.
// Logos : chargés depuis leur adresse ; si le site refuse ou si on est hors ligne, initiales du club.
// Safari n'accepte le partage que juste après un tap : l'image est préparée à l'ouverture du rapport.

import * as M from './model.js';
import * as Colors from './colors.js';

const W = 1080;
const BG = '#0B1F3A';
const SOFT = '#B9C3D3';
const CARD_COLORS = { cardGreen: '#1E9E55', cardYellow: '#E0B100', cardRed: '#D3392C' };
const OSW = "'Oswald', 'Arial Narrow', sans-serif";
const SANS = "-apple-system, BlinkMacSystemFont, system-ui, 'Segoe UI', sans-serif";

let cache = null; // { key, promise }

function loadLogo(url) {
  return new Promise((resolve) => {
    if (!url) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const timer = setTimeout(() => resolve(null), 4000);
    img.onload = () => { clearTimeout(timer); resolve(img.naturalWidth ? img : null); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = url;
  });
}

function splitTeam(name) {
  const club = Colors.clubOf(name) || name;
  const rest = name.slice(club.length).trim();
  return { club, rest };
}

function fitFont(ctx, text, weight, size, family, maxW) {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (s > 18 && ctx.measureText(text).width > maxW) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  return s;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBadge(ctx, cx, cy, r, logo, club, color) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  if (logo) {
    ctx.clip();
    const k = Math.min((r * 1.5) / logo.naturalWidth, (r * 1.5) / logo.naturalHeight);
    const w = logo.naturalWidth * k, h = logo.naturalHeight * k;
    ctx.drawImage(logo, cx - w / 2, cy - h / 2, w, h);
  } else {
    const ini = club.split(/\s+/).filter(Boolean).map((x) => x[0]).join('').slice(0, 3).toUpperCase();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(r * 0.8)}px ${OSW}`;
    ctx.fillText(ini, cx, cy + 2);
  }
  ctx.restore();
}

function draw(m, logos) {
  const d = M.reportData(m);
  const cA = Colors.teamColor(m, 'A'), cB = Colors.teamColor(m, 'B');
  const rowH = 76, bandH = 56;
  const blocks = d.periods.map((p, i) => ({ p, list: d.flow.filter((f) => f.period === i) }))
    .filter((x) => x.list.length || x.p.a || x.p.b);
  const listH = blocks.length ? blocks.reduce((h, x) => h + bandH + x.list.length * rowH, 0) : rowH;
  const boxTop = 640;
  const boxH = listH + 16;
  const H = boxTop + boxH + 230 + 70;

  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);

  // En-tête : une moitié par équipe
  [{ x: 0, color: cA, team: m.teamA, logo: logos[0] }, { x: W / 2, color: cB, team: m.teamB, logo: logos[1] }].forEach((h) => {
    ctx.fillStyle = h.color;
    ctx.fillRect(h.x, 0, W / 2, 340);
    const { club, rest } = splitTeam(h.team.name);
    drawBadge(ctx, h.x + W / 4, 116, 72, h.logo, club, h.color);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    fitFont(ctx, club.toUpperCase(), 700, 52, OSW, W / 2 - 60);
    ctx.fillText(club.toUpperCase(), h.x + W / 4, 262);
    if (rest) {
      ctx.globalAlpha = 0.85;
      fitFont(ctx, rest, 600, 34, OSW, W / 2 - 60);
      ctx.fillText(rest, h.x + W / 4, 308);
      ctx.globalAlpha = 1;
    }
  });

  // Score et compétition
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.font = `700 190px ${OSW}`;
  ctx.fillText(`${d.score.a} - ${d.score.b}`, W / 2, 526);
  const meta = [m.info?.pool, m.info?.date ? m.info.date.split('-').reverse().join('/') : null].filter(Boolean).join(' · ');
  if (meta) { ctx.fillStyle = SOFT; fitFont(ctx, meta, 500, 36, SANS, W - 120); ctx.fillText(meta, W / 2, 596); }

  // Déroulé : bandeau par période, puis une ligne par événement
  const bx = 40, bw = W - 80;
  ctx.save();
  ctx.fillStyle = '#fff';
  roundRect(ctx, bx, boxTop, bw, boxH, 28);
  ctx.fill();
  ctx.clip();
  let y = boxTop;
  const label = (f) => (f.type === 'stroke' || f.type === 'penaltyCorner' ? (f.num || '') : M.flowLabel(f)) + (f.dur ? ` · ${f.dur}` : '');
  for (const { p, list } of blocks) {
    ctx.fillStyle = '#E3E9F2';
    ctx.fillRect(bx, y, bw, bandH);
    ctx.fillStyle = BG;
    ctx.textBaseline = 'middle';
    ctx.font = `700 32px ${OSW}`;
    ctx.textAlign = 'left';
    ctx.fillText(p.label, bx + 36, y + bandH / 2 + 2);
    ctx.textAlign = 'right';
    ctx.fillText(`${p.a} - ${p.b}`, bx + bw - 36, y + bandH / 2 + 2);
    y += bandH;
    list.forEach((f, idx) => {
      const cy = y + rowH / 2;
      if (idx) { ctx.fillStyle = '#EEF1F0'; ctx.fillRect(bx + 24, y, bw - 48, 2); }
      ctx.fillStyle = '#5C6763';
      ctx.textAlign = 'center';
      ctx.font = `500 32px ${SANS}`;
      ctx.fillText(f.time, W / 2, cy + 1);
      const left = f.side === 'A';
      const color = left ? cA : cB;
      const edge = left ? bx + 36 : bx + bw - 36;
      const dir = left ? 1 : -1;
      // Marque : score coloré, carton ou « Stroke »
      let mw;
      if (f.type === 'goal') {
        ctx.font = `700 38px ${OSW}`;
        mw = ctx.measureText(f.score).width + 28;
        ctx.fillStyle = color;
        roundRect(ctx, left ? edge : edge - mw, cy - 25, mw, 50, 10);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.fillText(f.score, left ? edge + mw / 2 : edge - mw / 2, cy + 2);
      } else if (f.type === 'stroke' || f.type === 'penaltyCorner' || M.GK_TYPES.includes(f.type)) {
        const word = f.type === 'stroke' ? 'Stroke' : f.type === 'penaltyCorner' ? 'PC' : 'GK';
        ctx.font = `700 28px ${SANS}`;
        mw = ctx.measureText(word).width + 24;
        ctx.fillStyle = '#FDEBD9';
        roundRect(ctx, left ? edge : edge - mw, cy - 22, mw, 44, 10);
        ctx.fill();
        ctx.fillStyle = '#8F3E06';
        ctx.textAlign = 'center';
        ctx.fillText(word, left ? edge + mw / 2 : edge - mw / 2, cy + 1);
      } else {
        mw = 26;
        ctx.fillStyle = CARD_COLORS[f.type];
        roundRect(ctx, left ? edge : edge - mw, cy - 19, mw, 38, 5);
        ctx.fill();
      }
      const txt = label(f);
      if (txt) {
        ctx.font = `600 36px ${SANS}`;
        ctx.textAlign = left ? 'left' : 'right';
        const tx = edge + dir * (mw + 16);
        if (f.type === 'goal') {
          // La balle remplace le mot « But » (comme dans l'appli) ; « #? » en rouge si le buteur manque
          const rest = f.num || '#?';
          const missing = !f.num;
          const tag = f.origin === 'pc' ? 'PC' : f.origin === 'stroke' ? 'PS' : '';
          const r = 15, gap = 18; // même place avec ou sans PC/PS : les lettres débordent sur la balle
          const wt = ctx.measureText(rest).width;
          const x0 = left ? tx : tx - (2 * r + gap + wt);
          drawBall(ctx, x0 + r, cy, r);
          if (tag) {
            // Initiales PC / PS en petit, en haut à droite de la balle
            ctx.save();
            ctx.font = `500 17px ${SANS}`;
            const tw = ctx.measureText(tag).width + 6;
            ctx.fillStyle = tag === 'PC' ? '#D9690B' : '#7C3AED';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(tag, x0 + 2 * r - 13, cy - r + 1);
            ctx.restore();
            ctx.font = `600 36px ${SANS}`;
          }
          ctx.textAlign = 'left';
          if (missing) {
            const wq = ctx.measureText('#?').width;
            ctx.fillStyle = '#C8382B';
            ctx.fillText('#?', x0 + 2 * r + gap, cy + 1);
            ctx.fillStyle = '#111816';
            ctx.fillText(rest.slice(2), x0 + 2 * r + gap + wq, cy + 1); // rien après « #? » désormais
          } else {
            ctx.fillStyle = '#111816';
            ctx.fillText(rest, x0 + 2 * r + gap, cy + 1);
          }
        } else {
          ctx.fillStyle = '#111816';
          ctx.fillText(txt, tx, cy + 1);
        }
      }
      y += rowH;
    });
  }
  if (!blocks.length) {
    ctx.fillStyle = '#5C6763';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 32px ${SANS}`;
    ctx.fillText('Aucun événement', W / 2, y + rowH / 2);
  }
  ctx.restore();

  // Stats : PC, strokes, cartons par couleur
  y = boxTop + boxH;
  ctx.textBaseline = 'alphabetic';
  const stat = (x, value, name) => {
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = `700 60px ${OSW}`;
    ctx.fillText(value, x, y + 110);
    ctx.fillStyle = SOFT;
    ctx.font = `500 30px ${SANS}`;
    ctx.fillText(name, x, y + 156);
  };
  // Page parents : l'arbitre a pu masquer PC/strokes ou cartons (m.hiddenStats) ; on ne dessine pas de faux 0
  const hid = m.hiddenStats || {};
  if (!hid.pc) {
    stat(W / 6, `${d.pcs.a} - ${d.pcs.b}`, 'PC');
    stat(W / 2, `${d.strokes.a} - ${d.strokes.b}`, 'Strokes');
  }
  if (!hid.cards) {
  // Cartons : pastilles colorées + nombre, équipe A à gauche du tiret
  const cx = (W / 6) * 5;
  const parts = (c) => M.CARD_TYPES.filter((k) => c[k]).map((k) => ({ k, n: String(c[k]) }));
  const pa = parts(d.cardsA), pb = parts(d.cardsB);
  ctx.font = `700 52px ${OSW}`;
  const pw = (arr) => (arr.length ? arr.reduce((w, p) => w + 26 + 14 + ctx.measureText(p.n).width + 14, -14) : ctx.measureText('0').width);
  const dash = ' - ';
  const total = pw(pa) + ctx.measureText(dash).width + pw(pb);
  let x = cx - total / 2;
  const drawSide = (arr) => {
    if (!arr.length) { ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText('0', x, y + 108); x += ctx.measureText('0').width; return; }
    arr.forEach((p, i) => {
      if (i) x += 14;
      ctx.fillStyle = CARD_COLORS[p.k];
      roundRect(ctx, x, y + 68, 26, 40, 5);
      ctx.fill();
      x += 40;
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      ctx.fillText(p.n, x, y + 108);
      x += ctx.measureText(p.n).width;
    });
  };
  drawSide(pa);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  ctx.fillText(dash, x, y + 108);
  x += ctx.measureText(dash).width;
  drawSide(pb);
  ctx.fillStyle = SOFT;
  ctx.textAlign = 'center';
  ctx.font = `500 30px ${SANS}`;
  ctx.fillText('Cartons', cx, y + 156);
  }

  // Pied
  ctx.fillStyle = '#7F8DA3';
  ctx.font = `600 28px ${OSW}`;
  ctx.fillText('H O C K E Y M A T C H', W / 2, H - 44);
  return cv;
}

function toBlob(cv) {
  return new Promise((resolve, reject) => {
    try { cv.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'); } catch (e) { reject(e); }
  });
}

async function build(m) {
  try { await Promise.all([document.fonts.load(`700 40px ${OSW}`), document.fonts.load(`600 40px ${OSW}`)]); } catch { /* police système */ }
  // Copie du logo dans le dépôt d'abord (le site d'origine interdit l'export), sinon l'adresse d'origine.
  await Colors.loadClubColors();
  const pick = async (team, url) => (await loadLogo(Colors.localLogo(team))) || (await loadLogo(url));
  const logos = await Promise.all([pick(m.teamA.name, m.info?.logoA), pick(m.teamB.name, m.info?.logoB)]);
  try {
    return { blob: await toBlob(draw(m, logos)), logos: logos.filter(Boolean).length };
  } catch {
    // Le site du logo n'autorise pas l'export : on refait l'image avec les initiales.
    return { blob: await toBlob(draw(m, [null, null])), logos: 0, refused: true };
  }
}

function keyOf(m) {
  return `${m.id}:${m.updatedAt || 0}:${m.events.length}:${JSON.stringify(m.hiddenStats || {})}`;
}

/// À appeler à l'ouverture du rapport : l'image est prête au moment du tap.
/// Petite balle de hockey (même dessin que dans l'appli) : cercle et alvéoles groupées à droite
function drawBall(ctx, cx, cy, r) {
  const k = r / 10;
  ctx.save();
  ctx.strokeStyle = '#1F2A37';
  ctx.lineWidth = 1.6 * k;
  ctx.beginPath(); ctx.arc(cx, cy, 8.3 * k, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#1F2A37';
  for (const [x, y] of [[12.6, 5.6], [14.6, 7.6], [11.8, 8.4], [14.9, 10.4], [12.4, 11.2], [14.2, 13.2], [11.6, 13.9], [12.6, 16]]) {
    ctx.beginPath(); ctx.arc(cx + (x - 10) * k, cy + (y - 10) * k, 0.85 * k, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export function prepare(m) {
  const key = keyOf(m);
  if (!cache || cache.key !== key) cache = { key, promise: build(m) };
  return cache.promise;
}

function fileName(m) {
  const clean = (s) => (Colors.clubOf(s) || s).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  return `${clean(m.teamA.name)}-${clean(m.teamB.name)}${m.info?.date ? '-' + m.info.date : ''}.png`;
}

/// Retourne 'shared', 'cancelled' ou 'downloaded'.
export async function shareReportImage(m) {
  const { blob } = await prepare(m);
  const file = new File([blob], fileName(m), { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `${m.teamA.name} - ${m.teamB.name}` });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
      throw e;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}
