/* 麻雀精算: 対局画面（この端末の記録）と、みんなに共有（ホスト）
 * - データはこの端末の localStorage（mahjong_v3）に保存する
 * - 「共有」を押すと、いまの対局をそのまま参加者の画面に映す。記録はふだんどおりこの端末に残るので、
 *   共有のための別の画面を開いたり、終わってから保存し直したりする必要はない
 * - 画面は ui.js の部品（DOM と textContent だけ）で組み立てる
 */
(function () {
'use strict';
const U = window.MJUI;
const { h, add, clear, cls, PC, toast } = U;
const $ = id => document.getElementById(id);

const KEY_MAIN = 'mahjong_v3', KEY_INPUT = 'mahjong_v3_input', KEY_SEG = 'mj_play_seg', KEY_SEAT_HAKU = 'mj_seat_haku';
const KEY_SHARE = 'mj_share', KEY_NAME = 'mj_online_name', KEY_OLD_HOST = 'mj_online_host';
const KEY_RANGE = 'mj_stats_range', KEY_SEASON = 'mj_season', KEY_EXPORT = 'mj_last_export', KEY_DETAIL_SEG = 'mj_detail_seg';
const KEY_FACES = 'mj_faces';   // 名前ごとの顔（参加画面も、保存した対局の人の分を足す）
const SHARE_RESUME_MS = 30 * 60 * 1000;   // 開き直したとき、これより最近まで共有していたら、同じQRのまま自動で再開する
const DAY = 24 * 3600 * 1000;

let state = { current: newSession(), archives: [], rule: cloneRule(MJ_PRESETS[0]), carry: [], seasons: [] };
let input = { vals: ['', '', '', ''], active: 0, editingId: null };
let ui = { screen: 'play', detailId: null, range: 'all', season: null };   // season: 見ているシーズンの id（1年ごとの全員の結果は 'y2026' の形）
let saveWarned = false;
let lastRaw = null;   // 最後に読み書きした保存データ（ほかのタブが履歴を足したら、戻ってきたときに読み直す）

const nm = i => displayName(state.current.names[i], i);
const names4 = () => [0, 1, 2, 3].map(nm);
let faces = sanitizeFaces(null);
U.setFaces((name, seat) => faceOf(faces, name, seat));
function cloneRule(r) { return copyRule(r); }
function readJSON(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
function readKey(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function writeKey(key, v) { try { localStorage.setItem(key, v); } catch (e) { /* 覚えられなくても動く */ } }
function fmtDate(ms) {
  const d = new Date(ms), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
const sessionDate = s => (s.endedAt ? fmtDate(s.endedAt) : (s.dateText || ''));
const todayTitle = () => { const d = new Date(); return `${d.getMonth() + 1}/${d.getDate()} の対局`; };
function randInt(n) {
  try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; } catch (e) { return Math.floor(Math.random() * n); }
}
function icon(d) {
  return h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, h('path', { d }));
}
function card(title, action, body) {
  return h('div.card', null, h('div.card-head', null, h('h2', null, title), action || null), body);
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
const ymd = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };

/* ---------- 取り消し（記録・削除のすぐあとに、トーストの「取り消す」か Ctrl+Z で戻せる） ---------- */
let undoFn = null, undoUntil = 0;
function offerUndo(msg, fn) {
  undoFn = fn; undoUntil = Date.now() + 6500;
  toast(msg, 6500, { label: '取り消す', fn: runUndo });
}
function runUndo() {
  const f = undoFn; undoFn = null;
  if (f && Date.now() <= undoUntil + 1000) f();
}

/* =========================================
   保存・読み込み（旧バージョンのデータも引き継ぐ）
========================================= */
function save() {
  let ok = true;
  try {
    localStorage.setItem(KEY_MAIN, JSON.stringify({ v: 3, current: state.current, archives: state.archives, rule: state.rule, carry: state.carry, seasons: state.seasons }));
    localStorage.setItem(KEY_INPUT, JSON.stringify(input));
    lastRaw = localStorage.getItem(KEY_MAIN);
  } catch (e) {
    ok = false;
    if (!saveWarned) { saveWarned = true; toast('⚠️ この端末に保存できませんでした。書き出しでバックアップしてください', 5000); }
  }
  shareChanged();   // 共有中なら、参加者の画面にも送る
  return ok;
}
function saveInput() { try { localStorage.setItem(KEY_INPUT, JSON.stringify(input)); } catch (e) { /* 保存できなくても動作は続ける */ } }

function migrateLegacy() {
  const names = readJSON('mahjong_pNames');
  const scores = readJSON('mahjong_app2_scores');
  const archs = readJSON('mahjong_archives');
  const start = numOr(localStorage.getItem('mahjong_app1_start'), 25000);
  const ret = numOr(localStorage.getItem('mahjong_app1_return'), 30000);
  const uma = readJSON('mahjong_app1_uma');
  const umaN = (Array.isArray(uma) && uma.length === 4) ? uma.map(u => numOr(u, 0)) : MJ_PRESETS[0].uma.slice();
  const rule = sanitizeRule({ start, ret, uma: umaN }) || cloneRule(MJ_PRESETS[0]);
  // 旧版の uma は「オカ込み」で入れていた (50/10/-10/-30)。合計が0でなければ標準に戻す
  const okRule = toTenths(rule.uma.reduce((a, b) => a + b, 0)) === 0 ? rule : cloneRule(MJ_PRESETS[0]);
  const nameArr = (Array.isArray(names) && names.length === 4) ? names.map(n => (typeof n === 'string' ? n : '')) : ['', '', '', ''];
  const cur = newSession(nameArr);
  if (isValidScores(scores)) cur.games = gamesFromScoreArrays(scores);
  const arc = Array.isArray(archs) ? archs.map(sessionFromLegacy).filter(Boolean) : [];
  return { current: cur, archives: arc, rule: okRule };
}

function saveFaces() { writeKey(KEY_FACES, JSON.stringify(faces)); }
// まだ顔のない人に顔を決めて覚える。名前を打っている途中には呼ばない（途中の文字の分までたまるので）
function ensureFaces() {
  const lists = [state.current].concat(state.archives).map(s => s.names)
    .concat(state.seasons.map(x => x.members), [state.carry.map(c => c.name)]);
  if (lists.filter(names => assignFaces(faces, names)).length) saveFaces();
}

function load() {
  faces = sanitizeFaces(readJSON(KEY_FACES));
  try {
    const raw = readJSON(KEY_MAIN);
    if (raw && raw.v === 3) {
      state.current = sanitizeSession(raw.current) || newSession();
      state.archives = (Array.isArray(raw.archives) ? raw.archives : []).map(sanitizeSession).filter(Boolean);
      state.rule = sanitizeRule(raw.rule) || cloneRule(MJ_PRESETS[0]);
      state.carry = sanitizeCarry(raw.carry);
      state.seasons = sanitizeSeasons(raw.seasons);
    } else if (localStorage.getItem('mahjong_pNames') !== null || localStorage.getItem('mahjong_archives') !== null || localStorage.getItem('mahjong_app2_scores') !== null) {
      const m = migrateLegacy();
      state.current = m.current; state.archives = m.archives; state.rule = m.rule;
      save();
    }
    const inp = readJSON(KEY_INPUT);
    if (inp && Array.isArray(inp.vals) && inp.vals.length === 4 && inp.vals.every(v => typeof v === 'string' && /^-?\d{0,7}$/.test(v))) {
      input.vals = inp.vals;
      input.active = (inp.active >= 0 && inp.active <= 3) ? inp.active : 0;
      input.editingId = (inp.editingId && state.current.games.some(g => g.id === inp.editingId)) ? inp.editingId : null;
    }
  } catch (e) { console.log('Load failed:', e); }
  try { lastRaw = localStorage.getItem(KEY_MAIN); } catch (e) { lastRaw = null; }
  ensureFaces();
}

// 前のバージョンでは「みんなで同期」の画面でホストが別に記録していた。その卓を、この端末の対局に引き取る
function migrateOnlineHost() {
  let d;
  try { d = localStorage.getItem(KEY_OLD_HOST); } catch (e) { return; }
  if (d === null) return;
  const done = msg => { try { localStorage.removeItem(KEY_OLD_HOST); } catch (e) { /* 次に開いたときにもう一度 */ } if (msg) toast(msg, 5000); };
  try { d = JSON.parse(d); } catch (e) { d = null; }
  const p = d && d.v === 1 ? parseSnap({ t: 'snap', e: 0, n: 0, names: d.names, title: d.title, rule: d.rule, g: d.g }) : null;
  const s = p && p.model.games.length ? modelToSession(p.model, p.model.title, Date.now()) : null;
  if (!s) { done(''); return; }
  const cur = state.current;
  const sameNames = cur.names.every((n, i) => nameKey(displayName(n, i)) === nameKey(displayName(s.names[i], i)));
  const prefix = cur.games.length <= s.games.length && cur.games.every((g, i) => g.pts.every((v, k) => toTenths(v) === toTenths(s.games[i].pts[k])));
  if (cur.games.length === 0 || (sameNames && prefix)) {
    // いまの対局が空か、その続きだった → いまの対局にする
    if (cur.games.length === s.games.length) { done(''); return; }
    cur.names = s.names.slice(); cur.games = s.games;
    resetInput();
    if (save()) done(`前のバージョンの「みんなで同期」で記録した ${s.games.length} 試合を、いまの対局に引き継ぎました`);
    return;
  }
  if (state.archives.concat([cur]).some(a => sessionKey(a) === sessionKey(s))) { done(''); return; }
  s.title = s.title || 'みんなで同期の対局';
  state.archives.unshift(s);
  if (save()) done(`前のバージョンの「みんなで同期」で記録した対局（${s.games.length}試合）を、履歴に移しました`);
}

/* =========================================
   画面切り替え
========================================= */
function showScreen(name) {
  ui.screen = name;
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + name));
  // 点棒モードは、下のタブを消して卓だけにする（画面も消えないようにする）
  document.body.classList.toggle('tb-mode', name === 'tenbou');
  if (name !== 'tenbou') document.body.classList.remove('seat-fill');
  U.wake(name === 'tenbou', 'tenbou');
  orient(name === 'tenbou');
  const tab = name === 'detail' ? 'history' : name;
  document.querySelectorAll('.tab').forEach(t => {
    const on = t.id === 'tab-' + tab;
    t.classList.toggle('active', on);
    if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  if (name === 'play') renderPlay(false);
  if (name === 'history') renderHistory();
  if (name === 'detail') renderDetail();
  if (name === 'stats') renderStats();
  if (name === 'settings') renderSettings();
  if (name === 'tenbou') renderTenbou(false);
  window.scrollTo(0, 0);
}

function renderAll() { renderPlay(false); refreshKnownNames(); }
// 画面の向き: 点棒モードは横向きにもできる。ほかの画面は縦のまま
// （向きを決められる端末だけ。ホーム画面に追加した Android など。できない端末では、スマホの向きのまま）
function orient(free) {
  const so = screen.orientation;
  if (!so || typeof so.lock !== 'function') return;
  try { const p = so.lock(free ? 'any' : 'portrait'); if (p && p.catch) p.catch(() => {}); } catch (e) { /* 決められない端末 */ }
}

function refreshKnownNames() {
  const set = new Set();
  state.archives.concat([state.current]).forEach(s => s.names.forEach(n => { if (n.trim() !== '') set.add(n.trim()); }));
  state.carry.forEach(c => set.add(c.name));
  state.seasons.forEach(x => x.members.forEach(n => set.add(n)));
  const dl = clear($('known-names'));
  set.forEach(n => dl.appendChild(h('option', { value: n })));
}

/* =========================================
   対局画面
========================================= */
const board = U.Board($('board'));
const totalsOf = s => sessionTotals(s);

function activeRule() {
  if (input.editingId) { const g = state.current.games.find(x => x.id === input.editingId); if (g && g.rule) return g.rule; }
  return state.rule;
}
function matchPreset(rule) {
  const p = presetOf(rule);
  return p ? p.id : 'custom';
}

function renderPlay(animate) {
  renderSub();
  renderBoard(animate);
  renderEntry();
  renderPanes();
  renderTbEntry();
}
function renderSub() {
  const n = state.current.games.length;
  $('play-sub').textContent = `${n ? n + '試合を記録' : 'これから第1試合'} ・ ${ruleLabel(state.rule)}`;
}
function boardData() {
  const s = state.current, last = s.games[s.games.length - 1];
  return { names: names4(), totals: totalsOf(s), last: last ? last.pts : null, games: s.games.length, empty: !s.games.length };
}
function renderBoard(animate) {
  const d = boardData();
  board.render({ names: d.names, totals: d.totals, last: d.last, me: null, empty: d.empty, animate });
  // はじめて使うとき: まず名前を入れてもらう（名前ごとに成績が残るので）
  $('board-hint').hidden = !(d.empty && state.current.names.every(n => n.trim() === ''));
}

/* ---- 入力（下から出るシート） ---- */
const entry = U.EntrySheet({ key: pressKey, select: selectRow, record: recordGame, cancel: cancelEdit, close: entryClosed });
function renderEntry() {
  const d = draftGame(input.vals, activeRule());
  const editing = !!input.editingId;
  const n = editing ? state.current.games.findIndex(g => g.id === input.editingId) + 1 : state.current.games.length + 1;
  $('open-entry').textContent = U.entryLabel(n, input, editing);
  entry.render({
    title: editing ? `第${n}試合を修正` : `第${n}試合`, note: '終局時の持ち点', button: editing ? 'この内容で更新する' : `第${n}試合を記録する`,
    ready: d.complete, editing, input, draft: d, names: names4()
  });
}
function openEntry() { renderEntry(); entry.open(); }
function entryClosed() {
  // 修正をひらいただけで何も変えていなければ、修正はやめたことにする（打ちかけの点数は残しておく）
  const g = input.editingId ? state.current.games.find(x => x.id === input.editingId) : null;
  if (g && g.scores && input.vals.every((v, i) => v === String(g.scores[i]))) { resetInput(); saveInput(); }
  renderEntry();
}
function selectRow(i) { input.active = i; saveInput(); renderEntry(); }
function pressKey(k) { U.entryKey(input, k, activeRule()); saveInput(); renderEntry(); }
function resetInput() { input = { vals: ['', '', '', ''], active: 0, editingId: null }; }

function recordGame() {
  const rule = activeRule();
  const d = draftGame(input.vals, rule);
  if (!d.complete) return;
  const pts = d.result.players.map(p => p.pt), ranks = d.result.players.map(p => p.rank);
  const typed = { vals: input.vals.slice(), active: input.active };
  if (input.editingId) {
    const id = input.editingId, g = state.current.games.find(x => x.id === id);
    if (!g) { resetInput(); saveInput(); entry.close(); renderEntry(); return; }
    const before = { scores: g.scores, pts: g.pts, ranks: g.ranks, rule: g.rule };
    g.scores = d.scores.slice(); g.pts = pts; g.ranks = ranks; g.rule = cloneRule(rule);
    offerUndo('試合を更新しました', () => {
      const x = state.current.games.find(y => y.id === id); if (!x) return;
      Object.assign(x, before);
      save(); renderPlay(true); toast('更新を取り消しました');
    });
  } else {
    const id = newId();
    state.current.games.push({ id, at: Date.now(), scores: d.scores.slice(), pts, ranks, rule: cloneRule(rule) });
    offerUndo(`第${state.current.games.length}試合を記録しました`, () => {
      const k = state.current.games.findIndex(y => y.id === id); if (k < 0) return;
      state.current.games.splice(k, 1);
      input = { vals: typed.vals, active: typed.active, editingId: null };   // 打った点数を戻すので、直してすぐ記録し直せる
      save(); renderPlay(true); toast('記録を取り消しました');
      if (ui.screen === 'play' && !U.sheetKind()) openEntry();
    });
  }
  const added = !input.editingId;
  resetInput(); save(); refreshKnownNames(); U.buzz();
  entry.close();   // シートを閉じて、順位が入れ替わるのを見せる
  if (added) window.scrollTo(0, 0);
  renderSub(); renderBoard(true); renderEntry(); renderPanes();
}
function cancelEdit() { resetInput(); saveInput(); entry.close(); renderEntry(); }

// Ctrl+Z / ⌘Z: 直前の記録・削除を取り消す（文字の入力中は、ふつうの「元に戻す」）
document.addEventListener('keydown', e => {
  if (e.key !== 'z' && e.key !== 'Z') return;
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || U.sheetKind() || (e.target.closest && e.target.closest('input, textarea, select'))) return;
  if (undoFn && Date.now() <= undoUntil) { e.preventDefault(); U.hideToast(); runUndo(); }
});

// パソコンのキーボードでも入力できる（数字・Backspace・Delete・-・↑↓・Enter）。打ち始めると、入力のシートが開く
document.addEventListener('keydown', e => {
  const kind = U.sheetKind();
  if (ui.screen !== 'play' || (kind && !entry.isOpen) || (e.target.closest && e.target.closest('input, textarea, select'))) return;
  if (e.key === 'Enter') {
    if (e.target.closest && e.target.closest('button')) return;
    e.preventDefault();
    if (!entry.isOpen) openEntry(); else if (entry.ready) recordGame(); else pressKey('NEXT');
    return;
  }
  if (!entry.isOpen && !/^[0-9]$/.test(e.key)) return;
  if (e.key === 'ArrowUp') { e.preventDefault(); selectRow((input.active + 3) % 4); return; }
  const k = U.keyFromEvent(e);
  if (k) { e.preventDefault(); if (!entry.isOpen) openEntry(); pressKey(k); }
});

/* ---- 推移・精算・試合 ---- */
function settlementEntries(s) {
  const t = sessionTotals(s);
  return [0, 1, 2, 3].map(i => ({ name: displayName(s.names[i], i), pt: t[i] }));
}
async function copySettlement(s, fallback) {
  if (!s || !s.games.length) { toast('コピーできる結果がありません'); return; }
  const ok = await U.copyText(buildSettlementText(s.title || fallback, settlementEntries(s)));
  toast(ok ? '精算の内容をコピーしました' : 'コピーできませんでした');
}
// 結果の画像（LINE などで送る）
function imageOf(s, fallback) {
  const rules = s.games.map(g => g.rule).filter(Boolean);
  return { title: s.title || fallback || todayTitle(), names: s.names, games: s.games, time: sessionTime(s) || Date.now(), rule: s === state.current ? state.rule : (rules[rules.length - 1] || null) };
}
function shareImage(s, fallback) { window.MJImage.openResult(imageOf(s, fallback)); }
function settlePane(s, fallback) {
  if (!s.games.length) return h('div.empty', null, '試合を記録すると、ここに受け渡しの案が出ます');
  const entries = settlementEntries(s), n = calcTransfers(entries).length;
  return h('div', null,
    h('div.pane-head', null, h('span', null, n ? `${n}回の受け渡しで精算できます` : ''),
      h('span.pane-acts', null,
        h('button.pill', { type: 'button', onclick: () => shareImage(s, todayTitle()) }, '画像'),
        h('button.pill', { type: 'button', onclick: () => copySettlement(s, fallback) }, 'コピー'))),
    U.settle(entries));
}
// グラフの高さ: 画面の残りにちょうど収まるようにする（スクロールしないで見られるように）
function chartHeight() {
  const seg = $('seg'), w = seg.offsetWidth;
  if (ui.screen !== 'play' || !w) return 170;
  const top = seg.getBoundingClientRect().bottom + window.scrollY + 10;
  const rest = window.innerHeight - parseFloat(getComputedStyle(document.querySelector('.app')).paddingBottom) - $('tb-entry').offsetHeight - 24 - top;
  return Math.round(Math.max(132, Math.min(240, rest * 360 / w)));
}
function renderPanes() {
  const s = state.current, names = names4();
  clear($('pane-chart')).appendChild(U.chart(cumulativeSeries(s), names, { height: chartHeight() }));
  clear($('pane-settle')).appendChild(settlePane(s, '対局中'));
  $('log-count').textContent = s.games.length ? String(s.games.length) : '';
  const pl = clear($('pane-log'));
  pl.appendChild(U.gameLog(s.games, names, openGameSheet));
  if (s.games.length) pl.appendChild(h('p.hint', null, '行をタップすると、修正や削除ができます。'));
}

function openGameSheet(id) {
  const idx = state.current.games.findIndex(g => g.id === id); if (idx < 0) return;
  const g = state.current.games[idx];
  U.openSheet('game', [
    h('h3', null, `第${idx + 1}試合`),
    U.gameTable(g, names4()),
    g.log ? [h('div.sheet-sec', null, `点数の動き（点棒モード・${g.log.hands.length}局）`), MJTenbou.miniChart(g.log, names4()),
      h('button.btn.sm.gold-line.mt', { type: 'button', onclick: () => openMovement(state.current, idx) }, '局ごとの記録・点棒の流れを見る')] : null,
    h('div.sheet-actions', null,
      h('button.btn' + (g.log ? '' : '.primary'), { type: 'button', onclick: () => startEdit(id) }, 'この試合を修正する'),
      h('button.btn.danger', { type: 'button', onclick: () => deleteGame(id) }, 'この試合を削除する'),
      h('button.link', { type: 'button', onclick: U.closeSheet }, '閉じる'))
  ]);
}
function startEdit(id) {
  const g = state.current.games.find(x => x.id === id); if (!g) return;
  U.closeSheet();
  if (!g.scores) { toast('この試合は持ち点が残っていないので、削除して入れ直してね'); return; }
  input = { vals: g.scores.map(String), active: 0, editingId: id };
  saveInput(); openEntry();
}
async function deleteGame(id) {
  const idx = state.current.games.findIndex(g => g.id === id); if (idx < 0) return;
  if (!await U.ask({ title: `第${idx + 1}試合を削除`, body: 'この試合の記録を消します。', ok: '削除する', danger: true })) return;
  const k = state.current.games.findIndex(g => g.id === id); if (k < 0) return;
  const [g] = state.current.games.splice(k, 1);
  if (input.editingId === id) resetInput();
  save(); renderPlay(true);
  offerUndo(`第${k + 1}試合を削除しました`, () => {
    if (state.current.games.some(x => x.id === g.id)) return;
    state.current.games.splice(Math.min(k, state.current.games.length), 0, g);
    save(); renderPlay(true); toast('削除を取り消しました');
  });
}

/* ---- 対局の終了・破棄 ---- */
async function finishSession() {
  const s = state.current;
  if (!s.games.length) { toast('まだ試合が記録されていません'); return; }
  const title = await U.ask({
    title: '対局を終了して保存',
    input: { value: s.title || todayTitle(), label: '対局の名前', max: 40 },
    below: h('div', null, h('div.sheet-sec', null, '最終結果'), U.standings(names4(), totalsOf(s)),
      h('p.hint', null, sharing() ? '共有中なので、参加している人の画面にも最終結果が出ます。' : '保存すると「履歴」に入り、成績にも反映されます。')),
    ok: '保存して終了',
    extra: { label: '保存しないで、この対局を破棄する', fn: discardSession }
  });
  if (title === null || state.current !== s) return;
  const t = title.trim() || todayTitle();
  s.title = t; s.endedAt = Date.now();
  state.archives.unshift(s);
  shareFinished(s);   // 参加者に「対局が終わりました」を送る（共有中だけ）
  state.current = newSession(s.names.slice());
  resetInput(); save(); renderPlay(false); refreshKnownNames();
  openFinished(s);
}
// 終わった対局の結果。そのまま画像で送ったり、精算をコピーしたりできる
function openFinished(s) {
  const names = [0, 1, 2, 3].map(i => displayName(s.names[i], i)), totals = sessionTotals(s);
  const top = [0, 1, 2, 3].filter(i => rankOf(totals, i) === 1).map(i => names[i]).join('・');
  U.openSheet('finished', [
    h('div.fin-hero', null,
      h('img.fin-trophy', { src: 'img/trophy.webp', alt: '' }),
      h('h3', null, 'おつかれさまでした'),
      h('p.fin-sub', null, `トップは ${top} さん`),
      h('p.fin-meta', null, `「${s.title}」・${s.games.length}試合を履歴に保存しました`)),
    U.standings(names, totals),
    h('div.sheet-sec', null, 'ポイントの精算'),
    U.settle(settlementEntries(s)),
    h('div.sheet-actions', null,
      h('button.btn.primary', { type: 'button', onclick: () => shareImage(s) }, '結果を画像で送る'),
      h('button.btn', { type: 'button', onclick: () => copySettlement(s, '対局') }, '精算をコピー'),
      h('button.link', { type: 'button', onclick: U.closeSheet }, 'とじる'))
  ]);
}
async function discardSession() {
  const n = state.current.games.length;
  if (!n) { toast('破棄する試合がありません'); return; }
  if (!await U.ask({ title: 'この対局を破棄', body: `いまの対局（${n}試合）を消します。履歴には保存されません。`, ok: '破棄する', danger: true })) return;
  const old = state.current;
  state.current = newSession(old.names.slice());
  resetInput(); save(); renderPlay(false);
  offerUndo('対局を破棄しました', () => {
    if (state.current.games.length) { toast('新しい試合を記録したので、元に戻せません'); return; }
    state.current = old; resetInput(); save(); renderPlay(false); refreshKnownNames(); toast('対局を元に戻しました');
  });
}

/* ---- メンバー ---- */
function memberInput(i) {
  const inp = h('input.txt', { type: 'text', maxlength: 12, list: 'known-names', placeholder: 'P' + (i + 1), autocomplete: 'off', 'aria-label': `P${i + 1}の名前` });
  inp.value = state.current.names[i];
  const img = U.face(nm(i), i), pick = h('div.face-pick', { role: 'group', 'aria-label': '顔をえらぶ', hidden: true });
  const btn = h('button.face-btn', { type: 'button', 'aria-label': `P${i + 1}の顔を変える`, 'aria-expanded': 'false', onclick: () => {
    if (!nameKey(state.current.names[i])) { toast('先に名前を入れてください。顔は名前ごとに覚えます'); inp.focus(); return; }
    ensureFaces(); toggle(pick.hidden);
  } }, img);
  function show() {
    const id = faceOf(faces, nm(i), i);
    img.setAttribute('src', U.faceSrc(id));
    Array.from(pick.children).forEach((b, k) => { b.classList.toggle('on', FACES[k] === id); b.setAttribute('aria-pressed', FACES[k] === id ? 'true' : 'false'); });
  }
  function toggle(on) {
    if (on && !pick.firstChild) FACES.forEach((id, k) => pick.appendChild(h('button', { type: 'button', 'aria-label': FACE_NAMES[k], onclick: () => { setFace(i, id); toggle(false); btn.focus(); } }, h('img.face', { src: U.faceSrc(id), alt: '' }))));
    pick.hidden = !on; btn.setAttribute('aria-expanded', on ? 'true' : 'false'); show();
  }
  inp.addEventListener('input', () => { setName(i, inp.value); show(); if (!nameKey(inp.value)) toggle(false); });
  inp.addEventListener('change', () => { ensureFaces(); show(); renderBoard(false); shareChanged(); });
  return h('div.mem', { style: { '--pc': PC[i] } }, h('div.mem-row', null, btn, inp), pick);
}
function setFace(i, id) {
  faces[nameKey(state.current.names[i])] = id; saveFaces();
  renderBoard(false); shareChanged();
}
function openMembers() {
  U.openSheet('members', [
    h('h3', null, 'メンバー'),
    h('div.mem-list', null, [0, 1, 2, 3].map(memberInput)),
    h('p.hint', null, '同じ名前の人は、これまでの対局も合わせて累計されます。過去に使った名前は候補に出ます。左の顔を押すと、好きな動物に変えられます。'),
    h('div.sheet-actions', null, h('button.btn.primary', { type: 'button', onclick: U.closeSheet }, 'とじる'))
  ]);
}
function setName(i, v) {
  state.current.names[i] = v; save();
  renderBoard(false); renderEntry(); renderPanes(); refreshKnownNames(); renderMemberNow();
}
function renderMemberNow() { $('now-members').textContent = names4().join('・'); }

/* =========================================
   席決め: 伏せた牌を1人ずつめくる（決まりごとは logic.js の seat〜）
   この端末が牌の中身を持つ。共有中は、参加者の画面でも同じ牌がめくれる（参加者は自分の番の牌をめくれる）
========================================= */
let seatG = null;
function seatHakuPref() { try { return localStorage.getItem(KEY_SEAT_HAKU) !== '0'; } catch (e) { return true; } }
const seatUI = U.SeatUI({
  host: true,
  names: names4,
  canPick: () => true,
  pick: k => seatPickHost(k),
  setMode: haku => { try { localStorage.setItem(KEY_SEAT_HAKU, haku ? '1' : '0'); } catch (e) { /* 覚えられなくても動く */ } seatStart(); },
  actions: (v, r) => {
    if (!r) return [h('button.link', { type: 'button', onclick: seatCancel }, 'やめる')];
    if (ui.screen === 'tenbou' && !tb.live) {
      // 点棒モードの準備中: メンバーの並びはそのままで、この席順で始められるようにする
      return [
        h('button.btn.primary', { type: 'button', onclick: () => { if (!tb.setup) tb.setup = { seats: tb.prev.seats.slice(), opt: tbOpt(tb.prev.opt) }; tb.setup.seats = r.order.slice(); tb.sel = -1; seatClose(); renderTenbou(false); toast('席順を入れました。ルールを確かめて始めてね'); } }, 'この席順で点棒モードを始める'),
        h('button.btn', { type: 'button', onclick: seatStart }, 'もう一度'),
        h('button.link', { type: 'button', onclick: seatClose }, 'とじる')
      ];
    }
    const can = state.current.games.length === 0, apply = can && !r.order.every((p, k) => p === k);
    return [
      apply ? h('button.btn.primary', { type: 'button', onclick: seatApply }, 'この席順でメンバーを並べる') : h('button.btn.primary', { type: 'button', onclick: seatClose }, 'とじる'),
      h('button.btn', { type: 'button', onclick: seatStart }, 'もう一度'),
      apply ? h('button.link', { type: 'button', onclick: seatClose }, '並べ替えずにとじる') : null,
      can ? null : h('p.hint.center', null, '試合を記録したあとはメンバーの並びを変えられないので、結果の表示だけです。')
    ];
  }
});
function openSeat() { if (seatG && !seatDone(seatG) && seatUI.view && seatUI.view.id === seatG.id) seatUI.open(); else seatStart(); }
function seatStart() { seatG = seatNew(randInt, seatHakuPref()); seatSync(); }
function seatSync() {
  const msg = seatToMsg(seatG);
  if (share.room) share.room.bcast(msg, true);
  const v = parseSeat(msg);
  if (v && v.st === 'play') seatUI.show(v);
}
function seatPickHost(k) {
  const g = seatG;
  if (!g || !seatPick(g, k)) return;
  seatSync();
  // 白なしで3人めくったら、最後の1枚は残りの人のもの
  const auto = seatAutoTile(g);
  if (auto >= 0) setTimeout(() => { if (seatG === g && seatPick(g, auto)) seatSync(); }, 650);
}
function seatCancel() {
  if (seatG && !seatDone(seatG)) { seatG.st = 'end'; if (share.room) share.room.bcast(seatToMsg(seatG), true); }
  seatG = null; seatUI.reset(); U.closeSheet();
}
function seatClose() { seatG = null; seatUI.reset(); U.closeSheet(); }
// メンバーの並び（P1〜P4）を東・南・西・北の順に入れ替える。試合を記録する前だけ
function seatApply() {
  if (!seatG || !seatDone(seatG) || state.current.games.length) return;
  const r = seatResult(seatG.tiles, seatG.owner); if (!r) return;
  const order = r.order;
  state.current.names = order.map(p => state.current.names[p]);
  input.vals = order.map(p => input.vals[p]); input.active = 0; input.editingId = null;
  // 点棒モード: 途中の半荘は同じ人が同じ席のまま。これから始める半荘は、席決めのとおり（東 = P1）
  if (tb.live) { tb.live.seats = tb.live.seats.map(p => order.indexOf(p)); tbSave(); }
  else { tb.prev.seats = [0, 1, 2, 3]; if (tb.setup) tb.setup.seats = [0, 1, 2, 3]; tbStore(); }
  if (tb.me >= 0) { tb.me = order.indexOf(tb.me); tbStore(); }
  if (tb.setup && tb.setup.me >= 0) tb.setup.me = order.indexOf(tb.setup.me);
  Array.from(share.seatOf.keys()).forEach(gid => share.seatOf.set(gid, order.indexOf(share.seatOf.get(gid))));
  seatG.st = 'applied'; seatG.perm = order;
  if (share.room) share.room.bcast(seatToMsg(seatG), true);
  seatG = null; seatUI.reset(); U.closeSheet();
  save(); renderPlay(false); refreshKnownNames();
  toast(`起家は ${nm(0)} さんです`);
}

/* =========================================
   履歴
========================================= */
const monthOf = t => { if (t == null) return '日付なし'; const d = new Date(t); return `${d.getFullYear()}年${d.getMonth() + 1}月`; };
function historyMatch(s, q, raw) {
  if (nameKey(s.title).indexOf(q) >= 0 || sessionDate(s).indexOf(raw) >= 0) return true;
  return s.names.some((n, i) => nameKey(displayName(n, i)).indexOf(q) >= 0);
}
function renderHistory() {
  const list = clear($('hist-list'));
  const raw = $('hist-search').value.trim(), q = nameKey(raw);
  $('hist-search-wrap').hidden = state.archives.length < 4 && !raw;
  renderBackupNote();
  if (!state.archives.length) {
    $('hist-count').textContent = '';
    list.appendChild(h('div.card', null, h('div.empty', null, 'まだ保存された対局がありません。', h('br'), '対局画面の「対局を終了して保存」で、ここに並びます。')));
    return;
  }
  // 新しい順。月ごとに見出しを入れる
  const all = state.archives.map((s, i) => ({ s, i, t: sessionTime(s) })).sort((a, b) => (b.t || 0) - (a.t || 0) || a.i - b.i);
  const shown = q ? all.filter(x => historyMatch(x.s, q, raw)) : all;
  $('hist-count').textContent = q ? `${shown.length} / ${all.length} 件` : `${all.length} 件`;
  if (!shown.length) { list.appendChild(h('div.card', null, h('div.empty', null, `「${raw}」に合う対局はありません`))); return; }
  let month = null;
  shown.forEach(({ s, t }) => {
    const m = monthOf(t);
    if (m !== month) { month = m; list.appendChild(h('div.h-month', null, m)); }
    const totals = sessionTotals(s);
    list.appendChild(h('button.hist-item', { type: 'button', onclick: () => openDetail(s.id) },
      h('div.h-top', null, h('span.h-title', null, s.title || '無題の対局'), h('span.h-date', null, `${s.endedAt ? fmtDate(s.endedAt).slice(5) : (s.dateText || '')}　${s.games.length}試合`)),
      h('div.h-totals', null, [0, 1, 2, 3].map(i => h('div.h-tot', { class: rankOf(totals, i) === 1 ? 'top' : null, style: { '--pc': PC[i] } },
        U.face(displayName(s.names[i], i), i), h('i', null, displayName(s.names[i], i)), h('b', { class: cls(totals[i]) }, fmtPt1(totals[i])))))));
  });
}
function openDetail(id) { ui.detailId = id; showScreen('detail'); }

// iPhone の Safari は、ホーム画面に追加していないサイトのデータを消すことがあるので、追加をすすめる
const KEY_IOS_HINT = 'mj_ios_hint_off';
function needsInstallHint() {
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  return ios && !standalone && !readKey(KEY_IOS_HINT);
}
// ときどきバックアップしてもらう（ブラウザのデータが消えると記録も消えるので）
function renderBackupNote() {
  const box = clear($('hist-note'));
  if (state.archives.length && needsInstallHint()) {
    box.appendChild(h('div.note.backup-note', null,
      h('span', null, h('b', null, 'ホーム画面に追加しておくと、記録が消えにくくなります。'), 'Safari の共有ボタン（□に↑）→「ホーム画面に追加」。追加したアイコンから開いて使ってください。'),
      h('button.pill', { type: 'button', onclick: () => { writeKey(KEY_IOS_HINT, '1'); renderBackupNote(); } }, 'とじる')));
  }
  if (state.archives.length < 3) return;
  const last = Number(readKey(KEY_EXPORT)) || 0;
  const newest = Math.max.apply(null, state.archives.map(s => sessionTime(s) || 0));
  if (last && (newest <= last || Date.now() - last < 30 * DAY)) return;
  const msg = last ? `最後のバックアップから ${Math.floor((Date.now() - last) / DAY)} 日たっています。` : 'まだバックアップをしていません。';
  box.appendChild(h('div.note.backup-note', null,
    h('span', null, msg, '書き出しておくと、機種変更やデータが消えたときも安心です。'),
    h('button.pill.on', { type: 'button', onclick: exportData }, '書き出す')));
}

function renderDetail() {
  const s = state.archives.find(a => a.id === ui.detailId);
  if (!s) { showScreen('history'); return; }
  const names = [0, 1, 2, 3].map(i => displayName(s.names[i], i)), totals = sessionTotals(s);
  const sum = sessionSummary(s);
  const logged = s.games.filter(g => g.log).length;
  // 精算・推移・試合ごとの表は、対局画面と同じようにタブで切り替える
  const panes = [
    ['settle', '精算', h('div', null, h('div.pane-head', null, h('span', null, 'ポイントの受け渡し'), h('button.pill', { type: 'button', onclick: () => copySettlement(s, '無題の対局') }, 'コピー')), U.settle(settlementEntries(s)))],
    ['chart', '推移', U.chart(cumulativeSeries(s), names)],
    ['log', '試合', h('div', null, U.gameLog(s.games, names, gid => openMovement(s, s.games.findIndex(g => g.id === gid)), g => !!g.log), logged ? h('p.hint', null, '行をタップすると、局ごとの記録が見られます。') : null)],
    logged ? ['move', '点の動き', movementList(s, names)] : null
  ].filter(Boolean);
  const nav = h('div.seg', { role: 'tablist', 'aria-label': '表示の切り替え' }, panes.map(p => h('button', { type: 'button', role: 'tab', 'data-seg': p[0], 'aria-controls': 'dp-' + p[0] }, p[1])));
  add(clear($('detail')), [
    h('h1.page-title.detail-title', null, s.title || '無題の対局'),
    h('div.detail-meta', null, h('span', null, `${sessionDate(s)} ・ ${s.games.length}試合`), h('button.pill.on', { type: 'button', onclick: () => shareImage(s, '無題の対局') }, '画像で送る')),
    h('div.sum-grid', null, sum.map((p, i) => h('div.sum-card', { class: rankOf(totals, i) === 1 ? 'top' : null, style: { '--pc': PC[i] } },
      h('div.n', null, p.name), h('div.t', { class: cls(p.total) }, fmtPt1(p.total)),
      h('div.s', null, `平均${p.games ? p.avgRank.toFixed(2) : '-'}位 ・ ${p.rankCounts.join('-')}`)))),
    h('div.card.tight', null, nav, panes.map(p => h('div', { id: 'dp-' + p[0], role: 'tabpanel', hidden: true }, p[2]))),
    h('div.acts.n3', null,
      h('button.act.on', { type: 'button', onclick: () => resumeSession(s.id) }, '再開する'),
      h('button.act', { type: 'button', onclick: () => renameSession(s.id) }, '名前を変える'),
      h('button.act.danger', { type: 'button', onclick: () => deleteSession(s.id) }, '削除'))
  ]);
  U.Tabs(nav, KEY_DETAIL_SEG);
}
// 点棒モードで記録した試合: 半荘ごとの点数の動き
function movementList(s, names) {
  return h('div.tb-hist', null, s.games.map((g, i) => {
    if (!g.log) return null;
    const top = [0, 1, 2, 3].filter(k => g.ranks[k] === 1).map(k => names[k]).join('・');
    return h('button.tb-hcard', { type: 'button', onclick: () => openMovement(s, i), 'aria-label': `第${i + 1}試合の点数の動きを見る` },
      h('div.tb-hc-head', null, h('b', null, `第${i + 1}試合`), h('span', null, `${g.log.hands.length}局 ・ トップ ${top}`), h('span.tb-hc-go', { 'aria-hidden': 'true' }, '›')),
      MJTenbou.miniChart(g.log, names));
  }));
}
async function renameSession(id) {
  const s = state.archives.find(a => a.id === id); if (!s) return;
  const t = await U.ask({ title: '名前を変える', input: { value: s.title, label: '対局の名前', max: 40 }, ok: '変える' });
  if (t === null) return;
  s.title = t.trim() || s.title; save(); renderDetail();
}
async function deleteSession(id) {
  const s = state.archives.find(a => a.id === id); if (!s) return;
  if (!await U.ask({ title: '対局を削除', body: `「${s.title || '無題の対局'}」を削除します。`, ok: '削除する', danger: true })) return;
  const idx = state.archives.findIndex(a => a.id === id); if (idx < 0) return;
  state.archives.splice(idx, 1);
  save(); showScreen('history');
  offerUndo('削除しました', () => {
    if (state.archives.some(a => a.id === s.id)) return;
    state.archives.splice(Math.min(idx, state.archives.length), 0, s);
    save(); if (ui.screen === 'history') renderHistory(); refreshKnownNames(); toast('元に戻しました');
  });
}
async function resumeSession(id) {
  const s = state.archives.find(a => a.id === id); if (!s) return;
  const n = state.current.games.length;
  const body = n ? `いま対局中の${n}試合は、履歴に自動で保存してから切り替えます。` : `「${s.title || '無題の対局'}」の続きを記録できるようにします。`;
  if (!await U.ask({ title: 'この対局を再開', body, ok: '再開する' })) return;
  const cur = state.current;
  if (cur.games.length) {
    cur.title = `${todayTitle()}（自動保存）`; cur.endedAt = Date.now();
    state.archives.unshift(cur);
  }
  state.archives = state.archives.filter(a => a.id !== id);
  s.endedAt = null;
  state.current = s;
  resetInput(); save(); refreshKnownNames(); showScreen('play');
  toast('対局を再開しました');
}

/* =========================================
   成績（名前ごとの累計）
========================================= */
const DIST = ['#f3dc9f', '#b89a4e', '#5b6270', '#b04f48'];
const pct = v => Math.round(v * 100) + '%';
const RANGE_NAME = { all: '全期間', season: 'シーズン', month: '今月' };
const statsSessions = () => state.archives.concat($('stats-cur').checked ? [state.current] : []);
// えらべるシーズン: 自分で作ったものと、1年ごとの全員の結果
function seasonChoices() {
  const found = seasonYears(statsSessions()), years = Array.from(new Set(found.years.concat([seasonOf(Date.now())]))).sort((a, b) => b - a);
  return { own: state.seasons, years: years.map(yearSeason), undated: found.undated };
}
function shownSeason() {
  const c = seasonChoices();
  return c.own.concat(c.years).find(x => x.id === ui.season) || c.own[0] || yearSeason(seasonOf(Date.now()));
}
function rangeTitle() {
  const d = new Date();
  return ui.range === 'season' ? shownSeason().name : (ui.range === 'month' ? `${d.getFullYear()}年${d.getMonth() + 1}月` : '全期間');
}
// いま見ている期間の対局と、名前ごとの成績（rank つき。同じポイントなら同じ順位）
function statsNow() {
  if (ui.range === 'season') return seasonResult(statsSessions(), shownSeason());
  const range = ui.range === 'month' ? monthBounds() : null;
  const sessions = sessionsInRange(statsSessions(), range);
  const stats = calcStats(sessions, (!range && $('stats-carry').checked) ? state.carry : []), totals = stats.map(x => x.total);
  stats.forEach((x, i) => { x.rank = rankOf(totals, i); });
  return { season: null, sessions, stats, games: sessions.reduce((a, s) => a + s.games.length, 0) };
}
function distBar(counts, games) {
  return [
    h('div.dist', { role: 'img', 'aria-label': `順位の分布: ${counts.map((c, k) => `${k + 1}位${c}回`).join('、')}` }, counts.map((c, k) => h('i', { style: { width: (c / games * 100).toFixed(1) + '%', background: DIST[k] } }))),
    h('div.dist-legend', null, counts.map((c, k) => h('div', null, h('i', { style: { background: DIST[k] } }), `${k + 1}位 `, h('b', null, String(c)))))
  ];
}
function renderStats() {
  document.querySelectorAll('#stats-range [data-range]').forEach(b => {
    const on = b.dataset.range === ui.range;
    b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
  });
  $('stats-carry-row').hidden = ui.range !== 'all';
  const now = statsNow(), sn = now.season;
  $('stats-sub').textContent = `${sn ? '' : rangeTitle() + (now.games ? ' ・ ' : '')}${now.games ? now.games + '試合' : ''}`;
  renderSeason(now);
  const list = clear($('stats-list'));
  if (!now.stats.length) {
    list.appendChild(h('div.card', null, h('div.empty', null, sn && sn.members ? [`${sn.members.join('・')} の`, h('br'), '4人がそろった試合は、まだありません'] :
      ui.range === 'all' ? '試合を記録すると、ここに名前ごとの累計が出ます' : `${sn ? sn.name : '今月'}の試合はまだありません`)));
    return;
  }
  list.appendChild(statsTable(now.stats, sn ? (seasonEnded(sn) ? '優勝' : '首位') : ''));
  list.appendChild(h('p.hint', null, '名前をタップすると、くわしい成績が見られます。'));
}
// 名前ごとの成績の表。1人1行で、数字を縦に見くらべられるように。topTag: 1位の名前の下に付ける文字
function statsTable(stats, topTag) {
  return h('div.card.rt', null,
    h('div.rt-row.rt-head', { 'aria-hidden': 'true' }, h('span'), h('span', null, '名前'), h('span.c-g', null, '試合'), h('span', null, '平均'), h('span.c-t', null, 'トップ'), h('span', null, '合計pt')),
    stats.map(s => {
      const has = s.games > 0, carry = s.carryPt !== 0 || s.carryGames > 0;
      const tag = s.rank === 1 && topTag ? h('small.rt-tag', null, topTag) : (carry ? h('small', null, `繰越 ${fmtPt1(s.carryPt)}`) : null);
      return h('button.rt-row', { type: 'button', class: s.rank === 1 ? 'first' : null, disabled: !has, onclick: () => openPlayer(s.key),
        'aria-label': `${s.rank}位 ${s.name} ${fmtPt1(s.total)}ポイント${has ? `、${s.games}試合、平均${s.avgRank.toFixed(2)}位、トップ率${pct(s.topRate)}。くわしく見る` : ''}` },
        h('span.rt-who', null, U.face(s.name), h('span.rt-no', null, String(s.rank))), h('span.rt-name', null, h('b', null, s.name), tag),
        h('span.c-g', null, has ? String(s.games) : '–'), h('span', null, has ? s.avgRank.toFixed(2) : '–'), h('span.c-t', null, has ? pct(s.topRate) : '–'),
        h('b.rt-pt', { class: cls(s.total) }, fmtPt1(s.total)));
    }));
}
function setRange(kind) {
  if (!RANGE_NAME[kind]) return;
  ui.range = kind; writeKey(KEY_RANGE, kind);
  renderStats();
}

/* ---- シーズン（4人と名前を決めて、その4人だけの順位を出す） ---- */
function renderSeason(r) {
  const box = clear($('season-box')), foot = clear($('season-foot')), sn = r.season;
  if (!sn) return;
  const all = statsSessions(), c = seasonChoices(), ended = seasonEnded(sn);
  const opt = x => h('option', { value: x.id, selected: x.id === sn.id }, x.name);
  add(box, [
    h('div.sn-bar', null,
      h('select.sel', { 'aria-label': 'シーズンをえらぶ', onchange: e => setSeason(e.target.value) },
        c.own.length ? h('optgroup', { label: '作ったシーズン' }, c.own.map(opt)) : null,
        h('optgroup', { label: '1年ごと（全員）' }, c.years.map(opt))),
      h('button.pill.on', { type: 'button', onclick: () => openSeasonEdit(null) }, c.own.length ? '＋ 作る' : '＋ シーズンを作る')),
    h('div.sn-meta', null,
      h('span', null, seasonPeriod(sn), sn.to ? ` ・ ${ended ? '終了' : '開催中'}` : ''),
      sn.members ? h('button.pill', { type: 'button', onclick: () => openSeasonEdit(sn.id) }, '編集') : null),
    c.own.length ? null : h('p.note.sn-note', null, '名前と4人を決めて', h('b', null, 'シーズンを作る'), 'と、その4人だけの順位を出せます。')
  ]);
  if (r.games) add(foot, h('div.btn-row', null,
    h('button.btn.sm.gold-line', { type: 'button', onclick: () => window.MJImage.openSeason(r, ended) }, '画像で送る'),
    h('button.btn.sm', { type: 'button', onclick: () => copySeason(r, ended) }, '結果をコピー')));
  const rows = c.own.concat(c.years).map(x => seasonResult(all, x)).filter(x => x.season.members || x.games);
  if (rows.length > 1) {
    add(foot, h('div.sheet-sec', null, 'シーズンの一覧'));
    add(foot, h('div.sn-rows', null, rows.map(x => h('button.sn-row', { type: 'button', class: x.season.id === sn.id ? 'on' : null, 'aria-current': x.season.id === sn.id ? 'true' : null, onclick: () => { setSeason(x.season.id); window.scrollTo(0, 0); } },
      h('span.sn-w', null, h('b', null, x.season.name), h('small', null, `${seasonPeriod(x.season)} ・ ${x.games}試合`)),
      x.games ? h('span.sn-p', null, h('small', null, `${seasonEnded(x.season) ? '優勝' : '首位'} ${x.top.map(t => t.name).join('・')}`), h('b', { class: cls(x.top[0].total) }, fmtPt1(x.top[0].total))) : h('span.sn-p', null, h('small', null, 'まだ試合なし'))))));
  }
  add(foot, h('p.hint', null, sn.members ? 'この4人がそろった試合だけを数えます（席順は関係ありません）。ほかの人が入った試合と、繰越ポイントは入りません。' : 'その年のすべての試合を、全員ぶんまとめた結果です。繰越ポイントは入りません。',
    !sn.members && c.undated ? `日時の分からない試合が${c.undated}試合あり、どの年にも入っていません。` : null));
}
function setSeason(id) { ui.season = id; writeKey(KEY_SEASON, id); renderStats(); }
async function copySeason(r, ended) {
  toast(await U.copyText(buildSeasonText(r, ended)) ? 'シーズンの結果をコピーしました' : 'コピーできませんでした');
}
// これまでに使った名前（試合の多い順）
function usedNames() {
  const map = new Map();
  const put = (n, c) => { const t = n.trim(), k = nameKey(t); if (!k) return; const x = map.get(k) || { name: t, c: 0 }; x.c += c; map.set(k, x); };
  [state.current].concat(state.archives).forEach(s => s.names.forEach(n => put(n, s.games.length)));
  state.carry.forEach(c => put(c.name, 0));
  return Array.from(map.values()).sort((a, b) => b.c - a.c).map(x => x.name);
}
// シーズンを作る（id なし）・編集する
function openSeasonEdit(id) {
  const old = id ? state.seasons.find(x => x.id === id) : null;
  if (id && !old) return;
  const year = seasonOf(Date.now()), cur = state.current.names.map(n => n.trim());
  const has = (list, n) => list.some(x => nameKey(x) === nameKey(n));
  let pick = old ? old.members.slice() : (cur.every(Boolean) && new Set(cur.map(nameKey)).size === 4 ? cur : []);
  const names = usedNames();
  let extra = 0;   // 足した名前は、足した順に先頭へ並べる
  pick.forEach(n => { if (!has(names, n)) names.unshift(n); });
  const name = h('input.txt', { type: 'text', maxlength: SEASON_NAME_MAX, placeholder: `${year}シーズン`, autocomplete: 'off', enterkeyhint: 'done' });
  name.value = old ? old.name : '';
  const from = h('input.txt', { type: 'date' }), to = h('input.txt', { type: 'date' });
  from.value = old ? old.from : `${year}-01-01`; to.value = old ? old.to : `${year}-12-31`;
  const chips = h('div.chips', { role: 'group', 'aria-label': 'メンバーをえらぶ' }), count = h('span.head-note'), info = h('p.sn-info', { 'aria-live': 'polite' });
  const plus = h('input.txt', { type: 'text', maxlength: 12, placeholder: 'ほかの名前を入れる', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'ほかの名前を入れる' });
  const ok = h('button.btn.primary', { type: 'button', onclick: done });
  const make = () => sanitizeSeason({ id: old ? old.id : newId(), name: name.value.trim() || (old ? old.name : `${year}シーズン`), members: pick, from: from.value, to: to.value });
  const badRange = () => !!(from.value && to.value && from.value > to.value);
  function toggle(n) {
    if (has(pick, n)) pick = pick.filter(x => nameKey(x) !== nameKey(n));
    else if (pick.length >= 4) { toast('4人までです。だれかを外してからえらんでください'); return; }
    else pick.push(n);
    draw();
  }
  function addName() {
    const n = plus.value.trim(); if (!n) return;
    if (!has(names, n)) names.splice(extra++, 0, n);
    plus.value = '';
    if (has(pick, n)) draw(); else toggle(names.find(x => nameKey(x) === nameKey(n)));
  }
  function draw() {
    const focus = document.activeElement && chips.contains(document.activeElement) ? Array.from(chips.children).indexOf(document.activeElement) : -1;
    add(clear(chips), names.map(n => h('button.chip', { type: 'button', class: has(pick, n) ? 'on' : null, 'aria-pressed': has(pick, n) ? 'true' : 'false', onclick: () => toggle(n) }, n)));
    if (focus >= 0 && chips.children[focus]) chips.children[focus].focus({ preventScroll: true });
    count.textContent = `${pick.length} / 4人`;
    const sn = pick.length === 4 && !badRange() ? make() : null;
    info.textContent = badRange() ? '終わりの日が、始まりの日より前になっています' : !sn ? '' : (n => (n ? `いまの記録では ${n}試合が入ります` : 'まだ入る試合はありません。これから記録する試合が入ります'))(seasonResult(state.archives.concat([state.current]), sn).games);
    info.classList.toggle('warn', badRange());
    ok.disabled = !sn;
    ok.textContent = pick.length < 4 ? `あと${4 - pick.length}人えらんでください` : (old ? 'この内容にする' : 'このシーズンを作る');
  }
  function done() {
    const sn = pick.length === 4 && !badRange() ? make() : null; if (!sn) return;
    const k = state.seasons.findIndex(x => x.id === sn.id);
    if (k >= 0) state.seasons[k] = sn; else state.seasons.unshift(sn);
    ui.range = 'season'; writeKey(KEY_RANGE, 'season');
    ui.season = sn.id; writeKey(KEY_SEASON, sn.id);
    save(); refreshKnownNames(); U.closeSheet(); renderStats(); window.scrollTo(0, 0);
    toast(old ? 'シーズンを変えました' : `「${sn.name}」を作りました`);
  }
  from.addEventListener('input', draw); to.addEventListener('input', draw);
  plus.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addName(); } });
  U.openSheet('season', [
    h('h3', null, old ? 'シーズンを編集' : 'シーズンを作る'),
    h('label.field', null, h('span', null, 'シーズンの名前'), name),
    h('div.sn-lab', null, h('span', null, 'メンバー（4人そろった試合だけ数えます）'), count),
    chips,
    h('div.sn-add', null, plus, h('button.pill', { type: 'button', onclick: addName }, '追加')),
    h('div.grid2.sn-days', null, h('label.field', null, h('span', null, '始まりの日'), from), h('label.field', null, h('span', null, '終わりの日'), to)),
    info,
    h('div.sheet-actions', null, ok,
      old ? h('button.link.danger', { type: 'button', onclick: () => deleteSeason(old.id) }, 'このシーズンを消す') : null,
      h('button.link', { type: 'button', onclick: U.closeSheet }, 'やめる'))
  ]);
  draw();
}
async function deleteSeason(id) {
  const old = state.seasons.find(x => x.id === id); if (!old) return;
  if (!await U.ask({ title: 'シーズンを消す', body: `「${old.name}」を消します。対局の記録は消えません。`, ok: '消す', danger: true })) return;
  const k = state.seasons.findIndex(x => x.id === id); if (k < 0) return;
  state.seasons.splice(k, 1); save(); renderStats();
  offerUndo('シーズンを消しました', () => {
    if (state.seasons.some(x => x.id === id)) return;
    state.seasons.splice(Math.min(k, state.seasons.length), 0, old); ui.season = id;
    save(); if (ui.screen === 'stats') renderStats(); toast('元に戻しました');
  });
}

// ひとりの成績のくわしい内容（推移・最近の試合・相手ごとの対戦成績）
function openPlayer(key) {
  const src = statsNow(), st = src.stats.find(x => x.key === key);
  if (!st || !st.games) return;
  const d = playerDetail(src.sessions, key);
  const recent = d.games.slice(-12);
  const sessName = x => (x.title || '無題の対局') + (x.t ? `（${fmtDate(x.t).slice(0, 10)}）` : '');
  const fact = (label, value, sub) => h('div.pd-fact', null, h('span', null, label), h('b', null, value), sub ? h('small', null, sub) : null);
  U.openSheet('player', [
    h('h3.pd-name', null, U.face(st.name), st.name),
    h('div.pd-head', null,
      h('div.pd-total', { class: cls(st.total) }, fmtPt1(st.total), h('small', null, 'pt')),
      h('div.pd-range', null, rangeTitle(), st.carryPt ? ` ・ 繰越 ${fmtPt1(st.carryPt)} を含む` : '')),
    h('div.pd-grid', null,
      fact('試合', String(st.games), `${st.sessionCount}回の対局`),
      fact('平均順位', st.avgRank.toFixed(2)),
      fact('平均pt', fmtPt1(st.avgPt)),
      fact('トップ率', pct(st.topRate)),
      fact('連対率', pct(st.top2Rate)),
      fact('ラス回避率', pct(1 - st.lastRate))),
    distBar(st.rankCounts, st.games),
    h('div.sheet-sec', null, 'ポイントの推移'),
    U.chart([d.series], [st.name], { colors: ['#dcb766'], labels: false, area: true, height: 170, aria: `${st.name}さんのポイント推移`, empty: '2試合以上で推移が出ます' }),
    h('div.sheet-sec', null, `最近の${recent.length}試合`),
    h('div.pd-recent', { role: 'list' }, recent.map(g => h('span.rk', { role: 'listitem', class: 'r' + g.rank, title: `${fmtPt1(g.pt)}pt`, 'aria-label': `${g.rank}位 ${fmtPt1(g.pt)}ポイント` }, String(g.rank)))),
    h('div.pd-facts', null,
      fact('1試合の最高', fmtPt1(st.best)), fact('1試合の最低', fmtPt1(st.worst)),
      d.topStreak > 1 ? fact('連続トップ', `${d.topStreak}回`) : null,
      d.best && d.sessions.length > 1 ? fact('対局ごとの最高', fmtPt1(d.best.total), sessName(d.best)) : null,
      d.worst && d.sessions.length > 1 ? fact('対局ごとの最低', fmtPt1(d.worst.total), sessName(d.worst)) : null),
    handStats(src.sessions, key, fact),
    d.opponents.length ? h('div.sheet-sec', null, '対戦成績（同じ卓で、どちらが上の順位だったか）') : null,
    d.opponents.length ? h('div.h2h', null, d.opponents.map(o => {
      const rate = (o.win + o.lose) ? o.win / (o.win + o.lose) : 0.5;
      return h('div.h2h-row', null,
        h('span.h2h-name', null, o.name),
        h('span.h2h-rec', null, `${o.games}戦 ${o.win}勝${o.lose}敗${o.draw ? o.draw + '分' : ''}`),
        h('span.h2h-bar', { role: 'img', 'aria-label': `勝率 ${pct(rate)}` }, h('i', { style: { width: (rate * 100).toFixed(1) + '%' } })),
        h('b', { class: rate > 0.5 ? 'pos' : (rate < 0.5 ? 'neg' : '') }, pct(rate)));
    })) : null,
    h('div.sheet-actions', null, h('button.btn.primary', { type: 'button', onclick: U.closeSheet }, 'とじる'))
  ]);
}

// 点棒モードで記録した試合から: アガリ率・放銃率・リーチ率・打点など
function handStats(sessions, key, fact) {
  const hs = tbPlayerStats(sessions, key);
  if (!hs.games || !hs.hands) return null;
  const r = (n, d) => (d ? pct(n / d) : '-'), avg = (sum, n) => (n ? fmtScore(Math.round(sum / n / 100) * 100) : '-');
  return [
    h('div.sheet-sec', null, `局の成績（点棒モード ${hs.games}試合・${hs.hands}局）`),
    h('div.pd-grid', null,
      fact('アガリ率', r(hs.agari, hs.hands), `${hs.agari}回`),
      fact('放銃率', r(hs.houju, hs.hands), `${hs.houju}回`),
      fact('リーチ率', r(hs.riichi, hs.hands), `${hs.riichi}回`),
      fact('平均打点', avg(hs.winSum, hs.agari), 'アガリ1回あたり'),
      fact('ツモ率', r(hs.tsumo, hs.agari), 'アガリのうち'),
      fact('流局テンパイ', r(hs.tenpai, hs.draws), `${hs.draws}回の流局`)),
    h('div.pd-facts', null,
      hs.best ? fact('最高のアガリ', fmtScore(hs.best.pts), [hs.best.name, hs.best.t ? fmtDate(hs.best.t).slice(0, 10) : ''].filter(Boolean).join(' ・ ')) : null,
      fact('平均の放銃', avg(hs.dealSum, hs.houju), hs.houju ? `${hs.houju}回` : 'なし'),
      hs.yakuman ? fact('役満', `${hs.yakuman}回`, 'おめでとう') : null)
  ];
}

/* =========================================
   設定
========================================= */
function ruleFromUI() {
  const r = {
    start: numOr($('rule-start').value, 25000),
    ret: numOr($('rule-return').value, 30000),
    uma: [1, 2, 3, 4].map(n => numOr($(`rule-uma-${n}`).value, 0))
  };
  if ($('rule-round').value) r.round = $('rule-round').value;
  if ($('rule-tie').value) r.tie = $('rule-tie').value;
  return sanitizeRule(r) || r;
}
function renderSettings() {
  renderMemberNow();
  const ml = clear($('set-members'));
  [0, 1, 2, 3].forEach(i => ml.appendChild(memberInput(i)));
  const sel = clear($('rule-preset'));
  MJ_PRESETS.forEach(p => sel.appendChild(h('option', { value: p.id }, p.name)));
  fillSelect($('rule-round'), ROUND_MODES); fillSelect($('rule-tie'), TIE_MODES);
  $('rule-start').value = state.rule.start; $('rule-return').value = state.rule.ret;
  state.rule.uma.forEach((u, i) => { $(`rule-uma-${i + 1}`).value = u; });
  $('rule-round').value = state.rule.round || ''; $('rule-tie').value = state.rule.tie || '';
  updateRuleLabels();
  renderCarry();
  renderBackupInfo();
  $('now-sync').textContent = sharing() ? '共有中' : '';
}
function fillSelect(sel, modes) {
  if (sel.options.length) return;
  modes.forEach(m => sel.appendChild(h('option', { value: m.id }, m.name)));
}
function updateRuleLabels() {
  $('now-rule').textContent = ruleLabel(state.rule);
  const rule = ruleFromUI();
  $('rule-preset').value = matchPreset(rule);
  const oka = (rule.ret - rule.start) * 4 / 1000;
  const umaSum = round1(rule.uma.reduce((a, b) => a + b, 0));
  $('oka-note').textContent = (oka === 0 ? 'オカ: なし' : `オカ: ${fmtPt(oka)}pt を1位に加算（返し点 − 持ち点）`) + (toTenths(umaSum) !== 0 ? ` ／ ⚠ ウマの合計が ${fmtPt(umaSum)} です（0 にしてください）` : '');
  renderRuleExample(rule);
}
// いまのルールで、例の点数がどうなるか（端数やウマの効き方が、ひと目で分かるように）
function renderRuleExample(rule) {
  const box = clear($('rule-example'));
  const S = rule.start, r100 = v => Math.round(v / 100) * 100;
  const sc = [r100(S * 1.66), r100(S * 1.184), r100(S * 0.74)];
  sc.push(S * 4 - sc[0] - sc[1] - sc[2]);
  const res = Number.isInteger(S) && S >= 1000 ? calcRankPoints(sc, rule) : { ok: false };
  if (!res.ok) { box.appendChild(h('p.hint.flush', null, 'ルールを直すと、ここに計算の例が出ます')); return; }
  box.appendChild(h('div.ex-head', null, '計算の例'));
  box.appendChild(h('div.ex-rows', null, res.players.map(p => h('div.ex-row', null,
    h('span.ex-rk', null, p.rank + '位'), h('span.ex-sc', null, fmtScore(p.score) + '点'), h('span.ex-arrow', { 'aria-hidden': 'true' }, '→'), h('b', { class: cls(p.pt) }, fmtPt1(p.pt) + 'pt')))));
}
function applyPreset(id) {
  const p = MJ_PRESETS.find(x => x.id === id);
  if (!p || p.id === 'custom') return;
  state.rule = Object.assign(cloneRule(state.rule), { start: p.start, ret: p.ret, uma: p.uma.slice() }); save();
  $('rule-start').value = p.start; $('rule-return').value = p.ret;
  p.uma.forEach((u, i) => { $(`rule-uma-${i + 1}`).value = u; });
  updateRuleLabels(); renderSub(); renderEntry();
}
function onRuleInput() { state.rule = ruleFromUI(); save(); updateRuleLabels(); renderSub(); renderEntry(); }

/* ---- 繰越ポイント（過去の累計） ---- */
let carryText = '';
function renderCarry() {
  $('now-carry').textContent = state.carry.length ? `${state.carry.length}人` : 'なし';
  const box = clear($('carry-list')), list = state.carry;
  if (!list.length) { box.appendChild(h('div.empty', null, 'まだ登録がありません')); return; }
  const total = round1(list.reduce((a, c) => a + c.pt, 0)), ok = toTenths(total) === 0;
  box.appendChild(h('div.carry-rows', null, list.map(c => h('button.carry-row', { type: 'button', onclick: () => openCarryEdit(c.id) },
    h('span.c-name', null, c.name), h('span.c-games', null, c.games ? c.games + '試合' : ''), h('b', { class: cls(c.pt) }, fmtPt1(c.pt))))));
  box.appendChild(h('div.carry-sum', { class: ok ? 'ok' : 'warn' }, `合計 ${fmtPt1(total)} ${ok ? '✓' : '（0になっていません）'}`));
}
function openCarryPaste() {
  const ta = h('textarea.area', { id: 'carry-text', rows: 8, placeholder: 'タロウ +120.5\nジロウ -45\nサブロー -75.5', 'aria-label': '繰越ポイントのメモ' });
  ta.value = carryText;
  U.openSheet('carry', [
    h('h3', null, 'メモから取り込む'),
    h('p.sheet-text', null, '1行に「名前 ポイント」の形で貼り付けてください。\n例: タロウ +120 ／ ジロウ：-45pt ／ サブロー 30.5'),
    ta,
    h('div.sheet-actions', null,
      h('button.btn.primary', { type: 'button', onclick: () => { carryText = ta.value; previewCarry(); } }, '内容を確認する'),
      h('button.link', { type: 'button', onclick: () => { carryText = ta.value; U.closeSheet(); } }, '閉じる'))
  ]);
}
function previewCarry() {
  const r = parseCarryText(carryText);
  if (!r.entries.length) { toast('読み取れる行がありませんでした'); return; }
  const total = round1(r.entries.reduce((a, e) => a + e.pt, 0));
  const exist = new Set(state.carry.map(c => nameKey(c.name)));
  U.openSheet('carry', [
    h('h3', null, '取り込む内容の確認'),
    h('div.tbl-wrap', null, h('table.tbl', null,
      h('thead', null, h('tr', null, h('th.l', null, '名前'), h('th', null, '累計pt'))),
      h('tbody', null, r.entries.map(e => h('tr', null, h('td.l', null, e.name, exist.has(nameKey(e.name)) ? h('small', null, '上書き') : null), h('td', null, h('b', { class: cls(e.pt) }, fmtPt1(e.pt)))))))),
    h('p.draft-msg', { class: toTenths(total) === 0 ? 'ok' : 'warn' }, toTenths(total) === 0 ? '合計は 0 です ✓' : `合計が ${fmtPt1(total)} です（0 になっていません）。メモの内容を確認してね`),
    r.errors.length ? h('p.hint', null, '読み取れなかった行（取り込まれません）:', r.errors.map(x => [h('br'), `${x.line}行目: ${x.text}`])) : null,
    r.skipped.length ? h('p.hint', null, '合計の行は無視しました: ' + r.skipped.join(' / ')) : null,
    h('div.sheet-actions', null,
      h('button.btn.primary', { type: 'button', onclick: applyCarryText }, 'この内容で取り込む'),
      h('button.btn', { type: 'button', onclick: openCarryPaste }, 'メモを直す'))
  ]);
}
function applyCarryText() {
  const r = parseCarryText(carryText);
  r.entries.forEach(e => {
    const old = state.carry.find(c => nameKey(c.name) === nameKey(e.name));
    state.carry = upsertCarry(state.carry, e.name, e.pt, old ? old.games : 0);
  });
  carryText = '';
  save(); refreshKnownNames(); renderCarry(); U.closeSheet();
  toast(`${r.entries.length} 人ぶんを取り込みました`);
}
function openCarryEdit(id) {
  const c = id ? state.carry.find(x => x.id === id) : null;
  const name = h('input.txt', { type: 'text', maxlength: 20, list: 'known-names', autocomplete: 'off' });
  const pt = h('input.numin', { type: 'number', step: '0.1' });
  const games = h('input.numin', { type: 'number', min: '0', step: '1', inputmode: 'numeric' });
  name.value = c ? c.name : ''; pt.value = c ? String(c.pt) : ''; games.value = c && c.games ? String(c.games) : '';
  const saveIt = () => {
    const nv = name.value.trim(), pv = parseFloat(pt.value), gv = parseInt(games.value, 10);
    if (nv === '') { toast('名前を入れてね'); return; }
    if (!Number.isFinite(pv)) { toast('累計ptを入れてね'); return; }
    const base = c ? state.carry.filter(x => x.id !== c.id) : state.carry;
    state.carry = upsertCarry(base, nv, round1(pv), Number.isFinite(gv) && gv > 0 ? gv : 0);
    save(); refreshKnownNames(); renderCarry(); U.closeSheet();
    toast('保存しました');
  };
  U.openSheet('carry', [
    h('h3', null, c ? '繰越ポイントを編集' : '繰越ポイントを追加'),
    h('div.stack', null,
      h('label.field', null, h('span', null, '名前'), name),
      h('div.grid2', null, h('label.field', null, h('span', null, '累計pt'), pt), h('label.field', null, h('span', null, '試合数（任意）'), games))),
    h('div.sheet-actions', null,
      h('button.btn.primary', { type: 'button', onclick: saveIt }, '保存'),
      c ? h('button.btn.danger', { type: 'button', onclick: () => deleteCarry(c.id) }, '削除') : null,
      h('button.link', { type: 'button', onclick: U.closeSheet }, '閉じる'))
  ]);
}
async function deleteCarry(id) {
  const c = state.carry.find(x => x.id === id); if (!c) return;
  if (!await U.ask({ title: '繰越ポイントを削除', body: `「${c.name}」の繰越ポイントを削除します。`, ok: '削除する', danger: true })) return;
  state.carry = state.carry.filter(x => x.id !== id);
  save(); renderCarry();
}

/* =========================================
   バックアップ
========================================= */
function allSessionsForExport(curTitle) {
  const all = state.archives.slice();
  if (state.current.games.length) all.push(Object.assign({}, state.current, { title: state.current.title || curTitle }));
  return all;
}
function exportData() {
  const all = allSessionsForExport('対局中データ');
  if (!all.length && !state.carry.length && !state.seasons.length) { toast('書き出すデータがありません'); return; }
  const blob = new Blob([JSON.stringify({ app: 'mahjong-settle', version: 3, exportedAt: Date.now(), archives: all, carry: state.carry, seasons: state.seasons, faces }, null, 2)], { type: 'application/json' });
  download(blob, `mahjong_backup_${ymd()}.json`);
  writeKey(KEY_EXPORT, String(Date.now()));
  if (ui.screen === 'history') renderBackupNote();
  if (ui.screen === 'settings') renderBackupInfo();
  toast('書き出しました');
}
// 表計算ソフト（Excel・Numbers・Googleスプレッドシート）で開ける形
function exportCsv() {
  const all = allSessionsForExport('対局中');
  if (!all.some(s => s.games.length)) { toast('書き出す試合がありません'); return; }
  download(new Blob([buildCsv(all, fmtDate)], { type: 'text/csv;charset=utf-8' }), `mahjong_games_${ymd()}.csv`);
  toast('CSVを書き出しました');
}
function renderBackupInfo() {
  const last = Number(readKey(KEY_EXPORT)) || 0;
  $('now-backup').textContent = last ? `${fmtDate(last).slice(0, 10)}` : 'まだ';
  $('backup-last').textContent = last ? `最後の書き出し: ${fmtDate(last)}（${Math.floor((Date.now() - last) / DAY)}日前）` : 'まだ書き出したことがありません';
}
function importData(ev) {
  const file = ev.target.files[0]; ev.target.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    let fresh, newCarry, newSeasons, newFaces, incoming;
    try {
      const data = JSON.parse(reader.result);
      if (data.app !== 'mahjong-settle' || !Array.isArray(data.archives)) throw new Error('このアプリのバックアップファイルではありません');
      incoming = data.archives.map(a => (data.version >= 3 ? sanitizeSession(a) : sessionFromLegacy(a)));
      if (incoming.some(s => s === null)) throw new Error('ファイルの中身が正しくありません');
      const known = new Set(state.archives.concat([state.current]).map(sessionKey));
      fresh = incoming.filter(s => { const k = sessionKey(s); if (known.has(k)) return false; known.add(k); return s.games.length > 0; });
      // 繰越ポイントは、まだ登録のない名前だけ追加する（すでにある名前は上書きしない）
      const knownCarry = new Set(state.carry.map(c => nameKey(c.name)));
      newCarry = sanitizeCarry(data.version >= 3 ? data.carry : []).filter(c => !knownCarry.has(nameKey(c.name)));
      const knownIds = new Set(state.seasons.map(x => x.id)), knownSeasons = new Set(state.seasons.map(seasonKey));
      newSeasons = sanitizeSeasons(data.seasons).filter(x => !knownIds.has(x.id) && !knownSeasons.has(seasonKey(x)));
      newFaces = sanitizeFaces(data.faces);
    } catch (e) { toast('読み込めませんでした: ' + e.message, 4500); return; }
    if (!fresh.length && !newCarry.length && !newSeasons.length) { toast('新しいデータはありませんでした（すべて登録済み）'); return; }
    const what = [`対局 ${fresh.length} 件`, newCarry.length ? `繰越ポイント ${newCarry.length} 人ぶん` : '', newSeasons.length ? `シーズン ${newSeasons.length} 件` : ''].filter(Boolean).join('、');
    if (!await U.ask({ title: 'バックアップの読み込み', body: `${what}を追加します。\n（登録済みの対局 ${incoming.length - fresh.length} 件は除きます）`, ok: '追加する' })) return;
    fresh.forEach(s => { if (!s.endedAt && !s.dateText) s.endedAt = Date.now(); state.archives.push(s); });
    state.archives.sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0));
    state.carry = sanitizeCarry(state.carry.concat(newCarry));
    state.seasons = state.seasons.concat(newSeasons);
    mergeFaces(faces, newFaces); ensureFaces(); saveFaces();
    save(); refreshKnownNames();
    if (ui.screen === 'history') renderHistory();
    if (ui.screen === 'settings') renderCarry();
    toast(`${what}を読み込みました`);
  };
  reader.readAsText(file);
}

/* =========================================
   みんなに共有（ホスト）
   いまの対局（state.current）を、そのまま参加者の画面に映す。記録を変えたら save() のたびに送る。
   部屋の鍵は端末に残しておき、ページを開き直しても同じQRのまま再開する（参加者は自動でつなぎ直す）。
========================================= */
const share = {
  room: null, starting: false, epoch: 0, n: 0, lastKey: '', editors: new Set(), locked: false,
  roster: [], net: { up: 0, total: 2 }, tick: null, beat: null, debounce: null, saved: null, fin: null, ruleWarned: false, bigWarned: false,
  tbT: null, liveKey: '', liveBig: false, seatOf: new Map(), tbEnd: null   // seatOf: 参加者(gid) → えらんだメンバー
};
const sharing = () => !!share.room;
function hostName() { try { return cleanName(localStorage.getItem(KEY_NAME) || '') || 'ホスト'; } catch (e) { return 'ホスト'; } }
function joinUrl() { return new URL('online.html', location.href).href.split('#')[0] + '#' + share.room.qr; }

async function startShare(saved) {
  if (share.room || share.starting) return;
  if (!window.NomiRoom || !window.crypto || !crypto.subtle || !window.WebSocket) { toast('この端末（ブラウザ）では共有を使えません'); return; }
  if (!validRule(state.rule)) { toast('ルールの設定（ウマの合計など）を直してから共有してください', 4000); return; }
  share.starting = true; renderShareBtn(); renderShareSheet();
  let room;
  try {
    room = await NomiRoom.host({ onNet: shareNet, onJoin: shareJoin, onLeave: shareLeave, onMsg: shareMsg }, saved ? saved.room : null);
  } catch (e) {
    share.starting = false; renderShareBtn(); renderShareSheet();
    toast('共有を始められませんでした: ' + e.message, 4500);
    return;
  }
  share.starting = false;
  share.room = room; share.epoch = randInt(2147483647); share.n = 0; share.lastKey = ''; share.liveKey = ''; share.fin = null;
  share.editors = new Set(saved && room.resumed && Array.isArray(saved.editors) ? saved.editors.filter(x => typeof x === 'string') : []);
  share.locked = !!(saved && room.resumed && saved.locked); room.setLocked(share.locked);
  share.seatOf = new Map(saved && room.resumed && Array.isArray(saved.seats) ? saved.seats.filter(x => Array.isArray(x) && typeof x[0] === 'string' && Number.isInteger(x[1]) && x[1] >= 0 && x[1] <= 3) : []);
  share.tbEnd = null;
  share.roster = buildRoster();
  clearInterval(share.tick); share.tick = setInterval(shareTick, 6000);
  clearInterval(share.beat); share.beat = setInterval(touchShare, 30000);
  persistShare(); U.wake(true);
  renderShareBtn(); renderShareSheet();
  broadcastSnap(true, true);
}

async function stopShare() {
  if (!share.room) return;
  if (!await U.ask({ title: '共有をやめる', body: '参加している人の画面は、つながらなくなります。\n（この卓の記録は、このスマホに残ります）', ok: '共有をやめる', danger: true })) { openShare(); return; }
  const room = share.room;
  if (!room) return;
  share.room = null; share.roster = []; share.fin = null; share.saved = null; share.bigWarned = false;
  clearInterval(share.tick); clearInterval(share.beat); clearTimeout(share.debounce);
  try { room.close(); } catch (e) { /* もう閉じている */ }
  try { localStorage.removeItem(KEY_SHARE); } catch (e) { /* 消せなくても、時間がたてば再開しない */ }
  U.wake(false); U.hideBanner(); renderShareBtn();
  toast('共有をやめました');
}

// 部屋の鍵などを端末に残す（参加者の出入りで変わる）。touchShare は「まだ共有中」の時刻だけ更新する
async function persistShare() {
  const room = share.room; if (!room) return;
  try {
    const r = await room.persist();
    if (share.room !== room) return;
    share.saved = r; touchShare();
  } catch (e) { /* 残せなくても共有は続ける */ }
}
function touchShare() {
  if (!share.room || !share.saved) return;
  try { localStorage.setItem(KEY_SHARE, JSON.stringify({ v: 1, at: Date.now(), room: share.saved, editors: Array.from(share.editors), locked: share.locked, seats: Array.from(share.seatOf.entries()) })); } catch (e) { /* 同上 */ }
}
function resumeShare() {
  const s = readJSON(KEY_SHARE);
  if (!s) return;
  const age = Date.now() - (Number(s.at) || 0);
  if (s.v !== 1 || !s.room || !(age >= -60000 && age < SHARE_RESUME_MS)) { try { localStorage.removeItem(KEY_SHARE); } catch (e) { /* 次回 */ } return; }
  startShare(s).then(() => {
    if (share.room) toast(share.room.resumed ? '共有を再開しました（参加している人は自動でつながります）' : '共有を始め直しました（QRが変わりました）', 4000);
  });
}

function snapNow() { return sessionToSnap(state.current, state.rule, share.epoch, 0, faces); }
function snapOk(snap) {
  if (state.current.games.length <= SYNC_MAX_GAMES && snapEnvelopeSize(snap) <= SYNC_MAX_ENV) {
    if (share.bigWarned) { share.bigWarned = false; U.hideBanner(); }
    return true;
  }
  if (!share.bigWarned) { share.bigWarned = true; U.banner('試合が多すぎて、参加者の画面を更新できません（対局を終了して、新しい対局にしてください）'); }
  return false;
}
// 卓の記録を全員に送る。force でなければ、変わったときだけ
function broadcastSnap(reliable, force) {
  const room = share.room; if (!room) return;
  if (!validRule(state.rule)) {
    if (!share.ruleWarned) { share.ruleWarned = true; toast('ルールの設定が正しくないので、参加者の画面を更新できません', 4000); }
    return;
  }
  share.ruleWarned = false;
  const snap = snapNow(), key = JSON.stringify(snap);
  if (!force && key === share.lastKey) return;
  if (!snapOk(snap)) return;
  share.lastKey = key;
  snap.n = ++share.n;
  room.bcast(snap, !!reliable);
}
function sendSnapTo(id) {
  const room = share.room; if (!room || !validRule(state.rule)) return;
  const snap = snapNow();
  if (!snapOk(snap)) return;
  snap.n = ++share.n;
  room.sendTo(id, snap, true);
}
function shareChanged() {
  if (!share.room) return;
  clearTimeout(share.debounce);
  share.debounce = setTimeout(() => broadcastSnap(true, false), 150);
}
// 対局を終えたとき: 終わった卓の記録を送る（参加者は、自分の履歴にも保存できる）
function shareFinished(s) {
  const room = share.room; if (!room || !validRule(state.rule)) return;
  const snap = sessionToSnap(s, state.rule, share.epoch, ++share.n, faces);
  if (snapEnvelopeSize(snap) > SYNC_MAX_ENV) return;
  const msg = finMsg(newId(), snap);
  room.bcast(msg, true);
  // 一時的に切れていた人にも届くよう、しばらく送り直す（そのとき参加していた人だけ）
  share.fin = { msg, ids: Array.from(room.peers.keys()), until: Date.now() + 20000 };
}
function shareTick() {
  const room = share.room; if (!room) return;
  broadcastSnap(false, true);
  room.bcast({ t: 'roster', players: share.roster }, false);
  sendLive(false, null, true);
  if (share.tbEnd) { if (Date.now() > share.tbEnd.until) share.tbEnd = null; else room.bcast(share.tbEnd.msg, false); }
  if (seatG && seatG.st === 'play') room.bcast(seatToMsg(seatG), false);
  if (share.fin) {
    if (Date.now() > share.fin.until) share.fin = null;
    else share.fin.ids.forEach(id => { if (room.peers.has(id)) room.sendTo(id, share.fin.msg, false); });
  }
}

// p: 点棒モードでえらんだメンバー（-1 = なし）
function buildRoster() {
  const list = [{ id: 0, name: hostName(), ed: true, p: tb.me }];
  if (share.room) share.room.peers.forEach(p => { const m = share.seatOf.get(p.gid); list.push({ id: p.id, name: p.name, ed: share.editors.has(p.gid), p: Number.isInteger(m) ? m : -1 }); });
  return list;
}
function pushRoster() {
  share.roster = buildRoster();
  if (share.room) share.room.bcast({ t: 'roster', players: share.roster }, true);
  renderShareBtn(); renderShareSheet();
  if (tb.live) renderTenbou(false);   // スマホのつながっている人が変わった（代わりに承諾する人も変わる）
}
function shareNet(s) {
  share.net = s; renderShareBtn();
  const pill = $('share-status');
  if (pill) { pill.className = 'status-pill' + (s.up ? '' : ' warn'); pill.lastChild.textContent = s.up ? `中継 ${s.up}/${s.total}` : '再接続中…'; }
}
function shareJoin(p) {
  pushRoster();
  setTimeout(() => { sendSnapTo(p.id); if (tb.live) sendLive(true, p.id, true); }, 400);
  toast(p.returning ? `${p.name} さんがつなぎ直しました` : `${p.name} さんが参加しました`);
  persistShare();
}
function shareLeave(p, why) {
  pushRoster();
  if (why !== 'kicked') toast(`${p.name} さんが抜けました`);
}

// 参加者から届いたもの: 卓のリクエスト・席決めの牌・（入力を許可した人の）試合の記録
function shareMsg(id, o) {
  const room = share.room;
  if (!room || !o || typeof o.t !== 'string') return;
  if (o.t === 'req') { sendSnapTo(id); sendLive(true, id, true); if (seatG && seatG.st === 'play') room.sendTo(id, seatToMsg(seatG), true); return; }
  if (o.t === 'lact') { tbRemote(id, o); return; }
  if (o.t === 'iam') { tbIam(id, o.p); return; }
  if (o.t === 'seatpick') { if (seatG && o.id === seatG.id && Number.isInteger(o.k) && seatAutoTile(seatG) < 0) seatPickHost(o.k); return; }
  if (o.t !== 'rec') return;
  const p = room.peers.get(id); if (!p) return;
  const no = why => room.sendTo(id, { t: 'no', op: typeof o.op === 'string' ? o.op.slice(0, 40) : '', why }, true);
  if (!share.editors.has(p.gid)) { no('noperm'); return; }
  p.ops = p.ops || new Set();
  if (typeof o.op === 'string' && p.ops.has(o.op)) { room.sendTo(id, { t: 'ok', op: o.op }, true); return; }   // 再送された記録は、二重にしない
  const rule = state.rule;
  const v = validateRec(o, state.current.games.length, rule);
  if (!v.ok) { no(v.why); return; }
  const now = Date.now();
  if (now - (p.lastRec || 0) < 600) { no('rate'); return; }                              // 連打対策
  p.lastRec = now;
  const gid = newId();
  state.current.games.push({ id: gid, at: now, scores: v.scores, pts: v.result.players.map(x => x.pt), ranks: v.result.players.map(x => x.rank), rule: cloneRule(rule) });
  p.ops.add(o.op); if (p.ops.size > 60) p.ops.delete(p.ops.values().next().value);
  room.sendTo(id, { t: 'ok', op: o.op }, true);
  save(); refreshKnownNames();
  renderSub(); renderBoard(true); renderEntry(); renderPanes();
  offerUndo(`${p.name} さんが第${state.current.games.length}試合を記録しました`, () => {
    const k = state.current.games.findIndex(g => g.id === gid); if (k < 0) return;
    state.current.games.splice(k, 1);
    save(); renderPlay(true); toast('記録を取り消しました');
  });
}

/* ---- 共有ボタン・シート ---- */
function renderShareBtn() {
  // 対局画面と点棒モードの、2つの共有ボタン
  [['share-btn', 'share-label'], ['tb-share-btn', 'tb-share-label']].forEach(([bid, lid]) => {
    const b = $(bid), lbl = $(lid);
    if (!share.room) {
      b.className = 'share-btn'; lbl.textContent = share.starting ? '準備中…' : '共有';
      b.setAttribute('aria-label', 'みんなに共有');
      return;
    }
    const guests = share.room.peers.size, down = share.net.up === 0;
    b.className = 'share-btn ' + (down ? 'warn' : 'on');
    lbl.textContent = down ? '再接続中' : (guests ? `共有中 ${guests}人` : '共有中');
    b.setAttribute('aria-label', '共有中。参加者とQRを見る');
  });
}
function openShare() { U.openSheet('share', shareNodes()); }
function renderShareSheet() { if (U.sheetKind() === 'share') U.refillSheet(shareNodes()); }
function sharePoint(d, title, text) { return h('div.share-pt', null, icon(d), h('div', null, h('b', null, title), text)); }
const ICON_PHONE = 'M8 2.5h8a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zM11 18.5h2';
const ICON_CHECK = 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0zM8.5 12.3l2.4 2.4 4.6-4.9';
const ICON_QR = 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM14 20h2.5M20 14v2.5';

function shareNodes() {
  if (!share.room) {
    return [
      h('h3', null, 'みんなに共有'),
      h('div.share-intro', null,
        sharePoint(ICON_PHONE, '全員のスマホに、この卓が映る', '順位・グラフ・精算が、記録したそばから参加者の画面に出ます。'),
        sharePoint(ICON_CHECK, '保存の手間なし', '記録はいつもどおり、このスマホの対局に残ります。終わったら「対局を終了して保存」だけ。'),
        sharePoint(ICON_QR, '参加はQRを読むだけ', 'アプリを入れていない人も、カメラで読み取れば参加できます。通信は暗号化されます。')),
      h('div.sheet-actions', null,
        h('button.btn.primary', { type: 'button', disabled: share.starting, onclick: () => startShare(null) }, share.starting ? '準備中…' : '共有を始める'),
        h('a.btn', { href: 'online.html' }, 'ほかの人の卓に参加する'),
        h('button.link', { type: 'button', onclick: U.closeSheet }, '閉じる'))
    ];
  }
  const room = share.room, url = joinUrl(), down = share.net.up === 0;
  const nodes = [h('div.sheet-head', null, h('h3', null, 'みんなに共有'),
    h('span.status-pill', { id: 'share-status', class: down ? 'warn' : null }, h('i'), down ? '再接続中…' : `中継 ${share.net.up}/${share.net.total}`))];
  if (!share.locked) {
    const cv = h('canvas', { role: 'img', 'aria-label': '参加用のQRコード' });
    try { U.drawQR(url, cv, Math.min(window.innerWidth - 120, 232)); } catch (e) { /* QRが描けなくてもリンクは送れる */ }
    nodes.push(h('div.qr-wrap', null, cv, h('p.qr-cap', null, '参加する人は、スマホの', h('b', null, 'カメラでこのQRを読み取る'), 'だけ。', h('br'), 'リンクをLINEなどで送っても参加できます。')));
    nodes.push(h('div.btn-row', null,
      h('button.btn.sm.gold-line', { type: 'button', onclick: async () => { const r = await U.shareLink({ title: '麻雀精算', text: '麻雀の卓に参加してね', url }); if (r === 'copied') toast('参加リンクをコピーしました'); else if (r === 'fail') toast('送れませんでした'); } }, 'リンクを送る'),
      h('button.btn.sm', { type: 'button', onclick: async () => toast((await U.copyText(url)) ? '参加リンクをコピーしました' : 'コピーできませんでした') }, 'コピー')));
  } else {
    nodes.push(h('p.note', null, '受付を締めています。新しい人は入れません（通信が切れただけの人は、自動で戻れます）。'));
  }
  nodes.push(h('div.sheet-sec', null, `参加者（${share.roster.length}人）`));
  nodes.push(h('div.people', null, share.roster.map(p => h('div.prow', null,
    h('span.pn', null, p.id === 0 ? 'あなた' : p.name, h('small', null, p.id === 0 ? 'ホスト（点数を記録する人）' : (p.ed ? '点数を入力できる' : '見るだけ'))),
    p.id === 0 ? null : h('span.pb', null,
      h('button.pbtn', { type: 'button', class: p.ed ? 'on' : null, onclick: () => toggleEditor(p.id) }, p.ed ? '入力: 許可中' : '入力を許可'),
      h('button.pbtn.kick', { type: 'button', onclick: () => kickPeer(p.id) }, '外す'))))));
  if (share.roster.length < 2) nodes.push(h('p.hint', null, 'まだ誰も参加していません。'));
  nodes.push(h('div.lock-row', null,
    h('div', null, h('b', null, share.locked ? '受付を締めています' : '全員そろったら受付を締める'), share.locked ? '新しい人は入れません' : 'QRを知っている人が、あとから入れなくなります'),
    h('button.pbtn', { type: 'button', class: share.locked ? 'on' : null, onclick: toggleLock }, share.locked ? '再開する' : '締める')));
  nodes.push(h('div.sheet-actions', null,
    h('button.btn.primary', { type: 'button', onclick: U.closeSheet }, 'とじる'),
    h('button.link.danger', { type: 'button', onclick: stopShare }, '共有をやめる')));
  return nodes;
}
function toggleEditor(id) {
  const peer = share.room && share.room.peers.get(id); if (!peer) return;
  if (share.editors.has(peer.gid)) share.editors.delete(peer.gid); else share.editors.add(peer.gid);
  pushRoster(); touchShare();
}
async function kickPeer(id) {
  const peer = share.room && share.room.peers.get(id); if (!peer) return;
  const ok = await U.ask({ title: `${peer.name} さんを外す`, body: 'この人の画面は、つながらなくなります（同じ画面からは入り直せません）。', ok: '外す', danger: true });
  if (ok && share.room && share.room.peers.get(id) === peer) { share.editors.delete(peer.gid); share.room.kick(id); persistShare(); }
  openShare();
}
function toggleLock() {
  if (!share.room) return;
  share.locked = !share.locked; share.room.setLocked(share.locked);
  renderShareSheet(); touchShare();
}

/* =========================================
   点棒モード: アガリ・流局を1局ずつ入れて、点数を計算する（計算は hand.js、画面は tenbou.js）
   ふだんは見えない。対局画面のいちばん下のボタンから開く。
   このスマホの画面は2つ:
   - 自分の点数（それぞれのスマホをつないだとき）: 自分の点数が主役。アガった人が自分のスマホで申告して、
     払う人が承諾すると点数が動く。スマホのない人の分は、このスマホが代わりに承諾する
   - 全員の点数（記録係）: 1台で全員の局を入れる・前の局を直す
   終局したら、自動で試合として記録する（局の記録ごと。取り消して続けることもできる）。
   進行中の半荘は mahjong_live に残す（開き直しても続きから）。
========================================= */
const KEY_LIVE = 'mahjong_live';
const tb = { live: null, open: false, prev: null, setup: null, sel: -1, me: -1, view: 'all' };
let tbRaw = null;
const tbTable = MJTenbou.Table($('tb-main'), { names: names4, canEdit: () => true, host: true, act: tbLocal, footer: tbFooter, claimBar: tbClaimBar, segKey: 'mj_tb_seg' });
const tbSeatView = MJTenbou.Seat($('tb-seat'), { names: names4, me: () => tb.me, act: tbLocalSeat, host: true, phone: s => tbPhones().has(s), proxy: tbProxy, menu: tbSeatMenu });
const tbMemberOk = m => Number.isInteger(m) && m >= -1 && m <= 3;

function tbLoad() {
  const d = readJSON(KEY_LIVE), ok = !!(d && d.v === 1);
  tb.live = ok ? tbCleanLive(d.live) : null;
  tb.open = ok && d.open === true;
  tb.prev = ok && d.prev && tbIsSeats(d.prev.seats) ? { seats: d.prev.seats.slice(), opt: tbOpt(d.prev.opt) } : { seats: [0, 1, 2, 3], opt: tbOpt(null) };
  tb.me = ok && tbMemberOk(d.me) ? d.me : -1;
  tb.view = ok && d.view === 'me' ? 'me' : 'all';
  tbRaw = readKey(KEY_LIVE);
}
function tbStore() {
  try { localStorage.setItem(KEY_LIVE, JSON.stringify({ v: 1, live: tb.live, open: tb.open, prev: tb.prev, me: tb.me, view: tb.view })); tbRaw = localStorage.getItem(KEY_LIVE); } catch (e) { /* 残せなくても、この画面では続けられる */ }
}
function tbSave() { tbStore(); tbShare(); }
function tbChanged(anim) { tbSave(); renderTenbou(anim); }

function openTenbou() { tb.open = true; tbStore(); showScreen('tenbou'); }
function closeTenbou() { tb.open = false; tbStore(); showScreen('play'); }
const tbSeatOn = () => !!tb.live && tb.me >= 0 && tb.view === 'me';
function tbSetView(v) { tb.view = v; tbStore(); renderTenbou(false); window.scrollTo(0, 0); }

function renderTenbou(anim) {
  renderTbEntry();
  const seatView = ui.screen === 'tenbou' && tbSeatOn();
  $('tb-seat').hidden = !seatView;
  $('tb-main').hidden = seatView;
  document.body.classList.toggle('seat-fill', seatView);   // 自分の画面: 卓を画面いっぱいに、ボタンを下に
  // 自分の画面は、ほかの画面を見ているときも描いておく（承諾の画面は、どこにいても出す）
  tbSeatView.render(tb.live, anim && seatView);
  if (ui.screen !== 'tenbou' || seatView) return;
  if (tb.live) { tbTable.render(tb.live, anim); return; }
  tbTable.render(null);
  renderTbSetup();
}
// 対局画面のいちばん下の入口
function renderTbEntry() {
  const L = tb.live;
  $('tb-entry').classList.toggle('on', !!L);
  $('tb-entry-title').textContent = L ? '点棒モードにもどる' : '点棒モード';
  if (!L) { $('tb-entry-sub').textContent = 'アガリを1局ずつ入れて自動計算'; return; }
  const R = tbRun(L);
  $('tb-entry-sub').textContent = R.end ? `終局しました（${L.hands.length}局）。結果を記録してください` : `${tbHandName(R.ri, R.hb)} ・ ${L.hands.length}局を記録${L.claim && L.claim.st === 'wait' ? ' ・ 申告を確認中' : ''}`;
}

/* ---- スマホと席 ---- */
// スマホがつながっている席（このスマホの席と、席をえらんだ参加者）
function tbPhones() {
  const L = tb.live, set = new Set();
  if (!L) return set;
  if (tb.me >= 0) set.add(L.seats.indexOf(tb.me));
  if (share.room) share.room.peers.forEach(p => { const m = share.seatOf.get(p.gid); if (Number.isInteger(m) && m >= 0 && m !== tb.me) set.add(L.seats.indexOf(m)); });
  return set;
}
// このスマホが代わりに承諾する席（スマホがつながっていない人）
function tbProxy() { const ph = tbPhones(); return [0, 1, 2, 3].filter(s => !ph.has(s)); }
function tbHostSeat() { return tb.live && tb.me >= 0 ? tb.live.seats.indexOf(tb.me) : -1; }
function tbPeerSeat(p) { const m = share.seatOf.get(p.gid); return tb.live && Number.isInteger(m) && m >= 0 && m !== tb.me ? tb.live.seats.indexOf(m) : -1; }
// 参加者が「自分はこの人」と知らせてきた（同じ人をえらんだスマホがあれば、あとから来た人にする）
function tbIam(id, m) {
  const room = share.room, p = room && room.peers.get(id);
  if (!p || !tbMemberOk(m)) return;
  if (m >= 0 && m === tb.me) { room.sendTo(id, { t: 'iamno', p: m }, true); return; }
  if (m >= 0) Array.from(share.seatOf.keys()).forEach(gid => { if (share.seatOf.get(gid) === m && gid !== p.gid) share.seatOf.delete(gid); });
  if (m < 0) share.seatOf.delete(p.gid); else share.seatOf.set(p.gid, m);
  pushRoster(); touchShare(); renderTenbou(false);
}
// このスマホの人を変えた: 同じ人をえらんでいた参加者の席は外す
function tbSetMe(m) {
  tb.me = m;
  if (m >= 0) Array.from(share.seatOf.keys()).forEach(gid => { if (share.seatOf.get(gid) === m) share.seatOf.delete(gid); });
  if (share.room) { pushRoster(); touchShare(); }
}

/* ---- はじめる前: このスマホの画面・席・ルール ---- */
// このスマホの画面のえらび方の絵: 自分のスマホ / 卓をかこむ4人
const TB_MODE_ICON = {
  me: 'M8.5 2.5h7a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zM10.5 18.5h3',
  all: 'M9.5 8.5h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1zM10.4 4a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M10.4 20a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M2.4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M18.4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0'
};
function tbStartOk(rule) { return Number.isInteger(rule.start) && rule.start >= 1000 && rule.start <= 200000 && rule.start % 100 === 0; }
function tbGuessMe() {
  if (tb.me >= 0) return tb.me;
  const k = nameKey(hostName());
  const hit = [0, 1, 2, 3].filter(i => nameKey(state.current.names[i]) === k && k !== '');
  return hit.length === 1 ? hit[0] : -1;
}
function renderTbSetup() {
  if (!tb.setup) tb.setup = { seats: tb.prev.seats.slice(), opt: tbOpt(tb.prev.opt), mode: tb.me >= 0 || (share.room && share.room.peers.size) ? 'me' : 'all', me: tbGuessMe() };
  const S = tb.setup, names = names4(), rule = state.rule, ok = tbStartOk(rule) && (S.mode === 'all' || S.me >= 0);
  const guests = share.room ? share.room.peers.size : 0;
  add(clear($('tb-main')), h('div.tb-setup', null, [
    card('このスマホの画面', null, [
      h('div.tb-viewopts.tb-viewseg', { role: 'radiogroup', 'aria-label': 'このスマホの画面' },
        [['me', '自分の点数', 'それぞれのスマホで、アガリを申告・承諾する', TB_MODE_ICON.me], ['all', '全員の点数', 'この1台で、全員の分を入れる（記録係）', TB_MODE_ICON.all]].map(([k, t, sub, d]) =>
          h('button.tb-viewopt', { type: 'button', role: 'radio', class: S.mode === k ? 'on' : null, 'aria-checked': S.mode === k ? 'true' : 'false', onclick: () => { S.mode = k; renderTbSetup(); } }, icon(d), h('b', null, t), h('small', null, sub)))),
      S.mode === 'me' ? [
        h('div.tb-sec', null, 'あなたはどの人？'),
        h('div.tb-pick', { role: 'radiogroup', 'aria-label': 'あなた' }, [0, 1, 2, 3].map(i => h('button.tb-pbtn', { type: 'button', role: 'radio', class: S.me === i ? 'on' : null, 'aria-checked': S.me === i ? 'true' : 'false', style: { '--pc': PC[i] }, onclick: () => { S.me = i; renderTbSetup(); } }, h('i', null, `P${i + 1}`), h('span', null, names[i])))),
        h('p.hint', null, 'それぞれのスマホに、自分の点数が大きく出ます。アガった人が自分のスマホで申告して、払う人が「承諾」を押すと点数が動きます。',
          guests ? ` いま ${guests}人のスマホがつながっています。` : ' ほかの人のスマホは、右上の「共有」のQRからつなげます（つないでいない人の分は、このスマホが代わりに承諾します）。')
      ] : null
    ]),
    card('席順', h('button.pill', { type: 'button', onclick: openSeat }, '席決め'), [
      MJTenbou.seatTable(S.seats, names, tb.sel, tbSeatTap),
      h('p.hint.center', null, tb.sel >= 0 ? 'もう1人タップすると、席を入れかえます' : '2人をタップすると、席を入れかえます。東の人が起家（最初の親）です。'),
      state.current.names.every(n => n.trim() === '') ? h('div.board-hint', null, h('span', null, '名前を入れておくと、成績が名前ごとに残ります。'), h('button.pill.on', { type: 'button', onclick: openMembers }, '名前を入れる')) : null
    ]),
    h('details.card.sec', { open: !!S.rules, ontoggle: e => { S.rules = e.target.open; } },
      h('summary', null, h('h2', null, 'ルール'), h('span.sec-now', null, [S.opt.len === 'ton' ? '東風戦' : '半荘戦', S.opt.tobi ? '飛びあり' : '飛びなし', S.opt.west ? '西入あり' : ''].filter(Boolean).join('・'))),
      MJTenbou.optRows(S.opt, opt => { S.opt = opt; renderTbSetup(); }),
      h('p.hint', null, `持ち点 ${fmtScore(rule.start)}点 ・ ${ruleLabel(rule)}（設定のルール）。残った供託は、終局のときトップがもらいます。`)),
    h('button.btn.primary', { type: 'button', disabled: !ok, onclick: tbStart }, 'この席で始める'),
    !tbStartOk(rule) ? h('p.err', null, '設定のルールの持ち点を、100点単位（1,000〜200,000点）にしてください') : (S.mode === 'me' && S.me < 0 ? h('p.hint.center', null, '「あなたはどの人？」をえらんでください') : null),
    h('p.hint', null, 'アガリや流局を1局ずつ入れると、点棒のやりとりを計算します。終局したら、局の記録ごと試合として残ります。スマホを横にすると、横向きの画面になります。')
  ]));
}
function tbSeatTap(k) {
  const S = tb.setup; if (!S) return;
  if (tb.sel < 0) tb.sel = k;
  else if (tb.sel === k) tb.sel = -1;
  else { const x = S.seats[tb.sel]; S.seats[tb.sel] = S.seats[k]; S.seats[k] = x; tb.sel = -1; U.buzz(); }
  renderTbSetup();
}
function tbStart() {
  const S = tb.setup, rule = state.rule;
  if (!S || tb.live || !tbStartOk(rule) || (S.mode === 'me' && S.me < 0)) return;
  tb.live = tbNewLive(S.seats, rule, S.opt, Date.now());
  tb.prev = { seats: S.seats.slice(), opt: tbOpt(S.opt) };
  tbSetMe(S.mode === 'me' ? S.me : -1);
  tb.view = S.mode === 'me' ? 'me' : 'all';
  tb.setup = null; tb.sel = -1;
  tbChanged(false);
  window.scrollTo(0, 0);
  toast(`東1局。起家は ${nm(tb.live.seats[0])} さんです`);
}

/* ---- 全員の画面の下: 記録する・ルール・やめる ---- */
function tbFooter(L, R) {
  const n = state.current.games.length + 1;
  return h('div.tb-foot', null,
    h('button.btn' + (R.end || R.yame ? '.primary' : '.gold-line'), { type: 'button', disabled: !L.hands.length, onclick: tbFinishAsk }, `この半荘を記録する（第${n}試合）`),
    h('div.btn-row', null,
      h('button.btn.sm', { type: 'button', onclick: tbOpenSettings }, 'ルール・席'),
      tb.me >= 0 ? h('button.btn.sm.gold-line', { type: 'button', onclick: () => tbSetView('me') }, '自分の画面へ') : h('button.btn.sm', { type: 'button', onclick: closeTenbou }, '対局画面へ')),
    h('button.link.danger', { type: 'button', onclick: tbDiscard }, 'この半荘をやめる（記録しない）'),
    h('p.hint.center', null, `${tbOptText(L.opt)} ・ ${fmtScore(L.start)}点持ち${L.noAuto ? ' ・ 終局しても自動では記録しません' : ''}`));
}
// 自分の画面のメニュー（ホストだけのもの）
function tbSeatMenu() {
  return [
    ['全員の画面（記録係）', 'スマホのない人のアガリを入れる・前の局を直す', () => tbSetView('all')],
    ['参加者・QR', 'ほかの人のスマホをつなぐ', openShare],
    ['この半荘を記録する', 'いまの点数で終局にする', tbFinishAsk],
    ['ルール・席', null, tbOpenSettings],
    ['この半荘をやめる', '記録しない', tbDiscard, true],
    ['対局画面にもどる', null, closeTenbou]
  ];
}
function tbOpenSettings() {
  const L = tb.live; if (!L) return;
  let sel = -1;
  const tap = k => {
    if (tb.live !== L) return;
    if (L.hands.length) { toast('局を記録したあとは、席を入れかえられません'); return; }
    if (sel < 0) sel = k; else if (sel === k) sel = -1;
    else { const x = L.seats[sel]; L.seats[sel] = L.seats[k]; L.seats[k] = x; sel = -1; tbChanged(false); }
    U.refillSheet(nodes());
  };
  const nodes = () => [
    h('h3', null, 'ルール・席'),
    MJTenbou.optRows(L.opt, opt => { if (tb.live !== L) return; L.opt = tbOpt(opt); tbChanged(false); U.refillSheet(nodes()); }),
    h('p.hint', null, 'ルールを変えると、これまでの局も新しいルールで計算し直します。'),
    h('div.sheet-sec', null, '席順'),
    MJTenbou.seatTable(L.seats, names4(), sel, tap),
    h('p.hint.center', null, L.hands.length ? '局を記録したあとは、席を入れかえられません。' : '2人をタップすると、席を入れかえます。'),
    h('div.sheet-sec', null, 'このスマホの人'),
    h('div.tb-pick', { role: 'radiogroup', 'aria-label': 'このスマホの人' }, [0, 1, 2, 3].map(i => h('button.tb-pbtn', { type: 'button', role: 'radio', class: tb.me === i ? 'on' : null, 'aria-checked': tb.me === i ? 'true' : 'false', style: { '--pc': PC[i] },
      onclick: () => { tbSetMe(tb.me === i ? -1 : i); if (tb.me < 0) tb.view = 'all'; tbChanged(false); U.refillSheet(nodes()); } }, h('i', null, `P${i + 1}`), h('span', null, nm(i))))),
    h('p.hint', null, tb.me >= 0 ? 'もう一度押すと、記録係だけになります。' : 'えらぶと、このスマホに「自分の点数」の画面が出ます。'),
    h('div.sheet-actions', null, h('button.btn.primary', { type: 'button', onclick: U.closeSheet }, 'とじる'))
  ];
  U.openSheet('tb-set', nodes());
}
async function tbDiscard() {
  const L = tb.live; if (!L) return;
  if (L.hands.length && !await U.ask({ title: 'この半荘をやめる', body: `記録した${L.hands.length}局は消えます（試合としては記録されません）。`, ok: 'やめる', danger: true })) return;
  if (tb.live !== L) return;
  tb.live = null; tb.setup = { seats: L.seats.slice(), opt: tbOpt(L.opt), mode: tb.me >= 0 ? 'me' : 'all', me: tb.me }; tb.sel = -1;
  tbChanged(false);
  offerUndo('半荘をやめました', () => {
    if (tb.live) { toast('新しい半荘を始めたので、元に戻せません'); return; }
    tb.live = L; tbChanged(false); toast('半荘を元に戻しました');
  });
}

/* ---- 全員の画面からの入力（この端末から・入力を許可した参加者から）。peer は参加者（この端末なら null） ---- */
function tbLocal(a) {
  if (a.x === 'del') { tbDelete(a); return; }
  const r = tbApply(a, null);
  if (!r.ok && r.msg) toast(r.msg, 3500);
}
const tbBy = peer => (peer ? `${peer.name} さんが` : '');
function tbApply(a, peer) {
  const L = tb.live;
  if (!L) return { ok: false, why: 'nolive', msg: '点棒モードの半荘がありません' };
  if (a.id !== L.id || a.b !== L.hands.length) return { ok: false, why: 'stale', msg: '画面が古くなっていました。もう一度入れてね' };
  if (a.x === 'hand') {
    const ev = tbEvent(a.ev);
    if (!ev) return { ok: false, why: 'bad', msg: '入力が正しくありません' };
    if (L.hands.length >= TB_MAX_HANDS) return { ok: false, why: 'full', msg: 'これ以上は記録できません。この半荘を記録してください' };
    tbAddHand(ev, peer);
    return { ok: true };
  }
  if (a.x === 'riichi') {
    if (!tbIsSeat(a.s) || typeof a.on !== 'boolean') return { ok: false, why: 'bad' };
    const has = L.riichi.indexOf(a.s) >= 0;
    if (a.on === has) return { ok: true };
    const sc = tbNow(L, tbRun(L)).scores[a.s];
    L.riichi = a.on ? L.riichi.concat([a.s]).sort((x, y) => x - y) : L.riichi.filter(s => s !== a.s);
    tbChanged(false);
    if (a.on) { U.buzz(); toast(`${nm(L.seats[a.s])} さんのリーチ（1,000点を供託へ）${sc < 1000 ? '。持ち点が1,000点ありません' : ''}`); }
    return { ok: true };
  }
  if (a.x === 'undo') {
    if (!L.hands.length) return { ok: false, why: 'bad' };
    const R0 = tbRun(L), st = R0.steps[R0.steps.length - 1], ev = L.hands.pop(), pend = L.riichi.slice();
    if (ev.k !== 'move') L.riichi = (ev.r || []).slice();   // その局のリーチは、まだかかっている
    L.claim = null;
    tbChanged(true);
    offerUndo(`${tbBy(peer)}${ev.k === 'move' ? '点棒の受け渡し' : tbHandName(st.ri, st.hb)}を取り消しました`, () => {
      if (tb.live !== L || L.hands.length !== R0.steps.length - 1) { toast('そのあとに局が増えたので、元に戻せません'); return; }
      L.hands.push(ev); L.riichi = pend; tbChanged(true); toast('もとに戻しました');
    });
    return { ok: true };
  }
  if (a.x === 'edit') {
    const ev = tbEvent(a.ev);
    if (!ev || !Number.isInteger(a.i) || a.i < 0 || a.i >= L.hands.length) return { ok: false, why: 'bad', msg: '入力が正しくありません' };
    const st = tbRun(L).steps[a.i], old = L.hands[a.i];
    L.hands[a.i] = ev;
    tbChanged(true);
    offerUndo(`${tbBy(peer)}${tbHandName(st.ri, st.hb)}を直しました`, () => {
      if (tb.live !== L || L.hands[a.i] !== ev) return;
      L.hands[a.i] = old; tbChanged(true); toast('もとに戻しました');
    });
    return { ok: true };
  }
  return { ok: false, why: 'bad' };
}
// 局をひとつ記録する（全員の画面から・承諾がそろった申告・自分から払うもの）。終局したら、そのまま試合として記録する
function tbAddHand(ev, peer) {
  const L = tb.live;
  const R0 = tbRun(L), label = ev.k === 'move' ? '点棒の受け渡し' : tbHandName(R0.ri, R0.hb), pend = L.riichi.slice();
  tbPush(L, ev);
  const R1 = tbRun(L), st = R1.steps[R1.steps.length - 1];
  tbChanged(true); U.buzz();
  if (R1.end && !L.noAuto) { tbAutoRecord(); return; }
  offerUndo(`${tbBy(peer)}${label}: ${tbStepTitle(st, s => nm(L.seats[s]))}`, () => {
    if (tb.live !== L || L.hands[L.hands.length - 1] !== ev) { toast('そのあとに局が増えたので、取り消せません'); return; }
    L.hands.pop(); L.riichi = pend; tbChanged(true); toast('記録を取り消しました');
  });
}
async function tbDelete(a) {
  const L = tb.live; if (!L || a.id !== L.id || !Number.isInteger(a.i) || a.i < 0 || a.i >= L.hands.length) return;
  const st = tbRun(L).steps[a.i], ev = L.hands[a.i];
  const label = ev.k === 'move' ? '点棒の受け渡し' : tbHandName(st.ri, st.hb);
  const later = L.hands.length - 1 - a.i;
  if (!await U.ask({ title: `${label}を消す`, body: later ? `この局を消して、あとの${later}局の親・本場・点数を計算し直します。` : 'この局を消します。', ok: '消す', danger: true })) return;
  if (tb.live !== L || L.hands[a.i] !== ev) return;
  L.hands.splice(a.i, 1);
  if (a.i === L.hands.length && ev.k !== 'move') L.riichi = (ev.r || []).slice();
  L.claim = null;
  tbChanged(true);
  offerUndo(`${label}を消しました`, () => {
    if (tb.live !== L) return;
    L.hands.splice(Math.min(a.i, L.hands.length), 0, ev); tbChanged(true); toast('もとに戻しました');
  });
}

/* ---- それぞれのスマホから: 申告・承諾・リーチ・自分から払う・アガリやめ ----
   peer は参加者（このスマホなら null）。このスマホは、スマホのない人の分も承諾できる */
function tbLocalSeat(a) {
  const r = tbSeatAct(a, null);
  if (!r.ok && r.msg) toast(r.msg, 3800);
}
const TB_SEAT_ACTS = ['claim', 'reply', 'cancel', 'pay', 'yame'];
function tbSeatAct(a, peer) {
  const L = tb.live;
  if (!L) return { ok: false, why: 'nolive', msg: '点棒モードの半荘がありません' };
  if (a.id !== L.id) return { ok: false, why: 'stale', msg: '画面が古くなっていました。もう一度やってね' };
  const seat = peer ? tbPeerSeat(peer) : tbHostSeat();
  if (a.x === 'riichi') {
    if (peer && a.s !== seat) return { ok: false, why: 'noperm', msg: '自分のリーチだけ入れられます' };
    return tbApply({ x: 'riichi', id: a.id, b: a.b, s: a.s, on: a.on }, peer);
  }
  const c = L.claim;
  if (a.x === 'reply') {
    const allowed = peer ? [seat] : [seat].concat(tbProxy());
    const r = tbClaimReply(L, a.cid, (Array.isArray(a.ss) ? a.ss : []).filter(s => allowed.indexOf(s) >= 0), a.ok === true);
    if (!r.ok) return { ok: false, why: r.why, msg: r.why === 'stale' ? 'この申告は、もう終わっています' : '承諾できる人ではありません' };
    if (r.no) {
      tbChanged(false);
      toast(`${nm(L.seats[r.seat])} さんが「ちがう」を押しました（${MJTenbou.claimTitle(c, s => nm(L.seats[s]))}）`, 4000);
      return { ok: true };
    }
    if (r.done) tbFinalize(peer); else tbChanged(false);
    return { ok: true };
  }
  if (a.x === 'cancel') {
    if (!c || c.id !== a.cid || c.st !== 'wait') return { ok: true };
    if (peer && tbClaimers(c).indexOf(seat) < 0) return { ok: false, why: 'noperm' };
    c.st = 'cancel'; tbChanged(false);
    return { ok: true };
  }
  // ここから下は、局の数が同じときだけ
  if (a.b !== L.hands.length) return { ok: false, why: 'stale', msg: 'ほかの局が先に記録されました。画面を確かめてね' };
  if (seat < 0) return { ok: false, why: 'noseat', msg: '自分の席をえらんでください' };
  if (a.x === 'claim') {
    const ev = tbEvent(a.ev);
    if (!ev || ['ron', 'tsumo', 'draw', 'abort'].indexOf(ev.k) < 0) return { ok: false, why: 'bad', msg: '申告の中身が正しくありません' };
    if ((ev.k === 'ron' && (ev.w.length !== 1 || ev.w[0] !== seat)) || (ev.k === 'tsumo' && ev.w !== seat)) return { ok: false, why: 'noperm', msg: '自分のアガリだけ申告できます' };
    return tbClaim(ev, seat, peer);
  }
  if (a.x === 'pay') {
    const ev = tbSelfPay(L, tbEvent(a.ev), seat);
    if (!ev) return { ok: false, why: 'bad', msg: '自分から払うものだけ入れられます' };
    if (c && c.st === 'wait' && c.b === L.hands.length) return { ok: false, why: 'busy', msg: '申告を確認中です。少し待ってね' };
    tbAddHand(ev, peer);
    return { ok: true };
  }
  if (a.x === 'yame') {
    const R = tbRun(L);
    if (!R.yame || (peer && seat !== R.dealer)) return { ok: false, why: 'bad', msg: 'いまはアガリやめにできません' };
    const r = tbRecord();
    if (!r.ok) return { ok: false, why: 'rule', msg: r.msg };
    tbAnnounce(r); tbDoneSheet(r);
    return { ok: true };
  }
  return { ok: false, why: 'bad' };
}
// 申告を受けつける。払う人のスマホに承諾の画面が出る（スマホのない人の分は、このスマホが代わりに承諾する）
function tbClaim(ev, by, peer) {
  const L = tb.live;
  // このスマホからの申告なら、スマホのない人の分はそのまま承諾したことにする
  const r = tbClaimAdd(L, ev, by, peer ? [] : tbProxy());
  if (!r.ok) return { ok: false, why: r.why, msg: r.why === 'busy' ? 'ほかの人の申告を確認中です。少し待ってね' : 'これ以上は記録できません。この半荘を記録してください' };
  if (tbClaimDone(r.c)) tbFinalize(peer); else tbChanged(false);
  return { ok: true };
}
// 承諾がそろった申告を、局の結果として記録する
function tbFinalize(peer) {
  const L = tb.live, c = L && L.claim;
  if (!c || !tbClaimDone(c)) return;
  if (c.b !== L.hands.length) { L.claim = null; tbChanged(false); return; }
  tbAddHand(tbClaimEvent(L), peer && c.by === tbPeerSeat(peer) ? peer : null);
}
// 全員の画面: 確認中の申告（代わりに承諾・取り消し）
function tbClaimBar(L) {
  const c = L.claim, w = s => nm(L.seats[s]);
  return h('div.tb-claim', { role: 'status' },
    h('span', null, h('b', null, MJTenbou.claimTitle(c, w)), ' ・ ', c.any ? 'だれか1人の確認待ち' : c.need.map(s => w(s) + (c.ok.indexOf(s) >= 0 ? ' ✓' : ' …')).join('・')),
    h('span.tb-claim-acts', null,
      h('button.pill.on', { type: 'button', onclick: () => { const x = tb.live && tb.live.claim; if (!x || x.id !== c.id || x.st !== 'wait') return; x.ok = x.any ? [x.need[0]] : x.need.slice(); tbFinalize(null); } }, '代わりに承諾'),
      h('button.pill', { type: 'button', onclick: () => { const x = tb.live && tb.live.claim; if (x && x.id === c.id && x.st === 'wait') { x.st = 'cancel'; tbChanged(false); } } }, '取り消す')));
}

/* ---- 半荘を試合として記録する ---- */
function tbRecord() {
  const L = tb.live;
  if (!L) return { ok: false, why: 'nolive', msg: '点棒モードの半荘がありません' };
  const rule = state.rule;
  if (!validRule(rule)) return { ok: false, why: 'rule', msg: 'ルールの設定（ウマの合計など）を直してから記録してください' };
  const res = tbResult(L, rule);
  if (!res.ok) return { ok: false, why: 'rule', msg: res.error };
  const game = { id: newId(), at: Date.now(), scores: res.scores, pts: res.pts, ranks: res.ranks, rule: cloneRule(rule), log: tbLogOf(L) };
  state.current.games.push(game);
  tb.prev = { seats: L.seats.slice(), opt: tbOpt(L.opt) };
  tb.live = null; tb.setup = null; tb.sel = -1;
  save(); tbSave(); refreshKnownNames(); U.buzz();
  renderSub(); renderBoard(false); renderEntry(); renderPanes(); renderTenbou(false);
  return { ok: true, n: state.current.games.length, game, old: L };
}
// 終局したので、自動で記録した
function tbAutoRecord() {
  const r = tbRecord();
  if (!r.ok) { toast(r.msg || '記録できませんでした', 4500); return; }
  tbAnnounce(r); tbDoneSheet(r);
}
function tbUnrecord(game, old) {
  const k = state.current.games.findIndex(g => g.id === game.id);
  if (k < 0 || tb.live) { toast('新しい半荘を始めたので、元に戻せません'); return; }
  state.current.games.splice(k, 1);
  old.noAuto = true;   // 続けるときは、終局しても自動では記録しない
  tb.live = old;
  save(); tbSave(); refreshKnownNames();
  renderPlay(false); renderTenbou(false);
  toast('記録を取り消しました（半荘の続きに戻りました）');
}
function tbStandings(fin, L) {
  const res = tbResult(L, state.rule), order = [0, 1, 2, 3].sort((a, b) => fin.scores[b] - fin.scores[a] || a - b);
  return h('div.standings', null, order.map(k => {
    const p = L.seats[k], pt = res.ok ? res.pts[p] : null, rk = res.ok ? res.ranks[p] : rankOf(fin.scores, k);
    return h('div.sd-row', { class: rk === 1 ? 'top' : null, style: { '--pc': PC[p] } },
      h('span.sd-rk', null, String(rk)), h('span.sd-nm', null, nm(p)), h('span.tb-fs', null, fmtScore(fin.scores[k])),
      pt !== null ? h('b', { class: cls(pt) || null }, fmtPt1(pt)) : null);
  }));
}
async function tbFinishAsk() {
  const L = tb.live; if (!L) return;
  const res = tbResult(L, state.rule);
  if (!res.ok) { toast(res.error, 4500); return; }
  if (!validRule(state.rule)) { toast('ルールの設定（ウマの合計など）を直してから記録してください', 4500); return; }
  const R = res.run;
  const body = h('div', null,
    R.end ? null : h('p.note', null, R.yame ? 'オーラスの親がトップなので、アガリやめで終局にします。' : 'まだ終局していませんが、いまの点数で記録します。'),
    h('div.sheet-sec', null, '終局の点数とポイント'),
    tbStandings(res.fin, L),
    R.pot.length ? h('p.hint', null, `残った供託 ${fmtScore(R.pot.length * 1000)} は、トップの ${nm(L.seats[res.fin.top])} さんへ。`) : null,
    L.riichi.length ? h('p.hint', null, `リーチ中の棒（${L.riichi.map(s => nm(L.seats[s])).join('・')}）は戻します。`) : null);
  if (!await U.ask({ title: `第${state.current.games.length + 1}試合として記録`, body, ok: '記録する' })) return;
  if (tb.live !== L) return;
  const r = tbRecord();
  if (!r.ok) { toast(r.msg || '記録できませんでした', 4500); return; }
  tbAnnounce(r); tbDoneSheet(r);
}
function tbDoneSheet(r) {
  MJTenbou.openResult({ no: r.n, log: r.game.log, game: r.game, names: names4(), me: tb.me, actions: [
    h('button.btn.primary', { type: 'button', onclick: U.closeSheet }, '次の半荘へ'),
    h('button.btn', { type: 'button', onclick: () => { U.closeSheet(); closeTenbou(); } }, '対局画面にもどる'),
    h('button.link', { type: 'button', onclick: () => { U.closeSheet(); tbUnrecord(r.game, r.old); } }, '記録を取り消して、半荘の続きに戻る')
  ] });
}
// 記録した試合の点数の動き
function openMovement(s, gi) {
  const g = s.games[gi]; if (!g || !g.log) return;
  MJTenbou.openGame({ title: `第${gi + 1}試合の点数の動き`, log: g.log, names: [0, 1, 2, 3].map(i => displayName(s.names[i], i)), game: g });
}

/* ---- 共有中: 参加者のスマホにも点棒モードを映す ---- */
function tbWire(L) { return L ? { id: L.id, at: L.at, seats: L.seats, start: L.start, ret: L.ret, opt: L.opt, hands: L.hands, riichi: L.riichi, claim: L.claim, noAuto: L.noAuto } : null; }
function tbShare() {
  if (!share.room) return;
  clearTimeout(share.tbT);
  share.tbT = setTimeout(() => sendLive(true, null, false), 80);
}
// to: 送る相手（null = 全員）。force でなければ、変わったときだけ送る
function sendLive(reliable, to, force) {
  const room = share.room; if (!room) return;
  const msg = { t: 'live', e: share.epoch, n: 0, L: tbWire(tb.live) }, key = JSON.stringify(msg.L);
  if (!to && !force && key === share.liveKey) return;
  if (snapEnvelopeSize(msg) > SYNC_MAX_ENV) {
    if (!share.liveBig) { share.liveBig = true; toast('局が多すぎて、参加者の画面を更新できません。この半荘を記録してください', 5000); }
    return;
  }
  share.liveBig = false;
  if (!to) share.liveKey = key;
  msg.n = ++share.n;
  if (to) room.sendTo(to, msg, true); else room.bcast(msg, !!reliable);
}
// 半荘を記録したことを、参加者に知らせる（結果の画面を出してもらう・局の記録を自分の履歴に残してもらう）
function tbAnnounce(r) {
  const room = share.room; if (!room) return;
  const g = r.game, msg = { t: 'tbend', e: share.epoch, n: ++share.n, no: r.n, L: tbWire(Object.assign({}, r.old, { claim: null, riichi: [] })), g: { scores: g.scores, pts: g.pts, ranks: g.ranks } };
  if (snapEnvelopeSize(msg) > SYNC_MAX_ENV) return;
  room.bcast(msg, true);
  share.tbEnd = { msg, until: Date.now() + 15000 };
}
// 参加者から届いた、点棒モードの入力
//   席をえらんだ人: 自分のアガリの申告・承諾・自分のリーチ・自分から払うもの・アガリやめ
//   入力を許可した人: 全員の画面と同じ入力（局の結果・1局もどす・半荘の記録）
function tbRemote(id, o) {
  const room = share.room, p = room && room.peers.get(id);
  if (!p || typeof o.op !== 'string' || !SYNC_ID_RE.test(o.op) || !o.a || typeof o.a !== 'object') return;
  const op = o.op, reply = (ok, why) => room.sendTo(id, ok ? { t: 'lok', op } : { t: 'lno', op, why: why || 'bad' }, true);
  p.lops = p.lops || new Set();
  if (p.lops.has(op)) { reply(true); return; }   // 再送されたものは、二重にしない
  const a = o.a, now = Date.now();
  if (typeof a.x !== 'string' || !Number.isInteger(a.b) || typeof a.id !== 'string') { reply(false, 'bad'); return; }
  const seatAct = TB_SEAT_ACTS.indexOf(a.x) >= 0 || (a.x === 'riichi' && tbIsSeat(a.s) && a.s === tbPeerSeat(p));
  const editAct = ['hand', 'riichi', 'undo', 'finish'].indexOf(a.x) >= 0 && share.editors.has(p.gid);
  if (!seatAct && !editAct) { reply(false, 'noperm'); return; }
  if (a.x !== 'riichi' && a.x !== 'reply' && now - (p.lastLive || 0) < 400) { reply(false, 'rate'); return; }
  let r;
  if (seatAct) r = tbSeatAct({ x: a.x, id: a.id, b: a.b, ev: a.ev, s: a.s, on: a.on, cid: a.cid, ok: a.ok, ss: a.ss }, p);
  else if (a.x === 'finish') {
    const L = tb.live;
    if (!L || a.id !== L.id || a.b !== L.hands.length) r = { ok: false, why: 'stale' };
    else {
      r = tbRecord();
      if (r.ok) { tbAnnounce(r); const g = r.game, old = r.old; offerUndo(`${p.name} さんが第${r.n}試合を記録しました（点棒モード）`, () => tbUnrecord(g, old)); }
    }
  } else r = tbApply({ x: a.x, id: a.id, b: a.b, ev: a.ev, s: a.s, on: a.on }, p);
  if (r.ok) { p.lastLive = now; p.lops.add(op); if (p.lops.size > 80) p.lops.delete(p.lops.values().next().value); }
  reply(r.ok, r.why);
}

/* =========================================
   ボタン（data-act）と起動
========================================= */
function openRule() { showScreen('settings'); $('sec-rule').open = true; }
const ACT = {
  go: a => showScreen(a),
  openShare, openSeat, openMembers, openTenbou, closeTenbou,
  openEntry, openRule, finish: finishSession,
  carryPaste: openCarryPaste, carryAdd: () => openCarryEdit(null),
  export: exportData, exportCsv, import: () => $('import-file').click(),
  range: a => setRange(a)
};
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('[data-act]');
  if (!t || t.disabled) return;
  const f = ACT[t.dataset.act];
  if (f) { e.preventDefault(); f(t.dataset.arg, t); }
});
$('stats-cur').addEventListener('change', renderStats);
$('stats-carry').addEventListener('change', renderStats);
$('stats-range').addEventListener('keydown', e => {
  const keys = Object.keys(RANGE_NAME), i = keys.indexOf(ui.range);
  const j = { ArrowRight: (i + 1) % keys.length, ArrowLeft: (i + keys.length - 1) % keys.length }[e.key];
  if (j === undefined) return;
  e.preventDefault(); setRange(keys[j]);
  const b = document.querySelector(`#stats-range [data-range="${keys[j]}"]`); if (b) b.focus();
});
$('hist-search').addEventListener('input', renderHistory);
$('rule-preset').addEventListener('change', e => applyPreset(e.target.value));
['rule-start', 'rule-return', 'rule-uma-1', 'rule-uma-2', 'rule-uma-3', 'rule-uma-4'].forEach(id => $(id).addEventListener('input', onRuleInput));
['rule-round', 'rule-tie'].forEach(id => $(id).addEventListener('change', onRuleInput));
$('import-file').addEventListener('change', importData);

if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) U.banner('アプリを新しくしました', { label: '読み込み直す', fn: () => location.reload() });
  });
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(e => console.log('SW failed:', e)); });
}

// ほかのタブ（参加画面など）で履歴が増えていたら、戻ってきたときに読み直す（古い状態で上書きしないため）
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') { touchShare(); return; }
  let raw = null, rawLive = null;
  try { raw = localStorage.getItem(KEY_MAIN); rawLive = localStorage.getItem(KEY_LIVE); } catch (e) { return; }
  if (rawLive !== tbRaw) { tbLoad(); tb.setup = null; tb.sel = -1; renderTenbou(false); tbShare(); }
  if (raw === lastRaw) return;
  load(); renderAll(); showScreen(ui.screen === 'detail' ? 'history' : ui.screen);
  shareChanged();
});
window.addEventListener('pageshow', e => { if (e.persisted) document.dispatchEvent(new Event('visibilitychange')); });
window.addEventListener('pagehide', touchShare);

load();
tbLoad();
migrateOnlineHost();
ui.season = readKey(KEY_SEASON);
if (RANGE_NAME[readKey(KEY_RANGE)]) ui.range = readKey(KEY_RANGE);
else if (readKey(KEY_RANGE) === 'year') ui.range = 'season';   // 前のバージョンの「今年」
U.Tabs($('seg'), KEY_SEG);
renderAll();
if (tb.open) showScreen('tenbou');   // 点棒モードのまま閉じていたら、そのまま続きから
renderShareBtn();
resumeShare();
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* 失敗しても問題なし */ }
})();
