/* 麻雀精算: 結果発表（試合・対局・シーズンの結果を、画面いっぱいの演出で見せる）
 * 下の順位から1人ずつ出して、さいごに1位の牌をめくる。途中でタップすると、すぐ全部出る。
 * 「動きを減らす」設定の端末では、動かさずに結果だけ出す。
 * logic.js / ui.js が先に必要。
 */
(function () {
'use strict';
const U = window.MJUI;
const { h, clear, cls, PC } = U;
const KEY_AUTO = 'mj_show';   // '0' = 試合・対局のあとに自動では出さない
const MAX_ROWS = 3;           // 1位のほかに出す人数（多いシーズンでも、1画面に収める）
// 1位が出たときに飛び散る牌 [絵柄, 左(%), 上(%), 傾き]。文字にかからないよう、画面のふちに置く
const TILES = [['man5', 5, 9, -16], ['chun', 95, 7, 14], ['pin5', 3, 41, 12], ['hatsu', 97, 39, -14], ['sou5', 8, 93, 18], ['ton', 92, 94, -10]];
const CONFETTI = ['#f7e6b4', '#dfba6d', '#c9262f', '#f4f0ec', '#3fa577'];
let cur = null;

function auto() { try { return localStorage.getItem(KEY_AUTO) !== '0'; } catch (e) { return true; } }
// 設定のスイッチ（対局画面の設定と、参加画面の両方にある）
function bindSwitch(el) {
  el.checked = auto();
  el.addEventListener('change', () => { try { localStorage.setItem(KEY_AUTO, el.checked ? '1' : '0'); } catch (e) { /* 覚えられなくても動く */ } });
}
const still = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

/* o = { kind: 'game' | 'session' | 'season', brush: 筆文字（img/brush.woff2 にある字だけ）, title, sub,
         label: 1位の筆文字, rows: [{ rank, name, pt, note, pc }]（順位の順）, ok: ボタンの文字,
         actions: [{ label, fn }], onClose } */
function play(o) {
  if (cur) cur.close();
  U.hideToast();
  const champs = o.rows.filter(r => r.rank === 1), rest = o.rows.filter(r => r.rank !== 1);
  if (!champs.length) { if (o.onClose) o.onClose(); return; }
  const shown = rest.slice(0, MAX_ROWS), more = rest.length - shown.length;
  const back = document.activeElement, t0 = Date.now(), big = o.kind !== 'game';
  let timers = [], raf = 0, done = 0, closed = false;
  const counts = [];   // 数えながら出す点数 { el, v, from: 始めた時刻 }

  const ptEl = (tag, v, colored) => {
    const num = h('span', null, fmtPt1(0)), el = h(tag, null, num, h('small', null, 'pt'));
    const c = { v, set(x) { num.textContent = fmtPt1(x); if (colored) el.className = tag.split('.')[1] + ' ' + cls(x); }, at: 0 };
    counts.push(c); el.count = c;
    return el;
  };
  const champPt = ptEl('div.sw-cpt', champs[0].pt, false);
  const rows = shown.map(r => {
    const pt = ptEl('b.sw-pt', r.pt, true);
    return { pt, el: h('div.sw-row', { style: { '--pc': r.pc || 'var(--border-2)' } }, h('span.sw-no', null, String(r.rank)), h('span.sw-nm', null, h('b', null, r.name), r.note ? h('small', null, r.note) : null), pt) };
  });
  const conf = h('div.sw-conf'), act = h('div.sw-acts');
  const ok = h('button.btn.primary', { type: 'button', onclick: () => close() }, o.ok || 'とじる');
  U.add(act, [ok, (o.actions || []).map(a => h('button.btn', { type: 'button', onclick: () => { close(); a.fn(); } }, a.label))]);
  const say = o.rows.slice(0, MAX_ROWS + 1).map(r => `${r.rank}位 ${r.name} ${fmtPt1(r.pt)}ポイント`).join('、');
  const root = h('div.show', { class: 'k-' + o.kind, role: 'dialog', 'aria-modal': 'true', tabindex: '-1', 'aria-label': `${o.title} ${o.brush}。${say}` },
    h('div.sw-rays', { 'aria-hidden': 'true' }),
    h('div.sw-tiles', { 'aria-hidden': 'true' }, TILES.map(([t, x, y, r]) => h('img', { src: `img/tile-${t}.webp`, alt: '', style: { left: x + '%', top: y + '%', '--r': r + 'deg', '--dx': (50 - x) + 'vw', '--dy': (38 - y) + 'vh' } }))),
    conf,
    h('div.sw-in', null,
      h('div.sw-head', null, h('div.sw-brush', null, o.brush), h('div.sw-title', null, o.title), o.sub ? h('div.sw-sub', null, o.sub) : null),
      h('div.sw-champ', null,
        h('img.sw-back', { src: 'img/tile-back.webp', alt: '' }),
        h('div.sw-win', null,
          h('img.sw-cup', { src: big ? 'img/trophy.webp' : 'img/crown.webp', alt: '' }),
          h('div.sw-label', null, o.label),
          h('div.sw-name', { class: champs.length > 1 || Array.from(champs[0].name).length > 8 ? 'long' : null }, champs.map(r => r.name).join('・')),
          champPt, champs[0].note && champs.length === 1 ? h('div.sw-note', null, champs[0].note) : null)),
      h('div.sw-rest', null, rows.map(r => r.el), more > 0 ? h('div.sw-more', null, `ほか ${more} 人`) : null),
      act),
    h('div.sw-flash', { 'aria-hidden': 'true' }));

  /* ---- 進み方 ---- */
  const startCount = el => { el.count.at = performance.now(); if (!raf) raf = requestAnimationFrame(tick); };
  function tick(now) {
    raf = 0; let on = false;
    counts.forEach(c => {
      if (!c.at) return;
      const k = Math.min(1, Math.max(0, (now - c.at) / 650));
      c.set(c.v * (1 - Math.pow(1 - k, 3)));
      if (k < 1) on = true; else c.at = 0;
    });
    if (on) raf = requestAnimationFrame(tick);
  }
  function champion() {
    root.classList.add('on-champ'); startCount(champPt);
    if (navigator.vibrate) { try { navigator.vibrate(big ? [30, 50, 30, 50, 90] : [20, 40, 50]); } catch (e) { /* 対応していない端末 */ } }
    for (let i = 0, n = big ? 44 : 22; i < n; i++) conf.appendChild(h('i', { style: { left: Math.random() * 100 + '%', background: CONFETTI[i % CONFETTI.length], '--t': (1.9 + Math.random() * 1.6).toFixed(2) + 's', '--d': (Math.random() * (big ? 1.4 : .5)).toFixed(2) + 's', '--x': Math.round(Math.random() * 120 - 60) + 'px', '--r': Math.round(360 + Math.random() * 700) + 'deg' } }));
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
    root.classList.add('skip', 'on-head', 'on-back', 'on-champ');
    rows.forEach(r => r.el.classList.add('in'));
    cancelAnimationFrame(raf); raf = 0;
    counts.forEach(c => { c.at = 0; c.set(c.v); });
    finish();
  }
  function close() {
    if (closed) return;
    closed = true; if (cur && cur.root === root) cur = null;
    timers.forEach(clearTimeout); cancelAnimationFrame(raf);
    document.removeEventListener('keydown', key, true);
    document.body.classList.remove('show-open'); U.setModal('show', false);
    root.classList.add('out'); setTimeout(() => root.remove(), still() ? 0 : 220);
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
  if (still()) { skip(); return; }
  const at = (ms, fn) => timers.push(setTimeout(fn, ms));
  const step = big ? 620 : 360;
  let t = 60;
  at(t, () => root.classList.add('on-head')); t += big ? 1000 : 560;
  at(t, () => root.classList.add('on-back')); t += big ? 350 : 180;
  rows.slice().reverse().forEach(r => { at(t, () => { r.el.classList.add('in'); startCount(r.pt); }); t += step; });
  t += big ? 250 : 60;
  at(t, () => root.classList.add('drum')); t += big ? 1050 : 480;
  at(t, champion); t += big ? 1100 : 750;
  at(t, finish);
}

/* ---------- 試合・対局・シーズンの結果を、play に渡す形にする ---------- */
const byRank = rows => rows.sort((a, b) => a.rank - b.rank || b.pt - a.pt);
// g = 試合 / no = 第何試合
function game(g, no, names, more) {
  play(Object.assign({
    kind: 'game', brush: '試合結果', title: `第${no}試合`, label: '一位',
    rows: byRank([0, 1, 2, 3].map(i => ({ rank: g.ranks[i], name: names[i], pt: g.pts[i], pc: PC[i], note: g.scores ? fmtScore(g.scores[i]) + '点' : '' })))
  }, more));
}
// s = { title, names, games }
function session(s, more) {
  const totals = sessionTotals(s);
  play(Object.assign({
    kind: 'session', brush: '最終結果', title: s.title || '対局', sub: `${s.games.length}試合`, label: '優勝',
    rows: byRank(sessionSummary(s).map((p, i) => ({ rank: rankOf(totals, i), name: p.name, pt: p.total, pc: PC[i], note: `トップ${p.rankCounts[0]}回 ・ 平均${p.avgRank.toFixed(2)}位` })))
  }, more));
}
// r = seasonResult の結果
function season(r, ended, more) {
  play(Object.assign({
    kind: 'season', brush: ended ? '最終結果' : '途中経過', title: r.season.name, sub: `${seasonPeriod(r.season)} ・ ${r.games}試合`, label: ended ? '優勝' : '首位',
    rows: byRank(r.stats.map(x => ({ rank: x.rank, name: x.name, pt: x.total, note: `${x.games}試合 ・ ${x.rank === 1 ? `トップ${x.rankCounts[0]}回 ・ ` : ''}平均${x.avgRank.toFixed(2)}位` })))
  }, more));
}
// 試合のあとに自動で出してよいか（ほかの画面をひらいている・見ていないときは、じゃましない）
function canAuto() { return auto() && !cur && !U.sheetKind() && document.visibilityState === 'visible'; }

window.MJShow = { play, game, session, season, auto, canAuto, bindSwitch, get open() { return !!cur; } };
})();
