/* 麻雀精算: 結果発表の完全版（対局とシーズン。画面でも動画でも、同じものを canvas に描く）
 * 大きな見出し → 推移のレース → 最終戦の前 → 順位の発表と1位（簡易版と同じ） → まとめ（推移・順位・見どころ） → 精算（対局だけ）
 * さいごの1目もりは、1位の発表が終わるまで見せない。
 * 推移と見どころの計算は logic.js の raceOf〜。時刻は曲（BPM125。シーズンは snd/full.m4a、精算のある対局は snd/settle.m4a）と合わせてある。
 * logic.js / ui.js / sound.js / image.js / show.js / video.js が先に必要。
 */
(function () {
'use strict';
const U = window.MJUI;
const { h } = U;
const { C, SANS, DISP, metal, fit, text, ptColor, load } = window.MJImage.kit;
const { PAD, IW, OUT, INOUT, IN, lin, rise, line, header, footer, blade, ground, glow } = window.MJVideo.kit;
const { W, H } = window.MJVideo;

const RACE = 1.92, LAST = 7.68, SHIFT = 7.68;   // 順位の発表は、簡易版の進み方を SHIFT だけうしろへ
const CHAMP = SHIFT + 4.32, RECAP = CHAMP + 3.84, SETTLE = RECAP + 5.76;
const END = { full: 21.5, settle: 27.2 };   // 曲の名前ごとの長さ
const COLORS = U.HEX.concat(['#56c2c9', '#a9c25b', '#9a95f2', '#d98f6a']);
const SHOW = 5;   // 順位表に出す人数
const disp = px => `400 ${px}px ${DISP}`, sans = (px, w) => `${w || 700} ${px}px ${SANS}`;

/* ---------- 簡易版の形（show.js）に、推移を足す。推移がないとき（1試合だけ）は null ---------- */
function withRace(o, race, last) {
  if (race.n < 2) return null;
  // 対局は席の色（ほかの画面と同じ）。シーズンは、線を引く上位の人が必ずちがう色になるように、順位の順
  race.people.forEach((p, i) => { p.hex = COLORS[o.kind === 'season' ? o.rows.findIndex(r => r.key === p.key) : i] || '#8d8a84'; });
  const before = race.people.filter(p => p.ranks[race.n - 1] !== null).sort((a, b) => b.vals[race.n - 1] - a.vals[race.n - 1]);
  const win = o.rows.filter(r => r.rank === 1);
  o.rows.forEach(r => { const p = race.people.find(x => x.key === r.key); if (p) r.hex = p.hex; });
  // さいごの1戦で首位が入れ替わった
  if (o.label === '優勝' && win.length === 1 && race.people.find(p => p.key === win[0].key).ranks[race.n - 1] !== 1) o.label = '逆転優勝';
  return Object.assign(o, { race, before, last });
}
function session(s) {
  const o = withRace(window.MJShow.sessionOf(s), raceOfSession(s), 'FINAL GAME');
  return o && Object.assign(o, { settle: calcTransfers(o.rows.slice().sort((a, b) => a.key - b.key).map(r => ({ name: r.name, pt: r.pt }))) });   // 席の順に渡す（ほかの画面の精算と同じ組み合わせにする）
}
function season(r, ended) {
  const race = raceOfSeason(r), round = race.unit === '回' ? 'ROUND' : 'GAME';
  return withRace(window.MJShow.seasonOf(r, ended), race, (ended ? 'FINAL ' : 'LATEST ') + round);
}

/* ---------- 1コマを描く ---------- */
function scene(o) {
  const base = window.MJVideo.scene(o), race = o.race, n = race.n, people = race.people;
  const m = n - 1, each = (LAST - RACE) / m, move = Math.min(each, Math.max(0.75 * each, Math.min(each, 0.5)), 1.6);
  const finalRows = o.rows.slice(0, SHOW), finalMore = o.rows.length - finalRows.length;
  const lead = new Set(o.rows.slice(0, 8).map(r => r.key));   // 線を引く人（多すぎると読めないため）
  const slots = [];   // slots[k][i] = k 目もりでの、上から何番目か（0から。まだ出ていない人は下の外）
  for (let k = 0; k <= n; k++) {
    const order = people.map((p, i) => i).filter(i => people[i].vals[k] !== null).sort((a, b) => people[b].vals[k] - people[a].vals[k] || (k ? slots[k - 1][a] - slots[k - 1][b] : a - b));
    slots.push(people.map((_, i) => { const at = order.indexOf(i); return at < 0 ? Math.max(SHOW, people.length) : at; }));
  }
  const val = (p, k) => (p.vals[k] === null ? 0 : p.vals[k]);
  const range = upto => {
    let lo = 0, hi = 0;
    people.forEach(p => { if (lead.has(p.key)) for (let k = 0; k <= upto; k++) { const v = val(p, k); lo = Math.min(lo, v); hi = Math.max(hi, v); } });
    if (hi - lo < 20) { hi += 10; lo -= 10; }
    const step = [5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000].find(s => (hi - lo) / s <= 5) || 5000;
    return { lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step, step };
  };
  const rRace = range(m), rAll = range(n);

  // 推移のグラフ。x: どこまで進んだか（0〜n）
  function chart(ctx, top, bottom, r, x, grow, hidden) {
    const L = PAD + 84, R = W - PAD - 170, X = k => L + (R - L) * k / n, Y = v => bottom - (bottom - top) * (v - r.lo) / (r.hi - r.lo);
    for (let v = r.lo; v <= r.hi + 1e-9; v += r.step) {
      line(ctx, L, Y(v) - 1, (R - L) * grow, v === 0 ? 'rgba(220,183,102,0.6)' : 'rgba(255,255,255,0.09)', v === 0 ? 3 : 2);
      ctx.globalAlpha = grow; text(ctx, String(v), L - 22, Y(v) + 11, disp(32), C.text3, 'right'); ctx.globalAlpha = 1;
    }
    if (hidden) {   // さいごの1戦は、まだ見せない
      const bx = X(m), bw = R - bx, q = Math.min(150, bw * 1.1);
      ctx.globalAlpha = grow; ctx.fillStyle = 'rgba(220,183,102,0.1)'; ctx.fillRect(bx, top, bw, bottom - top); line(ctx, bx, top, 2, 'rgba(220,183,102,0.5)', bottom - top);
      ctx.globalAlpha = grow * (1 - 0.8 * lin(x - m + 1));   // 名前と重なるころには薄く
      if (q > 34) text(ctx, '?', bx + bw / 2, (top + bottom) / 2 + q * 0.35, disp(q), 'rgba(226,190,112,0.75)', 'center');
      ctx.globalAlpha = 1;
    }
    const k0 = Math.floor(x + 1e-9), f = x - k0, ends = [];
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    people.forEach((p, i) => {
      if (!lead.has(p.key)) return;
      const first = p.vals.findIndex(v => v !== null), from = Math.max(0, first - 1);
      if (first < 0 || x < from) return;
      ctx.beginPath(); ctx.moveTo(X(from), Y(val(p, from)));
      for (let k = from + 1; k <= k0; k++) ctx.lineTo(X(k), Y(val(p, k)));
      let ex = X(Math.max(from, k0)), ey = Y(val(p, Math.max(from, k0)));
      if (f > 0 && k0 < n && k0 >= from) { const v = val(p, k0) + (val(p, k0 + 1) - val(p, k0)) * f; ex = X(x); ey = Y(v); ctx.lineTo(ex, ey); }
      ctx.globalAlpha = 0.2 * grow; ctx.lineWidth = 20; ctx.strokeStyle = p.hex; ctx.stroke();
      ctx.globalAlpha = grow; ctx.lineWidth = n > 40 ? 5 : 7; ctx.stroke(); ctx.globalAlpha = 1;
      ends.push({ p, ex, ey, y: ey });
    });
    ctx.globalAlpha = grow;
    ends.forEach(e => { ctx.beginPath(); ctx.arc(e.ex, e.ey, 13, 0, 7); ctx.fillStyle = e.p.hex; ctx.fill(); ctx.beginPath(); ctx.arc(e.ex, e.ey, 5, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); });
    // 線の先の名前（重ならないように、少しずらす）
    ends.sort((a, b) => a.ey - b.ey);
    const gap = Math.min(40, (bottom - top + 30) / Math.max(1, ends.length));
    ends.forEach((e, k) => { if (k) e.y = Math.max(e.y, ends[k - 1].y + gap); });
    for (let k = ends.length - 1; k >= 0; k--) e_clip(ends, k, gap, bottom);
    ctx.font = sans(31);
    ends.forEach(e => text(ctx, fit(ctx, e.p.name, Math.max(150, W - 24 - e.ex - 26)), e.ex + 26, e.y + 11, sans(31), e.p.hex));
    ctx.globalAlpha = 1;
  }
  function e_clip(list, k, gap, bottom) { list[k].y = Math.min(list[k].y, k < list.length - 1 ? list[k + 1].y - gap : bottom); }

  // 推移のレース: 上に試合の番号、まん中にグラフ、下に入れ替わる順位
  const count = Math.min(SHOW, people.length), rowH = Math.min(150, 600 / count), listTop = 1810 - rowH * count;
  function raceAt(ctx, t) {
    const q = IN(lin((t - LAST + 0.16) / 0.34)); if (t < RACE - 0.2 || q >= 1) return;
    const p = OUT(lin((t - RACE + 0.16) / 0.7)), d = t - RACE, k = Math.max(0, Math.min(m, Math.floor(d / each))), f = k >= m ? 0 : INOUT(lin((d - k * each) / move)), x = Math.min(m, Math.max(0, k + f));
    const now = Math.min(m, Math.max(1, k + 1)), since = d - (now - 1) * each;
    ctx.save(); ctx.translate(0, (1 - p) * 60 - q * 90); ctx.globalAlpha = 1;
    header(ctx, 'POINT RACE', o.title, `全${n}${race.unit}`, q ? 1 - q : p, p);
    const a = p * (1 - q);
    // 番号。変わるたびに、下からせり上がる
    const num = String(now).padStart(2, '0'), fast = each < 0.34;
    ctx.globalAlpha = a;
    text(ctx, race.unit === '回' ? 'ROUND' : 'GAME', PAD, 372, disp(70), C.text2);
    ctx.font = disp(70); const gw = ctx.measureText(race.unit === '回' ? 'ROUND' : 'GAME').width;
    rise(ctx, num, PAD + gw + 24, 372, 200, disp(200), C.goldHi, fast || now === 1 ? 1 : OUT(lin(since / 0.45)));
    ctx.font = disp(200); const nw = ctx.measureText(num).width;
    text(ctx, '/ ' + String(n).padStart(2, '0'), PAD + gw + nw + 52, 372, disp(70), C.text3);
    ctx.font = sans(38); text(ctx, fit(ctx, race.labels[now - 1] || '', 330), W - PAD, 368, sans(38), C.text2, 'right');
    ctx.globalAlpha = 1;
    chart(ctx, 470, listTop - 130, rRace, x, a, true);
    // 順位表
    ctx.save(); ctx.beginPath(); ctx.rect(-400, listTop - 4, W + 800, rowH * count + 8); ctx.clip(); ctx.globalAlpha = a;
    const draws = people.map((pp, i) => ({ pp, i, slot: slots[k][i] + (slots[Math.min(m, k + 1)][i] - slots[k][i]) * f })).filter(e => e.slot < count).sort((u, v) => v.slot - u.slot);
    draws.forEach(({ pp, slot, i }) => {
      const y = listTop + slot * rowH, hh = rowH - 14, mid = y + hh / 2, top = lin(1 - slot), s = Math.min(1, rowH / 128);
      ctx.fillStyle = '#131316'; ctx.fillRect(PAD, y, IW, hh);
      if (top > 0) { const g = ctx.createLinearGradient(PAD, 0, W - PAD, 0); g.addColorStop(0, `rgba(220,183,102,${0.34 * top})`); g.addColorStop(1, 'rgba(220,183,102,0.03)'); ctx.fillStyle = g; ctx.fillRect(PAD, y, IW, hh); }
      ctx.fillStyle = pp.hex; ctx.fillRect(PAD, y, 9, hh);
      text(ctx, String(Math.round(slot) + 1), PAD + 74, mid + 29 * s, disp(82 * s), top > 0.5 ? C.goldHi : '#8d8a84', 'center');
      const k1 = Math.min(m, k + 1), v = val(pp, k) + (val(pp, k1) - val(pp, k)) * f;
      text(ctx, fmtPt1(v), W - PAD - 28, mid + 30 * s, disp(86 * s), ptColor(v), 'right');
      ctx.font = disp(86 * s); const vw = Math.max(250, ctx.measureText(fmtPt1(v)).width);
      // この試合での増減（ゆっくりのときだけ）
      const got = round1(val(pp, now) - val(pp, now - 1)), show = each >= 0.44 && got !== 0;
      if (show) { ctx.globalAlpha = a * lin(since / 0.2); text(ctx, fmtPt1(got), W - PAD - vw - 50, mid + 16 * s, disp(46 * s), got > 0 ? 'rgba(95,209,160,0.75)' : got < 0 ? 'rgba(242,118,107,0.75)' : C.text3, 'right'); ctx.globalAlpha = a; }
      ctx.font = sans(46 * s); text(ctx, fit(ctx, pp.name, IW - 130 - vw - (show ? 190 : 50)), PAD + 128, mid + 17 * s, sans(46 * s), C.text);
    });
    ctx.restore(); ctx.restore();
  }

  // 最終戦の前: 首位との差
  function lastAt(ctx, t) {
    const d = t - LAST - 0.02, q = IN(lin((t - 9.24) / 0.3)); if (d <= 0 || q >= 1) return;
    const beat = Math.exp(-((d % 0.48) / 0.12)) * (d > 0.4 ? 1 : 0), words = o.last.split(' ');
    glow(ctx, 0.5 + 0.5 * beat);
    let px = 400; words.forEach(w => { ctx.font = disp(px); px = Math.min(px, px * IW / ctx.measureText(w).width); });
    words.forEach((w, i) => rise(ctx, w, PAD - 6, 560 + i * px * 0.88 + px * 0.2, px, disp(px), C.text, OUT(lin((d - i * 0.07) / 0.6)), 'left', q));
    const y = 560 + px * 1.08 + 70;
    line(ctx, PAD + IW * q, y, IW * (INOUT(lin((d - 0.05) / 0.6)) - q), metal(ctx, PAD, IW), 5);
    const [a, b] = o.before; if (!b) return;
    const gap = round1(a.vals[m] - b.vals[m]), p = OUT(lin((d - 0.3) / 0.7));
    ctx.font = sans(46); const one = fit(ctx, a.name, 300), two = fit(ctx, b.name, 300);
    if (!gap) { rise(ctx, '首位は同点', PAD, y + 120, 64, sans(64, 800), C.text, p, 'left', q); rise(ctx, `${one} と ${two}`, PAD, y + 210, 46, sans(46), C.text2, p, 'left', q); return; }
    rise(ctx, `首位 ${one} と 2位 ${two} の差`, PAD, y + 96, 42, sans(42), C.text2, p, 'left', q);
    const s = fmtPt1(gap).replace('+', ''); ctx.font = disp(230); const sw = ctx.measureText(s).width;
    const pop = 1 + 0.03 * beat;
    ctx.save(); ctx.translate(PAD, y + 310); ctx.scale(pop, pop); ctx.translate(-PAD, -(y + 310));
    rise(ctx, s, PAD - 4, y + 310, 230, disp(230), metal(ctx, PAD, sw), OUT(lin((d - 0.38) / 0.7)), 'left', q);
    rise(ctx, 'pt', PAD + sw + 16, y + 310, 230, disp(66), C.gold, OUT(lin((d - 0.38) / 0.7)), 'left', q);
    ctx.restore();
  }

  // まとめ: 全部の推移・順位・見どころ
  const notes = race.notes, noteH = 132, notesTop = 1812 - notes.length * noteH;
  const tabH = Math.min(106, 470 / finalRows.length), tabTop = notesTop - 44 - (finalMore > 0 ? 44 : 0) - tabH * finalRows.length;
  function recapAt(ctx, t) {
    const d = t - RECAP; if (d < 0) return;
    glow(ctx, 0.6 * lin(d / 0.6));
    header(ctx, 'RECAP', o.title, o.sub, OUT(lin(d / 0.7)), lin(d / 0.4));
    chart(ctx, 270, tabTop - 76, rAll, n * INOUT(lin((d - 0.1) / 1.5)), lin(d / 0.35), false);
    finalRows.forEach((r, i) => {
      const e = d - 0.24 - i * 0.12; if (e <= 0) return;
      const p = OUT(lin(e / 0.7)), y = tabTop + i * tabH, mid = y + tabH / 2, s = Math.min(1, tabH / 100), pp = people.find(x => x.key === r.key);
      line(ctx, PAD, y, IW * INOUT(lin(e / 0.6)), C.line); line(ctx, PAD, y, 70 * p, r.hex || C.gold, 4);
      rise(ctx, String(r.rank), PAD + 6, mid + 24 * s, 68 * s, disp(68 * s), r.rank === 1 ? C.goldHi : '#8d8a84', p);
      rise(ctx, 'pt', W - PAD, mid + 23 * s, 66 * s, disp(30 * s), C.text3, p, 'right');
      rise(ctx, fmtPt1(r.pt), W - PAD - 40, mid + 23 * s, 66 * s, disp(66 * s), ptColor(r.pt), p, 'right');
      const avg = pp && pp.played.length ? (pp.played.reduce((a, g) => a + g.rank, 0) / pp.played.length).toFixed(2) : '-';
      const sub = `トップ ${pp ? pp.tops : 0}回 ・ 平均 ${avg}位`; ctx.font = sans(28 * s, 500); const room = IW - 290 - ctx.measureText(sub).width - 84 - 28;
      rise(ctx, sub, W - PAD - 290, mid + 11 * s, 28 * s, sans(28 * s, 500), C.text2, p, 'right');
      ctx.font = sans(41 * s); rise(ctx, fit(ctx, r.name, room), PAD + 84, mid + 15 * s, 41 * s, sans(41 * s), C.text, p);
    });
    if (finalMore > 0) { ctx.globalAlpha = lin((d - 0.8) / 0.4); text(ctx, `ほか ${finalMore} 人`, W - PAD, tabTop + tabH * finalRows.length + 34, sans(28, 500), C.text2, 'right'); ctx.globalAlpha = 1; }
    notes.forEach((x, i) => {
      const e = d - 0.96 - i * 0.24; if (e <= 0) return;
      const p = OUT(lin(e / 0.7)), y = notesTop + i * noteH, hh = noteH - 16, w = IW * INOUT(lin(e / 0.5));
      ctx.fillStyle = 'rgba(220,183,102,0.1)'; ctx.fillRect(PAD, y, w, hh); ctx.fillStyle = metal(ctx, PAD, 9); ctx.fillRect(PAD, y, 9, hh);
      rise(ctx, x.en, PAD + 32, y + 56, 48, disp(48), C.goldHi, p); rise(ctx, x.ja, PAD + 32, y + 94, 26, sans(26, 600), C.text2, p);
      const ascii = /^[ -~]+$/.test(x.value), vf = ascii ? disp(72) : sans(44, 800);
      rise(ctx, x.value, W - PAD - 26, y + (ascii ? 83 : 74), ascii ? 72 : 44, vf, C.text, OUT(lin((e - 0.1) / 0.7)), 'right');
      ctx.font = vf; const room = IW - 330 - ctx.measureText(x.value).width - 50, who = x.who;
      if (who) { ctx.font = sans(36); rise(ctx, fit(ctx, who, room), PAD + 330, y + (x.note ? 51 : 71), 36, sans(36), C.text, p); }
      if (x.note) { ctx.font = sans(25, 500); rise(ctx, fit(ctx, x.note, room), PAD + 330, y + (who ? 92 : 68), 25, sans(25, 500), C.text2, p); }
    });
    footer(ctx, lin(d / 0.6), 0);
  }

  // 精算: 誰から誰へ、いくら。下に、ひとりずつの受け取り・支払い
  const pays = o.settle || [], cardH = 268, cardTop = 330;
  function settleAt(ctx, t) {
    const d = t - SETTLE; if (d < 0) return;
    glow(ctx, 0.7 * lin(d / 0.6));
    header(ctx, 'SETTLEMENT', o.title, 'ポイントの精算', OUT(lin(d / 0.7)), lin(d / 0.4));
    rise(ctx, pays.length ? `${pays.length}回の受け渡しで精算` : '受け渡しはありません', PAD, 280, 44, sans(44), C.text, OUT(lin((d - 0.1) / 0.7)));
    const hex = name => (o.rows.find(r => r.name === name) || {}).hex || C.gold;
    pays.forEach((x, i) => {
      const e = d - 0.24 - i * 0.24; if (e <= 0) return;
      const p = OUT(lin(e / 0.7)), q = OUT(lin((e - 0.1) / 0.7)), y = cardTop + i * (cardH + 22), x0 = PAD + 44;
      ctx.fillStyle = 'rgba(220,183,102,0.1)'; ctx.fillRect(PAD, y, IW * INOUT(lin(e / 0.5)), cardH); ctx.fillStyle = metal(ctx, PAD, 9); ctx.fillRect(PAD, y, 9, cardH);
      // 名前 → 名前
      const half = (IW - 88 - 130) / 2, x1 = x0 + half + 130;
      const who = (name, left, label) => { ctx.fillStyle = hex(name); ctx.globalAlpha = p; ctx.fillRect(left, y + 36, 46 * p, 6); ctx.globalAlpha = 1; rise(ctx, label, left + 62, y + 50, 27, sans(27, 500), C.text2, p); ctx.font = sans(52, 800); const px = Math.max(29, Math.min(52, 52 * half / ctx.measureText(name).width)); ctx.font = sans(px, 800); rise(ctx, fit(ctx, name, half + 2), left, y + 118, px, sans(px, 800), C.text, p); };
      who(x.from, x0, '渡す人'); who(x.to, x1, 'もらう人');
      const ax = x0 + half + 18, aw = 84 * INOUT(lin((e - 0.15) / 0.5)), ay = y + 98;
      if (aw > 4) { ctx.strokeStyle = C.goldHi; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + aw, ay); ctx.moveTo(ax + aw - 20, ay - 18); ctx.lineTo(ax + aw, ay); ctx.lineTo(ax + aw - 20, ay + 18); ctx.stroke(); }
      const amt = x.pt.toFixed(1); ctx.font = disp(118); const w = ctx.measureText(amt).width;
      rise(ctx, 'pt', W - PAD - 34, y + 236, 118, disp(50), C.gold, q, 'right'); rise(ctx, amt, W - PAD - 92, y + 236, 118, disp(118), metal(ctx, W - PAD - 92 - w, w), q, 'right');
    });
    const rh = 108, top = 1800 - rh * o.rows.length;
    o.rows.forEach((r, i) => {
      const e = d - 1.08 - i * 0.1; if (e <= 0) return;
      const p = OUT(lin(e / 0.7)), y = top + i * rh;
      line(ctx, PAD, y, IW * INOUT(lin(e / 0.6)), C.line); line(ctx, PAD, y, 70 * p, r.hex || C.gold, 4);
      ctx.font = sans(41); rise(ctx, fit(ctx, r.name, 420), PAD + 6, y + 70, 41, sans(41), C.text, p);
      rise(ctx, r.pt > 0 ? 'もらう' : r.pt < 0 ? '渡す' : 'なし', W - PAD - 270, y + 68, 30, sans(30, 500), C.text2, p, 'right');
      rise(ctx, 'pt', W - PAD, y + 76, 66, disp(30), C.text3, p, 'right'); rise(ctx, fmtPt1(r.pt), W - PAD - 40, y + 76, 66, disp(66), ptColor(r.pt), p, 'right');
    });
    footer(ctx, lin(d / 0.6), 0);
  }
  const track = o.settle ? 'settle' : 'full', last = o.settle ? SETTLE : RECAP, end = END[track];

  function draw(ctx, t) {
    ctx.textBaseline = 'alphabetic';
    ground(ctx);
    if (o.settle && t >= SETTLE) settleAt(ctx, t);
    else if (t < RECAP) {
      base.open(ctx, t); raceAt(ctx, t); lastAt(ctx, t);
      if (t > SHIFT + base.T.list) base.body(ctx, t - SHIFT);
    } else recapAt(ctx, t);
    blade(ctx, t, RECAP - 0.43);
    if (o.settle) blade(ctx, t, SETTLE - 0.43);
  }
  return { draw, end, done: last + (o.settle ? 2.3 : 1.7), champ: CHAMP, track, chapters: [SHIFT + 1.8, CHAMP, RECAP].concat(o.settle ? [SETTLE] : []) };
}

/* ---------- 画面いっぱいに見せる。タップすると、次の場面へ ---------- */
function play(o) {
  const sc = scene(o), end = sc.end, DONE = sc.done, snd = window.MJSound, still = window.MJShow.still(), born = Date.now();
  let at = 0, from = 0, raf = 0, done = 0, over = false, frame = null, V = null, size = '';
  const cv = h('canvas.fl-cv', { 'aria-hidden': 'true' }), box = h('div.fl-box', { 'aria-hidden': 'true' });
  const ctx = cv.getContext('2d', { alpha: false });
  const ok = h('button.sw-btn.main', { type: 'button', onclick: () => frame.close() }, o.ok || 'とじる');
  const skip = h('button.fl-skip', { type: 'button', onclick: () => seek(DONE) }, 'さいごまで飛ばす');
  const say = o.rows.slice(0, SHOW).map(r => `${r.rank}位 ${r.name} ${fmtPt1(r.pt)}ポイント`).concat(o.race.notes.map(x => `${x.ja} ${x.who} ${x.value}`), (o.settle || []).map(x => `精算 ${x.from}から${x.to}へ ${x.pt.toFixed(1)}ポイント`)).join('、');
  const root = h('div.show.fl', { class: 'k-' + o.kind, role: 'dialog', 'aria-modal': 'true', tabindex: '-1', 'aria-label': `${o.title}の結果。${say}` },
    cv, box, h('div.fl-bar', null, h('p.fl-hint', null, 'タップで次へ'), skip,
      h('div.sw-acts', null, ok, (o.actions || []).map(a => h('button.sw-btn', { type: 'button', onclick: () => { frame.close(); a.fn(); } }, a.label)))));
  // 9:16 の絵を、ボタンの上に収まる大きさで置く。まわりは地の色や帯がそのまま続く
  function fitBox() {
    const r = root.getBoundingClientRect(), b = box.getBoundingClientRect(), key = [r.width, r.height, b.top, b.height].join();
    if (key === size || !r.width || b.height <= 0) return;
    size = key;
    const k = Math.min(b.width / W, b.height / H), dpr = Math.min(window.devicePixelRatio || 1, Math.max(1, 1400 / r.width));
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    V = [k * dpr, (b.left - r.left + (b.width - W * k) / 2) * dpr, (b.top - r.top + (b.height - H * k) / 2) * dpr];
  }
  function paint(t) {
    fitBox(); if (!V) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = C.bg; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.setTransform(V[0], 0, 0, V[0], V[1], V[2]); sc.draw(ctx, t);
    // 上の空白は、端へ向かって地の色に戻す（帯との境目を見せない）
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const g = ctx.createLinearGradient(0, V[2] * 0.3, 0, V[2] * 1.6 + 1); g.addColorStop(0, C.bg); g.addColorStop(1, C.bg + '00');
    ctx.fillStyle = g; ctx.fillRect(0, 0, cv.width, V[2] * 1.6 + 1);
  }
  const time = () => at + (from ? (performance.now() - from) / 1000 : 0);
  function tick() {
    if (over) return;
    const t = Math.min(end, time());
    paint(t);
    if (t >= sc.champ && !tick.hit) { tick.hit = true; if (navigator.vibrate) { try { navigator.vibrate([30, 50, 30, 50, 90]); } catch (e) { /* 対応していない端末 */ } } }
    if (t >= DONE && !done) { done = Date.now(); root.classList.add('done'); try { ok.focus({ preventScroll: true }); } catch (e) { /* 動きは同じ */ } }
    raf = t < end ? requestAnimationFrame(tick) : 0;
  }
  function seek(t) {
    if (!from || time() >= t) return;
    at = t; from = performance.now(); snd.jump(t);
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function next() { if (done || Date.now() - born < 350) return; const t = time(), to = sc.chapters.find(c => c > t + 0.05); seek(to === undefined ? DONE : to); }
  const again = () => { if (!raf && !over) paint(Math.min(end, time())); };
  frame = window.MJShow.mount(root, {
    key(e) {
      if (done) { if (e.key === 'Escape') { e.preventDefault(); frame.close(); } return; }
      if (e.target === skip && (e.key === 'Enter' || e.key === ' ')) return;
      e.preventDefault(); if (e.key === 'Escape') seek(DONE); else if (!e.repeat) next();
    },
    onClose() { over = true; cancelAnimationFrame(raf); window.removeEventListener('resize', again); snd.stop(); if (o.onClose) o.onClose(); }
  });
  root.addEventListener('click', e => { if (!e.target.closest('button')) next(); });
  window.addEventListener('resize', again);
  load().then(() => {
    if (over) return;
    from = performance.now(); snd.play(sc.track, sc.champ);
    if (still) { at = end; snd.stop(); }   // 動きを減らす設定: さいごの画面だけを出す
    tick();
  });
}

window.MJFull = { session, season, scene, play };
})();
