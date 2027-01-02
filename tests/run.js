/* 計算ロジック（logic.js / sync.js / hand.js）のテスト。依存なし: node tests/run.js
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
const get = loadScripts(['logic.js', 'sync.js', 'hand.js']);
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
test('monthBounds / sessionsInRange', () => {
  eq(L.sessionsInRange([S1, S2], L.monthBounds(new Date(2026, 10, 30, 12).getTime())).map(s => s.id), ['s1']);
  eq(L.sessionsInRange([S1, S2], L.monthBounds(new Date(2026, 11, 2).getTime())).length, 0);
  eq(L.sessionsInRange([S1, S2], null).length, 2);
});
const FOUR = ['タロウ', 'ハナコ', 'ジロウ', 'サクラ'];
const G1 = [45200, 31000, 18800, 5000], G2 = [12000, 38000, 30500, 19500];
const day = (y, m, d, hh, mm) => new Date(y, m - 1, d, hh || 12, mm || 0).getTime();
test('シーズン: 決めた4人がそろった試合だけを数える（席順・表記ゆれは問わない）', () => {
  const sn = L.sanitizeSeason({ id: 'sn1', name: ' 春リーグ ', members: FOUR, from: '2026-01-01', to: '2026-12-31' });
  eq(sn.name, '春リーグ');
  const a = mkSession('a', FOUR, [G1], R1030, day(2026, 3, 1));
  const b = mkSession('b', ['サクラ', 'ﾀﾛｳ ', 'ハナコ', 'ジロウ'], [G2], R1030, day(2026, 4, 1));
  const guest = mkSession('c', ['タロウ', 'ハナコ', 'ジロウ', 'ケン'], [G1, G2], R1030, day(2026, 5, 1));
  const before = mkSession('d', FOUR, [G2], R1030, day(2025, 12, 31));
  const r = L.seasonResult([a, b, guest, before], sn);
  eq([r.games, r.sessions.map(s => s.id)], [2, ['a', 'b']]);
  eq(r.stats.map(x => x.name).sort(), FOUR.slice().sort());
  // タロウ: +65.2（1位）と、2件目は2番目の席で 38,000点（1位）
  eq(r.stats[0].name, 'タロウ'); eq(r.stats[0].rank, 1); eq(r.stats[0].rankCounts[0], 2);
  eq(tenthsSum(r.stats.map(x => x.total)), 0);
  eq(L.seasonResult([guest], sn).games, 0);
});
test('シーズン: 期間の区切り（終わりの日も入る）と、終わったかどうか', () => {
  const sn = L.sanitizeSeason({ name: 'x', members: FOUR, from: '2026-04-01', to: '2026-06-30' });
  const at = t => L.seasonResult([mkSession('s', FOUR, [G1], R1030, t)], sn).games;
  eq([at(day(2026, 3, 31, 23, 59)), at(day(2026, 4, 1, 0, 1)), at(day(2026, 6, 30, 23, 59)), at(new Date(2026, 6, 1).getTime() + 1000)], [0, 1, 1, 0]);
  eq([L.seasonEnded(sn, day(2026, 6, 30, 23, 59)), L.seasonEnded(sn, new Date(2026, 6, 1).getTime())], [false, true]);
  eq(L.seasonPeriod(sn), '2026/4/1〜6/30');
  const open = L.sanitizeSeason({ name: 'x', members: FOUR });
  eq([L.seasonEnded(open), L.seasonPeriod(open)], [false, '期間の指定なし']);
  eq(L.seasonPeriod(Object.assign({}, open, { from: '2026-04-01' })), '2026/4/1〜');
  eq(L.seasonPeriod(Object.assign({}, open, { to: '2027-03-31' })), '〜2027/3/31');
  eq(L.seasonPeriod(Object.assign({}, sn, { to: '2027-03-31' })), '2026/4/1〜2027/3/31');
});
test('シーズン: 期間を決めなければ、日時の分からない試合も入る', () => {
  const old = L.sessionFromLegacy({ title: 'むかし', date: '', names: FOUR, scores: [[10], [-10], [5], [-5]] });
  const open = L.sanitizeSeason({ name: 'x', members: FOUR });
  eq(L.seasonResult([old], open).games, 1);
  eq(L.seasonResult([old], Object.assign({}, open, { from: '2020-01-01' })).games, 0);
});
test('シーズン: おかしな内容は受け付けない', () => {
  const base = { id: 'q1', name: 'A', members: FOUR, from: '2026-01-01', to: '2026-12-31' };
  [{ name: '  ' }, { members: FOUR.slice(0, 3) }, { members: ['タロウ', 'ﾀﾛｳ', 'ジロウ', 'サクラ'] }, { members: ['', 'b', 'c', 'd'] }, { members: null }]
    .forEach(x => eq(L.sanitizeSeason(Object.assign({}, base, x)), null));
  const s = L.sanitizeSeason(Object.assign({}, base, { from: '2026-02-30', to: 5 }));
  eq([s.from, s.to], ['', '']);
  const sw = L.sanitizeSeason(Object.assign({}, base, { from: '2026-12-31', to: '2026-01-01' }));
  eq([sw.from, sw.to], ['2026-01-01', '2026-12-31']);
  eq(L.sanitizeSeasons([base, base, null, { a: 1 }]).length, 1);
  eq(L.sanitizeSeasons('x'), []);
  eq(L.seasonKey(base), L.seasonKey(Object.assign({}, base, { id: 'q2', members: FOUR.slice().reverse() })));
});
test('1年ごと（全員）: 年をまたいだ対局は試合ごとに分け、日時の分からない試合は入れない', () => {
  // 23:59 と 0:00 の試合
  const nye = mkSession('nye', FOUR, [G1, G2], R1030, new Date(2025, 11, 31, 23, 59).getTime());
  const old = L.sessionFromLegacy({ title: 'むかし', date: '', names: FOUR, scores: [[10], [-10], [5], [-5]] });
  const dated = L.sessionFromLegacy({ title: '日付あり', date: '2024/05/03 21:40', names: FOUR, scores: [[10], [-10], [5], [-5]] });
  eq(L.seasonYears([nye, old, dated, S1]), { years: [2026, 2025, 2024], undated: 1 });
  const a = L.seasonResult([nye, old], L.yearSeason(2025)), b = L.seasonResult([nye, old], L.yearSeason(2026));
  eq([a.games, a.top.map(x => x.name), a.top[0].total], [1, ['タロウ'], 65.2]);
  eq([b.games, b.top.map(x => x.name)], [1, ['ハナコ']]);
  const none = L.seasonResult([nye], L.yearSeason(2020));
  eq([none.games, none.stats, none.top], [0, [], []]);
  eq([L.seasonOf(null), L.seasonOf(1e300)], [null, null]);
});
test('シーズン: 同点は同順位、文章', () => {
  const r = L.seasonResult([S1, S2], L.yearSeason(2025));
  eq(r.stats.map(x => x.rank), [1, 1, 3, 3]);
  eq(r.top.length, 2);
  const t = L.buildSeasonText(L.seasonResult([S1, S2], L.yearSeason(2026)), false).split('\n');
  eq(t.slice(0, 3), ['【2026年（全員）】途中経過', '2試合・1回の対局', '']);
  eq(t.length, 7);
  ok(/^1位 ハナコ  \+\d+\.\dpt（2試合・平均1\.50位）$/.test(t[3]), t[3]);
  ok(L.buildSeasonText(r, true).startsWith('【2025年（全員）】最終結果'));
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
const AN = (rows, over) => L.analyzePlayers([Object.assign(mkSession('an', FOUR, rows, R1030, T0), over || {})]);
test('analyzePlayers: 持ち点・トビ・接戦', () => {
  const m = AN([[41000, 39000, 21000, -1000], [24000, 26000, 24500, 25500]]);
  const taro = m.get(L.nameKey('タロウ')), hana = m.get(L.nameKey('ハナコ')), jiro = m.get(L.nameKey('ジロウ')), saku = m.get(L.nameKey('サクラ'));
  eq([taro.avgScore, taro.topScore, taro.lastScore, taro.bigs, taro.busts], [32500, 41000, 24000, 1, 0]);
  eq([saku.busts, saku.lastScore, saku.topScore], [1, -1000, null]);
  eq(taro.close, { win: 1, lose: 3, rate: 0.25, missTop: 0, safeLast: 0 });
  eq([hana.close.win, hana.close.lose, hana.close.missTop], [3, 1, 1]);
  eq(jiro.close.safeLast, 1);
  eq(saku.close.missTop, 1);
  ok(taro.type === null && taro.places.length === 0, '少ないうちはタイプを出さない');
});
test('analyzePlayers: 同点は接戦に数えず、持ち点のない試合は順位だけ数える', () => {
  const taro = L.analyzePlayers([S2]).get(L.nameKey('タロウ'));
  eq([taro.close.win, taro.close.lose, taro.close.rate], [0, 0, null]);
  const s = Object.assign({}, S1, { games: S1.games.map((g, i) => (i ? g : Object.assign({}, g, { scores: null }))) });
  const a = L.analyzePlayers([s]).get(L.nameKey('タロウ'));
  eq([a.games, a.scored, a.avgScore], [2, 1, 12000]);
});
test('analyzePlayers: 場面ごと（進行中の対局に最終戦はない）と、同卓のとき・いないとき', () => {
  const rows = [[5000, 31000, 18800, 45200], [45200, 31000, 18800, 5000], [31000, 45200, 18800, 5000]], key = L.nameKey('タロウ');
  eq(AN(rows).get(key).scenes, { first: { games: 1, avgRank: 4 }, afterLast: { games: 1, avgRank: 1 }, afterTop: { games: 1, avgRank: 2 }, final: { games: 1, avgRank: 2 } });
  ok(!AN(rows, { endedAt: null }).get(key).scenes.final);
  const w = L.analyzePlayers([S1, S2]).get(key).with;
  eq(w.get(L.nameKey('ジロウ')), { games: 2, avgRank: 2.5, offGames: 1, offRank: 1 });
  eq(w.get(L.nameKey('ハナコ')).offRank, null);
});
test('analyzePlayers: タイプと仲間内の順位', () => {
  const m = AN(Array.from({ length: 12 }, () => [45200, 31000, 18800, 5000]));
  eq(FOUR.map(n => m.get(L.nameKey(n)).type.name), ['王者型', '堅実型', '堅実型', '苦戦中']);
  const p = m.get(L.nameKey('ハナコ')).places;
  eq(p.map(x => [x.id, x.rank, x.of]), [['avgRank', 2, 4], ['topRate', 2, 4], ['lastRate', 1, 4], ['avgScore', 2, 4], ['bustRate', 1, 4]]);
  eq(L.playerType({ games: 100, topRate: 0.25, lastRate: 0.26 }).name, 'バランス型');
  eq(L.playerType({ games: 100, topRate: 0.35, lastRate: 0.33 }).name, '一発型');
  eq(L.playerType({ games: 10, topRate: 0.3, lastRate: 0.3 }).name, 'バランス型');
});
const WIN = [45200, 31000, 18800, 5000], LOSE = [5000, 31000, 18800, 45200];
const rep = (n, row) => Array.from({ length: n }, () => row);
test('直近: ひとりずつ、新しいほうから数える（場面の数え方は変わらない）', () => {
  const old = mkSession('o', FOUR, rep(25, LOSE), R1030, day(2025, 3, 1)), cur = mkSession('n', FOUR, rep(20, WIN), R1030, day(2026, 3, 1)), key = L.nameKey('タロウ');
  const a = L.analyzePlayers([cur, old], 30).get(key);      // 並び順によらず、日時で新しいほうから
  eq([a.games, Math.round(a.topRate * 30), Math.round(a.lastRate * 30)], [30, 20, 10]);
  eq([a.scenes.first.games, a.scenes.final.games], [1, 2]);   // 30試合の切れ目は、1試合目に数えない
});
test('スタッツの期間: その人の試合があるものだけ。タイプは直近で、終わったシーズンは全体で決める', () => {
  const old = mkSession('o', FOUR, rep(40, LOSE), R1030, day(2025, 3, 1)), cur = mkSession('n', FOUR, rep(35, WIN), R1030, day(2026, 3, 1)), key = L.nameKey('タロウ'), now = day(2026, 4, 1);
  const sn = L.sanitizeSeason({ id: 'sn1', name: '春リーグ', members: FOUR, from: '2026-01-01', to: '2026-03-31' }), none = L.sanitizeSeason({ id: 'sn2', name: '別の卓', members: ['A', 'B', 'C', 'D'], from: '', to: '' });
  const ps = L.playerPeriods([cur, old], [sn, none], key, now), view = id => L.playerView(ps.find(p => p.id === id), [{ name: 'タロウ', pt: 10, games: 1 }], key);
  eq(ps.map(p => [p.id, p.name]), [['recent', '直近30試合'], ['sn1', '春リーグ'], ['y2026', '2026年'], ['y2025', '2025年'], ['all', '全期間']]);
  const all = view('all'), rec = view('recent'), spring = view('sn1');
  eq([all.st.games, all.st.carryPt, all.a.games, all.form.games, all.form.type.name], [75, 10, 75, 30, '王者型']);
  eq([rec.st.games, rec.st.total, rec.st.rank, rec.d.games.length, rec.a.games], [30, 1956, 1, 30, 30]);
  eq([spring.st.games, spring.st.carryPt, spring.form.games], [35, 0, 35]);
  eq(view('y2025').form.type.name, '苦戦中');
  eq(L.playerPeriods([S1], [], key, now).map(p => p.id), ['y2026', 'all']);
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
test('mergeIntoMainStorage: 作ったシーズンと繰越は消えない', () => {
  const sn = L.sanitizeSeason({ id: 'sn1', name: 'リーグ', members: FOUR, from: '2026-01-01', to: '2026-12-31' });
  const raw = JSON.stringify({ v: 3, current: L.newSession(), archives: [], rule: null, carry: [{ id: 'c1', name: 'タロウ', pt: 5, games: 1 }], seasons: [sn] });
  const d = JSON.parse(L.mergeIntoMainStorage(raw, mkSession('m1', FOUR, [G1], R1030, day(2026, 3, 1))).json);
  eq([d.archives.length, d.seasons, d.carry.length], [1, [sn], 1]);
});
test('mergeIntoMainStorage: 前に保存した対局の続きは入れかえる', () => {
  const mk = rows => L.modelToSession(L.parseSnap(L.sessionToSnap(sessionOf(rows, R1030), R1030, 1, 1)).model, 'T', 5);
  const list = json => JSON.parse(json).archives;
  const one = mk(ROWS.slice(0, 1)), all = mk(ROWS), a = L.mergeIntoMainStorage(null, one);
  const b = L.mergeIntoMainStorage(a.json, all, one.id);
  ok(b.updated); eq(list(b.json).map(s => [s.id, s.games.length]), [[all.id, ROWS.length]]);
  // 保存した対局と違うとき・続きでないときは、別の対局として入れる
  eq(list(L.mergeIntoMainStorage(a.json, all).json).length, 2);
  eq(list(L.mergeIntoMainStorage(a.json, all, 'other').json).length, 2);
  const other = mk(ROWS.slice(1).concat(ROWS.slice(0, 1)));
  eq(list(L.mergeIntoMainStorage(a.json, other, one.id).json).length, 2);
  const renamed = mk(ROWS); renamed.names[0] = 'べつの人';
  eq(list(L.mergeIntoMainStorage(a.json, renamed, one.id).json).length, 2);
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

/* ---------- 点棒モード（hand.js） ---------- */
const OPT = { len: 'han', tobi: true, kiriage: false, west: false, renchan: 'tenpai' };
const live = (hands, extra) => Object.assign({ id: 'x1', at: 1, seats: [0, 1, 2, 3], start: 25000, ret: 30000, opt: OPT, hands, riichi: [] }, extra || {});
const run = (hands, extra) => L.tbRun(live(hands, extra));
test('点数: ロン（子・親）', () => {
  eq([[1, 30], [2, 25], [3, 30], [4, 30], [3, 60], [4, 40], [1, 110]].map(p => L.tbRonPay(p, false, false)), [1000, 1600, 3900, 7700, 7700, 8000, 3600]);
  eq([[1, 30], [2, 25], [3, 30], [4, 30]].map(p => L.tbRonPay(p, true, false)), [1500, 2400, 5800, 11600]);
  eq(['man', 'hane', 'bai', 'san', 'yaku', 'yaku2'].map(p => L.tbRonPay(p, false, false)), [8000, 12000, 16000, 24000, 32000, 64000]);
  eq(['man', 'yaku'].map(p => L.tbRonPay(p, true, false)), [12000, 48000]);
});
test('点数: 切り上げ満貫', () => {
  eq([[4, 30], [3, 60]].map(p => L.tbRonPay(p, false, true)), [8000, 8000]);
  eq(L.tbRonPay([4, 30], true, true), 12000);
  eq(L.tbRonPay([3, 50], false, true), 6400);
});
test('点数: ツモ', () => {
  eq(L.tbTsumoPay([1, 30], false, false), { ko: 300, oya: 500 });
  eq(L.tbTsumoPay([2, 20], false, false), { ko: 400, oya: 700 });
  eq(L.tbTsumoPay([3, 25], false, false), { ko: 800, oya: 1600 });
  eq(L.tbTsumoPay([1, 30], true, false), { all: 500 });
  eq(L.tbTsumoPay('man', false, false), { ko: 2000, oya: 4000 });
  eq(L.tbTsumoPay('man', true, false), { all: 4000 });
  eq(L.tbPayText([3, 30], false, true, false), '1,000・2,000');
  eq(L.tbPayText([2, 30], true, true, false), '1,000オール');
  eq(L.tbPtName([4, 40], false), '4翻40符（満貫）');
  ok(!L.tbFuOk(1, 20, true) && L.tbFuOk(2, 20, true) && !L.tbFuOk(2, 20, false) && !L.tbFuOk(1, 25, false) && L.tbFuOk(2, 25, false));
});
// 東1: 南家リーチ → 西家が南家から 3翻30符 / 東2: 親(南家)が満貫ツモ / 東2 1本場: 流局（東家・西家テンパイ）
// 東3 2本場: 東家・北家リーチ → 北家の放銃で、東家(2翻30符)と親の西家(1翻30符)のダブロン
const H4 = [
  { k: 'ron', w: [2], f: 1, p: [[3, 30]], r: [1] },
  { k: 'tsumo', w: 1, p: 'man' },
  { k: 'draw', t: [0, 2] },
  { k: 'ron', w: [0, 2], f: 3, p: [[2, 30], [1, 30]], r: [0, 3] }
];
test('半荘: 点数・親・本場・供託の流れ', () => {
  const r = run(H4);
  eq(r.steps.map(s => s.after), [[25000, 20100, 29900, 25000], [21000, 32100, 25900, 21000], [22500, 30600, 27400, 19500], [26100, 30600, 29500, 13800]]);
  eq(r.steps.map(s => [s.ri, s.hb, s.dealer]), [[0, 0, 0], [1, 0, 1], [1, 1, 1], [2, 2, 2]]);
  eq([r.ri, r.hb, r.dealer, r.pot.length, r.end], [2, 3, 2, 0, null]);   // 親の西家がアガったので連荘（東3局 3本場）
  ok(r.steps.every(s => sum(s.after) + s.potAfter * 1000 === 100000));
  eq(L.tbHandName(r.ri, r.hb), '東3局 3本場');
});
test('半荘: リーチ中の点と供託、流局で供託が残る', () => {
  const L1 = live([{ k: 'draw', t: [1], r: [1] }], { riichi: [2] });
  const r = L.tbRun(L1), now = L.tbNow(L1, r);
  eq(r.scores, [24000, 27000, 24000, 24000]);
  eq(now, { scores: [24000, 27000, 23000, 24000], pot: 2 });
  const fin = L.tbFinal(r);
  eq(fin.scores, [24000, 28000, 24000, 24000]); eq(fin.top, 1);
});
test('半荘: 子が全部アガると南4局で終局（東風なら東4局）', () => {
  const nonDealerTsumo = n => Array.from({ length: n }, (_, i) => ({ k: 'tsumo', w: (i + 1) % 4, p: [1, 30] }));
  eq(run(nonDealerTsumo(7)).end, null);
  eq(run(nonDealerTsumo(8)).end, 'last');
  eq(run(nonDealerTsumo(4), { opt: Object.assign({}, OPT, { len: 'ton' }) }).end, 'last');
  eq(run(nonDealerTsumo(3), { opt: Object.assign({}, OPT, { len: 'ton' }) }).end, null);
});
test('半荘: 飛び・アガリやめ・西入', () => {
  eq(run([{ k: 'ron', w: [0], f: 1, p: ['yaku'] }]).end, 'tobi');
  eq(run([{ k: 'ron', w: [0], f: 1, p: ['yaku'] }], { opt: Object.assign({}, OPT, { tobi: false }) }).end, null);
  // 南4局まで子のツモで進めて、オーラスの親（北家）が大きくアガってトップ → アガリやめできる
  const to4 = Array.from({ length: 7 }, (_, i) => ({ k: 'tsumo', w: (i + 1) % 4, p: [1, 30] }));
  const r = run(to4.concat([{ k: 'ron', w: [3], f: 0, p: ['man'] }]));
  eq([r.ri, r.hb, r.end, r.yame], [7, 1, null, true]);
  // 西入: 30,000点に届いた人がいなければ続く
  const west = Object.assign({}, OPT, { west: true });
  const flat = Array.from({ length: 8 }, (_, i) => ({ k: 'draw', t: [] }));
  eq(run(flat.slice(0, 8)).end, 'last');
  const r2 = run([{ k: 'abort', a: '9' }].concat(Array.from({ length: 8 }, (_, i) => ({ k: 'tsumo', w: (i + 1) % 4, p: [1, 30] }))), { opt: west });
  eq(r2.end, null); ok(r2.ri === 8 && Math.max.apply(null, r2.scores) < 30000);
  const r3 = run([{ k: 'abort', a: '9' }].concat(Array.from({ length: 8 }, (_, i) => ({ k: 'tsumo', w: (i + 1) % 4, p: [1, 30] })), [{ k: 'tsumo', w: 1, p: 'man' }]), { opt: west });
  eq(r3.end, 'last');
});
test('半荘: 親の流局（テンパイ連荘・親流れ）とチョンボ・受け渡し', () => {
  eq([run([{ k: 'draw', t: [0] }]).ri, run([{ k: 'draw', t: [0] }]).hb], [0, 1]);
  const agari = Object.assign({}, OPT, { renchan: 'agari' });
  eq([run([{ k: 'draw', t: [0] }], { opt: agari }).ri, run([{ k: 'draw', t: [0] }], { opt: agari }).hb], [1, 1]);
  const c = run([{ k: 'chombo', s: 2 }]);
  eq(c.scores, [29000, 27000, 17000, 27000]); eq([c.ri, c.hb], [0, 0]);
  eq(run([{ k: 'chombo', s: 0 }]).scores, [13000, 29000, 29000, 29000]);
  const m = run([{ k: 'move', f: 3, t: 1, n: 8000 }]);
  eq(m.scores, [25000, 33000, 25000, 17000]); eq([m.ri, m.hb], [0, 0]);
});
test('半荘: 点棒の流れ（リーチ棒は取った人へ）', () => {
  const r = run(H4), f = L.tbFlowSum(r.steps);
  eq(sum(f.got.map((g, s) => g - f.paid[s])), 0);
  const p = f.pairs.find(x => x.from === 3 && x.to === 0);
  eq(p.n, 750 + 2600 + 1000);   // 北家→東家: ノーテン罰符 750・ロン 2,600・リーチ棒 1,000（東家自身の棒は数えない）
});
test('半荘の結果: メンバーの順に戻す・供託はトップ', () => {
  const L1 = live([{ k: 'ron', w: [2], f: 1, p: [[3, 30]] }, { k: 'draw', t: [2], r: [2] }], { seats: [2, 0, 3, 1] });
  const res = L.tbResult(L1, R1030);
  ok(res.ok);
  // 席の順の点: [24000, 20100, 31900, 24000] → 供託 1,000 は席2（メンバー3）へ
  eq(res.fin.scores, [24000, 20100, 31900, 24000]);
  eq(res.scores, [20100, 24000, 24000, 31900]);
  eq(sum(res.scores), 100000);
  eq(res.ranks, [4, 2, 2, 1]);   // 同点（24,000）は山分けなので、順位も同じ
});
test('半荘の結果: 同点は起家に近い人が上（席の順）', () => {
  const L1 = live([{ k: 'draw', t: [] }], { seats: [3, 2, 1, 0] });
  const res = L.tbResult(L1, Object.assign({}, R1030, { tie: 'seat' }));
  eq(res.ranks, [4, 3, 2, 1]);   // 全員25,000点。起家はメンバー4
});
test('半荘の結果: 持ち点の設定が違えば記録しない', () => {
  ok(!L.tbResult(live([{ k: 'draw', t: [] }]), Object.assign({}, R1030, { start: 30000 })).ok);
  ok(!L.tbResult(live([]), R1030).ok);
});
test('半荘: おかしなデータは受け取らない', () => {
  ok(L.tbCleanLive(live(H4)));
  eq(L.tbCleanLive(live(H4, { seats: [0, 1, 1, 3] })), null);
  eq(L.tbCleanLive(live([{ k: 'ron', w: [1], f: 1, p: [[3, 30]] }])), null);
  eq(L.tbCleanLive(live([{ k: 'ron', w: [1, 2], f: 0, p: [[3, 30]] }])), null);
  eq(L.tbCleanLive(live([{ k: 'tsumo', w: 1, p: [5, 30] }])), null);
  eq(L.tbCleanLive(live([{ k: 'move', f: 1, t: 2, n: 150 }])), null);
  eq(L.tbCleanLive(live([{ k: 'xx' }])), null);
  eq(L.tbCleanLive(live([], { start: 25050 })), null);
  eq(L.tbCleanLive(live(Array.from({ length: L.TB_MAX_HANDS + 1 }, () => ({ k: 'draw', t: [] })))), null);
  eq(L.tbCleanLive(live([], { riichi: [1, 1] })).riichi, []);
  const c = L.tbCleanLive(live([{ k: 'draw', t: [2, 0], r: [2] }, { k: 'chombo', s: 1, r: [3] }, { k: 'move', f: 0, t: 1, n: 1000, r: 'zz' }]));
  eq(c.hands, [{ k: 'draw', t: [0, 2], r: [2] }, { k: 'chombo', s: 1, r: [3] }, { k: 'move', f: 0, t: 1, n: 1000 }]);
  eq(L.tbCleanLive(live([{ k: 'chombo', s: 1, r: 'zz' }])), null);
  eq(L.tbRun(live([{ k: 'chombo', s: 1, r: [3] }])).scores, [29000, 17000, 27000, 27000]);   // チョンボの局のリーチ棒は戻る
});
test('試合の記録: 局ごとの記録（log）を残す・おかしければ捨てる', () => {
  const log = L.tbLogOf(live(H4));
  const g = L.sanitizeGame({ id: 'a', pts: [10, 20, -10, -20], log });
  eq(g.log.hands.length, 4);
  eq(L.sanitizeGame({ id: 'a', pts: [10, 20, -10, -20], log: { seats: [0, 0, 0, 0] } }).log, undefined);
  eq('log' in L.sanitizeGame({ id: 'a', pts: [10, 20, -10, -20] }), false);
});

test('点数で申告: ロン・子のツモ・親のツモ', () => {
  const r = run([{ k: 'ron', w: [1], f: 2, p: [{ r: 5200 }] }, { k: 'tsumo', w: 1, p: { a: 2600 } }, { k: 'tsumo', w: 3, p: { k: 1300, o: 2600 } }]);
  eq(r.steps[0].delta, [0, 5200, -5200, 0]);
  eq(r.steps[1].delta, [-2600, 7800, -2600, -2600]);   // 東2局（親は南家）の親のツモ 2,600オール
  eq(r.steps[2].delta, [-1400, -2700, -1400, 5500]);   // 東2局1本場: 子のツモ 1,300・2,600＋1本場
  eq(L.tbStepDetail(r.steps[0], s => 'P' + s, false), '5,200（放銃 P2）');
  eq(L.tbCleanLive(live([{ k: 'ron', w: [1], f: 2, p: [{ k: 100, o: 200 }] }])), null);   // ロンにツモの形は使えない
  eq(L.tbCleanLive(live([{ k: 'ron', w: [1], f: 2, p: [{ r: 150 }] }])), null);
  ok(L.tbCleanLive(live([{ k: 'tsumo', w: 1, p: { k: 1300, o: 2600 } }])));
});
test('払う人と払う点（申告の承諾に使う）', () => {
  eq(L.tbPayers({ k: 'ron', w: [0, 2], f: 3, p: [[1, 30], [1, 30]] }), [3]);
  eq(L.tbPayers({ k: 'tsumo', w: 2, p: 'man' }), [0, 1, 3]);
  eq(L.tbPayers({ k: 'draw', t: [1] }), [0, 2, 3]);
  eq(L.tbPayers({ k: 'draw', t: [] }), []);
  eq(L.tbPayers({ k: 'abort', a: '9' }), []);
  const dbl = { k: 'ron', w: [0, 2], f: 3, p: [[2, 30], [1, 30]] };
  eq(L.tbPayOf(dbl, 3, 2, 2, false), 2000 + 600 + 1500 + 600);
  eq([0, 1, 3].map(s => L.tbPayOf({ k: 'tsumo', w: 2, p: 'man' }, s, 1, 1, false)), [2100, 4100, 2100]);
  eq(L.tbPayOf({ k: 'draw', t: [0, 1] }, 2, 0, 0, false), 1500);
  eq(L.tbPayOf({ k: 'chombo', s: 1 }, 1, 1, 0, false), 12000);
});
test('申告: 検査と、承諾がそろったか', () => {
  const c = { id: 'c1', b: 2, ev: { k: 'tsumo', w: 1, p: 'man' }, by: 1, need: [0, 2, 3], ok: [3, 0], any: false, st: 'wait' };
  const x = L.tbCleanClaim(c);
  eq(x.ok, [0, 3]); ok(!L.tbClaimDone(x));
  x.ok.push(2); ok(L.tbClaimDone(x));
  ok(L.tbClaimDone(L.tbCleanClaim({ id: 'c2', b: 0, ev: { k: 'draw', t: [] }, by: 0, need: [], ok: [], any: true, st: 'wait' })));
  ok(!L.tbClaimDone(L.tbCleanClaim({ id: 'c3', b: 0, ev: { k: 'draw', t: [] }, by: 0, need: [1, 2], ok: [], any: true, st: 'wait' })));
  ok(!L.tbClaimDone(L.tbCleanClaim(Object.assign({}, c, { ok: [0, 2, 3], st: 'no' }))));
  eq(L.tbCleanClaim(Object.assign({}, c, { ev: { k: 'tsumo', w: 9, p: 'man' } })), null);
  eq(L.tbCleanClaim(Object.assign({}, c, { st: 'x' })), null);
  eq(L.tbClaimers({ ev: { k: 'ron', w: [0, 2], f: 3, p: [[1, 30], [1, 30]] }, by: 2 }), [0, 2]);
  // 申告は半荘といっしょに残る。おかしな申告だけ捨てる
  eq(L.tbCleanLive(live([], { claim: c })).claim.by, 1);
  eq(L.tbCleanLive(live([], { claim: { id: 'z' } })).claim, null);
  eq('claim' in L.tbLogOf(live([], { claim: c })), false);
});
test('局の成績（アガリ率・放銃率・リーチ率・打点）', () => {
  const sess = { id: 's', names: ['タロウ', 'ハナコ', 'ジロウ', 'サクラ'], startedAt: 1, endedAt: 2, games: [
    { id: 'g1', at: 5, pts: [0, 0, 0, 0], log: L.tbLogOf(live(H4)) },
    { id: 'g2', at: 6, pts: [0, 0, 0, 0] }
  ] };
  const st = L.tbPlayerStats([sess], L.nameKey('ジロウ'));   // 席2: 東1でロン 3,900、東3で親のダブロン 1翻30符 1,500
  eq([st.games, st.hands, st.agari, st.tsumo, st.houju, st.riichi, st.draws, st.tenpai], [1, 4, 2, 0, 0, 0, 1, 1]);
  eq(st.winSum, 3900 + 1500); eq(st.best.pts, 3900); eq(st.best.name, '3翻30符');
  const hk = L.tbPlayerStats([sess], L.nameKey('ハナコ'));   // 席1: 東1で放銃（リーチ）、東2で親の満貫ツモ
  eq([hk.agari, hk.tsumo, hk.houju, hk.riichi, hk.winSum, hk.dealSum], [1, 1, 1, 1, 12000, 3900]);
  eq(L.tbPlayerStats([sess], L.nameKey('だれか')).games, 0);
});

test('参加者の一覧: えらんだメンバー（p）を受け取る・おかしければ -1', () => {
  const r = L.cleanRoster([{ id: 0, name: 'ホスト', ed: true, p: 2 }, { id: 1, name: 'A', p: 9 }, { id: 2, name: 'B' }]);
  eq(r.map(x => x.p), [2, -1, -1]);
});

test('申告の流れ: ロン → 承諾 → 局の結果（リーチ棒つき）', () => {
  const L1 = L.tbCleanLive(live([], { riichi: [1] }));
  const a = L.tbClaimAdd(L1, { k: 'ron', w: [2], f: 1, p: [[3, 30]] }, 2, []);
  ok(a.ok); eq([L1.claim.need, L1.claim.ok, L1.claim.any], [[1], [], false]);
  eq(L.tbClaimReply(L1, 'zz', [1], true).why, 'stale');
  eq(L.tbClaimReply(L1, L1.claim.id, [3], true).why, 'noperm');    // 払う人ではない
  const r = L.tbClaimReply(L1, L1.claim.id, [1], true);
  ok(r.ok && r.done);
  const ev = L.tbClaimEvent(L1);
  eq(ev, { k: 'ron', w: [2], f: 1, p: [[3, 30]], r: [1] });
  L.tbPush(L1, ev);
  eq([L1.hands.length, L1.riichi, L1.claim], [1, [], null]);
  eq(L.tbRun(L1).scores, [25000, 20100, 29900, 25000]);
});
test('申告の流れ: ダブロンはまとめる・ほかの申告中は受けない・差し戻し', () => {
  const L1 = L.tbCleanLive(live([]));
  L.tbClaimAdd(L1, { k: 'ron', w: [2], f: 0, p: [[2, 30]] }, 2, []);
  L.tbClaimReply(L1, L1.claim.id, [0], false);
  eq([L1.claim.st, L1.claim.nb], ['no', 0]);
  L.tbClaimAdd(L1, { k: 'ron', w: [2], f: 0, p: [[2, 30]] }, 2, []);
  eq(L.tbClaimAdd(L1, { k: 'tsumo', w: 3, p: 'man' }, 3, []).why, 'busy');
  ok(L.tbClaimAdd(L1, { k: 'ron', w: [1], f: 0, p: ['man'] }, 1, []).ok);
  eq(L1.claim.ev, { k: 'ron', w: [1, 2], f: 0, p: ['man', [2, 30]] });   // 放銃した人から近い順
  ok(L.tbClaimReply(L1, L1.claim.id, [0], true).done);
});
test('申告の流れ: ツモは3人・スマホのない人はいっしょに承諾・払う人のいない流局は1人で', () => {
  const L1 = L.tbCleanLive(live([]));
  L.tbClaimAdd(L1, { k: 'tsumo', w: 0, p: 'man' }, 0, [3]);
  eq([L1.claim.need, L1.claim.ok], [[1, 2, 3], [3]]);
  ok(!L.tbClaimReply(L1, L1.claim.id, [1], true).done);
  ok(L.tbClaimReply(L1, L1.claim.id, [2], true).done);
  const L2 = L.tbCleanLive(live([]));
  L.tbClaimAdd(L2, { k: 'draw', t: [] }, 1, []);
  eq([L2.claim.any, L2.claim.need], [true, [0, 2, 3]]);
  ok(L.tbClaimReply(L2, L2.claim.id, [3, 0], true).done);
  eq(L2.claim.ok, [3]);
});
test('自分から払うもの: 点棒を渡す・チョンボだけ', () => {
  const L1 = L.tbCleanLive(live([], { riichi: [0, 3] }));
  eq(L.tbSelfPay(L1, { k: 'move', f: 2, t: 1, n: 1000 }, 2), { k: 'move', f: 2, t: 1, n: 1000 });
  eq(L.tbSelfPay(L1, { k: 'move', f: 1, t: 2, n: 1000 }, 2), null);
  eq(L.tbSelfPay(L1, { k: 'chombo', s: 2 }, 2), { k: 'chombo', s: 2, r: [0, 3] });
  eq(L.tbSelfPay(L1, { k: 'tsumo', w: 2, p: 'man' }, 2), null);
  L.tbPush(L1, { k: 'move', f: 2, t: 1, n: 1000 });
  eq(L1.riichi, [0, 3]);   // 受け渡しのあとも、リーチはそのまま
});

/* ---------- 推移（完全版の結果発表） ---------- */
const raceGame = pts => ({ scores: null, pts, ranks: L.gameRanks(pts) });
const raceSession = (names, t, list) => ({ id: 'r' + t, title: '', names, startedAt: t, endedAt: t, dateText: '', games: list.map(raceGame) });
test('推移: 1試合ずつの累計・順位・首位の入れ替わり', () => {
  const s = raceSession(['A', 'B', 'C', 'D'], 1, [[10, 30, -10, -30], [50, 10, -20, -40], [-40, 30, 40, -30]]), r = L.raceOfSession(s);
  eq([r.n, r.games, r.unit], [3, 3, '試合']);
  eq(r.people[0].vals, [0, 10, 60, 20]); eq(r.people[0].ranks, [null, 2, 1, 2]);
  eq(r.people.map(p => p.vals[3]), L.sessionTotals(s));
  eq([r.swaps, r.swapAt], [2, 3]);
  eq(r.people.map(p => p.tops), [1, 1, 1, 0]);
  eq(r.labels, ['トップ B', 'トップ A', 'トップ C']);
  const best = r.notes[0]; eq([best.en, best.who, best.value, best.note], ['BEST GAME', 'A', '+50.0', '第2試合']);
  eq([r.notes[1].en, r.notes[1].note], ['LEAD CHANGE', '最後の最後で決まった']);
  eq(L.raceNotes(L.raceOfSession(raceSession(['A', 'B', 'C', 'D'], 1, []))), []);
});
test('推移: 同点で並んだだけでは、首位の入れ替わりに数えない', () => {
  const r = L.raceOfSession(raceSession(['A', 'B', 'C', 'D'], 1, [[20, 10, -10, -20], [0, 10, 0, -10], [20, 10, -10, -20]]));
  eq(r.people.slice(0, 2).map(p => p.ranks[2]), [1, 1]);
  eq(r.swaps, 0);
});
test('推移: 大逆転と独走', () => {
  const up = L.raceOfSession(raceSession(['A', 'B', 'C', 'D'], 1, [[-30, 30, 10, -10], [60, -40, -10, -10]])).notes;
  const c = up.find(x => x.en === 'COMEBACK'); eq([c.ja, c.who, c.value, c.note], ['大逆転', 'A', '4位 → 1位', '第1試合のあとは -30.0pt']);
  const lead = L.raceOfSession(raceSession(['A', 'B', 'C', 'D'], 1, [[30, 10, -10, -30], [30, 10, -10, -30], [30, 10, -10, -30]])).notes;
  eq(lead.map(x => x.en), ['BEST GAME', 'WIRE TO WIRE', 'STREAK']);
});
test('推移: シーズンは途中から出た人と、試合が多いときのまとめ方。さいごは成績と同じ', () => {
  const g = [30, 10, -10, -30], day = 86400000, t0 = new Date(2027, 0, 5, 12).getTime(), season = { id: 'y2027', name: '2027年', members: null, from: '2027-01-01', to: '2027-12-31' };
  const few = L.raceOfSeason(L.seasonResult([raceSession(['E', 'A', 'B', 'C'], t0 + day, [g]), raceSession(['A', 'B', 'C', 'D'], t0, [g, g])], season));
  eq([few.unit, few.n, few.labels[0], few.labels[2]], ['試合', 3, '1/5 第1試合', '1/6 第1試合']);
  eq(few.people.find(p => p.name === 'E').vals, [null, null, null, 30]);
  const list = [0, 1, 2].map(k => raceSession(k % 2 ? ['D', 'A', 'B', 'C'] : ['A', 'B', 'C', 'D'], t0 + k * day, Array.from({ length: 6 }, () => g)));
  const res = L.seasonResult(list, season), many = L.raceOfSeason(res);
  eq([many.unit, many.n, many.games, many.labels], ['回', 3, 18, ['1/5', '1/6', '1/7']]);
  res.stats.forEach(x => { const p = many.people.find(q => q.key === x.key); eq([p.vals[3], p.ranks[3], p.tops], [x.total, x.rank, x.rankCounts[0]]); });
});

/* ---------- 動画（video.js の MP4） ---------- */
function loadVideo() {
  const win = { MJUI: {}, MJImage: { kit: {} } };
  const ctx = vm.createContext({ window: win, Math, Uint8Array, DataView, Array, String, Error });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'video.js'), 'utf8'), ctx, { filename: 'video.js' });
  return win.MJVideo;
}
// 箱（box）の一覧。中に箱が入るものは、たどって開く
function boxes(buf, from, to, out) {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.length);
  for (let i = from; i < to;) {
    const n = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8);
    if (n < 8 || i + n > to) throw new Error(`${type} の長さがおかしい: ${n}`);
    const at = i + 8;
    out[type] = { at, end: i + n, u32: k => b.readUInt32BE(at + k * 4) };
    if (['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts'].indexOf(type) >= 0) boxes(buf, i + 8, i + n, out);
    i += n;
  }
  return out;
}
const vframe = (n, key, pts) => ({ data: Uint8Array.from({ length: n }, () => 7), key, pts });
test('動画: MP4 の目次が、映像の位置と長さに合っている', () => {
  const out = loadVideo().mux({ w: 1080, h: 1920, fps: 30, avcC: [1, 100, 0, 40], frames: [vframe(50, true, 0), vframe(20, false, 1), vframe(30, true, 2)] });
  const b = boxes(out, 0, out.length, {});
  eq(b.stco.u32(2), b.mdat.at);
  eq(b.mdat.end - b.mdat.at, 100);
  eq([b.stsz.u32(2), b.stsz.u32(3), b.stsz.u32(4), b.stsz.u32(5)], [3, 50, 20, 30]);
  eq([b.stss.u32(1), b.stss.u32(2), b.stss.u32(3)], [2, 1, 3]);
  eq([b.stts.u32(2), b.stts.u32(3) * 30], [3, b.mdhd.u32(3)]);
  ok(!b.ctts && !b.elst);
  ok(b.moov.at < b.mdat.at, '目次が先');
});
test('動画: 音（snd の曲）を読んで、映像の長さに合わせて入れる', () => {
  const V = loadVideo(), win = { MJUI: {} };
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'show.js'), 'utf8'), vm.createContext({ window: win, Math, Array, Object }), { filename: 'show.js' });
  [['game', 3], ['season', 5]].forEach(([kind, most]) => {   // most: 1位のほかに、いちばん多く出す人数
    const T = win.MJShow.timelineOf(kind, most), name = T.track, sec = T.end;
    ok(T.off < T.list && T.list < T.rows[most - 1] && T.rows[1] < T.rows[0] && T.rows[0] < T.blade && T.blade < T.champ && T.champ < T.done && T.done < T.end, '進む順');
    const a = V.readAac(new Uint8Array(fs.readFileSync(path.join(ROOT, 'snd', name + '.m4a'))));
    eq(a.scale, 48000);
    ok(a.frames.length * 1024 / a.scale >= sec, `${name} が演出より短い`);
    const n = 45, out = V.mux({ w: 1080, h: 1920, fps: 30, avcC: [1], audio: a, frames: Array.from({ length: n }, (_, i) => vframe(10, i === 0, i)) });
    const b = boxes(out, 0, out.length, {});   // 同じ名前の箱は、あとの音のほうが残る
    const count = Math.ceil((1.5 * 48000 + a.delay) / 1024);
    eq([b.stsz.u32(2), b.stco.u32(1), b.stsc.u32(3) + b.stsc.u32(6)], [count, 2, count]);
    eq(b.stco.u32(2), b.mdat.at + 30 * 10);   // 1秒分の映像（30コマ）のうしろに、1秒分の音
    eq(Array.from(out.slice(b.stco.u32(2), b.stco.u32(2) + 20)), Array.from(a.frames[0].slice(0, 20)));
  });
});
test('動画: 完全版の曲も、演出より長い', () => {
  const src = fs.readFileSync(path.join(ROOT, 'full.js'), 'utf8');
  ['full', 'settle'].forEach(name => {
    const end = Number(new RegExp(` END = \\{.*${name}: ([\\d.]+)`).exec(src)[1]), a = loadVideo().readAac(new Uint8Array(fs.readFileSync(path.join(ROOT, 'snd', name + '.m4a'))));
    ok(end > 20 && (a.frames.length * 1024 - a.delay) / a.scale >= end, `${name}: ${a.frames.length * 1024 / a.scale} / ${end}`);
  });
});
test('動画: 見せる順と詰める順がちがうとき、ずれを書く', () => {
  const out = loadVideo().mux({ w: 1080, h: 1920, fps: 30, avcC: [1], frames: [vframe(5, true, 0), vframe(5, false, 2), vframe(5, false, 1)] });
  const b = boxes(out, 0, out.length, {});
  eq([0, 1, 2].map(i => b.ctts.u32(3 + i * 2) / 512), [1, 2, 0]);   // 0, +1, -1 を、全体で1コマうしろへ
  eq(b.elst.u32(3), 512);
  eq(b.stco.u32(2), b.mdat.at);
});

test('sw.js: 一覧のファイルがすべてあり、画像と音もすべて入っている', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const files = sw.slice(sw.indexOf('['), sw.indexOf(']')).match(/'\.\/[^']+'/g).map(x => x.slice(3, -1));
  files.forEach(f => ok(fs.existsSync(path.join(ROOT, f)), f));
  ['img', 'snd'].forEach(dir => fs.readdirSync(path.join(ROOT, dir)).forEach(f => ok(files.indexOf(dir + '/' + f) >= 0, f)));
});

console.log(failures.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
