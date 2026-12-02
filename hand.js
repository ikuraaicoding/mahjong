'use strict';
/* =========================================
   点棒モード: 1局ずつの点数の計算（画面・通信に依存しない）
   アプリ（ホスト）・参加画面・テストから読み込む。logic.js が先に必要。

   席(seat) 0〜3 = 起家から順に 東・南・西・北（ツモの順）。点数の配列は、すべてこの席の順。
   seats[k] = 席 k に座っている人（対局のメンバー P1〜P4 の番号）

   半荘 live = { id, at, seats[4], start, ret, opt, hands: [局の結果...], riichi: [いまの局でリーチした席],
                claim: 申告（下）| null, noAuto: 終局しても自動で記録しない（記録を取り消して続けているとき） }
   局の結果（hands の1件）
     { k:'ron',    w:[和了した席...], f:放銃した席, p:[点数...], r?:[リーチした席] }   2人以上ならダブロン
     { k:'tsumo',  w:和了した席, p:点数, r? }
     { k:'draw',   t:[テンパイの席], r? }                     流局（ノーテン罰符 3,000点）
     { k:'abort',  a:'9'|'wind'|'riichi'|'kan'|'ron3', r? }   途中流局（本場が1つ増えて、親はそのまま）
     { k:'chombo', s:席, r? }                                 満貫払い。その局はやり直し（r の人のリーチ棒は戻る）
     { k:'move',   f:席, t:席, n:点 }                         自由な点棒の受け渡し（局は進まない）
   点数 p: [翻, 符]（1〜4翻）か 'man' | 'hane' | 'bai' | 'san' | 'yaku' | 'yaku2'
          点数で申告したとき: ロン { r:点 } ／ 子のツモ { k:子が払う点, o:親が払う点 } ／ 親のツモ { a:1人が払う点 }
   opt = { len:'han'|'ton', tobi, kiriage, west, renchan:'tenpai'|'agari' }
   試合の記録に残す log は live から id・at・riichi・claim・noAuto を除いたもの

   申告 claim（それぞれのスマホで: アガった人が入れて、払う人が承諾したら記録する）
     { id, b: 申告したときの局数, ev: 局の結果, by: 申告した席, need: [承諾する席], ok: [承諾した席],
       any: だれか1人の承諾でよい（払う人がいない流局など）, st: 'wait' | 'no'（差し戻し）| 'cancel', nb?: 差し戻した席 }
========================================= */

const TB_WINDS = ['東', '南', '西', '北'];
const TB_FU = [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110];
const TB_LIMITS = [
  { id: 'man',   name: '満貫',       short: '満貫',   han: '5翻',      base: 2000 },
  { id: 'hane',  name: '跳満',       short: '跳満',   han: '6・7翻',   base: 3000 },
  { id: 'bai',   name: '倍満',       short: '倍満',   han: '8〜10翻',  base: 4000 },
  { id: 'san',   name: '三倍満',     short: '三倍満', han: '11・12翻', base: 6000 },
  { id: 'yaku',  name: '役満',       short: '役満',   han: '13翻〜',   base: 8000 },
  { id: 'yaku2', name: 'ダブル役満', short: 'W役満',  han: '',         base: 16000 }
];
const TB_ABORTS = [
  { id: '9',      name: '九種九牌' },
  { id: 'wind',   name: '四風連打' },
  { id: 'riichi', name: '四家立直' },
  { id: 'kan',    name: '四開槓' },
  { id: 'ron3',   name: '三家和' }
];
const TB_MAX_HANDS = 80;          // 1つの半荘で記録できる局の数（参加者の画面に1回で送れるように）
const TB_MAX_MOVE = 1000000;
const TB_OPT_DEFAULT = { len: 'han', tobi: true, kiriage: false, west: false, renchan: 'tenpai' };

/* ---------- ルール ---------- */
function tbOpt(o) {
  o = o && typeof o === 'object' ? o : {};
  return {
    len: o.len === 'ton' ? 'ton' : 'han',
    tobi: o.tobi !== false,
    kiriage: o.kiriage === true,
    west: o.west === true,
    renchan: o.renchan === 'agari' ? 'agari' : 'tenpai'
  };
}
function tbOptText(o) {
  return [o.len === 'ton' ? '東風戦' : '半荘戦', o.tobi ? '飛びあり' : '飛びなし', o.kiriage ? '切り上げ満貫' : null,
    o.renchan === 'agari' ? '親はアガリ連荘だけ' : null, o.west ? '西入あり' : null].filter(Boolean).join('・');
}

/* ---------- 点数（符・翻 → 点） ---------- */
const up100 = x => Math.ceil(x / 100) * 100;
// 点数で申告したもの（{ r } / { k, o } / { a }）
function tbDirect(p) { return !!p && typeof p === 'object' && !Array.isArray(p); }
function tbBase(p, kiriage) {
  if (typeof p === 'string') { const l = TB_LIMITS.find(x => x.id === p); return l ? l.base : 0; }
  if (tbDirect(p)) return 0;
  const b = p[1] * Math.pow(2, p[0] + 2);
  return (b >= 2000 || (kiriage && b >= 1920)) ? 2000 : b;
}
// ロン: 放銃した人が払う点（本場は含まない）
function tbRonPay(p, dealer, kiriage) {
  if (tbDirect(p)) return p.r || 0;
  return up100(tbBase(p, kiriage) * (dealer ? 6 : 4));
}
// ツモ: 親のツモは all（全員が同じ）、子のツモは ko（子が払う）と oya（親が払う）
// 点数で申告したツモは、あとで前の局を直して親が変わっても、なるべくそのままの点にする
function tbTsumoPay(p, dealer, kiriage) {
  if (tbDirect(p)) {
    if (p.a) return dealer ? { all: p.a } : { ko: p.a, oya: p.a };
    return dealer ? { all: p.o || 0 } : { ko: p.k || 0, oya: p.o || 0 };
  }
  const b = tbBase(p, kiriage);
  return dealer ? { all: up100(b * 2) } : { ko: up100(b), oya: up100(b * 2) };
}
// その局で、席 s が払う点（リーチ棒は含まない）。hb = 本場
function tbPayOf(e, s, dealer, hb, kiriage) {
  if (e.k === 'ron') {
    if (e.f !== s) return 0;
    return e.w.reduce((n, w, j) => n + tbRonPay(e.p[j], w === dealer, kiriage) + 300 * hb, 0);
  }
  if (e.k === 'tsumo') {
    if (e.w === s) return 0;
    const t = tbTsumoPay(e.p, e.w === dealer, kiriage);
    return (e.w === dealer ? t.all : (s === dealer ? t.oya : t.ko)) + 100 * hb;
  }
  if (e.k === 'draw') { const n = e.t.length; return n > 0 && n < 4 && e.t.indexOf(s) < 0 ? 3000 / (4 - n) : 0; }
  if (e.k === 'chombo') return e.s === s ? (s === dealer ? 12000 : 8000) : 0;
  if (e.k === 'move') return e.f === s ? e.n : 0;
  return 0;
}
// その局で点を払う席（申告を承諾してもらう人）
function tbPayers(e) {
  if (e.k === 'ron') return [e.f];
  if (e.k === 'tsumo') return [0, 1, 2, 3].filter(s => s !== e.w);
  if (e.k === 'draw') { const n = e.t.length; return n > 0 && n < 4 ? [0, 1, 2, 3].filter(s => e.t.indexOf(s) < 0) : []; }
  if (e.k === 'chombo') return [e.s];
  if (e.k === 'move') return [e.f];
  return [];
}
// 選べる符か（20符はツモの2翻から、25符は七対子なので2翻から）
function tbFuOk(han, fu, tsumo) {
  if (fu === 20) return !!tsumo && han >= 2;
  if (fu === 25) return han >= 2;
  return TB_FU.indexOf(fu) >= 0;
}
function tbLimitOf(p, kiriage) {
  if (tbDirect(p)) return null;
  if (typeof p === 'string') return TB_LIMITS.find(x => x.id === p) || null;
  return tbBase(p, kiriage) === 2000 ? TB_LIMITS[0] : null;
}
// 3翻30符 / 4翻40符（満貫） / 跳満（点数で申告したものは名前なし）
function tbPtName(p, kiriage) {
  if (tbDirect(p)) return '';
  if (typeof p === 'string') { const l = tbLimitOf(p); return l ? l.name : ''; }
  return `${p[0]}翻${p[1]}符` + (tbLimitOf(p, kiriage) ? '（満貫）' : '');
}
// 3,900 / 1,000・2,000 / 2,000オール
function tbPayText(p, dealer, tsumo, kiriage) {
  if (!tsumo) return fmtScore(tbRonPay(p, dealer, kiriage));
  const t = tbTsumoPay(p, dealer, kiriage);
  return dealer ? `${fmtScore(t.all)}オール` : `${fmtScore(t.ko)}・${fmtScore(t.oya)}`;
}

/* ---------- 局の名前 ---------- */
function tbRoundName(ri) { return TB_WINDS[Math.min(3, Math.floor(ri / 4))] + (ri % 4 + 1) + '局'; }
function tbRoundShort(ri) { return TB_WINDS[Math.min(3, Math.floor(ri / 4))] + (ri % 4 + 1); }
function tbHandName(ri, hb) { return tbRoundName(ri) + (hb ? ` ${hb}本場` : ''); }
// 席 s の、いまの局での風（親 = 東）
function tbWindOf(s, dealer) { return TB_WINDS[(s - dealer + 4) % 4]; }

/* ---------- 検査（端末に残したもの・通信で受け取ったものは、ここを通してから使う） ---------- */
function tbIsSeat(v) { return Number.isInteger(v) && v >= 0 && v <= 3; }
// 重なりのない席の一覧（小さい順に並べ直す）。おかしければ null
function tbSeatList(a, max) {
  if (!Array.isArray(a) || a.length > max || !a.every(tbIsSeat) || new Set(a).size !== a.length) return null;
  return a.slice().sort((x, y) => x - y);
}
function tbIsSeats(a) { return Array.isArray(a) && a.length === 4 && a.every(tbIsSeat) && new Set(a).size === 4; }
const tbPtsOk = v => Number.isInteger(v) && v >= 100 && v <= 200000 && v % 100 === 0;
// kind: 'ron' | 'tsumo'（点数で申告したときの形が違う）
function tbPt(p, kind) {
  if (typeof p === 'string') return TB_LIMITS.some(x => x.id === p) ? p : null;
  if (Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && p[0] >= 1 && p[0] <= 4 && TB_FU.indexOf(p[1]) >= 0) return [p[0], p[1]];
  if (tbDirect(p)) {
    if (kind === 'ron') return tbPtsOk(p.r) ? { r: p.r } : null;
    if (tbPtsOk(p.a)) return { a: p.a };
    return tbPtsOk(p.k) && tbPtsOk(p.o) ? { k: p.k, o: p.o } : null;
  }
  return null;
}
// 局の結果を検査して、きれいな形に直す。おかしければ null
function tbEvent(e) {
  if (!e || typeof e !== 'object') return null;
  let r = [];
  if (e.k !== 'move' && e.r !== undefined) { r = tbSeatList(e.r, 4); if (!r) return null; }
  const withR = o => { if (r.length) o.r = r; return o; };
  if (e.k === 'ron') {
    if (!Array.isArray(e.w) || e.w.length < 1 || e.w.length > 3 || !e.w.every(tbIsSeat) || new Set(e.w).size !== e.w.length) return null;
    if (!tbIsSeat(e.f) || e.w.indexOf(e.f) >= 0) return null;
    if (!Array.isArray(e.p) || e.p.length !== e.w.length) return null;
    const p = e.p.map(x => tbPt(x, 'ron'));
    if (p.some(x => x === null)) return null;
    return withR({ k: 'ron', w: e.w.slice(), f: e.f, p });
  }
  if (e.k === 'tsumo') {
    const p = tbPt(e.p, 'tsumo');
    return tbIsSeat(e.w) && p ? withR({ k: 'tsumo', w: e.w, p }) : null;
  }
  if (e.k === 'draw') {
    const t = tbSeatList(e.t, 4);
    return t ? withR({ k: 'draw', t }) : null;
  }
  if (e.k === 'abort') return TB_ABORTS.some(x => x.id === e.a) ? withR({ k: 'abort', a: e.a }) : null;
  if (e.k === 'chombo') return tbIsSeat(e.s) ? withR({ k: 'chombo', s: e.s }) : null;   // r = その局でリーチしていた人（棒は戻す）
  if (e.k === 'move') {
    if (!tbIsSeat(e.f) || !tbIsSeat(e.t) || e.f === e.t) return null;
    if (!Number.isInteger(e.n) || e.n < 100 || e.n > TB_MAX_MOVE || e.n % 100 !== 0) return null;
    return { k: 'move', f: e.f, t: e.t, n: e.n };
  }
  return null;
}
// 試合に残す記録（局の結果の一覧）
function tbCleanLog(o) {
  if (!o || typeof o !== 'object' || !tbIsSeats(o.seats)) return null;
  if (!Number.isInteger(o.start) || o.start < 1000 || o.start > 200000 || o.start % 100 !== 0) return null;
  if (!Number.isInteger(o.ret) || o.ret < 1000 || o.ret > 400000) return null;
  if (!Array.isArray(o.hands) || o.hands.length > TB_MAX_HANDS) return null;
  const hands = o.hands.map(tbEvent);
  if (hands.some(x => !x)) return null;
  return { seats: o.seats.slice(), start: o.start, ret: o.ret, opt: tbOpt(o.opt), hands };
}
// 申告
function tbCleanClaim(c) {
  if (!c || typeof c !== 'object') return null;
  const ev = tbEvent(c.ev), need = tbSeatList(c.need, 4), ok = tbSeatList(c.ok, 4);
  if (!ev || !need || !ok || !Number.isInteger(c.b) || c.b < 0 || c.b > TB_MAX_HANDS) return null;
  if (!tbIsSeat(c.by) || ['wait', 'no', 'cancel'].indexOf(c.st) < 0) return null;
  const out = { id: safeId(c.id), b: c.b, ev, by: c.by, need, ok: ok.filter(s => need.indexOf(s) >= 0), any: c.any === true, st: c.st };
  if (tbIsSeat(c.nb)) out.nb = c.nb;
  return out;
}
// 承諾がそろったか
function tbClaimDone(c) {
  if (!c || c.st !== 'wait') return false;
  return c.any ? (c.ok.length > 0 || !c.need.length) : c.need.every(s => c.ok.indexOf(s) >= 0);
}
// 申告した人（ダブロンなら、アガった人みんな）
function tbClaimers(c) { return c.ev.k === 'ron' ? c.ev.w.slice() : [c.by]; }

/* ---------- 申告の流れ（ホストと「ひとりで試す」で共通。L を書きかえる） ---------- */
// 申告を受けつける。auto = 申告といっしょに承諾したことにする席（ホストが申告したときの、スマホのない人）
// 同じ人からのロンが重なったら、ダブロンとしてまとめる（承諾はやり直し）
function tbClaimAdd(L, ev, by, auto) {
  auto = auto || [];
  if (L.hands.length >= TB_MAX_HANDS) return { ok: false, why: 'full' };
  const c0 = L.claim && L.claim.st === 'wait' && L.claim.b === L.hands.length ? L.claim : null;
  if (c0) {
    if (!(c0.ev.k === 'ron' && ev.k === 'ron' && c0.ev.f === ev.f && c0.ev.w.indexOf(ev.w[0]) < 0 && c0.ev.w.length < 3)) return { ok: false, why: 'busy' };
    const ws = c0.ev.w.concat(ev.w).sort((x, y) => ((x - ev.f + 4) % 4) - ((y - ev.f + 4) % 4));
    c0.ev = tbEvent({ k: 'ron', w: ws, f: ev.f, p: ws.map(s => (s === ev.w[0] ? ev.p[0] : c0.ev.p[c0.ev.w.indexOf(s)])) });
    c0.ok = c0.need.filter(s => auto.indexOf(s) >= 0);
    return { ok: true, c: c0 };
  }
  const payers = tbPayers(ev).filter(s => s !== by), any = !payers.length;
  const need = any ? [0, 1, 2, 3].filter(s => s !== by) : payers;
  let ok = need.filter(s => auto.indexOf(s) >= 0);
  if (any && ok.length > 1) ok = ok.slice(0, 1);
  L.claim = { id: newId(), b: L.hands.length, ev, by, need, ok, any, st: 'wait' };
  return { ok: true, c: L.claim };
}
// 承諾（yes）・差し戻し。seats = 承諾する席（まだ承諾していない、払う人だけが数に入る）
function tbClaimReply(L, cid, seats, yes) {
  const c = L.claim;
  if (!c || c.id !== cid || c.st !== 'wait') return { ok: false, why: 'stale' };
  const ss = (Array.isArray(seats) ? seats : []).filter(s => tbIsSeat(s) && c.need.indexOf(s) >= 0 && c.ok.indexOf(s) < 0 && tbClaimers(c).indexOf(s) < 0);
  if (!ss.length) return { ok: false, why: 'noperm' };
  if (!yes) { c.st = 'no'; c.nb = ss[0]; return { ok: true, no: true, seat: ss[0] }; }
  c.ok = c.ok.concat(c.any ? ss.slice(0, 1) : ss).sort((x, y) => x - y);
  return { ok: true, done: tbClaimDone(c) };
}
// 承諾がそろった申告を、局の結果にする（リーチ棒は、そのときリーチしている人のもの）
function tbClaimEvent(L) {
  const ev = Object.assign({}, L.claim.ev);
  if (L.riichi.length) ev.r = L.riichi.slice(); else delete ev.r;
  return tbEvent(ev) || L.claim.ev;
}
// 自分から払うもの（点棒を渡す・チョンボ）なら、局の結果にして返す（ちがえば null）
function tbSelfPay(L, ev, seat) {
  if (!ev || !((ev.k === 'move' && ev.f === seat) || (ev.k === 'chombo' && ev.s === seat))) return null;
  const e = Object.assign({}, ev);
  if (e.k === 'chombo' && L.riichi.length) e.r = L.riichi.slice();   // その局のリーチ棒は戻す
  return tbEvent(e);
}
// 局をひとつ足す（受け渡しは局の途中でもできるので、そのときリーチはそのまま）
function tbPush(L, ev) {
  L.hands.push(ev);
  if (ev.k !== 'move') L.riichi = [];
  L.claim = null;
}
// 進行中の半荘
function tbCleanLive(o) {
  const L = tbCleanLog(o);
  if (!L) return null;
  L.id = safeId(o.id);
  L.at = isNum(o.at) ? o.at : null;
  L.riichi = (o.riichi !== undefined && tbSeatList(o.riichi, 4)) || [];
  L.claim = o.claim ? tbCleanClaim(o.claim) : null;
  L.noAuto = o.noAuto === true;
  return L;
}
function tbNewLive(seats, rule, opt, now) {
  return { id: newId(), at: now || Date.now(), seats: seats.slice(), start: rule.start, ret: Number.isInteger(rule.ret) ? rule.ret : 30000, opt: tbOpt(opt), hands: [], riichi: [], claim: null, noAuto: false };
}
function tbLogOf(L) { return { seats: L.seats.slice(), start: L.start, ret: L.ret, opt: tbOpt(L.opt), hands: L.hands.map(e => JSON.parse(JSON.stringify(e))) }; }

/* ---------- 半荘をはじめから計算し直す ----------
   どの局を直しても、そのあとの親・本場・供託・点数はここで出し直す。
   返すもの: scores（いまの持ち点。リーチ中の棒は引いていない）, ri（次の局: 0 = 東1局）, hb（本場）,
            pot（供託のリーチ棒を出した席）, steps（局ごとの記録）, end（'tobi' | 'last' | null）, yame（アガリやめできる） */
function tbTop(sc) {
  let t = 0;
  for (let s = 1; s < 4; s++) if (sc[s] > sc[t]) t = s;
  return t;
}
function tbRun(L) {
  const o = L.opt, S = L.start, last = o.len === 'ton' ? 3 : 7;
  const sc = [S, S, S, S];
  let ri = 0, hb = 0, pot = [], end = null, yame = false;
  const steps = [];
  L.hands.forEach((e, idx) => {
    const dealer = ri % 4, before = sc.slice(), potBefore = pot.length, evRi = ri, evHb = hb;
    const flows = [];   // 人から人への受け渡し [出した席, 受けた席, 点]（リーチ棒は、取った人へ渡ったものとして数える）
    const pay = (from, to, n) => { if (n > 0 && from !== to) { sc[from] -= n; sc[to] += n; flows.push([from, to, n]); } };
    const takePot = w => { pot.forEach(s => { sc[w] += 1000; if (s !== w) flows.push([s, w, 1000]); }); pot = []; };
    const riichi = (e.k === 'chombo' || e.k === 'move') ? [] : (e.r || []);
    riichi.forEach(s => { sc[s] -= 1000; pot.push(s); });
    let next = 'keep';
    if (e.k === 'ron') {
      e.w.forEach((w, j) => pay(e.f, w, tbRonPay(e.p[j], w === dealer, o.kiriage) + 300 * hb));
      // 供託は、放銃した人から見てツモ順が近いほうの和了者がもらう
      takePot([1, 2, 3].map(d => (e.f + d) % 4).find(s => e.w.indexOf(s) >= 0));
      next = e.w.indexOf(dealer) >= 0 ? 'renchan' : 'next';
    } else if (e.k === 'tsumo') {
      const t = tbTsumoPay(e.p, e.w === dealer, o.kiriage);
      for (let s = 0; s < 4; s++) if (s !== e.w) pay(s, e.w, (e.w === dealer ? t.all : (s === dealer ? t.oya : t.ko)) + 100 * hb);
      takePot(e.w);
      next = e.w === dealer ? 'renchan' : 'next';
    } else if (e.k === 'draw') {
      const n = e.t.length;
      if (n > 0 && n < 4) for (let s = 0; s < 4; s++) if (e.t.indexOf(s) < 0) e.t.forEach(t => pay(s, t, 3000 / (n * (4 - n))));
      next = (e.t.indexOf(dealer) >= 0 && o.renchan !== 'agari') ? 'renchan' : 'drawnext';
    } else if (e.k === 'abort') {
      next = 'renchan';
    } else if (e.k === 'chombo') {
      for (let s = 0; s < 4; s++) if (s !== e.s) pay(e.s, s, (e.s === dealer || s === dealer) ? 4000 : 2000);
    } else if (e.k === 'move') {
      pay(e.f, e.t, e.n);
    }
    if (next === 'renchan') hb++;
    else if (next === 'next') { ri++; hb = 0; }
    else if (next === 'drawnext') { ri++; hb++; }
    // 終局かどうか（決めるのは使う人。ここでは知らせるだけ）
    const max = Math.max.apply(null, sc);
    end = null; yame = false;
    if (o.tobi && sc.some(v => v < 0)) end = 'tobi';
    else if (ri > last) {
      // オーラスが終わった。西入ありなら、返し点に届いた人が出るまで（西4局まで）続ける
      if (!o.west || max >= L.ret || ri > last + 4) end = 'last';
    } else if (evRi === last && next === 'renchan' && e.k !== 'abort' && tbTop(sc) === dealer) yame = true;
    steps.push({ i: idx, ev: e, ri: evRi, hb: evHb, dealer, before, after: sc.slice(), delta: sc.map((v, s) => v - before[s]), potBefore, potAfter: pot.length, flows, next });
  });
  return { scores: sc.slice(), ri, hb, dealer: ri % 4, pot: pot.slice(), steps, end, yame, last };
}
// いまの画面に出す点数（リーチ中の人は、もう1,000点を出している）
function tbNow(L, run) {
  const sc = run.scores.slice();
  L.riichi.forEach(s => { sc[s] -= 1000; });
  return { scores: sc, pot: run.pot.length + L.riichi.length };
}
// 終局の点数: 残った供託はトップがもらう（同点なら起家に近い人）
function tbFinal(run) {
  const scores = run.scores.slice(), top = tbTop(scores);
  scores[top] += run.pot.length * 1000;
  return { scores, top, flows: run.pot.filter(s => s !== top).map(s => [s, top, 1000]) };
}
// 半荘の結果を、対局のメンバーの順（P1〜P4）にする。rule は記録するときのルール
function tbResult(L, rule) {
  if (!L.hands.length) return { ok: false, error: 'まだ1局も記録していません' };
  if (rule.start !== L.start) return { ok: false, error: `ルールの持ち点（${fmtScore(rule.start)}点）が、この半荘（${fmtScore(L.start)}点）と違います。設定のルールを戻してから記録してください` };
  const run = tbRun(L), fin = tbFinal(run);
  // 席の順（起家から）のまま計算する: 同点の決まり「起家に近い人が上」が、そのまま効く
  const res = calcRankPoints(fin.scores, rule);
  if (!res.ok) return { ok: false, error: res.error };
  const scores = [0, 0, 0, 0], pts = [0, 0, 0, 0], ranks = [0, 0, 0, 0];
  L.seats.forEach((p, k) => { scores[p] = fin.scores[k]; pts[p] = res.players[k].pt; ranks[p] = res.players[k].rank; });
  return { ok: true, scores, pts, ranks, run, fin };
}

/* ---------- 点棒の流れ（半荘のあいだに、誰から誰へ何点動いたか） ---------- */
function tbFlowSum(steps, extra) {
  const m = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
  steps.forEach(st => st.flows.forEach(f => { m[f[0]][f[1]] += f[2]; }));
  (extra || []).forEach(f => { m[f[0]][f[1]] += f[2]; });
  const pairs = [];
  for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) {
    const d = m[a][b] - m[b][a];
    if (d > 0) pairs.push({ from: a, to: b, n: d }); else if (d < 0) pairs.push({ from: b, to: a, n: -d });
  }
  pairs.sort((x, y) => y.n - x.n || x.from - y.from);
  const got = [0, 1, 2, 3].map(s => m.reduce((a, row) => a + row[s], 0));
  const paid = m.map(row => row.reduce((a, b) => a + b, 0));
  return { pairs, got, paid };
}

/* ---------- 局の説明（nm(席) → 名前） ---------- */
function tbStepTitle(st, nm) {
  const e = st.ev;
  if (e.k === 'ron') return e.w.length > 1 ? `${e.w.map(nm).join('・')} のダブロン` : `${nm(e.w[0])} のロン`;
  if (e.k === 'tsumo') return `${nm(e.w)} のツモ`;
  if (e.k === 'draw') return e.t.length === 4 ? '流局（全員テンパイ）' : (e.t.length ? '流局' : '流局（全員ノーテン）');
  if (e.k === 'abort') { const a = TB_ABORTS.find(x => x.id === e.a); return `途中流局（${a ? a.name : ''}）`; }
  if (e.k === 'chombo') return `${nm(e.s)} のチョンボ`;
  return `点棒の受け渡し`;
}
function tbStepDetail(st, nm, kiriage) {
  const e = st.ev, D = st.dealer;
  const pt = (p, dealer, tsumo) => [tbPtName(p, kiriage), tbPayText(p, dealer, tsumo, kiriage)].filter(Boolean).join(' ');
  if (e.k === 'ron') return e.w.map((w, j) => `${e.w.length > 1 ? nm(w) + ' ' : ''}${pt(e.p[j], w === D, false)}`).join(' ／ ') + `（放銃 ${nm(e.f)}）`;
  if (e.k === 'tsumo') return pt(e.p, e.w === D, true);
  if (e.k === 'draw') return e.t.length && e.t.length < 4 ? `テンパイ: ${e.t.map(nm).join('・')}` : '';
  if (e.k === 'chombo') return e.s === D ? '親の満貫払い（4,000オール）' : '満貫払い（親 4,000・子 2,000）';
  if (e.k === 'move') return `${nm(e.f)} → ${nm(e.t)}  ${fmtScore(e.n)}点`;
  return '';
}

/* ---------- 局の成績（点棒モードで記録した試合から。key は名前の nameKey） ----------
   hands: 局の数（受け渡し・チョンボは数えない）、agari: アガリ、tsumo: ツモ、houju: 放銃、riichi: リーチ、
   draws: 流局、tenpai: 流局のときテンパイ、winSum: アガリの点の合計（本場・供託は含まない）、
   dealSum: 放銃した点の合計、yakuman: 役満、best: いちばん大きいアガリ { pts, name, t } */
function tbPlayerStats(sessions, key) {
  const st = { games: 0, hands: 0, agari: 0, tsumo: 0, houju: 0, riichi: 0, draws: 0, tenpai: 0, winSum: 0, dealSum: 0, yakuman: 0, best: null };
  sessions.forEach(s => s.games.forEach(g => {
    if (!g.log) return;
    const p = [0, 1, 2, 3].find(i => nameKey(displayName(s.names[i], i)) === key);
    if (p === undefined) return;
    const seat = g.log.seats.indexOf(p), kiri = g.log.opt.kiriage;
    const R = tbRun(Object.assign({ riichi: [] }, g.log));
    st.games++;
    const win = (pts, pt) => {
      st.agari++; st.winSum += pts;
      if (pt === 'yaku' || pt === 'yaku2') st.yakuman++;
      if (!st.best || pts > st.best.pts) st.best = { pts, name: tbPtName(pt, kiri), t: gameTime(s, g) };
    };
    R.steps.forEach(x => {
      const e = x.ev;
      if (e.k === 'move' || e.k === 'chombo') return;
      st.hands++;
      if (e.r && e.r.indexOf(seat) >= 0) st.riichi++;
      if (e.k === 'ron') {
        e.w.forEach((w, j) => { if (w === seat) win(tbRonPay(e.p[j], w === x.dealer, kiri), e.p[j]); });
        if (e.f === seat) { st.houju++; e.w.forEach((w, j) => { st.dealSum += tbRonPay(e.p[j], w === x.dealer, kiri); }); }
      } else if (e.k === 'tsumo' && e.w === seat) {
        const t = tbTsumoPay(e.p, seat === x.dealer, kiri);
        st.tsumo++; win(t.all ? t.all * 3 : t.ko * 2 + t.oya, e.p);
      } else if (e.k === 'draw') {
        st.draws++; if (e.t.indexOf(seat) >= 0) st.tenpai++;
      }
    });
  }));
  return st;
}
