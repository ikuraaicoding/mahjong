'use strict';
/* =========================================
   純粋な計算ロジック（画面に依存しない）
   index.html と テスト の両方から読み込む
========================================= */

const MJ_PRESETS = [
  { id: 'std1030', name: '10-30 (オカあり)', start: 25000, ret: 30000, uma: [30, 10, -10, -30] },
  { id: 'std510',  name: '5-10 (オカあり)',  start: 25000, ret: 30000, uma: [10, 5, -5, -10] },
  { id: 'std1020', name: '10-20 (オカあり)', start: 25000, ret: 30000, uma: [20, 10, -10, -20] },
  { id: 'flat1030', name: '10-30 (オカなし)', start: 25000, ret: 25000, uma: [30, 10, -10, -30] },
  { id: 'flat1020', name: '10-20 (オカなし)', start: 25000, ret: 25000, uma: [20, 10, -10, -20] },
  { id: 'flat510', name: '5-10 (オカなし)',  start: 25000, ret: 25000, uma: [10, 5, -5, -10] },
  { id: 'custom',  name: 'カスタム' }
];

/* ---------- ルールの追加の決まり（どちらも省略 = これまでどおり） ----------
   round: 終局時の持ち点を 1,000点単位にまるめてから計算する（マイナスの持ち点は絶対値でまるめる）
          トップは、ほかの3人の合計から決まる（まるめた端数はトップが引き受ける）
   tie:   'seat' = 同点のとき、席順（P1→P4。P1 が起家）が前の人を上の順位にする。省略 = 順位点を山分け */
const ROUND_MODES = [
  { id: '',     name: 'そのまま（0.1pt単位）' },
  { id: '56',   name: '五捨六入' },
  { id: '45',   name: '四捨五入' },
  { id: 'down', name: '切り捨て' },
  { id: 'up',   name: '切り上げ' }
];
const TIE_MODES = [
  { id: '',     name: '順位点を山分け' },
  { id: 'seat', name: '起家に近い人が上' }
];
const ROUND_IDS = ['56', '45', 'down', 'up'];

function roundScore(s, mode) {
  if (ROUND_IDS.indexOf(mode) < 0) return s;
  const a = Math.abs(s);
  let r;
  if (mode === '56') r = Math.floor((a + 400) / 1000) * 1000;        // 100の位が5までは切り捨て、6からは切り上げ
  else if (mode === '45') r = Math.floor((a + 500) / 1000) * 1000;   // 4までは切り捨て、5からは切り上げ
  else if (mode === 'down') r = Math.floor(a / 1000) * 1000;
  else r = Math.ceil(a / 1000) * 1000;
  return s < 0 ? -r : r;
}

/* ---------- 数値・表示ヘルパー ---------- */
function round1(x) { return Math.round(x * 10) / 10; }
function toTenths(x) { return Math.round(x * 10); }

// 空欄・数値でない場合だけ既定値にする（0 は 0 のまま）
function numOr(v, def) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : def;
}

// +12.5 / -3 / 0
function fmtPt(x) {
  const r = round1(x);
  return (r > 0 ? '+' : '') + String(r);
}

// 小数1桁そろえ: +12.5 / -3.0 / 0.0
function fmtPt1(x) {
  const r = round1(x);
  const t = Math.abs(r).toFixed(1);
  return r > 0 ? '+' + t : (r < 0 ? '-' + t : '0.0');
}

// 41,300 / -1,200
function fmtScore(n) {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

// 画面の onclick に埋め込む値なので、読み込んだデータの id は英数字・_・- だけを許可する
function safeId(v) {
  const s = String(v == null ? '' : v);
  return /^[A-Za-z0-9_-]{1,40}$/.test(s) ? s : newId();
}

function displayName(n, i) {
  const t = String(n == null ? '' : n).trim();
  return t !== '' ? t : `P${i + 1}`;
}

// 同じ人とみなすための名前の正規化（全角半角・大小文字・空白の違いを無視）
function nameKey(n) {
  return String(n == null ? '' : n).normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '');
}

/* ---------- 順位点つき精算 ----------
   scores: 4人の持ち点（整数） / rule: { start, ret, uma[4], round?, tie? }
   オカは (返し点-持ち点)×4 を1位に加算。同点は順位点を平均して分け合う（tie:'seat' なら席順で上下を決める）。
   0.1pt 未満の端数（round のときは 1pt 未満）は、合計が必ず 0 になるよう 1位 に寄せる。 */
function calcRankPoints(scores, rule) {
  const { start, ret, uma } = rule;
  if (!Array.isArray(scores) || scores.length !== 4 || scores.some(s => !Number.isFinite(s))) {
    return { ok: false, error: '点数が正しく入力されていません' };
  }
  const total = scores.reduce((a, b) => a + b, 0);
  if (total !== start * 4) {
    return { ok: false, error: `合計点が ${start * 4} 点になりません（現在 ${total} 点）` };
  }
  if (!Array.isArray(uma) || uma.length !== 4 || toTenths(uma.reduce((a, b) => a + b, 0)) !== 0) {
    return { ok: false, error: 'ウマの合計が 0 になりません' };
  }

  const oka = (ret - start) * 4 / 1000;
  const bonus = uma.map((u, i) => (i === 0 ? u + oka : u));
  const order = [0, 1, 2, 3].sort((a, b) => scores[b] - scores[a] || a - b);
  const rank = [0, 0, 0, 0];
  const avg = [0, 0, 0, 0];

  if (rule.tie === 'seat') {
    // 同点なら P1 に近い人（起家に近い人）が上。順位はかならず 1〜4 に分かれる
    order.forEach((p, k) => { rank[p] = k + 1; avg[p] = bonus[k]; });
  } else {
    let pos = 0;
    while (pos < 4) {
      let end = pos + 1;
      while (end < 4 && scores[order[end]] === scores[order[pos]]) end++;
      let sum = 0;
      for (let k = pos; k < end; k++) sum += bonus[k];
      const a = sum / (end - pos);
      for (let k = pos; k < end; k++) { rank[order[k]] = pos + 1; avg[order[k]] = a; }
      pos = end;
    }
  }

  const base = scores.map(s => roundScore(s, rule.round));
  const tenths = [0, 1, 2, 3].map(i => Math.round((base[i] - ret) / 100 + avg[i] * 10));
  const residual = -tenths.reduce((a, b) => a + b, 0);
  tenths[order[0]] += residual;

  return {
    ok: true,
    players: scores.map((s, i) => ({ index: i, score: s, rank: rank[i], pt: tenths[i] / 10 }))
  };
}

/* ---------- 入力中の持ち点から、記録前の見込みを出す ----------
   inputs: 文字列4つ（'' は未入力, '-' 単独も未入力扱い）
   空欄がちょうど1人なら、その人は「4人で持ち点×4」になるよう自動で埋める */
function parseScoreInput(s) {
  if (s === '' || s === '-' || s == null) return null;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
}

function draftGame(inputs, rule) {
  const vals = inputs.map(parseScoreInput);
  const total = rule.start * 4;
  if (inputs.some(s => s === '-')) {
    return { complete: false, scores: vals, autoIndex: -1, filled: vals.filter(v => v !== null).length, message: '数字を入れてね（マイナスの点数のときは先に－を押しています）' };
  }
  const empty = [0, 1, 2, 3].filter(i => vals[i] === null);
  const scores = vals.slice();
  let autoIndex = -1;

  if (empty.length === 1) {
    autoIndex = empty[0];
    const others = [0, 1, 2, 3].filter(i => i !== autoIndex).reduce((a, i) => a + vals[i], 0);
    scores[autoIndex] = total - others;
  }
  if (empty.length > 1) {
    return { complete: false, scores, autoIndex, filled: 4 - empty.length, message: `あと ${empty.length - 1} 人ぶんの持ち点を入れてね` };
  }

  const sum = scores.reduce((a, b) => a + b, 0);
  if (sum !== total) {
    const diff = sum - total;
    return { complete: false, scores, autoIndex, filled: 4, diff, message: `合計が ${fmtScore(Math.abs(diff))} 点${diff > 0 ? '多い' : '足りない'}よ（4人で ${fmtScore(total)} 点になるように）` };
  }
  const result = calcRankPoints(scores, rule);
  if (!result.ok) return { complete: false, scores, autoIndex, filled: 4, message: result.error };
  return { complete: true, scores, autoIndex, filled: 4, result, warn: scoreWarning(scores, rule) };
}

// 記録はできるが、入力ミスかもしれない点数（麻雀の点数はかならず100点単位）
function scoreWarning(scores, rule) {
  const odd = [0, 1, 2, 3].filter(i => scores[i] % 100 !== 0);
  if (odd.length) return { seats: odd, message: '100点単位になっていない点数があります。打ち間違いがないか確かめてね' };
  const big = [0, 1, 2, 3].filter(i => Math.abs(scores[i]) > rule.start * 4);
  if (big.length) return { seats: big, message: '点数が大きすぎるかも。打ち間違いがないか確かめてね' };
  return null;
}

/* ---------- 受け渡しの組み合わせ ----------
   entries: [{ name, pt }] （0.1pt 単位の整数で計算するので誤差が出ない） */
function calcTransfers(entries) {
  const debtors = entries.filter(e => toTenths(e.pt) < 0)
    .map(e => ({ name: e.name, t: -toTenths(e.pt) })).sort((a, b) => b.t - a.t);
  const creditors = entries.filter(e => toTenths(e.pt) > 0)
    .map(e => ({ name: e.name, t: toTenths(e.pt) })).sort((a, b) => b.t - a.t);
  const transfers = [];
  let d = 0, c = 0;
  while (d < debtors.length && c < creditors.length) {
    const pay = Math.min(debtors[d].t, creditors[c].t);
    if (pay > 0) transfers.push({ from: debtors[d].name, to: creditors[c].name, pt: pay / 10 });
    debtors[d].t -= pay; creditors[c].t -= pay;
    if (debtors[d].t === 0) d++;
    if (creditors[c].t === 0) c++;
  }
  return transfers;
}

// 精算の文章（LINEなどに貼る用）。entries: [{ name, pt }]
function buildSettlementText(title, entries) {
  const lines = [`【${title || '対局'}】ポイントの精算`, ''];
  entries.forEach(e => lines.push(`${e.name}  ${fmtPt1(e.pt)}pt`));
  lines.push('');
  const transfers = calcTransfers(entries);
  if (!transfers.length) lines.push('受け渡しはありません');
  else transfers.forEach(t => lines.push(`${t.from} → ${t.to}  ${t.pt.toFixed(1)}pt`));
  return lines.join('\n');
}

/* =========================================
   対局（セッション）データ
   session = { id, title, startedAt, endedAt, dateText, names[4],
               games: [{ id, at, scores[4]|null, pts[4], ranks[4], rule|null, log? }] }
   log: 点棒モードで1局ずつ記録した試合だけ（hand.js の tbCleanLog の形）
========================================= */

// 1試合の中での順位（同点は同順位）
function rankOf(pts, i) {
  return 1 + pts.filter(p => toTenths(p) > toTenths(pts[i])).length;
}
function gameRanks(pts) { return pts.map((_, i) => rankOf(pts, i)); }

const isNum = v => typeof v === 'number' && Number.isFinite(v);

function sanitizeRule(r) {
  if (!r || typeof r !== 'object') return null;
  if (!isNum(r.start) || !isNum(r.ret) || !Array.isArray(r.uma) || r.uma.length !== 4 || !r.uma.every(isNum)) return null;
  const out = { start: r.start, ret: r.ret, uma: r.uma.slice() };
  if (ROUND_IDS.indexOf(r.round) >= 0) out.round = r.round;
  if (r.tie === 'seat') out.tie = 'seat';
  return out;
}
// 検査ずみのルールの写し（省略されている決まりは書かない）
function copyRule(r) {
  const out = { start: r.start, ret: r.ret, uma: r.uma.slice() };
  if (r.round) out.round = r.round;
  if (r.tie) out.tie = r.tie;
  return out;
}
// round / tie を使っているか（オンライン同期で、古い版の参加者にもポイントが正しく見えるようにするため）
function ruleHasExt(r) { return !!(r && (r.round || r.tie)); }
function presetOf(rule) {
  return MJ_PRESETS.find(x => x.id !== 'custom' && x.start === rule.start && x.ret === rule.ret && x.uma.every((u, i) => u === rule.uma[i])) || null;
}
function umaText(u) { return (u[0] === -u[3] && u[1] === -u[2]) ? `${u[1]}-${u[0]}` : u.join('/'); }
// 画面に出すルールの名前: 10-30 (オカあり)・五捨六入
function ruleLabel(rule) {
  const p = presetOf(rule);
  let s = p ? p.name : `${umaText(rule.uma)}・${fmtScore(rule.start)}点持ち${fmtScore(rule.ret)}点返し`;
  const rd = ROUND_MODES.find(m => m.id && m.id === rule.round);
  if (rd) s += '・' + rd.name;
  if (rule.tie === 'seat') s += '・同点は起家優先';
  return s;
}

function sanitizeGame(g) {
  if (!g || typeof g !== 'object') return null;
  if (!Array.isArray(g.pts) || g.pts.length !== 4 || !g.pts.every(isNum)) return null;
  if (toTenths(g.pts.reduce((a, b) => a + b, 0)) !== 0) return null;
  const scores = (Array.isArray(g.scores) && g.scores.length === 4 && g.scores.every(isNum)) ? g.scores.slice() : null;
  const pts = g.pts.map(round1);
  const ranks = (Array.isArray(g.ranks) && g.ranks.length === 4 && g.ranks.every(r => Number.isInteger(r) && r >= 1 && r <= 4)) ? g.ranks.slice() : gameRanks(pts);
  const out = { id: safeId(g.id), at: isNum(g.at) ? g.at : null, scores, pts, ranks, rule: sanitizeRule(g.rule) };
  // 点棒モードで記録した試合は、局ごとの記録も残す（中身は hand.js で検査する）
  if (g.log !== undefined && g.log !== null) {
    const log = typeof tbCleanLog === 'function' ? tbCleanLog(g.log) : null;
    if (log) out.log = log;
  }
  return out;
}

function sanitizeSession(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.names) || s.names.length !== 4 || !Array.isArray(s.games)) return null;
  const games = s.games.map(sanitizeGame);
  if (games.some(g => g === null)) return null;
  return {
    id: safeId(s.id),
    title: String(s.title || ''),
    startedAt: isNum(s.startedAt) ? s.startedAt : null,
    endedAt: isNum(s.endedAt) ? s.endedAt : null,
    dateText: s.dateText ? String(s.dateText) : '',
    names: s.names.map(n => String(n == null ? '' : n)),
    games
  };
}

function newSession(names) {
  return { id: newId(), title: '', startedAt: Date.now(), endedAt: null, dateText: '', names: (names || ['', '', '', '']).slice(0, 4), games: [] };
}

/* ---------- 旧バージョン(v1/v2)のデータ変換 ---------- */
function isValidScores(scores) {
  return Array.isArray(scores) && scores.length === 4 &&
    scores.every(a => Array.isArray(a) && a.every(n => isNum(n))) &&
    scores.every(a => a.length === scores[0].length);
}

function isValidArchive(a) {
  return !!a && typeof a === 'object' && isValidScores(a.scores) &&
    Array.isArray(a.names) && a.names.length === 4;
}

function gamesFromScoreArrays(scores, rule) {
  const n = scores[0].length;
  const games = [];
  for (let g = 0; g < n; g++) {
    const pts = [0, 1, 2, 3].map(i => round1(scores[i][g]));
    games.push({ id: newId(), at: null, scores: null, pts, ranks: gameRanks(pts), rule: rule || null });
  }
  return games;
}

function sessionFromLegacy(a) {
  if (!isValidArchive(a)) return null;
  return sanitizeSession({
    id: newId(), title: a.title || '', dateText: a.date || '',
    names: a.names.map(String), games: gamesFromScoreArrays(a.scores)
  });
}

/* ---------- 集計・グラフ用 ---------- */
// 同じ内容の対局か（取り込み時の重複判定用）
function sessionKey(s) {
  return JSON.stringify([s.names.map(nameKey), s.games.map(g => g.pts)]);
}

function sessionTotals(s) {
  return [0, 1, 2, 3].map(i => round1(s.games.reduce((a, g) => a + g.pts[i], 0)));
}

// 各プレイヤーの累計ポイントの推移（0 から始まる）
function cumulativeSeries(s) {
  return [0, 1, 2, 3].map(i => {
    let acc = 0;
    return [0].concat(s.games.map(g => (acc = round1(acc + g.pts[i]))));
  });
}

// 1つの対局の、席ごとの成績
function sessionSummary(s) {
  return [0, 1, 2, 3].map(i => {
    const ranks = s.games.map(g => g.ranks[i]);
    const counts = [1, 2, 3, 4].map(r => ranks.filter(x => x === r).length);
    return {
      name: displayName(s.names[i], i),
      total: round1(s.games.reduce((a, g) => a + g.pts[i], 0)),
      games: s.games.length,
      avgRank: s.games.length ? ranks.reduce((a, b) => a + b, 0) / s.games.length : 0,
      rankCounts: counts
    };
  });
}

/* ---------- 繰越ポイント（過去の累計） ----------
   carry = [{ id, name, pt, games }]  名前ごとに1件（表記ゆれは同じ人） */
function sanitizeCarry(arr) {
  if (!Array.isArray(arr)) return [];
  const map = new Map();
  arr.forEach(c => {
    if (!c || typeof c !== 'object') return;
    const name = String(c.name == null ? '' : c.name).trim().slice(0, 20);
    if (name === '' || !isNum(c.pt)) return;
    const games = (Number.isInteger(c.games) && c.games >= 0 && c.games <= 100000) ? c.games : 0;
    map.set(nameKey(name), { id: safeId(c.id), name, pt: round1(c.pt), games });
  });
  return Array.from(map.values());
}

// 同じ名前があれば上書き、なければ追加（新しい配列を返す）
function upsertCarry(list, name, pt, games) {
  const key = nameKey(name);
  const rest = list.filter(c => nameKey(c.name) !== key);
  const old = list.find(c => nameKey(c.name) === key);
  return sanitizeCarry(rest.concat([{ id: old ? old.id : newId(), name, pt, games }]));
}

// メモ貼り付け用: 「名前 +120」「名前：-45pt」のような行を読み取る
function parseCarryText(text) {
  const entries = [], errors = [], skipped = [];
  const seen = new Map();
  String(text == null ? '' : text).split(/\r?\n/).forEach((raw, idx) => {
    const line = raw.normalize('NFKC').replace(/[−–—]/g, '-').trim();
    if (line === '') return;
    const m = line.match(/^(.*?)[\s:：,、=]*([+-]?\d[\d,]*(?:\.\d+)?)\s*(?:pt|ポイント|P|点)?\s*$/i);
    const name = m ? m[1].replace(/^[・•●■□◆▶▷]+/, '').trim() : '';
    if (!m || name === '') { errors.push({ line: idx + 1, text: raw.trim() }); return; }
    if (/^(合計|総計|計|total|sum)$/i.test(name)) { skipped.push(raw.trim()); return; }
    const pt = round1(parseFloat(m[2].replace(/,/g, '')));
    if (!Number.isFinite(pt)) { errors.push({ line: idx + 1, text: raw.trim() }); return; }
    const key = nameKey(name);
    if (seen.has(key)) entries[seen.get(key)] = { name, pt };   // 同じ名前が複数あれば、あとの行を採用
    else { seen.set(key, entries.length); entries.push({ name, pt }); }
  });
  return { entries, errors, skipped };
}

// 名前ごと（表記ゆれは同じ人として）に、全対局をまたいで集計
// carry を渡すと、繰越ポイントを通算ptに足す（順位などの集計には含めない）
function calcStats(sessions, carry) {
  const map = new Map();
  const ensure = (key, name) => {
    if (!map.has(key)) map.set(key, { key, name, games: 0, total: 0, gameTotal: 0, rankSum: 0, rankCounts: [0, 0, 0, 0], best: -Infinity, worst: Infinity, sessions: new Set(), carryPt: 0, carryGames: 0 });
    return map.get(key);
  };
  (carry || []).forEach(c => {
    const st = ensure(nameKey(c.name), c.name);
    st.carryPt = c.pt; st.carryGames = c.games; st.total = round1(st.total + c.pt);
  });
  sessions.forEach(s => {
    s.games.forEach(g => {
      for (let i = 0; i < 4; i++) {
        const key = nameKey(displayName(s.names[i], i));
        const st = ensure(key, displayName(s.names[i], i));
        st.games++; st.total = round1(st.total + g.pts[i]); st.gameTotal = round1(st.gameTotal + g.pts[i]);
        st.rankSum += g.ranks[i]; st.rankCounts[g.ranks[i] - 1]++;
        st.best = Math.max(st.best, g.pts[i]); st.worst = Math.min(st.worst, g.pts[i]);
        st.sessions.add(s.id);
      }
    });
  });
  return Array.from(map.values())
    .map(st => ({
      key: st.key, name: st.name, games: st.games, total: st.total, rankCounts: st.rankCounts,
      avgRank: st.games ? st.rankSum / st.games : 0,
      avgPt: st.games ? st.gameTotal / st.games : 0,
      topRate: st.games ? st.rankCounts[0] / st.games : 0,
      top2Rate: st.games ? (st.rankCounts[0] + st.rankCounts[1]) / st.games : 0,
      lastRate: st.games ? st.rankCounts[3] / st.games : 0,
      best: st.games ? st.best : null, worst: st.games ? st.worst : null, sessionCount: st.sessions.size,
      carryPt: st.carryPt, carryGames: st.carryGames
    }))
    .sort((a, b) => b.total - a.total || b.games - a.games);
}

/* ---------- 日時と期間 ---------- */
// 旧バージョンの日付（"2024/05/03 21:40" など）を読む。読めなければ null
function parseDateText(t) {
  const m = /(\d{4})\D(\d{1,2})\D(\d{1,2})(?:\D+(\d{1,2}):(\d{2}))?/.exec(String(t == null ? '' : t));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0);
  return isNaN(d.getTime()) ? null : d.getTime();
}
// 対局の日時: 終えた時刻 → 最後の試合の時刻 → 始めた時刻 → 旧データの日付。分からなければ null
function sessionTime(s) {
  if (isNum(s.endedAt)) return s.endedAt;
  for (let i = s.games.length - 1; i >= 0; i--) if (isNum(s.games[i].at)) return s.games[i].at;
  if (isNum(s.startedAt)) return s.startedAt;
  return parseDateText(s.dateText);
}
function gameTime(s, g) { return isNum(g.at) ? g.at : sessionTime(s); }
// 古い順に並べる（日時の分からない対局は先頭）
function chronological(sessions) {
  return sessions.map((s, i) => ({ s, i, t: sessionTime(s) })).sort((a, b) => (a.t || 0) - (b.t || 0) || b.i - a.i).map(x => x.s);
}
// 今月の範囲 [from, to)
function monthBounds(now) {
  const d = new Date(now == null ? Date.now() : now);
  return { from: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), to: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() };
}
// 期間内の試合だけを残した対局の一覧（日時の分からない試合は入れない）
function sessionsInRange(sessions, range) {
  if (!range) return sessions;
  return sessions.map(s => {
    const games = s.games.filter(g => { const t = gameTime(s, g); return t != null && t >= range.from && t < range.to; });
    return games.length ? Object.assign({}, s, { games }) : null;
  }).filter(Boolean);
}

/* ---------- シーズン ----------
   season = { id, name, members[4], from, to }
     members: 4人の名前（表記ゆれは同じ人）。この4人がそろった卓の試合だけを数える（席順は問わない）
     from / to: 'YYYY-MM-DD'（to の日も入る。'' は「決めない」）
   1年ごとの全員の結果も yearSeason(年) で同じ形にする（members は null = だれが入っていてもよい）。
   試合ごとの日時で分けるので、期間を決めたシーズンには日時の分からない試合は入らない。繰越ポイントはどれにも入らない */
const SEASON_NAME_MAX = 24, SEASON_LIMIT = 200;
// 'YYYY-MM-DD' の日の 0:00（add 日あと）。正しい日付でなければ null
function dayTime(v, add) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof v === 'string' ? v : '');
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return null;
  return new Date(+m[1], +m[2] - 1, +m[3] + (add || 0)).getTime();
}
function sanitizeSeason(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.members) || o.members.length !== 4) return null;
  const members = o.members.map(n => String(n == null ? '' : n).trim().slice(0, 20));
  if (members.some(n => n === '') || new Set(members.map(nameKey)).size !== 4) return null;
  const name = String(o.name == null ? '' : o.name).trim().slice(0, SEASON_NAME_MAX);
  if (name === '') return null;
  let from = dayTime(o.from) === null ? '' : o.from, to = dayTime(o.to) === null ? '' : o.to;
  if (from && to && from > to) { const x = from; from = to; to = x; }
  return { id: safeId(o.id), name, members, from, to };
}
function sanitizeSeasons(arr) {
  const seen = new Set();
  return (Array.isArray(arr) ? arr : []).map(sanitizeSeason).filter(s => s && !seen.has(s.id) && seen.add(s.id)).slice(0, SEASON_LIMIT);
}
// 同じ内容のシーズンか（取り込み時の重複判定用）
function seasonKey(s) { return JSON.stringify([s.name, s.members.map(nameKey).sort(), s.from, s.to]); }

function seasonOf(ms) {
  const y = isNum(ms) ? new Date(ms).getFullYear() : NaN;
  return Number.isFinite(y) ? y : null;
}
function yearSeason(year) { return { id: 'y' + year, name: `${year}年（全員）`, members: null, from: `${year}-01-01`, to: `${year}-12-31` }; }
// 試合のある年（新しい順）と、日時が分からず年ごとの結果に入らない試合の数
function seasonYears(sessions) {
  const set = new Set();
  let undated = 0;
  sessions.forEach(s => s.games.forEach(g => { const y = seasonOf(gameTime(s, g)); if (y === null) undated++; else set.add(y); }));
  return { years: Array.from(set).sort((a, b) => b - a), undated };
}
function seasonRange(s) {
  if (!s.from && !s.to) return null;
  return { from: s.from ? dayTime(s.from) : -Infinity, to: s.to ? dayTime(s.to, 1) : Infinity };
}
function seasonEnded(s, now) { return !!s.to && dayTime(s.to, 1) <= (now == null ? Date.now() : now); }
// 期間の文字: 2026/1/1〜12/31
function seasonPeriod(s) {
  const f = (v, y) => { const p = v.split('-').map(Number); return (y ? p[0] + '/' : '') + p[1] + '/' + p[2]; };
  if (!s.from && !s.to) return '期間の指定なし';
  return (s.from ? f(s.from, true) : '') + '〜' + (s.to ? f(s.to, !s.from || s.from.slice(0, 4) !== s.to.slice(0, 4)) : '');
}
// シーズンに入る試合だけを残した対局の一覧
function seasonSessions(sessions, season) {
  let list = sessions;
  if (season.members) {
    const want = season.members.map(nameKey).sort().join('\n');
    list = sessions.filter(s => s.names.map((n, i) => nameKey(displayName(n, i))).sort().join('\n') === want);
  }
  return sessionsInRange(list, seasonRange(season)).filter(s => s.games.length);
}
// 1シーズンの結果。stats は calcStats の並び（rank つき。同点は同順位）/ top は首位の人（同点なら複数）
function seasonResult(sessions, season) {
  const list = seasonSessions(sessions, season);
  const stats = calcStats(list), totals = stats.map(x => x.total);
  stats.forEach((x, i) => {
    x.rank = rankOf(totals, i);
    const m = (season.members || []).find(n => nameKey(n) === x.key);
    if (m) x.name = m;   // シーズンで決めた書き方の名前で出す
  });
  return { season, sessions: list, games: list.reduce((a, s) => a + s.games.length, 0), stats, top: stats.filter(x => x.rank === 1) };
}
// シーズンの結果の文章（LINEなどに貼る用）
function buildSeasonText(r, ended) {
  return [`【${r.season.name}】${ended ? '最終結果' : '途中経過'}`, `${r.games}試合・${r.sessions.length}回の対局`, '']
    .concat(r.stats.map(x => `${x.rank}位 ${x.name}  ${fmtPt1(x.total)}pt（${x.games}試合・平均${x.avgRank.toFixed(2)}位）`)).join('\n');
}

/* ---------- 推移の発表（完全版の結果発表と動画）に使う形 ----------
   games: 古い順の試合 [{ label, rows: [{ key, name, pt, rank, score }] }]
   steps: 推移の1目もり = 試合のまとまり（1試合ずつ、または対局ごと） / unit: 目もりの呼び名
   返り値 { unit, n, games: 試合数, labels, people: [{ key, name, vals, ranks, tops, last, played }], swaps: 首位が替わった回数, swapAt: さいごに替わった目もり, notes }
     vals[k] / ranks[k] = k 目もりまでの累計と順位（まだ出ていない人は null。k=0 は始まる前） */
function raceOf(games, steps, unit) {
  const people = [], at = new Map();
  games.forEach(g => g.rows.forEach(r => {
    if (at.has(r.key)) return;
    at.set(r.key, people.length); people.push({ key: r.key, name: r.name, vals: [], ranks: [], tops: 0, last: 0, played: [] });
  }));
  games.forEach(g => g.rows.forEach(r => {
    const p = people[at.get(r.key)];
    p.played.push({ label: g.label, pt: r.pt, rank: r.rank, score: r.score });
    if (r.rank === 1) p.tops++;
    if (r.rank === 4) p.last++;
  }));
  const sums = people.map(() => 0), seen = people.map(() => false), first = new Set(steps.length ? steps[0].flatMap(g => g.rows.map(r => r.key)) : []);
  people.forEach(p => { p.vals.push(first.has(p.key) ? 0 : null); p.ranks.push(null); });
  steps.forEach(st => {
    st.forEach(g => g.rows.forEach(r => { const i = at.get(r.key); sums[i] = round1(sums[i] + r.pt); seen[i] = true; }));
    const live = sums.filter((_, i) => seen[i]);
    people.forEach((p, i) => { p.vals.push(seen[i] ? sums[i] : null); p.ranks.push(seen[i] ? 1 + live.filter(v => toTenths(v) > toTenths(sums[i])).length : null); });
  });
  // 首位の入れ替わり。同点で並んだだけのときは数えず、別の人がひとりで首位に立ったときに数える
  const n = steps.length;
  let swaps = 0, swapAt = 0, leader = -1;
  for (let k = 1; k <= n; k++) {
    const top = people.map((p, i) => (p.ranks[k] === 1 ? i : -1)).filter(i => i >= 0);
    if (top.length !== 1 || top[0] === leader) continue;
    if (leader >= 0) { swaps++; swapAt = k; }
    leader = top[0];
  }
  const race = { unit, n, games: games.length, labels: steps.map(st => st[0].label), people, swaps, swapAt, notes: [] };
  race.notes = raceNotes(race);
  return race;
}
function raceOfSession(s) {
  const games = s.games.map((g, k) => ({ label: `第${k + 1}試合`, rows: [0, 1, 2, 3].map(i => ({ key: String(i), name: displayName(s.names[i], i), pt: g.pts[i], rank: g.ranks[i], score: g.scores ? g.scores[i] : null })) }));
  const race = raceOf(games, games.map(g => [g]), '試合');
  race.labels = games.map(g => 'トップ ' + g.rows.filter(r => r.rank === 1).map(r => r.name).join('・'));
  return race;
}
// r = seasonResult の結果。試合が多いときは、対局ごとにまとめる
function raceOfSeason(r) {
  const names = new Map(r.stats.map(x => [x.key, x.name]));
  const rounds = chronological(r.sessions).map(s => {
    const t = sessionTime(s), d = isNum(t) ? new Date(t) : null, day = d ? `${d.getMonth() + 1}/${d.getDate()} ` : '';
    return s.games.map((g, k) => ({ label: `${day}第${k + 1}試合`, day: day.trim(), rows: [0, 1, 2, 3].map(i => { const key = nameKey(displayName(s.names[i], i)); return { key, name: names.get(key) || displayName(s.names[i], i), pt: g.pts[i], rank: g.ranks[i], score: g.scores ? g.scores[i] : null }; }) }));
  });
  const games = rounds.flat(), byRound = games.length > 16 && rounds.length > 2;
  const race = raceOf(games, byRound ? rounds : games.map(g => [g]), byRound ? '回' : '試合');
  if (byRound) race.labels = rounds.map(x => x[0].day);
  return race;
}
// 見どころ（多くて3つ）。{ en, ja, who: 名前か空, i: 誰か（people の番号。なければ -1）, value, note }
function raceNotes(race) {
  const { people, n, unit } = race, out = [], end = people.map(p => p.ranks[n]);
  const step = k => (unit === '回' ? `${k}回目の対局` : `第${k}試合`);
  const add = (en, ja, i, value, note) => out.push({ en, ja, i, who: i >= 0 ? people[i].name : '', value, note });
  const only = list => { const m = Math.max(...list), w = list.map((v, i) => (v === m ? i : -1)).filter(i => i >= 0); return { m, i: w.length === 1 ? w[0] : -1 }; };
  if (!people.length || !n) return out;
  let best = null;
  people.forEach((p, i) => p.played.forEach(g => { if (!best || g.pt > best.g.pt) best = { i, g }; }));
  add('BEST GAME', '最高の1試合', best.i, fmtPt1(best.g.pt), best.g.label + (best.g.score !== null ? ` ・ ${fmtScore(best.g.score)}点` : ''));
  // いちばん下がったところから、どれだけ上げたか
  let come = null;
  people.forEach((p, i) => {
    for (let k = 1; k < n; k++) {
      if (p.ranks[k] === null) continue;
      const up = p.ranks[k] - end[i];
      if (up >= 2 && (!come || up > come.up || (up === come.up && end[i] < end[come.i]))) come = { i, k, up };
    }
  });
  if (come) add('COMEBACK', end[come.i] === 1 ? '大逆転' : '巻き返し', come.i, `${people[come.i].ranks[come.k]}位 → ${end[come.i]}位`, `${step(come.k)}のあとは ${fmtPt1(people[come.i].vals[come.k])}pt`);
  const win = end.filter(x => x === 1).length === 1 ? end.indexOf(1) : -1;
  if (win >= 0 && n >= 3 && people[win].ranks.slice(1).every(x => x === 1)) add('WIRE TO WIRE', '独走', win, 'ずっと1位', 'いちども首位をゆずらず');
  if (race.swaps >= 2) add('LEAD CHANGE', '首位の入れ替わり', -1, `${race.swaps}回`, race.swapAt === n ? '最後の最後で決まった' : `最後に替わったのは${step(race.swapAt)}`);
  const runs = only(people.map(p => { let m = 0, c = 0; p.played.forEach(g => { c = g.rank === 1 ? c + 1 : 0; m = Math.max(m, c); }); return m; }));
  if (runs.i >= 0 && runs.m >= 2) add('STREAK', '連続トップ', runs.i, `${runs.m}連勝`, '');
  const most = only(people.map(p => p.tops));
  if (most.i >= 0 && most.m >= 2) add('MOST WINS', 'トップ最多', most.i, `${most.m}回`, `${people[most.i].played.length}試合のうち`);
  const safe = people.map((p, i) => (p.played.length >= 4 && p.last === 0 ? i : -1)).filter(i => i >= 0);
  if (safe.length === 1) add('NO LAST', '4着なし', safe[0], '0回', `${people[safe[0]].played.length}試合で4着が一度もない`);
  return out.slice(0, 3);
}

/* ---------- ひとりの成績のくわしい内容 ----------
   key: nameKey。対局を古い順にたどって、試合ごとの結果・推移・相手ごとの対戦成績を出す */
function playerDetail(sessions, key) {
  const games = [], sess = [], opp = new Map();
  let streak = 0, topStreak = 0;
  chronological(sessions).forEach(s => {
    const seats = [0, 1, 2, 3].filter(i => nameKey(displayName(s.names[i], i)) === key);
    if (!seats.length || !s.games.length) return;
    let tot = 0, n = 0;
    s.games.forEach((g, gi) => seats.forEach(i => {
      games.push({ pt: g.pts[i], rank: g.ranks[i], score: g.scores ? g.scores[i] : null, t: gameTime(s, g), sid: s.id, n: gi + 1 });
      tot += g.pts[i]; n++;
      streak = g.ranks[i] === 1 ? streak + 1 : 0; topStreak = Math.max(topStreak, streak);
      for (let j = 0; j < 4; j++) {
        if (j === i) continue;
        const name = displayName(s.names[j], j), k = nameKey(name);
        if (k === key) continue;
        if (!opp.has(k)) opp.set(k, { key: k, name, games: 0, win: 0, lose: 0, draw: 0, diff: 0 });
        const o = opp.get(k);
        o.games++; o.diff = round1(o.diff + g.pts[i] - g.pts[j]);
        if (g.ranks[i] < g.ranks[j]) o.win++; else if (g.ranks[i] > g.ranks[j]) o.lose++; else o.draw++;
      }
    }));
    sess.push({ id: s.id, title: s.title, t: sessionTime(s), total: round1(tot), games: n });
  });
  let acc = 0;
  const series = [0].concat(games.map(x => (acc = round1(acc + x.pt))));
  const opponents = Array.from(opp.values()).sort((a, b) => b.games - a.games || b.win - a.win);
  const best = sess.reduce((m, x) => (!m || x.total > m.total ? x : m), null);
  const worst = sess.reduce((m, x) => (!m || x.total < m.total ? x : m), null);
  return { games, series, sessions: sess, opponents, topStreak, best, worst };
}

/* ---------- ひとりひとりの分析 ----------
   試合ごとの持ち点と順位だけから出す（点棒モードの局の記録は使わない）。
   返り値: nameKey → { key, name, games, avgRank, topRate, lastRate,
     scored: 持ち点の残っている試合数, avgScore, topScore / lastScore: トップ・ラスのときの平均（なければ null）, busts: トビ（0点未満）, bigs: 4万点以上,
     close: { win, lose, rate, missTop: 僅差の2位, safeLast: 僅差でラスを逃れた3位 },
     scenes: { afterLast, afterTop, first, final } それぞれ { games, avgRank },
     with: 相手の nameKey → { games, avgRank, offGames, offRank }（同じ卓のとき と、いないとき）,
     total: ptの合計,
     places: [{ id, label, value, avg: 仲間の平均, rank, of }] 仲間内の順位, type, traits }
   last を渡すと、ひとりずつ、新しいほうから last 試合だけを数える */
const CLOSE_GAP = 3000, BIG_SCORE = 40000;
const ANALYSIS_MIN = 10;    // これより少ない人には、タイプと仲間内の順位を出さない
const ANALYSIS_ROUGH = 30;  // これより少ないうちは「参考」と添える
const RECENT_GAMES = 30;    // 「直近」の試合数
const CLOSE_MIN = 5;        // 接戦の勝率を仲間と比べるのに要る回数
const RANK_SD = Math.sqrt(1.25);   // 4人の実力が同じときの、1試合の順位のばらつき

// 名前ごとの、新しいほうから n 試合
function recentGames(sessions, n) {
  const keep = new Map();
  chronological(sessions).reverse().forEach(s => {
    const keys = new Set([0, 1, 2, 3].map(i => nameKey(displayName(s.names[i], i))));
    for (let k = s.games.length - 1; k >= 0; k--) keys.forEach(key => {
      if (!keep.has(key)) keep.set(key, new Set());
      if (keep.get(key).size < n) keep.get(key).add(s.games[k]);
    });
  });
  return keep;
}
function analyzePlayers(sessions, last) {
  const map = new Map(), keep = last ? recentGames(sessions, last) : null;
  const ensure = (key, name) => {
    if (!map.has(key)) map.set(key, { key, name, games: 0, total: 0, rankSum: 0, top: 0, last: 0, scored: 0, scoreSum: 0, topN: 0, topSum: 0, lastN: 0, lastSum: 0, busts: 0, bigs: 0, win: 0, lose: 0, missTop: 0, safeLast: 0, scenes: {}, opp: new Map() });
    return map.get(key);
  };
  const scene = (st, id, rank) => { const x = st.scenes[id] || (st.scenes[id] = { games: 0, sum: 0 }); x.games++; x.sum += rank; };
  sessions.forEach(s => {
    const names = [0, 1, 2, 3].map(i => displayName(s.names[i], i)), keys = names.map(nameKey), n = s.games.length;
    const closed = isNum(s.endedAt) || !!s.dateText;   // 進行中の対局には、まだ最終戦がない
    s.games.forEach((g, gi) => keys.forEach((key, i) => {
      if (keep && !keep.get(key).has(g)) return;
      const st = ensure(key, names[i]), rank = g.ranks[i];
      st.games++; st.rankSum += rank; st.total = round1(st.total + g.pts[i]);
      if (rank === 1) st.top++;
      if (rank === 4) st.last++;
      if (gi > 0) {
        const prev = s.games[gi - 1].ranks[i];
        if (prev === 4) scene(st, 'afterLast', rank);
        if (prev === 1) scene(st, 'afterTop', rank);
      }
      if (n > 1 && gi === 0) scene(st, 'first', rank);
      if (n > 1 && gi === n - 1 && closed) scene(st, 'final', rank);
      new Set(keys).forEach(k => {
        if (k === key) return;
        const o = st.opp.get(k) || { games: 0, sum: 0 };
        o.games++; o.sum += rank; st.opp.set(k, o);
      });
      if (!g.scores) return;
      const sc = g.scores[i];
      st.scored++; st.scoreSum += sc;
      if (rank === 1) { st.topN++; st.topSum += sc; }
      if (rank === 4) { st.lastN++; st.lastSum += sc; }
      if (sc < 0) st.busts++;
      if (sc >= BIG_SCORE) st.bigs++;
      let nearTop = false, nearLast = false;
      for (let j = 0; j < 4; j++) {
        if (j === i || g.ranks[j] === rank || Math.abs(g.scores[j] - sc) > CLOSE_GAP) continue;   // 同順位は、勝ち負けなし
        if (rank < g.ranks[j]) st.win++; else st.lose++;
        if (g.ranks[j] === 1) nearTop = true;
        if (g.ranks[j] === 4) nearLast = true;
      }
      if (rank === 2 && nearTop) st.missTop++;
      if (rank === 3 && nearLast) st.safeLast++;
    }));
  });
  const div = (a, b) => (b ? a / b : null);
  const out = new Map();
  map.forEach((st, key) => {
    const scenes = {}, withs = new Map();
    Object.keys(st.scenes).forEach(id => { scenes[id] = { games: st.scenes[id].games, avgRank: st.scenes[id].sum / st.scenes[id].games }; });
    st.opp.forEach((o, k) => { const off = st.games - o.games; withs.set(k, { games: o.games, avgRank: o.sum / o.games, offGames: off, offRank: div(st.rankSum - o.sum, off) }); });
    out.set(key, {
      key, name: st.name, games: st.games, total: st.total, avgRank: st.rankSum / st.games, topRate: st.top / st.games, lastRate: st.last / st.games,
      scored: st.scored, avgScore: div(st.scoreSum, st.scored), topScore: div(st.topSum, st.topN), lastScore: div(st.lastSum, st.lastN), busts: st.busts, bigs: st.bigs,
      close: { win: st.win, lose: st.lose, rate: div(st.win, st.win + st.lose), missTop: st.missTop, safeLast: st.safeLast },
      scenes, with: withs, places: [], type: null, traits: []
    });
  });
  const all = Array.from(out.values()).filter(a => a.games >= ANALYSIS_MIN);
  // 仲間内の順位。low: 小さいほうが上 / has: 比べられるだけの試合がある人
  const scoredOk = a => a.scored >= ANALYSIS_MIN;
  const items = [
    { id: 'avgRank', label: '平均順位', low: true, get: a => a.avgRank },
    { id: 'topRate', label: 'トップ率', get: a => a.topRate },
    { id: 'lastRate', label: 'ラス率の低さ', low: true, get: a => a.lastRate },
    { id: 'avgScore', label: '平均の持ち点', has: scoredOk, get: a => a.avgScore },
    { id: 'bustRate', label: 'トビ率の低さ', low: true, has: scoredOk, get: a => a.busts / a.scored },
    { id: 'close', label: '接戦の勝率', has: a => a.close.win + a.close.lose >= CLOSE_MIN, get: a => a.close.rate }
  ];
  items.forEach(it => {
    const list = all.filter(it.has || (() => true));
    if (list.length < 2) return;
    const avg = list.reduce((x, a) => x + it.get(a), 0) / list.length;
    list.forEach(a => {
      const v = it.get(a), better = list.filter(b => (it.low ? v - it.get(b) : it.get(b) - v) > 1e-9).length;
      a.places.push({ id: it.id, label: it.label, value: v, avg, rank: better + 1, of: list.length });
    });
  });
  all.forEach(a => { a.type = playerType(a); a.traits = playerTraits(a); });
  return out;
}
// 雀風のタイプ。トップとラスの回数が、25% からどれだけ離れているかで決める。
// 試合が少ないほど偶然で離れるので、そのぶんを割り引いて見る（z が 0.8 をこえたら「多い・少ない」とする）
function playerType(a) {
  const z = r => (r - 0.25) / Math.sqrt(0.1875 / a.games), side = v => (v > 0.8 ? 1 : (v < -0.8 ? -1 : 0));
  const t = side(z(a.topRate)), l = side(z(a.lastRate));
  const T = (name, note) => ({ name, note });
  if (t > 0 && l < 0) return T('王者型', 'トップが多く、ラスは少ない。いちばん強い形です。');
  if (t > 0 && l > 0) return T('一発型', 'トップかラスか。勝つときも負けるときもはっきりしています。');
  if (t > 0) return T('トップ型', 'トップを取る力があります。');
  if (t < 0 && l < 0) return T('堅実型', 'トップは少なめでも、ラスを引かず2着・3着にまとめます。');
  if (l < 0) return T('ラス回避型', 'ラスを引かないのが持ち味です。');
  if (t < 0 && l > 0) return T('苦戦中', 'トップが遠く、ラスが多めです。まずはラスを減らすところから。');
  if (l > 0) return T('ラス多め型', 'トップは平均なみ。ラスを減らせば順位が上がります。');
  if (t < 0) return T('あと一歩型', 'ラスは平均なみ。2着・3着からトップへのひと押しがカギです。');
  return T('バランス型', 'トップもラスも平均なみで、かたよりがありません。');
}
// 目立つところ（多くて3つ、はっきりしている順）。good: よいほうの特徴か
function playerTraits(a) {
  const out = [], put = (z, good, bad) => { if (z >= 1 && good) out.push({ z, label: good, good: true }); else if (z <= -1 && bad) out.push({ z: -z, label: bad, good: false }); };
  const c = a.close.win + a.close.lose;
  if (c >= CLOSE_MIN) put((a.close.rate - 0.5) / Math.sqrt(0.25 / c), '接戦に強い', '接戦は苦手');
  const sc = (id, good, bad) => { const x = a.scenes[id]; if (x && x.games >= 5) put((a.avgRank - x.avgRank) / (RANK_SD / Math.sqrt(x.games)), good, bad); };
  sc('afterLast', 'ラスのあとに強い', 'ラスを引きずりやすい');
  sc('first', '出だしがいい', 'スロースターター');
  sc('final', '最終戦に強い', '最終戦は苦手');
  out.sort((x, y) => y.z - x.z);
  if (a.scored >= ANALYSIS_ROUGH && a.busts === 0) out.unshift({ z: 9, label: 'トビなし', good: true });
  return out.slice(0, 3).map(x => ({ label: x.label, good: x.good }));
}

/* ---------- スタッツの期間 ----------
   その人の試合がある期間だけを返す: [{ id, name, kind: 'recent' | 'season' | 'month' | 'all', season, ended, sessions }] */
function playerPeriods(sessions, seasons, key, now) {
  const count = list => list.reduce((a, s) => a + (s.names.some((n, i) => nameKey(displayName(n, i)) === key) ? s.games.length : 0), 0);
  const out = [], put = (id, name, kind, list, more) => { if (count(list)) out.push(Object.assign({ id, name, kind, sessions: list }, more)); };
  if (count(sessions) > RECENT_GAMES) put('recent', `直近${RECENT_GAMES}試合`, 'recent', sessions);
  (seasons || []).concat(seasonYears(sessions).years.map(yearSeason)).forEach(sn =>
    put(sn.id, sn.members ? sn.name : sn.from.slice(0, 4) + '年', 'season', seasonSessions(sessions, sn), { season: sn, ended: seasonEnded(sn, now) }));
  put('month', '今月', 'month', sessionsInRange(sessions, monthBounds(now)));
  put('all', '全期間', 'all', sessions);
  return out;
}
/* ある期間の、ひとりのスタッツ。タイプは、いまの調子が出るように直近の試合で決める（終わったシーズンは、そのシーズン全部で）。
   返り値 { st: calcStats の1人（rank つき）, a: 期間全体の分析, form: タイプを決めた試合の分析, d: playerDetail, sessions } */
function playerView(p, carry, key) {
  const a = analyzePlayers(p.sessions, p.kind === 'recent' ? RECENT_GAMES : 0);
  let list = p.sessions, st;
  if (p.kind === 'recent') {
    const mine = recentGames(p.sessions, RECENT_GAMES).get(key);
    list = p.sessions.map(s => Object.assign({}, s, { games: s.games.filter(g => mine.has(g)) })).filter(s => s.games.length);
    st = calcStats(list).find(x => x.key === key);
    const all = Array.from(a.values());
    st.rank = rankOf(all.map(x => x.total), all.findIndex(x => x.key === key));
  } else {
    const stats = p.season ? seasonResult(p.sessions, p.season).stats : calcStats(p.sessions, p.kind === 'all' ? carry : []), totals = stats.map(x => x.total);
    stats.forEach((x, i) => { x.rank = rankOf(totals, i); });
    st = stats.find(x => x.key === key);
  }
  const form = p.kind === 'recent' || p.ended ? a : analyzePlayers(p.sessions, RECENT_GAMES);
  return { st, a: a.get(key), form: form.get(key), d: playerDetail(list, key), sessions: list };
}

/* ---------- 表計算ソフト用（CSV） ----------
   1行 = 1試合。fmtTime(ms) で日時の文字にする。Excel で文字化けしないよう BOM を付ける */
function csvCell(v, text) {
  let s = String(v == null ? '' : v);
  if (text && /^[=+\-@\t\r]/.test(s)) s = "'" + s;   // 名前などが数式として扱われないように
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function buildCsv(sessions, fmtTime) {
  const head = ['日時', '対局', '試合'];
  for (let i = 1; i <= 4; i++) head.push('名前' + i, '持ち点' + i, 'pt' + i, '順位' + i);
  const rows = [head.map(x => csvCell(x))];
  chronological(sessions).forEach(s => s.games.forEach((g, gi) => {
    const t = gameTime(s, g);
    const r = [csvCell(t != null ? fmtTime(t) : s.dateText, true), csvCell(s.title, true), String(gi + 1)];
    for (let i = 0; i < 4; i++) r.push(csvCell(displayName(s.names[i], i), true), g.scores ? String(g.scores[i]) : '', g.pts[i].toFixed(1), String(g.ranks[i]));
    rows.push(r);
  }));
  return '﻿' + rows.map(r => r.join(',')).join('\r\n') + '\r\n';
}

/* =========================================
   席決め（伏せた牌を1人1枚ずつめくる）。アプリとオンライン同期の両方で使う
   - 白なし: 東・南・西・北の4枚。ひいた風がその人の席
   - 白あり: 東・南・西・北・白の5枚。4人がひいて1枚余る
       白をひいた人がいま座っている場所を、卓の「東」にする。白の人は余った風をもらう
       白が余ったときは、東をひいた人のいる場所が卓の「東」
   seat = { id, haku, tiles[4|5], owner[4|5]: 牌ごとにめくった人(-1 = まだ), st, perm }
========================================= */
const SEAT_WINDS = ['東', '南', '西', '北'];
const SEAT_HAKU = '白';

function seatNew(randInt, haku) {
  const t = haku ? SEAT_WINDS.concat([SEAT_HAKU]) : SEAT_WINDS.slice();
  for (let i = t.length - 1; i > 0; i--) { const j = randInt(i + 1); const x = t[i]; t[i] = t[j]; t[j] = x; }
  return { id: newId(), haku: !!haku, tiles: t, owner: t.map(() => -1), st: 'play', perm: null };
}
function seatTurn(s) { return s.owner.filter(o => o >= 0).length; }
function seatDone(s) { return seatTurn(s) >= 4; }

// 牌 k を、いまの番の人がめくる。めくれたら true
function seatPick(s, k) {
  if (!s || s.st !== 'play' || !Number.isInteger(k) || k < 0 || k >= s.tiles.length || s.owner[k] >= 0 || seatDone(s)) return false;
  s.owner[k] = seatTurn(s);
  return true;
}
// 白なしで3人めくったら、最後の1枚は残りの人のもの（めくるべき牌。なければ -1）
function seatAutoTile(s) {
  return (s.tiles.length === 4 && seatTurn(s) === 3) ? s.owner.indexOf(-1) : -1;
}
// 全員めくったときに、表にしてよい牌か（めくった牌と、全員そろったあとの余り）
function seatRevealed(owner, k) { return owner[k] >= 0 || owner.filter(o => o >= 0).length >= 4; }

/* 結果。tiles は牌の中身（伏せたままの牌は '' でもよい）。そろっていなければ null
   wind[p]: 人ごとの風 / order[k]: 東南西北の順の人 / ref: いまの場所が卓の東になる人
   haku: 白をひいた人(-1 = 白は余り・白なし) / left: 余った牌('' = なし) */
function seatResult(tiles, owner) {
  if (owner.filter(o => o >= 0).length < 4) return null;
  const wind = [null, null, null, null];
  owner.forEach((p, k) => { if (p >= 0) wind[p] = tiles[k]; });
  const li = owner.indexOf(-1), left = li >= 0 ? tiles[li] : '';
  let haku = wind.indexOf(SEAT_HAKU), ref;
  if (haku >= 0) { wind[haku] = left; ref = haku; }
  else ref = wind.indexOf('東');
  const order = SEAT_WINDS.map(w => wind.indexOf(w));
  if (order.some(p => p < 0)) return null;
  return { wind, order, ref, haku, left };
}
