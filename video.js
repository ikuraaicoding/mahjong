/* 麻雀精算: 結果の動画（LINE などで送る用）
 * 結果発表（show.js）と同じ演出を、canvas に1コマずつ描いて、縦長の MP4 にする。通信はしない（端末の中だけで作る）。
 * ふつうは WebCodecs で H.264 にして、下の mux() で MP4 に詰める（見る時間より早くできることが多い）。
 * WebCodecs がない端末では、再生しながら MediaRecorder で録る（再生と同じ時間がかかる）。
 * 音は snd/ の曲（AAC）を、そのまま詰めるだけ。
 * logic.js / ui.js / image.js / sound.js / show.js が先に必要。
 */
(function () {
'use strict';
const U = window.MJUI;
const { h, clear } = U;
const K = window.MJImage.kit;   // 色・書体・文字を描く道具（送る画像と共通）
const { C, SANS, DISP, metal, fit, text, ptColor } = K;

const W = 1080, H = 1920, PAD = 68, IW = W - PAD * 2, FPS = 30;
const MAX_ROWS = 5;             // 1位のほかに出す人数
const TAN = Math.tan(12 * Math.PI / 180);

/* ---------- 動きの加減（app.css の cubic-bezier と同じ） ---------- */
function bezier(x1, y1, x2, y2) {
  const f = (a, b, t) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  return x => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let lo = 0, hi = 1;
    for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (f(x1, x2, m) < x) lo = m; else hi = m; }
    return f(y1, y2, (lo + hi) / 2);
  };
}
const OUT = bezier(0.16, 1, 0.3, 1), INOUT = bezier(0.76, 0, 0.24, 1), IN = bezier(0.7, 0, 0.84, 0), BLADE = bezier(0.65, 0.05, 0.3, 1);
const lin = x => Math.min(1, Math.max(0, x));

/* ---------- 描く道具（完全版の full.js でも使う） ---------- */
const BLEED = 1400;   // 画面に出すときは 9:16 とはかぎらないので、地の色や帯は外側まで描いておく
// 下からせり上がる文字（枠の外は見えない）。p: 0 = 下にかくれている 〜 1 = 出た、q: 0 〜 1 = 上へ消える
function rise(ctx, s, x, y, px, font, color, p, align, q) {
  if (p <= 0 || q >= 1) return;
  const hgt = px * 1.32;
  ctx.save(); ctx.beginPath(); ctx.rect(0, y - px * 1.02, W, hgt); ctx.clip();
  text(ctx, s, x, y + (1 - p) * hgt - (q || 0) * hgt, font, color, align);
  ctx.restore();
}
function line(ctx, x, y, w, color, hh) { if (w > 0) { ctx.fillStyle = color; ctx.fillRect(x, y, w, hh || 2.5); } }
// 上の見出し。英字と、右に日本語を2行まで
function header(ctx, en, title, sub, p, lp) {
  if (p <= 0) return;
  rise(ctx, en, PAD - 2, 158, 84, `400 84px ${DISP}`, C.text, p);
  ctx.font = `400 84px ${DISP}`;
  const max = IW - ctx.measureText(en).width - 50;
  ctx.font = `700 36px ${SANS}`;
  rise(ctx, fit(ctx, title, max), W - PAD, sub ? 112 : 154, 36, `700 36px ${SANS}`, C.text, p, 'right');
  if (sub) { ctx.font = `500 32px ${SANS}`; rise(ctx, fit(ctx, sub, max), W - PAD, 158, 32, `500 32px ${SANS}`, '#cfcabf', p, 'right'); }
  line(ctx, PAD, 190, IW * lp, C.line);
}
function footer(ctx, a, more) {
  if (a <= 0) return;
  ctx.globalAlpha = a;
  if (more) text(ctx, `ほか ${more} 人`, W - PAD, 1800, `500 33px ${SANS}`, C.text2, 'right');
  text(ctx, '麻雀精算', PAD, 1862, `700 30px ${SANS}`, C.text3);
  ctx.globalAlpha = 1;
}
// 画面を横切る金の帯。at に走り始めて、0.43 秒後に画面をおおう
function blade(ctx, t, at) {
  const one = (from, dur, color) => {
    const p = lin((t - from) / dur); if (p <= 0 || p >= 1) return;
    const w = W * 1.9, x = -0.45 * W + w * (-1.12 + 2.3 * BLADE(p)), y0 = -BLEED, y1 = H + BLEED, s = y => TAN * (H / 2 - y);
    ctx.beginPath(); ctx.moveTo(x + s(y0), y0); ctx.lineTo(x + w + s(y0), y0); ctx.lineTo(x + w + s(y1), y1); ctx.lineTo(x + s(y1), y1); ctx.closePath();
    ctx.fillStyle = color || metal(ctx, x, w); ctx.fill();
  };
  one(at, 0.95); one(at + 0.09, 0.92, '#0c0b0a');
}
function ground(ctx) { ctx.fillStyle = C.bg; ctx.fillRect(-BLEED, -BLEED, W + BLEED * 2, H + BLEED * 2); }
function glow(ctx, a) {
  const g = ctx.createRadialGradient(W / 2, 560, 0, W / 2, 560, 1000);
  g.addColorStop(0, `rgba(220,183,102,${0.18 * a})`); g.addColorStop(1, 'rgba(220,183,102,0)');
  ctx.fillStyle = g; ctx.fillRect(-BLEED, -BLEED, W + BLEED * 2, H + BLEED * 2);
}

/* ---------- 1コマを描く。o は show.js の gameOf / sessionOf / seasonOf の形 ---------- */
function scene(o) {
  const champs = o.rows.filter(r => r.rank === 1), rest = o.rows.filter(r => r.rank !== 1);
  const shown = rest.slice(0, MAX_ROWS), more = rest.length - shown.length;
  const T = window.MJShow.timelineOf(o.kind, shown.length);
  const names = champs.slice(0, 4).map(r => r.name);
  let L = null;

  // 大きさと置き場所は、さいしょに1回だけ決める
  function layout(ctx) {
    const size = (s, px, max, face, min) => { ctx.font = face(px); const w = ctx.measureText(s).width; return Math.max(min || 0, Math.min(px, px * max / (w || 1))); };
    const disp = px => `400 ${px}px ${DISP}`, bold = px => `800 ${px}px ${SANS}`;
    const words = o.head.split(' ');
    const headPx = Math.min(...words.map(w => size(w, o.kind === 'game' ? 400 : 330, IW, disp)));
    let namePx = Math.min(names.length > 2 ? 110 : names.length > 1 ? 140 : 180, ...names.map(n => size(n, 180, IW, bold, 56)));
    const pt = fmtPt1(champs[0].pt);
    let ptPx = size(pt, names.length > 2 ? 290 : 370, IW - 110, disp);
    const rowH = Math.min(180, 750 / Math.max(1, shown.length));
    const restBottom = 1810 - (more ? 56 : 0), restTop = restBottom - rowH * shown.length;
    const note = champs.length === 1 ? champs[0].note || '' : '';
    // 1位のところが下の行に重ならないよう、入りきらなければ小さくする
    const extra = 92 + (note ? 76 : 20), room = restTop - 232 - extra;
    const k = Math.min(1, room / (namePx * 1.26 * names.length + ptPx * 0.94));
    namePx *= k; ptPx *= k;
    ctx.font = disp(ptPx); const ptW = ctx.measureText(pt).width;
    const lineH = namePx * 1.26, ptH = ptPx * 0.94, blockH = extra + lineH * names.length + ptH;
    const top = 232 + Math.max(0, (restTop - 232 - blockH) / 2);
    L = { disp, bold, words, headPx, namePx, pt, ptPx, ptW, rowH, restTop, note, lineH, ptH, top };
  }
  function intro(ctx, t) {
    const q = IN(lin((t - T.off) / 0.4)); if (q >= 1) return;
    const lh = L.headPx * 0.87, n = L.words.length, y0 = H / 2 - (lh * n) / 2 - 20;
    const wipe = INOUT(lin((t - 0.06) / 0.75));
    L.words.forEach((w, i) => {
      const y = y0 + lh * (i + 1) - lh * 0.1, font = L.disp(L.headPx);
      ctx.save(); ctx.beginPath(); ctx.rect(0, y - L.headPx * 0.8, W, L.headPx * 0.86); ctx.clip();
      // 1コマ目から見出しが読めるように、ふち文字で出しておく（LINE の一覧に出る絵は1コマ目）
      ctx.font = font; ctx.textAlign = 'left'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(226,190,112,0.75)';
      const yy = y - q * L.headPx;
      if (wipe < 1) ctx.strokeText(w, PAD - 6, yy);
      const edge = -250 + (W + 500) * lin(wipe * 1.08 - i * 0.08);
      ctx.beginPath(); ctx.moveTo(-500, y + 400); ctx.lineTo(edge - TAN * 400, y + 400); ctx.lineTo(edge + TAN * 600, y - 600); ctx.lineTo(-500, y - 600); ctx.closePath(); ctx.clip();
      text(ctx, w, PAD - 6, yy, font, C.text);
      ctx.restore();
    });
    const ly = y0 + lh * n + 44, grow = INOUT(lin((t - 0.1) / 0.8)), gone = INOUT(lin((t - T.off) / 0.4));
    line(ctx, PAD + IW * gone, ly, IW * (grow - gone), metal(ctx, PAD, IW), 5);
    ctx.font = `700 50px ${SANS}`;
    rise(ctx, fit(ctx, o.title, IW), PAD, ly + 88, 50, `700 50px ${SANS}`, C.text, OUT(lin((t + 0.3) / 0.7)), 'left', q);
  }
  function back(ctx, t) {
    const a = lin((t - T.champ) / 0.6); if (a <= 0) return;
    glow(ctx, a);
    const one = ctx.createLinearGradient(0, 220, 0, 1460);
    one.addColorStop(0, `rgba(226,190,112,${0.42 * a})`); one.addColorStop(0.5, `rgba(226,190,112,${0.13 * a})`); one.addColorStop(1, 'rgba(226,190,112,0)');
    text(ctx, '1', W + 10 + 190 * (1 - OUT(lin((t - T.champ) / 1.6))), 1550, `400 1900px ${DISP}`, one, 'right');
  }
  function row(ctx, r, i, t) {
    const d = t - T.rows[i]; if (d <= 0) return;
    const y = L.restTop + i * L.rowH, mid = y + L.rowH / 2, w = IW * INOUT(lin(d / 0.7)), p = OUT(lin(d / 0.75)), k = L.rowH < 170 ? L.rowH / 180 : 1;
    line(ctx, PAD, y, w, C.line); line(ctx, PAD, y, Math.min(w, 94), r.hex || C.gold, 3.5);
    const noPx = 116 * k, npx = 50 * k, sub = 33 * k, ppx = 102 * k;
    rise(ctx, String(r.rank), PAD, mid + noPx * 0.36, noPx, `400 ${noPx}px ${DISP}`, '#8d8a84', p);
    const v = r.pt * (1 - Math.pow(1 - lin(d / 0.8), 4)), pp = OUT(lin((d - 0.08) / 0.75));
    rise(ctx, 'pt', W - PAD, mid + ppx * 0.35, ppx, `400 ${42 * k}px ${DISP}`, C.text3, pp, 'right');
    rise(ctx, fmtPt1(v), W - PAD - 50 * k, mid + ppx * 0.35, ppx, `400 ${ppx}px ${DISP}`, ptColor(r.pt), pp, 'right');
    ctx.font = `400 ${ppx}px ${DISP}`;
    const nx = PAD + 126, max = IW - 126 - 50 * k - ctx.measureText(fmtPt1(r.pt)).width - 30;
    ctx.font = `700 ${npx}px ${SANS}`;
    rise(ctx, fit(ctx, r.name, max), nx, mid + (r.note ? -4 * k : npx * 0.36), npx, `700 ${npx}px ${SANS}`, C.text, p);
    if (r.note) { ctx.font = `500 ${sub}px ${SANS}`; rise(ctx, fit(ctx, r.note, max), nx, mid + 46 * k, sub, `500 ${sub}px ${SANS}`, C.text2, OUT(lin((d - 0.06) / 0.75))); }
  }
  function champ(ctx, t) {
    const d = t - T.champ; if (d <= 0) return;
    let y = L.top;
    // 斜めに切った金の札
    const g = OUT(lin(d / 0.6));
    ctx.font = `400 58px ${DISP}`;
    const tw = ctx.measureText(o.tag).width + 72, cut = 82 * TAN;
    ctx.save();
    ctx.beginPath(); ctx.moveTo(PAD + cut, y); ctx.lineTo(PAD + cut + tw * g, y); ctx.lineTo(PAD + tw * g, y + 82); ctx.lineTo(PAD, y + 82); ctx.closePath(); ctx.clip();
    ctx.fillStyle = metal(ctx, PAD, tw + cut); ctx.fillRect(PAD, y, tw + cut, 82);
    text(ctx, o.tag, PAD + 42, y + 61, `400 58px ${DISP}`, C.ink);
    ctx.restore();
    rise(ctx, o.label, PAD + tw + 52, y + 57, 42, `700 42px ${SANS}`, C.goldHi, OUT(lin(d / 0.75)));
    y += 92;
    // 名前は1文字ずつ
    const font = L.bold(L.namePx);
    names.forEach((name, k) => {
      ctx.font = font;
      const s = fit(ctx, name, IW), base = y + L.lineH * (k + 1) - L.namePx * 0.2;
      Array.from(s).forEach((c, j, all) => { ctx.font = font; rise(ctx, c, PAD + ctx.measureText(all.slice(0, j).join('')).width, base, L.namePx, font, C.text, OUT(lin((d - 0.06 - j * 0.045) / 0.9))); });
    });
    y += L.lineH * names.length;
    // 点数。金色の光が、左から右へ流れる
    const x0 = PAD - 4, sh = 2.6 * L.ptW, gx = x0 - 1.6 * L.ptW * (1 - OUT(lin((d - 0.35) / 1.9)));
    const shine = ctx.createLinearGradient(gx, 0, gx + sh, 0);
    [[0, '#c79d55'], [0.3, '#fbeec6'], [0.48, '#dcb766'], [0.56, '#fff8df'], [0.64, '#dcb766'], [1, '#b88d45']].forEach(([a, c]) => shine.addColorStop(a, c));
    const v = champs[0].pt * (1 - Math.pow(1 - lin(d / 0.8), 4)), pp = OUT(lin((d - 0.18) / 1)), now = fmtPt1(v), py = y + L.ptH * 0.86;
    rise(ctx, now, x0, py, L.ptPx, L.disp(L.ptPx), shine, pp);
    ctx.font = L.disp(L.ptPx);
    rise(ctx, 'pt', x0 + ctx.measureText(now).width + 18, py, L.ptPx, L.disp(L.ptPx * 0.26), C.gold, pp);
    if (L.note) rise(ctx, L.note, PAD, y + L.ptH + 48, 39, `600 39px ${SANS}`, C.text2, OUT(lin((d - 0.35) / 0.75)));
  }
  // 見出しのあと（順位の発表から1位まで）。full.js は、ここだけを使う
  function body(ctx, t) {
    ctx.textBaseline = 'alphabetic';
    if (!L) layout(ctx);
    back(ctx, t); header(ctx, o.head, o.title, o.sub, OUT(lin((t - T.list) / 0.75)), lin((t - T.list) / 0.4)); champ(ctx, t);
    shown.forEach((r, i) => row(ctx, r, i, t));
    footer(ctx, lin((t - T.list) / 0.6), more);
    blade(ctx, t, T.blade);
  }
  function open(ctx, t) { ctx.textBaseline = 'alphabetic'; if (!L) layout(ctx); intro(ctx, t); }
  function draw(ctx, t) { ground(ctx); open(ctx, t); body(ctx, t); }
  return { draw, open, body, end: T.end, T, track: T.track };
}

/* =====================================================================
   MP4 に詰める（映像1本・1コマの長さが一定のものだけ。音は readAac で読んだものを、そのまま）
   v = { w, h, fps, avcC, color, frames: [{ data, key, pts（何コマ目に見せるか） }], audio: readAac の返り値か null }
===================================================================== */
const bytes = a => (a instanceof Uint8Array ? a : Uint8Array.from(a));
const cat = list => { const p = list.map(bytes), out = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; p.forEach(x => { out.set(x, i); i += x.length; }); return out; };
const u16 = n => [(n >> 8) & 255, n & 255], u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const str = s => Array.from(s).map(c => c.charCodeAt(0)), zero = n => new Uint8Array(n);
const words = list => { const out = new Uint8Array(list.length * 4), d = new DataView(out.buffer); list.forEach((n, i) => d.setUint32(i * 4, n)); return out; };
const box = (type, ...c) => { const b = cat(c); return cat([u32(b.length + 8), str(type), b]); };
const full = (type, ver, flags, ...c) => box(type, [ver, 0, 0, flags], ...c);

// 音のファイル（m4a・1本だけ）から、AAC の中身を取り出す。{ stsd, scale, delay, frames }
const AAC = 1024;   // AAC の1コマの長さ（サンプル数）
function readAac(buf) {
  const u = new Uint8Array(buf), d = new DataView(u.buffer, u.byteOffset, u.length), at = {};
  (function walk(i, to) {
    while (i + 8 <= to) {
      const n = d.getUint32(i), type = String.fromCharCode(u[i + 4], u[i + 5], u[i + 6], u[i + 7]);
      if (n < 8 || i + n > to) return;
      at[type] = { i, body: i + 8, end: i + n };
      if (['moov', 'trak', 'edts', 'mdia', 'minf', 'stbl'].indexOf(type) >= 0) walk(i + 8, i + n);
      i += n;
    }
  })(0, u.length);
  if (!at.stsd || !at.stsz || !at.mdat || !at.mdhd) throw new Error('m4a');
  const z = at.stsz.body, count = d.getUint32(z + 8), frames = [];
  let p = at.mdat.body;
  for (let k = 0; k < count; k++) { const n = d.getUint32(z + 4) || d.getUint32(z + 12 + k * 4); frames.push(u.subarray(p, p + n)); p += n; }
  if (p !== at.mdat.end) throw new Error('m4a');
  return { stsd: u.slice(at.stsd.i, at.stsd.end), scale: d.getUint32(at.mdhd.body + 12), delay: at.elst ? Math.max(0, d.getInt32(at.elst.body + 12)) : 0, frames };
}

function mux(v) {
  const n = v.frames.length, TICK = 512, scale = v.fps * TICK, ms = Math.round(n * 1000 / v.fps);
  const matrix = words([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]);
  // 見せる順と詰める順がちがうときだけ、ずれを書く
  const shift = v.frames.map((f, i) => f.pts - i), lead = -Math.min(0, ...shift), moved = shift.some(s => s !== 0);
  const keys = v.frames.map((f, i) => (f.key ? i + 1 : 0)).filter(Boolean);
  const c = v.color || { p: 1, t: 1, m: 1, full: false };
  const avc1 = box('avc1', zero(6), u16(1), zero(16), u16(v.w), u16(v.h), u32(0x480000), u32(0x480000), zero(4), u16(1), zero(32), u16(24), [255, 255],
    box('avcC', v.avcC), box('colr', str('nclx'), u16(c.p), u16(c.t), u16(c.m), [c.full ? 128 : 0]));
  const tracks = [{
    data: v.frames.map(f => f.data), rate: v.fps, scale, tick: TICK, delay: lead * TICK, edit: moved, w: v.w, h: v.h, type: 'vide', head: full('vmhd', 0, 1, zero(8)), stsd: full('stsd', 0, 0, u32(1), avc1),
    more: [full('stss', 0, 0, words([keys.length].concat(keys))), moved ? full('ctts', 0, 0, words([n].concat(...shift.map(s => [1, (s + lead) * TICK])))) : []]
  }];
  const a = v.audio;
  if (a) tracks.push({   // 映像より長い分は入れない
    data: a.frames.slice(0, Math.ceil((n / v.fps * a.scale + a.delay) / AAC)), rate: a.scale / AAC, scale: a.scale, tick: AAC, delay: a.delay, edit: a.delay > 0, w: 0, h: 0, type: 'soun', head: full('smhd', 0, 0, zero(4)), stsd: a.stsd, more: []
  });
  // 1秒ごとに、映像と音を交互に置く
  const order = [];
  tracks.forEach(t => { t.chunks = []; });
  for (let s = 0; tracks.some(t => Math.ceil(s * t.rate) < t.data.length); s++) tracks.forEach(t => {
    const part = t.data.slice(Math.ceil(s * t.rate), Math.ceil((s + 1) * t.rate)); if (!part.length) return;
    const k = { n: part.length, at: 0, data: cat(part) }; t.chunks.push(k); order.push(k);
  });
  const trak = (t, i) => box('trak',
    full('tkhd', 0, 3, zero(8), u32(i + 1), zero(4), u32(ms), zero(12), u16(t.type === 'soun' ? 0x100 : 0), zero(2), matrix, u32(t.w * 65536), u32(t.h * 65536)),
    t.edit ? box('edts', full('elst', 0, 0, words([1, ms, t.delay, 0x10000]))) : [],
    box('mdia',
      full('mdhd', 0, 0, zero(8), u32(t.scale), u32(t.data.length * t.tick), u16(0x55c4), u16(0)),
      full('hdlr', 0, 0, zero(4), str(t.type), zero(12), str(t.type === 'soun' ? 'sound' : 'video'), [0]),
      box('minf', t.head, box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
        box('stbl', t.stsd, full('stts', 0, 0, words([1, t.data.length, t.tick])), ...t.more,
          full('stsc', 0, 0, words([t.chunks.length].concat(...t.chunks.map((k, j) => [j + 1, k.n, 1])))),
          full('stsz', 0, 0, words([0, t.data.length].concat(t.data.map(x => x.length)))),
          full('stco', 0, 0, words([t.chunks.length].concat(t.chunks.map(k => k.at))))))));
  const moov = () => box('moov', full('mvhd', 0, 0, zero(8), u32(1000), u32(ms), u32(0x10000), u16(0x100), zero(10), matrix, zero(24), u32(tracks.length + 1)), ...tracks.map(trak));
  const ftyp = box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41'));
  let p = ftyp.length + moov().length + 8;   // 中身の前に目次を置く（送った先ですぐ再生できる）
  order.forEach(k => { k.at = p; p += k.data.length; });
  const body = cat(order.map(k => k.data));
  return cat([ftyp, moov(), u32(body.length + 8), str('mdat'), body]);
}

/* =====================================================================
   書き出し。job = { stop: やめるとき true } / onProgress(0〜1)。返り値は Blob
===================================================================== */
const CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'];
const PRIM = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 };
const TRAN = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 };
const MATR = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 };
const stopped = () => Object.assign(new Error('stopped'), { name: 'AbortError' });
const nap = ms => new Promise(r => setTimeout(r, ms));

async function encode(sc, cv, job, audio, onProgress) {
  if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') return null;
  const ctx = cv.getContext('2d', { alpha: false }), total = Math.round(sc.end * FPS);
  for (const codec of CODECS) {
    const conf = { codec, width: W, height: H, bitrate: 7e6, framerate: FPS, avc: { format: 'avc' } };
    let can = false;
    try { can = (await VideoEncoder.isConfigSupported(conf)).supported; } catch (e) { can = false; }
    if (!can) continue;
    const frames = []; let avcC = null, color = null, bad = null, enc = null;
    try {
      enc = new VideoEncoder({
        output: (chunk, meta) => {
          const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
          const dc = meta && meta.decoderConfig;
          if (dc && dc.description && !avcC) {
            const b = dc.description; avcC = new Uint8Array(ArrayBuffer.isView(b) ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b.slice(0));
            const s = dc.colorSpace || {};
            if (PRIM[s.primaries] && TRAN[s.transfer] && MATR[s.matrix] !== undefined) color = { p: PRIM[s.primaries], t: TRAN[s.transfer], m: MATR[s.matrix], full: !!s.fullRange };
          }
          frames.push({ data: d, key: chunk.type === 'key', pts: Math.round(chunk.timestamp * FPS / 1e6) });
        },
        error: e => { bad = e; }
      });
      enc.configure(conf);
      let breath = performance.now();
      for (let i = 0; i < total; i++) {
        if (job.stop) throw stopped();
        if (bad) throw bad;
        sc.draw(ctx, i / FPS);
        const f = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
        try { enc.encode(f, { keyFrame: i % (FPS * 2) === 0 }); } finally { f.close(); }
        const t0 = performance.now();
        while (enc.encodeQueueSize > 3 && !bad && !job.stop) { await nap(4); if (performance.now() - t0 > 8000) throw new Error('stuck'); }
        if (performance.now() - breath > 40) { onProgress(i / total); await nap(0); breath = performance.now(); }   // 画面が固まらないように
      }
      await enc.flush();
      if (bad) throw bad;
      if (job.stop) throw stopped();
      if (!avcC || frames.length !== total) throw new Error('incomplete');
      return new Blob([mux({ w: W, h: H, fps: FPS, avcC, color, frames, audio })], { type: 'video/mp4' });
    } catch (e) {
      if (e && e.name === 'AbortError' && job.stop) throw e;      // それ以外は、次の形式で作り直す
    } finally { if (enc && enc.state !== 'closed') { try { enc.close(); } catch (e) { /* もう閉じている */ } } }
  }
  return null;
}
// 再生しながら録る（WebCodecs がない端末用）
async function record(sc, cv, job, onProgress) {
  if (typeof MediaRecorder !== 'function' || !cv.captureStream) return null;
  const au = await window.MJSound.tap(sc.track);
  // 送った先で再生しやすい順（H.264 と AAC がいちばんよい）
  const type = (au ? ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.640028,opus'] : ['video/mp4;codecs=avc1.640028']).concat('video/mp4', 'video/webm').find(m => MediaRecorder.isTypeSupported(m));
  try {
    if (!type) return null;
    if (job.stop) throw stopped();
    return await new Promise((res, rej) => {
      const ctx = cv.getContext('2d', { alpha: false }), parts = [];
      sc.draw(ctx, 0);
      const stream = cv.captureStream(FPS); if (au) stream.addTrack(au.track);
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 7e6, audioBitsPerSecond: 128000 });
      rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
      rec.onerror = () => { job.stop = true; rej(new Error('record')); };
      rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); if (job.stop) rej(stopped()); else res(new Blob(parts, { type: type.split(';')[0] })); };
      let from = 0;
      const tick = now => {
        if (!from) { from = now; if (au) au.start(); }
        const t = (now - from) / 1000;
        if (job.stop || t >= sc.end) { if (rec.state !== 'inactive') rec.stop(); return; }
        sc.draw(ctx, t); onProgress(t / sc.end); requestAnimationFrame(tick);
      };
      rec.start(); requestAnimationFrame(tick);
    });
  } finally { if (au) au.end(); }
}
async function make(o, cv, job, onProgress) {
  await K.load();
  if (job.stop) throw stopped();
  const sc = o.race ? window.MJFull.scene(o) : scene(o);
  cv.width = W; cv.height = H;
  let audio = null;
  try { audio = readAac(await window.MJSound.raw(sc.track)); } catch (e) { audio = null; }   // 音を読めなくても、動画は作る
  const blob = await encode(sc, cv, job, audio, onProgress) || await record(sc, cv, job, onProgress);
  if (!blob || !blob.size) throw new Error('unsupported');
  return blob;
}

/* 送る画面の「動画」の中身。o: 簡易版 / full: 完全版（ないときは null）。返り値 { el, start(), pause(), stop() } */
const KEY_KIND = 'mj_video_seg';
function pane(o, base, alt, full) {
  const a = single(o, base, alt);
  if (!full) return a;
  const b = single(full, base + '_full', alt + '（完全版）'), all = { simple: a, full: b };
  let tabs = null;
  const btn = (seg, label) => h('button', { type: 'button', role: 'tab', 'data-seg': seg, 'aria-controls': 'vid-' + seg }, label);
  const nav = h('div.seg.vid-seg', { role: 'tablist', 'aria-label': '動画の種類' }, btn('simple', '簡易版（10秒）'), btn('full', `完全版（${Math.round(window.MJFull.scene(full).end)}秒）`));
  Object.keys(all).forEach(k => { all[k].el.id = 'vid-' + k; all[k].el.setAttribute('role', 'tabpanel'); });
  const show = k => { const other = k === 'full' ? a : b; other.cancel(); other.pause(); all[k].start(); };
  return { el: h('div', null, nav, a.el, b.el), start() { if (tabs) show(tabs.get()); else tabs = U.Tabs(nav, KEY_KIND, show); }, pause() { a.pause(); b.pause(); }, stop() { a.stop(); b.stop(); } };
}
// 動画1本分。作っているあいだは、描いているコマをそのまま見せる
function single(o, base, alt) {
  const el = h('div.vid-pane');
  let job = null, url = null;
  const drop = () => { if (url) { const u = url; url = null; setTimeout(() => URL.revokeObjectURL(u), 4000); } };
  const closeBtn = () => h('button.link', { type: 'button', onclick: U.closeSheet }, 'とじる');
  function ready(blob) {
    const mp4 = blob.type === 'video/mp4', fname = base + (mp4 ? '.mp4' : '.webm');
    url = URL.createObjectURL(blob);
    let file = null;
    try { file = new File([blob], fname, { type: blob.type }); } catch (e) { file = null; }
    const canShare = K.canShare(file);
    const v = h('video.result-img', { src: url, 'aria-label': alt, controls: true, playsinline: true, width: W, height: H });
    v.muted = !window.MJSound.on();   // 音を出さない設定なら、ここでも鳴らさない（動画には入っている）
    clear(el); U.add(el, [
      h('div.img-wrap', null, v),
      h('p.hint.center', null, canShare ? '音つき。LINE などのアプリを選んで、そのまま送れます' : '音つき。保存してから、LINE などで送れます'),
      h('div.sheet-actions', null,
        canShare ? h('button.btn.primary', { type: 'button', onclick: () => K.share(file, '動画を保存') }, '動画を送る') : null,
        h('a.btn' + (canShare ? '' : '.primary'), { href: url, download: fname }, '動画を保存'), closeBtn())
    ]);
    const p = v.play(); if (p && p.catch) p.catch(() => { v.muted = true; v.play().catch(() => { /* 自動で再生できない端末では、再生ボタンを押す */ }); });
  }
  function failed() {
    clear(el); U.add(el, [
      h('p.hint.center.vid-msg', { role: 'alert' }, '動画を作れませんでした。この端末では作れないことがあります。画像なら送れます。'),
      h('div.sheet-actions', null, h('button.btn', { type: 'button', onclick: () => { start(); } }, 'もう一度ためす'), closeBtn())
    ]);
  }
  async function start() {
    if (job || url) { const v = el.querySelector('video'); if (v) { const p = v.play(); if (p && p.catch) p.catch(() => { /* 同上 */ }); } return; }
    const mine = job = { stop: false };
    const cv = h('canvas.result-img', { 'aria-hidden': 'true' }), bar = h('i'), pc = h('b', null, '0%');
    clear(el); U.add(el, [
      h('div.img-wrap', null, cv),
      h('div.vid-bar', { role: 'progressbar', 'aria-label': '動画を作っています', 'aria-valuemin': '0', 'aria-valuemax': '100' }, bar),
      h('p.hint.center', null, '動画を作っています… ', pc),
      h('div.sheet-actions', null, closeBtn())
    ]);
    const prog = el.querySelector('.vid-bar');
    try {
      const blob = await make(o, cv, mine, k => { const p = Math.round(k * 100); bar.style.setProperty('width', p + '%'); pc.textContent = p + '%'; prog.setAttribute('aria-valuenow', p); });
      if (mine.stop) return;
      ready(blob);
    } catch (e) { if (!mine.stop || (e && e.name !== 'AbortError')) failed(); }
    finally { if (job === mine) job = null; }
  }
  return { el, start, cancel() { if (job) { job.stop = true; job = null; } }, pause() { const v = el.querySelector('video'); if (v) v.pause(); }, stop() { if (job) job.stop = true; job = null; drop(); } };
}

window.MJVideo = { pane, make, scene, mux, readAac, W, H, FPS, kit: { PAD, IW, OUT, INOUT, IN, lin, rise, line, header, footer, blade, ground, glow } };
})();
