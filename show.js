/* 麻雀精算: 結果発表（試合・対局・シーズンの結果を、画面いっぱいの演出で見せる）
 * 黒の画面に大きな見出し → 下の順位から1人ずつ → 金の帯が横切って1位。途中でタップすると、すぐ全部出る。
 * 動きはすべて CSS の transition（app.css）。ここではクラスを順に付けるだけ。時刻は timelineOf（曲・動画と共通）。
 * 「動きを減らす」設定の端末では、動かさずに結果だけ出す。
 * logic.js / ui.js / sound.js が先に必要。
 */
(function () {
'use strict';
const U = window.MJUI;
const { h, clear, cls, PC, HEX } = U;
const KEY_AUTO = 'mj_show';   // '0' = 試合・対局のあとに自動では出さない
const MAX_ROWS = 3;           // 1位のほかに出す人数（多いシーズンでも、1画面に収める）
let cur = null;

function auto() { try { return localStorage.getItem(KEY_AUTO) !== '0'; } catch (e) { return true; } }
// 設定のスイッチ（対局画面の設定と、参加画面の両方にある）
function bindSwitch(el) {
  el.checked = auto();
  el.addEventListener('change', () => { try { localStorage.setItem(KEY_AUTO, el.checked ? '1' : '0'); } catch (e) { /* 覚えられなくても動く */ } });
}
const still = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

// 文字の幅の目安（全角 = 1）。名前を、はみ出さない大きさで出すため
const widthOf = t => Array.from(t).reduce((a, c) => a + (/[ -~｡-ﾟ]/.test(c) ? 0.6 : 1), 0);
/* 進み方（秒）。snd/ の曲は BPM125（1拍 0.48 秒）で、この時刻に打つ音が入っている。変えるときは曲も作り直すこと。
   n = 2位から下の人数。人数がちがっても、2位と1位が出る時刻は同じ */
function timelineOf(kind, n) {
  const big = kind !== 'game', last = big ? 2.88 : 1.92, step = big && n <= 3 ? 0.48 : 0.24, champ = big ? 4.32 : 2.88;
  return { off: big ? 1.44 : 0.96, list: big ? 1.72 : 1.26, rows: Array.from({ length: n }, (_, i) => last - i * step), blade: champ - 0.43, champ,
    done: champ + (big ? 1.2 : 0.7), end: big ? 10 : 8, track: big ? 'big' : 'game' };
}
// 下からせり上がる文字（枠の外は見えない）
const rise = (sel, ...c) => h(sel + '.sw-m', null, h('span', null, c));

/* o = { kind: 'game' | 'session' | 'season', head: 大きな見出し（英数字）, title, sub, tag: 1位の札（英数字）,
         label: 1位の札の横の文字, rows: [{ rank, name, pt, note, pc, hex（pc と同じ色。canvas 用） }]（順位の順）, ok: ボタンの文字,
         actions: [{ label, fn }], onClose } */
function play(o) {
  if (cur) cur.close();
  U.hideToast();
  const champs = o.rows.filter(r => r.rank === 1), rest = o.rows.filter(r => r.rank !== 1);
  if (!champs.length) { if (o.onClose) o.onClose(); return; }
  const shown = rest.slice(0, MAX_ROWS), more = rest.length - shown.length;
  const back = document.activeElement, t0 = Date.now(), big = o.kind !== 'game';
  const T = timelineOf(o.kind, shown.length), snd = window.MJSound;
  let timers = [], raf = 0, done = 0, closed = false;
  const counts = [];   // 数えながら出す点数 { el, v, from: 始めた時刻 }

  const ptEl = (sel, v, colored) => {
    const num = h('b', { class: colored ? cls(v) : null }, fmtPt1(0)), el = rise(sel, num, h('small', null, 'pt'));
    counts.push(el.count = { v, at: 0, set(x) { num.textContent = fmtPt1(x); } });
    return el;
  };
  const champPt = ptEl('div.sw-cpt', champs[0].pt, false);
  const wide = Math.max(4.6, ...champs.map(r => widthOf(r.name)));
  const rows = shown.map(r => {
    const pt = ptEl('div.sw-pt', r.pt, true);
    return { pt, el: h('div.sw-row', { style: { '--pc': r.pc || 'var(--gold)' } }, rise('div.sw-no', String(r.rank)),
      h('div.sw-nm', null, rise('div.sw-n1', r.name), r.note ? rise('div.sw-n2', r.note) : null), pt) };
  });
  const ok = h('button.sw-btn.main', { type: 'button', onclick: () => close() }, o.ok || 'とじる');
  const say = o.rows.slice(0, MAX_ROWS + 1).map(r => `${r.rank}位 ${r.name} ${fmtPt1(r.pt)}ポイント`).join('、');
  const root = h('div.show', { class: 'k-' + o.kind, role: 'dialog', 'aria-modal': 'true', tabindex: '-1', 'aria-label': `${o.title}の結果。${say}` },
    h('div.sw-bg', { 'aria-hidden': 'true' }, h('i.sw-one', null, '1'), h('i.sw-beam')),
    h('div.sw-intro', { 'aria-hidden': 'true' }, o.head.split(' ').map(w => rise('div.sw-big', w)), h('i.sw-line'), rise('div.sw-jp', o.title)),
    h('div.sw-in', null,
      h('div.sw-top', null, rise('div.sw-h', o.head), h('div.sw-t', null, rise('div.sw-t1', o.title), o.sub ? rise('div.sw-t2', o.sub) : null)),
      h('div.sw-champ', { style: { '--n': wide.toFixed(1) } },
        h('div.sw-tagrow', null, h('div.sw-tag', null, h('span', null, o.tag)), rise('div.sw-label', o.label)),
        champs.map(r => h('div.sw-name', null, Array.from(r.name).map((c, k) => h('span.sw-m', null, h('span', { style: { '--k': k } }, c === ' ' ? '\u00a0' : c))))),
        champPt, champs[0].note && champs.length === 1 ? rise('div.sw-note', champs[0].note) : null),
      h('div.sw-rest', null, rows.map(r => r.el), more > 0 ? h('div.sw-more', null, `ほか ${more} 人`) : null),
      h('div.sw-acts', null, ok, (o.actions || []).map(a => h('button.sw-btn', { type: 'button', onclick: () => { close(); a.fn(); } }, a.label)))),
    h('div.sw-blade', { 'aria-hidden': 'true' }, h('i'), h('i')));

  /* ---- 進み方 ---- */
  const startCount = el => { el.count.at = performance.now(); if (!raf) raf = requestAnimationFrame(tick); };
  function tick(now) {
    raf = 0; let on = false;
    counts.forEach(c => {
      if (!c.at) return;
      const k = Math.min(1, Math.max(0, (now - c.at) / 800));
      c.set(c.v * (1 - Math.pow(1 - k, 4)));
      if (k < 1) on = true; else c.at = 0;
    });
    if (on) raf = requestAnimationFrame(tick);
  }
  function champion() {
    root.classList.add('on-champ'); startCount(champPt);
    if (navigator.vibrate) { try { navigator.vibrate(big ? [30, 50, 30, 50, 90] : [20, 40, 50]); } catch (e) { /* 対応していない端末 */ } }
  }
  function finish() {
    if (done) return;
    done = Date.now();
    timers.forEach(clearTimeout); timers = [];
    root.classList.add('done');
    try { ok.focus({ preventScroll: true }); } catch (e) { /* 動きは同じ */ }
  }
  // 途中でタップ（または動きを減らす設定）: 全部をすぐ出す
  function skip() {
    if (done) return;
    root.classList.add('skip', 'on-head', 'on-list', 'on-champ');
    rows.forEach(r => r.el.classList.add('in'));
    cancelAnimationFrame(raf); raf = 0;
    counts.forEach(c => { c.at = 0; c.set(c.v); });
    if (snd) snd.jump();
    finish();
  }
  function close() {
    if (closed) return;
    closed = true; if (cur && cur.root === root) cur = null;
    timers.forEach(clearTimeout); cancelAnimationFrame(raf);
    if (snd) snd.stop();
    document.removeEventListener('keydown', key, true);
    document.body.classList.remove('show-open'); U.setModal('show', false);
    root.classList.add('out'); setTimeout(() => root.remove(), still() ? 0 : 300);
    if (back && back.isConnected && back !== document.body && !back.closest('input, textarea, #sheet')) { try { back.focus({ preventScroll: true }); } catch (e) { /* 同上 */ } }
    if (o.onClose) o.onClose();
  }
  // うしろの画面のキー操作（数字で入力がひらくなど）には渡さない
  function key(e) {
    e.stopPropagation();
    if (e.key === 'Tab') return;
    if (!done) { e.preventDefault(); if (!e.repeat && Date.now() - t0 > 350) skip(); return; }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  }
  root.addEventListener('click', e => {
    if (e.target.closest('button')) return;
    if (!done) { if (Date.now() - t0 > 350) skip(); return; }      // 「記録する」の二度押しでは飛ばさない
    if (o.kind === 'game' && Date.now() - done > 450) close();     // 毎試合出るので、どこをタップしても閉じる
  });
  document.addEventListener('keydown', key, true);

  cur = { root, close };
  document.body.appendChild(root); document.body.classList.add('show-open'); U.setModal('show', true);
  try { root.focus({ preventScroll: true }); } catch (e) { /* 同上 */ }
  if (snd) snd.play(T.track, T.champ);
  if (still()) { skip(); return; }
  const at = (sec, fn) => timers.push(setTimeout(fn, sec * 1000 + 20));
  at(0, () => root.classList.add('on-intro'));
  at(T.off, () => root.classList.add('off-intro'));
  at(T.list, () => root.classList.add('on-head', 'on-list'));
  rows.forEach((r, i) => at(T.rows[i], () => { r.el.classList.add('in'); startCount(r.pt); }));   // 下の順位から
  at(T.blade, () => root.classList.add('on-blade'));   // 金の帯が画面をおおった瞬間に、1位を出す
  at(T.champ, champion);
  at(T.done, finish);
}

/* ---------- 試合・対局・シーズンの結果を、play（と video.js）に渡す形にする ---------- */
const byRank = rows => rows.sort((a, b) => a.rank - b.rank || b.pt - a.pt);
const two = n => String(n).padStart(2, '0');
// g = 試合 / no = 第何試合
function gameOf(g, no, names) {
  return {
    kind: 'game', head: `GAME ${two(no)}`, title: `第${no}試合`, tag: 'WINNER', label: 'トップ',
    rows: byRank([0, 1, 2, 3].map(i => ({ rank: g.ranks[i], name: names[i], pt: g.pts[i], pc: PC[i], hex: HEX[i], note: g.scores ? fmtScore(g.scores[i]) + ' 点' : '' })))
  };
}
// s = { title, names, games }
function sessionOf(s) {
  const totals = sessionTotals(s);
  return {
    kind: 'session', head: 'FINAL RESULT', title: s.title || '対局', sub: `全${s.games.length}試合`, tag: 'WINNER', label: '優勝',
    rows: byRank(sessionSummary(s).map((p, i) => ({ rank: rankOf(totals, i), name: p.name, pt: p.total, pc: PC[i], hex: HEX[i], note: `トップ ${p.rankCounts[0]}回 ・ 平均 ${p.avgRank.toFixed(2)}位` })))
  };
}
// r = seasonResult の結果
function seasonOf(r, ended) {
  return {
    kind: 'season', head: ended ? 'SEASON RESULT' : 'SEASON RANKING', title: r.season.name, sub: `${ended ? '最終結果' : '途中経過'} ・ ${r.games}試合`, tag: ended ? 'CHAMPION' : 'LEADER', label: ended ? '優勝' : '首位',
    rows: byRank(r.stats.map(x => ({ rank: x.rank, name: x.name, pt: x.total, note: `${x.games}試合 ・ ${x.rank === 1 ? `トップ ${x.rankCounts[0]}回 ・ ` : ''}平均 ${x.avgRank.toFixed(2)}位` })))
  };
}
const game = (g, no, names, more) => play(Object.assign(gameOf(g, no, names), more));
const session = (s, more) => play(Object.assign(sessionOf(s), more));
const season = (r, ended, more) => play(Object.assign(seasonOf(r, ended), more));
// 試合のあとに自動で出してよいか（ほかの画面をひらいている・見ていないときは、じゃましない）
function canAuto() { return auto() && !cur && !U.sheetKind() && document.visibilityState === 'visible'; }

window.MJShow = { play, game, session, season, gameOf, sessionOf, seasonOf, timelineOf, auto, canAuto, bindSwitch, get open() { return !!cur; } };
})();
