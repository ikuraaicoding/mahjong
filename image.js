/* 麻雀精算: 結果の画像（LINE などで送る用）
 * canvas に描いて PNG にする。画面と同じ「夜の卓: 黒 × 金」。外部のフォントや画像は使わない。
 * logic.js / ui.js が先に必要。
 */
(function () {
'use strict';
const U = window.MJUI;
const { h } = U;

const W = 1080, PAD = 64, IW = W - PAD * 2;
const C = {
  bg: '#0b0c0f', surface: '#14171c', surface2: '#1b1f26', surface3: '#262b34',
  border: 'rgba(255,255,255,0.08)', text: '#f3efe7', text2: '#aaa59b', text3: '#78746c',
  gold: '#dcb766', goldHi: '#f3dc9f', goldInk: '#1d1606', goldLine: 'rgba(220,183,102,0.5)',
  pos: '#5fd1a0', neg: '#f2766b', p: U.HEX
};
const SANS = '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic UI", "Yu Gothic", Meiryo, sans-serif';
const NUM = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const SERIF = '"Hiragino Mincho ProN", "Yu Mincho", YuMincho, "Noto Serif JP", "Noto Serif CJK JP", serif';

function rr(ctx, x, y, w, hh, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + hh - r); ctx.arcTo(x + w, y + hh, x + w - r, y + hh, r);
  ctx.lineTo(x + r, y + hh); ctx.arcTo(x, y + hh, x, y + hh - r, r);
  ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}
function goldFill(ctx, y, hh) {
  const g = ctx.createLinearGradient(0, y, 0, y + hh);
  g.addColorStop(0, '#f5e1a8'); g.addColorStop(0.52, '#dcb766'); g.addColorStop(1, '#b08b3c');
  return g;
}
// 幅に収まらなければ「…」で切る
function fit(ctx, text, max) {
  const t = String(text);
  if (ctx.measureText(t).width <= max) return t;
  const ch = Array.from(t);
  while (ch.length && ctx.measureText(ch.join('') + '…').width > max) ch.pop();
  return ch.join('') + '…';
}
function text(ctx, s, x, y, font, color, align) {
  ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align || 'left';
  ctx.fillText(s, x, y);
}
const ptColor = v => (round1(v) > 0 ? C.pos : (round1(v) < 0 ? C.neg : C.text));
function heading(ctx, y, label) {
  ctx.fillStyle = goldFill(ctx, y, 30); rr(ctx, PAD + 4, y, 7, 30, 3.5); ctx.fill();
  text(ctx, label, PAD + 26, y + 26, `800 30px ${SANS}`, C.text);
}

/* 背景と見出し。label: アプリの名前の下 / 返り値の y から中身を描く */
const HEAD_H = PAD + 76 + 42 + 58 + 46 + 40, FOOT_H = 70;
function frame(H, label, title, sub) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.textBaseline = 'alphabetic';

  // 背景（上から金色がにじむ）
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, -260, 40, W / 2, -260, 1100);
  glow.addColorStop(0, 'rgba(220,183,102,0.22)'); glow.addColorStop(1, 'rgba(220,183,102,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, Math.min(H, 900));

  // 見出し
  let y = PAD;
  ctx.save(); ctx.shadowColor = 'rgba(220,183,102,0.28)'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 6;
  ctx.fillStyle = goldFill(ctx, y, 76); rr(ctx, PAD, y, 76, 76, 20); ctx.fill(); ctx.restore();
  text(ctx, '麻', PAD + 38, y + 54, `700 44px ${SERIF}`, C.goldInk, 'center');
  text(ctx, '麻雀精算', PAD + 100, y + 34, `800 28px ${SANS}`, C.goldHi);
  text(ctx, label, PAD + 100, y + 68, `600 24px ${SANS}`, C.text2);
  y += 76 + 42;
  ctx.font = `800 54px ${SANS}`;
  text(ctx, fit(ctx, title, IW), PAD, y + 46, `800 54px ${SANS}`, C.text);
  y += 58;
  ctx.font = `500 26px ${SANS}`;
  text(ctx, fit(ctx, sub, IW), PAD, y + 30, `500 26px ${SANS}`, C.text2);
  return { cv, ctx, y: HEAD_H };
}
function sign(ctx, y) {
  ctx.beginPath(); ctx.moveTo(W / 2 - 60, y); ctx.lineTo(W / 2 + 60, y); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(220,183,102,0.35)'; ctx.stroke();
  text(ctx, '麻雀精算で記録', W / 2, y + 44, `600 22px ${SANS}`, C.text3, 'center');
}

/* o = { title, sub, names[4], games: [{ pts, ranks }] }
   順位・推移・精算を1枚にまとめる */
function draw(o) {
  const n = o.games.length;
  const totals = [0, 1, 2, 3].map(i => round1(o.games.reduce((a, g) => a + g.pts[i], 0)));
  const counts = [0, 1, 2, 3].map(i => [1, 2, 3, 4].map(r => o.games.filter(g => g.ranks[i] === r).length));
  const order = [0, 1, 2, 3].sort((a, b) => totals[b] - totals[a] || a - b);
  const transfers = calcTransfers([0, 1, 2, 3].map(i => ({ name: o.names[i], pt: totals[i] })));
  const ROW = 146, ROWG = 16, CH = 330, TR = 94, TRG = 12;
  const showChart = n >= 2;
  let H = HEAD_H;                                 // 見出し・タイトル・説明
  H += 4 * ROW + 3 * ROWG + 52;                   // 順位
  if (showChart) H += 50 + CH + 52;               // 推移
  H += 50 + (transfers.length ? transfers.length * (TR + TRG) - TRG : 70) + 40;   // 精算
  H += FOOT_H;                                     // 下の署名

  const f = frame(H, '対局の結果', o.title, o.sub), cv = f.cv, ctx = f.ctx;
  let y = f.y;

  // 順位
  order.forEach((p, k) => {
    const r = rankOf(totals, p), top = r === 1 && n > 0, ry = y + k * (ROW + ROWG);
    ctx.save();
    rr(ctx, PAD, ry, IW, ROW, 28); ctx.fillStyle = C.surface2; ctx.fill();
    if (top) {
      const g = ctx.createLinearGradient(PAD, 0, PAD + IW * 0.7, 0);
      g.addColorStop(0, 'rgba(220,183,102,0.22)'); g.addColorStop(1, 'rgba(220,183,102,0)');
      ctx.fillStyle = g; ctx.fill();
    }
    ctx.clip();
    ctx.fillStyle = C.p[p]; ctx.fillRect(PAD, ry, 12, ROW);
    ctx.restore();
    rr(ctx, PAD + 0.75, ry + 0.75, IW - 1.5, ROW - 1.5, 28); ctx.lineWidth = 1.5; ctx.strokeStyle = top ? C.goldLine : C.border; ctx.stroke();
    // 順位の札
    const bx = PAD + 36, by = ry + (ROW - 84) / 2;
    rr(ctx, bx, by, 84, 84, 20); ctx.fillStyle = top ? goldFill(ctx, by, 84) : C.surface3; ctx.fill();
    text(ctx, String(r), bx + 42, by + 60, `700 52px ${SERIF}`, top ? C.goldInk : C.text, 'center');
    // 点数（右）
    const tx = W - PAD - 34;
    text(ctx, 'pt', tx, ry + 90, `700 26px ${NUM}`, C.text2, 'right');
    ctx.font = `800 64px ${NUM}`;
    const tw = ctx.measureText(fmtPt1(totals[p])).width;
    text(ctx, fmtPt1(totals[p]), tx - 36, ry + 92, `800 64px ${NUM}`, ptColor(totals[p]), 'right');
    // 名前と順位の回数
    const nx = bx + 84 + 30, nmax = tx - 36 - tw - 28 - nx;
    ctx.font = `800 46px ${SANS}`;
    text(ctx, fit(ctx, o.names[p], nmax), nx, ry + 66, `800 46px ${SANS}`, C.text);
    ctx.font = `600 24px ${SANS}`;
    const avg = n ? (o.games.reduce((a, g) => a + g.ranks[p], 0) / n).toFixed(2) : '-';
    text(ctx, fit(ctx, `${counts[p].join('-')}　平均${avg}位`, nmax), nx, ry + 110, `600 24px ${SANS}`, C.text2);
  });
  y += 4 * ROW + 3 * ROWG + 52;

  // ポイント推移
  if (showChart) {
    heading(ctx, y, 'ポイントの推移');
    y += 50;
    rr(ctx, PAD, y, IW, CH, 28); ctx.fillStyle = C.surface; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = C.border; ctx.stroke();
    const series = [0, 1, 2, 3].map(i => { let a = 0; return [0].concat(o.games.map(g => (a = round1(a + g.pts[i])))); });
    let min = 0, max = 0;
    series.forEach(s => s.forEach(v => { if (v < min) min = v; if (v > max) max = v; }));
    if (max - min < 20) { max += 10; min -= 10; }
    const step = [5, 10, 20, 25, 50, 100, 200, 500, 1000].find(s => (max - min) / s <= 4) || 2000;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    const L = PAD + 86, R = W - PAD - 150, T = y + 34, B = y + CH - 52;
    const X = i => L + (R - L) * (i / n), Y = v => T + (B - T) * (1 - (v - lo) / (hi - lo));
    for (let v = lo; v <= hi + 1e-9; v += step) {
      ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(R, Y(v));
      ctx.lineWidth = v === 0 ? 2 : 1.5; ctx.strokeStyle = v === 0 ? 'rgba(220,183,102,0.55)' : 'rgba(255,255,255,0.06)';
      ctx.setLineDash(v === 0 ? [8, 8] : []); ctx.stroke(); ctx.setLineDash([]);
      text(ctx, String(v), L - 16, Y(v) + 8, `500 22px ${NUM}`, C.text3, 'right');
    }
    const xs = Math.max(1, Math.ceil(n / 10));
    for (let i = 0; i <= n; i += xs) text(ctx, String(i), X(i), B + 38, `500 22px ${NUM}`, C.text3, 'center');
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    series.forEach((s, p) => {
      ctx.beginPath(); s.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
      ctx.lineWidth = 5; ctx.strokeStyle = C.p[p]; ctx.stroke();
      ctx.beginPath(); ctx.arc(X(n), Y(s[n]), 8, 0, Math.PI * 2); ctx.fillStyle = C.p[p]; ctx.fill();
    });
    // 右端の名前（重ならないように）
    const labels = series.map((s, p) => ({ p, y: Y(s[n]) })).sort((a, b) => a.y - b.y);
    const GAP = 30;
    labels.forEach((l, k) => { l.y = Math.max(l.y, k ? labels[k - 1].y + GAP : T + 8); });
    for (let k = 3; k >= 0; k--) labels[k].y = Math.min(labels[k].y, k < 3 ? labels[k + 1].y - GAP : B);
    ctx.font = `800 24px ${SANS}`;
    labels.forEach(l => text(ctx, fit(ctx, o.names[l.p], W - PAD - 20 - (R + 22)), R + 22, l.y + 9, `800 24px ${SANS}`, C.p[l.p]));
    y += CH + 52;
  }

  // 精算
  heading(ctx, y, 'ポイントの精算');
  y += 50;
  if (!transfers.length) {
    text(ctx, '受け渡しはありません', W / 2, y + 44, `600 28px ${SANS}`, C.text2, 'center');
    y += 70;
  } else {
    transfers.forEach((t, k) => {
      const ty = y + k * (TR + TRG);
      rr(ctx, PAD, ty, IW, TR, 24); ctx.fillStyle = C.surface2; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = C.border; ctx.stroke();
      const ax = W - PAD - 34;
      text(ctx, 'pt', ax, ty + 60, `700 24px ${NUM}`, C.text2, 'right');
      ctx.font = `800 46px ${NUM}`;
      const amt = t.pt.toFixed(1), aw = ctx.measureText(amt).width;
      text(ctx, amt, ax - 32, ty + 62, `800 46px ${NUM}`, C.goldHi, 'right');
      const room = (ax - 32 - aw - 40) - (PAD + 34) - 70;
      ctx.font = `800 36px ${SANS}`;
      const from = fit(ctx, t.from, room / 2), to = fit(ctx, t.to, room / 2);
      let x = PAD + 34;
      text(ctx, from, x, ty + 60, `800 36px ${SANS}`, C.neg); x += ctx.measureText(from).width + 20;
      text(ctx, '→', x, ty + 58, `400 34px ${SANS}`, C.text3); x += 34 + 20;
      text(ctx, to, x, ty + 60, `800 36px ${SANS}`, C.pos);
    });
    y += transfers.length * (TR + TRG) - TRG;
  }
  y += 40;

  sign(ctx, y);
  return cv;
}

/* シーズンの結果: 順位の一覧だけを1枚にする
   o = { title, sub, stats: seasonResult の stats } */
const SEASON_MAX = 40;   // 画像が長くなりすぎないように
function drawSeason(o) {
  const list = o.stats.slice(0, SEASON_MAX), rest = o.stats.length - list.length;
  const ROW = 124, GAP = 14;
  const { cv, ctx, y } = frame(HEAD_H + list.length * (ROW + GAP) - GAP + (rest ? 60 : 0) + 52 + FOOT_H, 'シーズンの結果', o.title, o.sub);
  list.forEach((s, k) => {
    const top = s.rank === 1, ry = y + k * (ROW + GAP);
    rr(ctx, PAD, ry, IW, ROW, 26); ctx.fillStyle = C.surface2; ctx.fill();
    if (top) {
      const g = ctx.createLinearGradient(PAD, 0, PAD + IW * 0.7, 0);
      g.addColorStop(0, 'rgba(220,183,102,0.22)'); g.addColorStop(1, 'rgba(220,183,102,0)');
      ctx.fillStyle = g; ctx.fill();
    }
    rr(ctx, PAD + 0.75, ry + 0.75, IW - 1.5, ROW - 1.5, 26); ctx.lineWidth = 1.5; ctx.strokeStyle = top ? C.goldLine : C.border; ctx.stroke();
    // 順位の札
    const bx = PAD + 26, by = ry + (ROW - 72) / 2;
    rr(ctx, bx, by, 72, 72, 18); ctx.fillStyle = top ? goldFill(ctx, by, 72) : C.surface3; ctx.fill();
    text(ctx, String(s.rank), bx + 36, by + 51, `700 42px ${SERIF}`, top ? C.goldInk : C.text, 'center');
    // 点数（右）
    const tx = W - PAD - 30, pt = fmtPt1(s.total);
    text(ctx, 'pt', tx, ry + 78, `700 24px ${NUM}`, C.text2, 'right');
    ctx.font = `800 54px ${NUM}`;
    const tw = ctx.measureText(pt).width;
    text(ctx, pt, tx - 34, ry + 80, `800 54px ${NUM}`, ptColor(s.total), 'right');
    // 名前と、試合数・平均順位・順位の回数
    const nx = bx + 72 + 26, nmax = tx - 34 - tw - 24 - nx;
    ctx.font = `800 40px ${SANS}`;
    text(ctx, fit(ctx, s.name, nmax), nx, ry + 56, `800 40px ${SANS}`, C.text);
    ctx.font = `600 23px ${SANS}`;
    text(ctx, fit(ctx, `${s.games}試合　平均${s.avgRank.toFixed(2)}位　${s.rankCounts.join('-')}`, nmax), nx, ry + 96, `600 23px ${SANS}`, C.text2);
  });
  let end = y + list.length * (ROW + GAP) - GAP;
  if (rest) { text(ctx, `ほか ${rest} 人`, W / 2, end + 46, `600 26px ${SANS}`, C.text2, 'center'); end += 60; }
  sign(ctx, end + 52);
  return cv;
}

function stamp(ms) {
  const d = new Date(ms), p = x => String(x).padStart(2, '0');
  return { day: `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`, file: `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}` };
}

/* 結果の画像を作って、見せる → 送る・保存する
   s = { title, names[4], games, time(ms), rule? } */
async function openResult(s) {
  if (!s || !s.games || !s.games.length) { U.toast('まだ試合がありません'); return; }
  const names = [0, 1, 2, 3].map(i => displayName(s.names[i], i));
  const st = stamp(s.time || Date.now());
  const rules = s.games.map(g => g.rule).filter(Boolean);
  const rule = s.rule || rules[rules.length - 1] || null;
  const sub = [st.day, `${s.games.length}試合`, rule ? ruleLabel(rule) : ''].filter(Boolean).join(' ・ ');
  await openImage(() => draw({ title: s.title || '対局', sub, names, games: s.games }), `mahjong_${st.file}.png`, `${s.title || '対局'} の結果の画像`);
}
/* シーズンの結果の画像。r = seasonResult の結果 / ended: 終わったシーズンか */
async function openSeason(r, ended) {
  if (!r || !r.games) { U.toast('まだ試合がありません'); return; }
  const title = r.season.name;
  const sub = [ended ? '最終結果' : `途中経過（${stamp(Date.now()).day}）`, `${r.games}試合`, `${r.sessions.length}回の対局`].join(' ・ ');
  await openImage(() => drawSeason({ title, sub, stats: r.stats }), `mahjong_season_${r.season.members ? stamp(Date.now()).file : r.season.id.slice(1)}.png`, `${title} の結果の画像`);
}
// make() で描いた canvas を画像にして、送る・保存する画面を出す
async function openImage(make, fname, alt) {
  let blob = null;
  try {
    const cv = make();
    blob = await new Promise(res => cv.toBlob(res, 'image/png'));
  } catch (e) { blob = null; }
  if (!blob) { U.toast('画像を作れませんでした'); return; }
  const url = URL.createObjectURL(blob);
  let file = null;
  try { file = new File([blob], fname, { type: 'image/png' }); } catch (e) { file = null; }
  const canShare = !!(file && navigator.canShare && navigator.share && (() => { try { return navigator.canShare({ files: [file] }); } catch (e) { return false; } })());
  const send = async () => {
    try { await navigator.share({ files: [file] }); }
    catch (e) { if (!e || e.name !== 'AbortError') U.toast('送れませんでした。「画像を保存」から送ってください', 4000); }
  };
  U.openSheet('image', [
    h('h3', null, '結果を画像で送る'),
    h('div.img-wrap', null, h('img.result-img', { src: url, alt, width: 1080 })),
    h('p.hint.center', null, canShare ? 'LINE などのアプリを選んで、そのまま送れます' : '画像を長押しすると、保存やコピーができます'),
    h('div.sheet-actions', null,
      canShare ? h('button.btn.primary', { type: 'button', onclick: send }, '画像を送る') : null,
      h('a.btn' + (canShare ? '' : '.primary'), { href: url, download: fname }, '画像を保存'),
      h('button.link', { type: 'button', onclick: U.closeSheet }, 'とじる'))
  ], () => setTimeout(() => URL.revokeObjectURL(url), 4000));
}

window.MJImage = { draw, openResult, openSeason };
})();
