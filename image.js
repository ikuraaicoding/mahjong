/* 麻雀精算: 結果の画像（LINE などで送る用）
 * canvas に描いて PNG にする。画面の結果発表（show.js）と同じ、黒 × 金 と細い線。1位をいちばん大きく見せる。
 * 数字の書体（img/display.woff2）を読めなかったときは、端末の文字で描く。
 * logic.js / ui.js が先に必要。
 */
(function () {
'use strict';
const U = window.MJUI;
const { h } = U;

const W = 1080, PAD = 64, IW = W - PAD * 2;
const C = {
  bg: '#060607', line: 'rgba(255,255,255,0.16)', text: '#f5f3ee', text2: '#b4afa5', text3: '#827e76',
  gold: '#dcb766', goldHi: '#f3dc9f', ink: '#17110a',
  pos: '#5fd1a0', neg: '#f2766b', p: U.HEX
};
const SANS = '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic UI", "Yu Gothic", Meiryo, sans-serif';
const NUM = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const DISP = '"MJDisplay", "Arial Narrow", ' + NUM;

// 数字の書体を読んでおく（読めなくても描ける）
async function load() {
  try { await document.fonts.load('60px "MJDisplay"', 'GAME 0123'); } catch (e) { /* 端末の文字で描く */ }
}

// 金の帯・文字の色（x から w の幅で、左から右へ光る）
function metal(ctx, x, w) {
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, '#c0954e'); g.addColorStop(0.42, '#f9ebc2'); g.addColorStop(0.7, '#dcb766'); g.addColorStop(1, '#b4873f');
  return g;
}
function rule(ctx, y, color, x = PAD, w = IW) { ctx.fillStyle = color || C.line; ctx.fillRect(x, y, w, 2); }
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
// 区切りの見出し: 英字と、その横に日本語
function heading(ctx, y, en, ja) {
  text(ctx, en, PAD, y + 32, `400 44px ${DISP}`, C.text);
  const w = ctx.measureText(en).width;
  text(ctx, ja, PAD + w + 20, y + 30, `600 23px ${SANS}`, C.text2);
}

/* 背景と見出し。head: 大きな英数字 / 返り値の y から中身を描く */
const HEAD_H = 262, FOOT_H = 76;
function frame(H, head, title, sub) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.62, 330, 0, W * 0.62, 330, 900);
  glow.addColorStop(0, 'rgba(220,183,102,0.2)'); glow.addColorStop(1, 'rgba(220,183,102,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  // 右にうすく、大きな「1」
  const one = ctx.createLinearGradient(0, 288, 0, 1060);
  one.addColorStop(0, 'rgba(226,190,112,0.36)'); one.addColorStop(0.6, 'rgba(226,190,112,0.09)'); one.addColorStop(1, 'rgba(226,190,112,0)');
  text(ctx, '1', W + 14, 1008, `400 1030px ${DISP}`, one, 'right');

  text(ctx, head, PAD - 4, 128, `400 92px ${DISP}`, C.text);
  ctx.font = `800 36px ${SANS}`;
  text(ctx, fit(ctx, title, IW), PAD, 186, `800 36px ${SANS}`, C.text);
  ctx.font = `500 25px ${SANS}`;
  text(ctx, fit(ctx, sub, IW), PAD, 226, `500 25px ${SANS}`, '#cfcabf');
  rule(ctx, HEAD_H - 2);
  return { cv, ctx, y: HEAD_H };
}
function sign(ctx, y) {
  rule(ctx, y);
  text(ctx, '麻雀精算', PAD, y + 42, `700 23px ${SANS}`, C.text3);
}

/* 1位。tag: 札の英字 / label: 札の横の文字 / names: 同点なら何人でも（1人1行） */
const NAME = 104, heroHeight = n => 62 + 48 + n * NAME + 34 + 190 + 74;
function hero(ctx, y, o) {
  // 斜めに切った金の札
  y += 62;
  ctx.font = `400 40px ${DISP}`;
  const tw = ctx.measureText(o.tag).width + 52;
  ctx.beginPath(); ctx.moveTo(PAD + 11, y); ctx.lineTo(PAD + 11 + tw, y); ctx.lineTo(PAD + tw, y + 52); ctx.lineTo(PAD, y + 52); ctx.closePath();
  ctx.fillStyle = metal(ctx, PAD, tw); ctx.fill();
  text(ctx, o.tag, PAD + 30, y + 40, `400 40px ${DISP}`, C.ink);
  text(ctx, o.label, PAD + tw + 32, y + 37, `700 29px ${SANS}`, C.goldHi);
  y += 48;
  o.names.forEach((n, k) => {
    let size = 92; const t = Array.from(n).join('');
    do { ctx.font = `800 ${size}px ${SANS}`; size -= 4; } while (ctx.measureText(t).width > IW && size > 52);
    const f = ctx.font; text(ctx, fit(ctx, t, IW), PAD, y + (k + 1) * NAME, f, C.text);
  });
  y += o.names.length * NAME + 34;
  const pt = fmtPt1(o.pt);
  ctx.font = `400 220px ${DISP}`;
  const pw = ctx.measureText(pt).width;
  text(ctx, pt, PAD - 2, y + 162, `400 220px ${DISP}`, metal(ctx, PAD, pw));
  text(ctx, 'pt', PAD + pw + 14, y + 162, `400 60px ${DISP}`, C.gold);
  if (o.note) text(ctx, o.note, PAD, y + 216, `600 27px ${SANS}`, C.text2);
}
/* 2位から下の1行。o = { rank, name, note, pt, color } */
const ROW = 122;
function rankRow(ctx, y, o) {
  rule(ctx, y); rule(ctx, y, o.color || C.gold, PAD, 68);
  text(ctx, String(o.rank), PAD, y + 87, `400 78px ${DISP}`, '#8d8a84');
  const tx = W - PAD, pt = fmtPt1(o.pt);
  text(ctx, 'pt', tx, y + 84, `400 30px ${DISP}`, C.text3, 'right');
  text(ctx, pt, tx - 40, y + 84, `400 72px ${DISP}`, ptColor(o.pt), 'right');
  const nx = PAD + 92, nmax = tx - 40 - ctx.measureText(pt).width - 24 - nx;
  ctx.font = `800 38px ${SANS}`;
  text(ctx, fit(ctx, o.name, nmax), nx, y + (o.note ? 59 : 75), `800 38px ${SANS}`, C.text);
  if (o.note) { ctx.font = `500 24px ${SANS}`; text(ctx, fit(ctx, o.note, nmax), nx, y + 97, `500 24px ${SANS}`, C.text2); }
}
// 1位を大きく、ほかを行に。list = [{ rank, name, note, pt, color }]（順位の順）。返り値は次の y
function ranking(ctx, y, list, tag, label) {
  const top = list.filter(x => x.rank === 1), rest = list.filter(x => x.rank !== 1);
  hero(ctx, y, { tag, label, names: top.map(x => x.name), pt: top[0].pt, note: top.length > 1 ? '' : top[0].note });
  y += heroHeight(top.length);
  rest.forEach((x, k) => rankRow(ctx, y + k * ROW, x));
  return y + rest.length * ROW;
}
function rankingHeight(list) { const n = list.filter(x => x.rank === 1).length; return heroHeight(n) + (list.length - n) * ROW; }

/* o = { title, sub, names[4], games: [{ pts, ranks }], head: 大きな見出し, one: 1試合だけの結果（精算は出さない） }
   順位・推移・精算を1枚にまとめる */
function draw(o) {
  const n = o.games.length;
  const totals = [0, 1, 2, 3].map(i => round1(o.games.reduce((a, g) => a + g.pts[i], 0)));
  const counts = [0, 1, 2, 3].map(i => [1, 2, 3, 4].map(r => o.games.filter(g => g.ranks[i] === r).length));
  const order = [0, 1, 2, 3].sort((a, b) => totals[b] - totals[a] || a - b);
  const g0 = o.one ? o.games[0] : null;
  const list = order.map(p => ({
    rank: g0 ? g0.ranks[p] : rankOf(totals, p), name: o.names[p], pt: totals[p], color: C.p[p],
    note: g0 ? (g0.scores ? fmtScore(g0.scores[p]) + ' 点' : '') : `${counts[p].join('-')} ・ 平均 ${n ? (o.games.reduce((a, g) => a + g.ranks[p], 0) / n).toFixed(2) : '-'}位`
  })).sort((a, b) => a.rank - b.rank);
  const transfers = calcTransfers([0, 1, 2, 3].map(i => ({ name: o.names[i], pt: totals[i] })));
  const CH = 340, TR = 92;
  const showChart = n >= 2;
  let H = HEAD_H + rankingHeight(list) + 52;      // 見出しと順位
  if (showChart) H += 50 + CH + 52;               // 推移
  if (!o.one) H += 50 + (transfers.length ? transfers.length * TR : 70) + 40;   // 精算
  H += FOOT_H;                                     // 下の署名

  const f = frame(H, o.head, o.title, o.sub), cv = f.cv, ctx = f.ctx;
  let y = ranking(ctx, f.y, list, 'WINNER', o.one ? 'トップ' : '優勝') + 52;

  // ポイント推移
  if (showChart) {
    heading(ctx, y, 'POINTS', 'ポイントの推移');
    y += 50;
    const series = [0, 1, 2, 3].map(i => { let a = 0; return [0].concat(o.games.map(g => (a = round1(a + g.pts[i])))); });
    let min = 0, max = 0;
    series.forEach(s => s.forEach(v => { if (v < min) min = v; if (v > max) max = v; }));
    if (max - min < 20) { max += 10; min -= 10; }
    const step = [5, 10, 20, 25, 50, 100, 200, 500, 1000].find(s => (max - min) / s <= 4) || 2000;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    const L = PAD + 74, R = W - PAD - 170, T = y + 34, B = y + CH - 52;
    const X = i => L + (R - L) * (i / n), Y = v => T + (B - T) * (1 - (v - lo) / (hi - lo));
    for (let v = lo; v <= hi + 1e-9; v += step) {
      ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(R, Y(v));
      ctx.lineWidth = v === 0 ? 2 : 1.5; ctx.strokeStyle = v === 0 ? 'rgba(220,183,102,0.55)' : 'rgba(255,255,255,0.1)';
      ctx.setLineDash(v === 0 ? [8, 8] : []); ctx.stroke(); ctx.setLineDash([]);
      text(ctx, String(v), L - 16, Y(v) + 8, `400 27px ${DISP}`, C.text3, 'right');
    }
    const xs = Math.max(1, Math.ceil(n / 10));
    for (let i = 0; i <= n; i += xs) text(ctx, String(i), X(i), B + 38, `400 27px ${DISP}`, C.text3, 'center');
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
    labels.forEach(l => text(ctx, fit(ctx, o.names[l.p], W - PAD - (R + 22)), R + 22, l.y + 9, `800 24px ${SANS}`, C.p[l.p]));
    y += CH + 52;
  }

  if (o.one) { sign(ctx, y); return cv; }
  // 精算
  heading(ctx, y, 'SETTLEMENT', 'ポイントの精算');
  y += 50;
  if (!transfers.length) {
    text(ctx, '受け渡しはありません', W / 2, y + 44, `600 28px ${SANS}`, C.text2, 'center');
    y += 70;
  } else {
    transfers.forEach((t, k) => {
      const ty = y + k * TR, ax = W - PAD;
      rule(ctx, ty);
      text(ctx, 'pt', ax, ty + 64, `400 30px ${DISP}`, C.text3, 'right');
      const amt = t.pt.toFixed(1);
      text(ctx, amt, ax - 40, ty + 65, `400 62px ${DISP}`, C.goldHi, 'right');
      const aw = ctx.measureText(amt).width;
      const room = ax - 40 - aw - 40 - PAD - 74;
      ctx.font = `800 36px ${SANS}`;
      const from = fit(ctx, t.from, room / 2), to = fit(ctx, t.to, room / 2);
      let x = PAD;
      text(ctx, from, x, ty + 60, `800 36px ${SANS}`, C.neg); x += ctx.measureText(from).width + 20;
      text(ctx, '→', x, ty + 58, `400 34px ${SANS}`, C.text3); x += 34 + 20;
      text(ctx, to, x, ty + 60, `800 36px ${SANS}`, C.pos);
    });
    y += transfers.length * TR;
  }
  y += 40;

  sign(ctx, y);
  return cv;
}

/* シーズンの結果: 順位の一覧だけを1枚にする
   o = { title, sub, ended, stats: seasonResult の stats } */
const SEASON_MAX = 40;   // 画像が長くなりすぎないように
function drawSeason(o) {
  const shown = o.stats.slice(0, SEASON_MAX), rest = o.stats.length - shown.length;
  const list = shown.map(x => ({ rank: x.rank, name: x.name, pt: x.total, note: `${x.games}試合 ・ ${x.rankCounts.join('-')} ・ 平均 ${x.avgRank.toFixed(2)}位` }));
  const { cv, ctx, y } = frame(HEAD_H + rankingHeight(list) + (rest ? 60 : 0) + 52 + FOOT_H, o.ended ? 'SEASON RESULT' : 'SEASON RANKING', o.title, o.sub);
  let end = ranking(ctx, y, list, o.ended ? 'CHAMPION' : 'LEADER', o.ended ? '優勝' : '首位');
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
  await openImage(() => draw({ head: 'FINAL RESULT', title: s.title || '対局', sub, names, games: s.games }), `mahjong_${st.file}`, `${s.title || '対局'} の結果の画像`, window.MJShow.sessionOf({ title: s.title, names, games: s.games }), window.MJFull.session({ title: s.title, names, games: s.games }));
}
/* 1試合だけの結果の画像。s は openResult と同じ / k: 何番目の試合か（0から） */
async function openGame(s, k) {
  const g = s && s.games[k]; if (!g) return;
  const names = [0, 1, 2, 3].map(i => displayName(s.names[i], i));
  const st = stamp(g.at || s.time || Date.now()), rule = g.rule || s.rule;
  const sub = [st.day, s.title, rule ? ruleLabel(rule) : ''].filter(Boolean).join(' ・ ');
  await openImage(() => draw({ head: `GAME ${String(k + 1).padStart(2, '0')}`, title: `第${k + 1}試合`, sub, names, games: [g], one: true }), `mahjong_${st.file}_${k + 1}`, `第${k + 1}試合の結果の画像`, Object.assign(window.MJShow.gameOf(g, k + 1, names), { sub: s.title || '' }));
}
/* シーズンの結果の画像。r = seasonResult の結果 / ended: 終わったシーズンか */
async function openSeason(r, ended) {
  if (!r || !r.games) { U.toast('まだ試合がありません'); return; }
  const title = r.season.name;
  const sub = [ended ? '最終結果' : `途中経過（${stamp(Date.now()).day}）`, `${r.games}試合`, `${r.sessions.length}回の対局`].join(' ・ ');
  await openImage(() => drawSeason({ title, sub, ended, stats: r.stats }), `mahjong_season_${r.season.members ? stamp(Date.now()).file : r.season.id.slice(1)}`, `${title} の結果の画像`, window.MJShow.seasonOf(r, ended), window.MJFull.season(r, ended));
}
// 端末の「共有」でファイルを送る（画像・動画で共通）
function canShare(file) { try { return !!(file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })); } catch (e) { return false; } }
async function share(file, save) {
  try { await navigator.share({ files: [file] }); }
  catch (e) { if (!e || e.name !== 'AbortError') U.toast(`送れませんでした。「${save}」から送ってください`, 4000); }
}
// make() で描いた canvas を画像にして、送る・保存する画面を出す。show / full: 動画にするときの結果（簡易版と完全版。show.js の形）
const KEY_SEND = 'mj_send_seg';
async function openImage(make, base, alt, show, full) {
  let blob = null;
  try {
    await load();
    const cv = make();
    blob = await new Promise(res => cv.toBlob(res, 'image/png'));
  } catch (e) { blob = null; }
  if (!blob) { U.toast('画像を作れませんでした'); return; }
  const url = URL.createObjectURL(blob), fname = base + '.png';
  let file = null;
  try { file = new File([blob], fname, { type: 'image/png' }); } catch (e) { file = null; }
  const can = canShare(file), video = window.MJVideo.pane(show, base, alt.replace('画像', '動画'), full);
  video.el.id = 'send-video'; video.el.setAttribute('role', 'tabpanel');
  const tab = (seg, label) => h('button', { type: 'button', role: 'tab', 'data-seg': seg, 'aria-controls': 'send-' + seg }, label);
  const nav = h('div.seg', { role: 'tablist', 'aria-label': '送るもの' }, tab('image', '画像'), tab('video', '動画'));
  U.openSheet('image', [
    h('h3', null, '結果を送る'),
    nav,
    h('div', { id: 'send-image', role: 'tabpanel' },
      h('div.img-wrap', null, h('img.result-img', { src: url, alt, width: 1080 })),
      h('p.hint.center', null, can ? 'LINE などのアプリを選んで、そのまま送れます' : '画像を長押しすると、保存やコピーができます'),
      h('div.sheet-actions', null,
        can ? h('button.btn.primary', { type: 'button', onclick: () => share(file, '画像を保存') }, '画像を送る') : null,
        h('a.btn' + (can ? '' : '.primary'), { href: url, download: fname }, '画像を保存'),
        h('button.link', { type: 'button', onclick: U.closeSheet }, 'とじる'))),
    video.el
  ], () => { video.stop(); setTimeout(() => URL.revokeObjectURL(url), 4000); });
  U.Tabs(nav, KEY_SEND, seg => { if (seg === 'video') video.start(); else video.pause(); });
}

// kit: video.js でも使う道具
window.MJImage = { draw, openResult, openGame, openSeason, kit: { C, SANS, DISP, metal, fit, text, ptColor, load, canShare, share } };
})();
