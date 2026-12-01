/* 計算ロジック（logic.js / sync.js）のテスト。依存なし: node tests/run.js
 * 画面のファイルと同じものを vm に読み込んで、関数を直接呼ぶ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
function loadScripts(files) {
  const ctx = vm.createContext({ console, Date, Math, JSON });
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
  return name => vm.runInContext(name, ctx);
}
const get = loadScripts(['logic.js', 'sync.js']);
const L = new Proxy({}, { get: (_, k) => get(k) });

let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; failures.push(`✗ ${name}\n    ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n    ') : e}`); }
}
function eq(a, b, msg) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg ? msg + ': ' : ''}expected ${y}, got ${x}`);
}
function ok(v, msg) { if (!v) throw new Error(msg || 'expected truthy'); }
const sum = a => a.reduce((x, y) => x + y, 0);
const tenthsSum = a => sum(a.map(v => Math.round(v * 10)));
const R1030 = { start: 25000, ret: 30000, uma: [30, 10, -10, -30] };
const pts = (scores, rule) => { const r = L.calcRankPoints(scores, rule); if (!r.ok) throw new Error(r.error); return r.players.map(p => p.pt); };
const ranks = (scores, rule) => L.calcRankPoints(scores, rule).players.map(p => p.rank);

/* ---------- 順位点 ---------- */
test('10-30 オカあり: 基本', () => {
  eq(pts([45200, 31000, 18800, 5000], R1030), [65.2, 11, -21.2, -55]);
  eq(ranks([45200, 31000, 18800, 5000], R1030), [1, 2, 3, 4]);
});
test('並びがばらばらでも席ごとの結果になる', () => {
  eq(pts([18800, 5000, 45200, 31000], R1030), [-21.2, -55, 65.2, 11]);
});
test('合計が合わないとエラー', () => {
  const r = L.calcRankPoints([30000, 30000, 30000, 30000], R1030);
  ok(!r.ok && /合計点/.test(r.error));
});
test('ウマの合計が0でないとエラー', () => {
  ok(!L.calcRankPoints([25000, 25000, 25000, 25000], { start: 25000, ret: 30000, uma: [30, 10, -10, -20] }).ok);
});
test('同点は順位点を山分け（オカも）', () => {
  eq(pts([30000, 30000, 20000, 20000], R1030), [30, 30, -30, -30]);
  eq(ranks([30000, 30000, 20000, 20000], R1030), [1, 1, 3, 3]);
});
test('3人同点の端数はトップ側に寄せて合計0', () => {
  const p = pts([30000, 30000, 30000, 10000], R1030);
  eq(tenthsSum(p), 0);
  eq(ranks([30000, 30000, 30000, 10000], R1030), [1, 1, 1, 4]);
});
test('同点: 起家に近い人が上 (tie:seat)', () => {
  const rule = Object.assign({}, R1030, { tie: 'seat' });
  eq(pts([30000, 30000, 20000, 20000], rule), [50, 10, -20, -40]);
  eq(ranks([30000, 30000, 20000, 20000], rule), [1, 2, 3, 4]);
  eq(ranks([20000, 30000, 20000, 30000], rule), [3, 1, 4, 2]);
});
test('端数 五捨六入: 持ち点をまるめ、トップが端数を引き受ける', () => {
  const rule = Object.assign({}, R1030, { round: '56' });
  eq(pts([32500, 32600, 18500, 16400], rule), [12, 54, -22, -44]);
});
test('端数 四捨五入・切り捨て・切り上げ', () => {
  // 45: 33000/33000/19000/16000 → 2位 +13, 3位 -21, 4位 -44, トップ = 残り
  eq(pts([32500, 32600, 18500, 16400], Object.assign({}, R1030, { round: '45' })), [13, 52, -21, -44]);
  eq(pts([32500, 32600, 18500, 16400], Object.assign({}, R1030, { round: 'down' })), [12, 54, -22, -44]);
  eq(pts([32500, 32600, 18500, 16400], Object.assign({}, R1030, { round: 'up' })), [13, 51, -21, -43]);
});
test('roundScore: マイナスは絶対値でまるめる', () => {
  eq(L.roundScore(-1600, '56'), -2000); eq(L.roundScore(-1500, '56'), -1000);
  eq(L.roundScore(-1500, '45'), -2000); eq(L.roundScore(-1400, '45'), -1000);
  eq(L.roundScore(-1100, 'down'), -1000); eq(L.roundScore(-1100, 'up'), -2000);
  eq(L.roundScore(32550, '56'), 32000); eq(L.roundScore(32600, '56'), 33000);
  eq(L.roundScore(31234, ''), 31234); eq(L.roundScore(31234, undefined), 31234);
});
test('どのルールでも合計はかならず0（ランダム）', () => {
  let seed = 12345;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const rules = [R1030, { start: 25000, ret: 25000, uma: [10, 5, -5, -10] }, { start: 30000, ret: 30000, uma: [15, 5, -5, -15] }];
  const exts = [{}, { round: '56' }, { round: '45' }, { round: 'down' }, { round: 'up' }, { tie: 'seat' }, { round: '56', tie: 'seat' }];
  for (let k = 0; k < 3000; k++) {
    const base = rules[rnd(rules.length)], rule = Object.assign({}, base, exts[rnd(exts.length)]);
    const a = rnd(60000) * (rnd(5) ? 10 : 1), b = rnd(60000) * 10, c = (rnd(5) ? rnd(40000) : -rnd(9000)) * 10;
    const scores = [a, b, c, base.start * 4 - a - b - c];
    if (rnd(4) === 0) scores[1] = scores[0];   // 同点も混ぜる
    scores[3] = base.start * 4 - scores[0] - scores[1] - scores[2];
    const r = L.calcRankPoints(scores, rule);
    ok(r.ok, 'calc ok');
    eq(tenthsSum(r.players.map(p => p.pt)), 0, `sum zero for ${JSON.stringify([scores, rule])}`);
    const rk = r.players.map(p => p.rank);
    if (rule.tie === 'seat') eq(rk.slice().sort(), [1, 2, 3, 4], 'distinct ranks');
  }
});

/* ---------- 入力中の見込み ---------- */
test('draftGame: 3人入れると残りは自動', () => {
  const d = L.draftGame(['45200', '31000', '', '5000'], R1030);
  ok(d.complete); eq(d.autoIndex, 2); eq(d.scores[2], 18800); eq(d.warn, null);
});
test('draftGame: 足りない・多い', () => {
  ok(/あと 1 人/.test(L.draftGame(['45200', '', '', '5000'], R1030).message));
  const d = L.draftGame(['45200', '31000', '30000', '5000'], R1030);
  ok(!d.complete && d.diff === 11200 && /多い/.test(d.message));
});
test('draftGame: マイナス記号だけは未入力扱い', () => {
  ok(!L.draftGame(['-', '31000', '30000', '5000'], R1030).complete);
});
test('draftGame: 100点単位でない点数は注意を出す（記録はできる）', () => {
  const d = L.draftGame(['452', '31000', '18800', ''], R1030);
  ok(d.complete); ok(d.warn && /100点単位/.test(d.warn.message)); ok(d.warn.seats.indexOf(0) >= 0 && d.warn.seats.indexOf(3) >= 0);
});

/* ---------- 精算 ---------- */
test('calcTransfers: 受け渡しで全員0になる', () => {
  const entries = [{ name: 'A', pt: 65.2 }, { name: 'B', pt: 11 }, { name: 'C', pt: -21.2 }, { name: 'D', pt: -55 }];
  const t = L.calcTransfers(entries);
  ok(t.length <= 3);
  const bal = { A: 65.2, B: 11, C: -21.2, D: -55 };
  t.forEach(x => { bal[x.from] = Math.round((bal[x.from] + x.pt) * 10) / 10; bal[x.to] = Math.round((bal[x.to] - x.pt) * 10) / 10; });
  Object.values(bal).forEach(v => eq(v, 0));
});
test('buildSettlementText', () => {
  const s = L.buildSettlementText('テスト', [{ name: 'A', pt: 10 }, { name: 'B', pt: -10 }, { name: 'C', pt: 0 }, { name: 'D', pt: 0 }]);
  ok(s.indexOf('【テスト】') === 0 && s.indexOf('B → A  10.0pt') > 0);
});

/* ---------- 繰越 ---------- */
test('parseCarryText: いろいろな書き方', () => {
  const r = L.parseCarryText('・タロウ +120.5pt\nジロウ：-45\nサブロー −75.5ポイント\n合計 0\nよくわからない行\nタロウ 130');
  eq(r.entries, [{ name: 'タロウ', pt: 130 }, { name: 'ジロウ', pt: -45 }, { name: 'サブロー', pt: -75.5 }]);
  eq(r.errors.length, 1); eq(r.skipped.length, 1);
});
test('upsertCarry: 表記ゆれは同じ人として上書き', () => {
  let list = L.upsertCarry([], 'Taro', 10, 3);
  list = L.upsertCarry(list, 'ｔａｒｏ ', 20, 5);
  eq(list.length, 1); eq(list[0].pt, 20);
});

/* ---------- ルール ---------- */
test('sanitizeRule: 追加の決まりは正しい値だけ残す', () => {
  eq(L.sanitizeRule({ start: 25000, ret: 30000, uma: [30, 10, -10, -30], round: '56', tie: 'seat' }), { start: 25000, ret: 30000, uma: [30, 10, -10, -30], round: '56', tie: 'seat' });
  eq(L.sanitizeRule({ start: 25000, ret: 30000, uma: [30, 10, -10, -30], round: 'x', tie: 'y' }), { start: 25000, ret: 30000, uma: [30, 10, -10, -30] });
  eq(L.sanitizeRule({ start: 25000, ret: 30000, uma: [30, 10, -10] }), null);
});
test('ruleLabel', () => {
  eq(L.ruleLabel(R1030), '10-30 (オカあり)');
  eq(L.ruleLabel(Object.assign({}, R1030, { round: '56', tie: 'seat' })), '10-30 (オカあり)・五捨六入・同点は起家優先');
  eq(L.ruleLabel({ start: 30000, ret: 30000, uma: [20, 10, -10, -20] }), '10-20・30,000点持ち30,000点返し');
  eq(L.ruleLabel({ start: 25000, ret: 30000, uma: [40, 10, -15, -35] }), '40/10/-15/-35・25,000点持ち30,000点返し');
});

/* ---------- 成績 ---------- */
function mkSession(id, names, scoreRows, rule, at) {
  return L.sanitizeSession({
    id, title: id, startedAt: at, endedAt: at + 3600000, dateText: '', names,
    games: scoreRows.map((sc, i) => { const r = L.calcRankPoints(sc, rule); return { id: id + i, at: at + i * 60000, scores: sc, pts: r.players.map(p => p.pt), ranks: r.players.map(p => p.rank), rule }; })
  });
}
const T0 = new Date(2026, 10, 15, 20, 0).getTime();
const S1 = mkSession('s1', ['タロウ', 'ハナコ', 'ジロウ', 'サクラ'], [[45200, 31000, 18800, 5000], [12000, 38000, 30500, 19500]], R1030, T0);
const S2 = mkSession('s2', ['ハナコ', 'タロウ', 'サクラ', 'ケン'], [[30000, 30000, 20000, 20000]], R1030, new Date(2025, 5, 1, 20).getTime());
test('calcStats: 名前ごとにまとめる', () => {
  const st = L.calcStats([S1, S2], [{ name: 'タロウ', pt: 10, games: 2 }]);
  const taro = st.find(x => x.name === 'タロウ');
  // S1: 1試合目トップ +65.2、2試合目ラス -48.0 ／ S2: 同点トップの山分け +30.0 ／ 繰越 +10
  eq(taro.games, 3); eq(taro.total, 57.2);
  eq(taro.rankCounts, [2, 0, 0, 1]);
  ok(Math.abs(taro.avgPt - 47.2 / 3) < 1e-9);
  eq(taro.top2Rate, 2 / 3);
});
test('rangeBounds / sessionsInRange', () => {
  const now = new Date(2026, 10, 30, 12).getTime();
  const y = L.rangeBounds('year', now), m = L.rangeBounds('month', now);
  eq(L.sessionsInRange([S1, S2], y).map(s => s.id), ['s1']);
  eq(L.sessionsInRange([S1, S2], m).map(s => s.id), ['s1']);
  eq(L.sessionsInRange([S1, S2], L.rangeBounds('month', new Date(2026, 11, 2).getTime())).length, 0);
  eq(L.rangeBounds('all', now), null);
  eq(L.sessionsInRange([S1, S2], null).length, 2);
});
test('parseDateText', () => {
  const t = L.parseDateText('2024/05/03 21:40');
  const d = new Date(t);
  eq([d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()], [2024, 5, 3, 21, 40]);
  eq(L.parseDateText('むかし'), null);
});
test('playerDetail: 推移と対戦成績', () => {
  const d = L.playerDetail([S1, S2], L.nameKey('タロウ'));
  eq(d.games.length, 3);
  eq(d.series, [0, 30, 95.2, 47.2]);           // S2(2025) → S1(2026) の順
  const hana = d.opponents.find(o => o.name === 'ハナコ');
  eq([hana.games, hana.win, hana.lose, hana.draw], [3, 1, 1, 1]);
  eq(d.topStreak, 2);
  eq(d.best.id, 's2');
});
test('buildCsv: BOM・ヘッダ・数式にならない', () => {
  const s = Object.assign({}, S1, { title: '=HYPERLINK("x")', names: ['+タロウ', 'ハナコ', 'ジロウ', 'サクラ'] });
  const csv = L.buildCsv([s], t => 'T' + t);
  ok(csv.charCodeAt(0) === 0xfeff);
  const lines = csv.slice(1).trim().split('\r\n');
  eq(lines.length, 3);
  ok(lines[0].indexOf('日時,対局,試合,名前1,持ち点1,pt1,順位1') === 0);
  ok(lines[1].indexOf(`"'=HYPERLINK(""x"")"`) > 0, lines[1]);
  ok(lines[1].indexOf("'+タロウ,45200,65.2,1") > 0, lines[1]);
});

/* ---------- 席決め ---------- */
test('seat: 白ありで4人めくると結果が出る', () => {
  let k = 0;
  const s = L.seatNew(n => (k++ * 7) % n, true);
  [0, 1, 2, 3].forEach(i => ok(L.seatPick(s, i)));
  ok(!L.seatPick(s, 4));
  const r = L.seatResult(s.tiles, s.owner);
  ok(r); eq(r.order.slice().sort(), [0, 1, 2, 3]);
});

/* ---------- オンライン同期 ---------- */
function sessionOf(rows, rule, extra) {
  return L.sanitizeSession(Object.assign({ id: 'x', title: '卓', names: ['A', 'B', 'C', 'D'], games: rows.map((sc, i) => {
    const r = L.calcRankPoints(sc, rule);
    return { id: 'g' + i, at: 1, scores: sc, pts: r.players.map(p => p.pt), ranks: r.players.map(p => p.rank), rule };
  }) }, extra || {}));
}
const ROWS = [[45200, 31000, 18800, 5000], [32500, 32600, 18500, 16400], [30000, 30000, 20000, 20000]];
test('snap: ふつうのルールは持ち点だけ送り、受け取った側で同じptになる', () => {
  const s = sessionOf(ROWS, R1030);
  const snap = L.sessionToSnap(s, R1030, 1, 1);
  ok(snap.g.every(Array.isArray));
  const p = L.parseSnap(JSON.parse(JSON.stringify(snap)));
  eq(p.model.games.map(g => g.pts), s.games.map(g => g.pts));
});
test('snap: 端数・同点の決まりがある試合は {s,u,p} で送り、受け取った側は計算し直す', () => {
  const rule = Object.assign({}, R1030, { round: '56', tie: 'seat' });
  const s = sessionOf(ROWS, rule);
  const snap = L.sessionToSnap(s, rule, 1, 1);
  ok(snap.g.every(x => x.u === 0 && Array.isArray(x.p) && Array.isArray(x.s)), JSON.stringify(snap.g));
  eq(snap.rules.length, 1);
  const p = L.parseSnap(JSON.parse(JSON.stringify(snap)));
  eq(p.model.games.map(g => g.pts), s.games.map(g => g.pts));
  eq(p.model.games.map(g => g.ranks), s.games.map(g => g.ranks));
  eq(p.model.rule, rule);
  // p を書き換えても、新しい版は持ち点から計算し直す
  const bad = JSON.parse(JSON.stringify(snap)); bad.g[0].p = [0, 0, 0, 0];
  eq(L.parseSnap(bad).model.games[0].pts, s.games[0].pts);
});
test('snap: 途中でルールを変えた試合と、持ち点のない古い試合', () => {
  const s = sessionOf(ROWS, R1030);
  const r2 = { start: 25000, ret: 25000, uma: [10, 5, -5, -10] };
  const c = L.calcRankPoints(ROWS[0], r2);
  s.games.push({ id: 'z', at: 1, scores: ROWS[0], pts: c.players.map(p => p.pt), ranks: c.players.map(p => p.rank), rule: r2 });
  s.games.push({ id: 'y', at: 1, scores: null, pts: [10, 5, -5, -10], ranks: [1, 2, 3, 4], rule: null });
  const snap = L.sessionToSnap(s, R1030, 1, 1);
  eq(snap.g[3], { s: ROWS[0], u: 0 }); eq(snap.g[4], { p: [10, 5, -5, -10] });
  const p = L.parseSnap(JSON.parse(JSON.stringify(snap)));
  eq(p.model.games.map(g => g.pts), s.games.map(g => g.pts));
});
test('snap: おかしなデータは受け取らない', () => {
  const snap = L.sessionToSnap(sessionOf(ROWS, R1030), R1030, 1, 1);
  const bad = JSON.parse(JSON.stringify(snap)); bad.g[0] = [1, 2, 3, 4];
  eq(L.parseSnap(bad), null);
  const bad2 = JSON.parse(JSON.stringify(snap)); bad2.rule.uma = [30, 10, -10, -20];
  eq(L.parseSnap(bad2), null);
  const bad3 = JSON.parse(JSON.stringify(snap)); bad3.g[0] = { s: ROWS[0], u: 3 };
  eq(L.parseSnap(bad3), null);
});
test('validateRec: ホストのルール（端数つき）で計算する', () => {
  const rule = Object.assign({}, R1030, { round: '56' });
  const v = L.validateRec({ t: 'rec', op: 'abc123', s: [32500, 32600, 18500, 16400] }, 0, rule);
  ok(v.ok); eq(v.result.players.map(p => p.pt), [12, 54, -22, -44]);
  eq(L.validateRec({ t: 'rec', op: 'abc123', s: [1, 2, 3, 4] }, 0, rule).why, 'sum');
  eq(L.validateRec({ t: 'rec', op: 'abc123', s: ROWS[0] }, L.SYNC_MAX_GAMES, rule).why, 'full');
});
test('mergeIntoMainStorage: 同じ対局は二重に入れない', () => {
  const sess = L.modelToSession(L.parseSnap(L.sessionToSnap(sessionOf(ROWS, R1030), R1030, 1, 1)).model, 'T', 5);
  const a = L.mergeIntoMainStorage(null, sess);
  ok(a.ok && a.added);
  const b = L.mergeIntoMainStorage(a.json, sess);
  ok(b.ok && !b.added);
});
test('parseSeat: 伏せた牌の中身は受け取らない', () => {
  const s = L.seatNew(n => 0, false);
  L.seatPick(s, 0);
  const m = L.seatToMsg(s);
  eq(m.w.filter(w => w !== '').length, 1);
  ok(L.parseSeat(m));
  const leak = JSON.parse(JSON.stringify(m)); leak.w = s.tiles.slice();
  eq(L.parseSeat(leak), null);
});

console.log(failures.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
