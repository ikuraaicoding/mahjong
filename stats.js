/* 麻雀精算: ひとりのスタッツ（成績画面で名前を押すと開く、全画面の演出つきの成績）
 * 金の帯が横切る → 名前・合計pt・雀風のタイプ。下へスクロールすると、見えたところから順に数字とグラフが動いて出る。
 * 上のタブで期間（直近・シーズンごと・今月・全期間）を切り替えられる。
 * 出だしの途中でタップすると、すぐ全部出る。「動きを減らす」設定の端末では、はじめから全部出す。
 * 動きは CSS の transition（app.css の .ps-）。ここでは数字を動かし、クラスを付け、音（sound.js の se）を鳴らす。
 * logic.js / ui.js / sound.js / show.js が先に必要。
 */
(function () {
'use strict';
const U = window.MJUI, Show = window.MJShow, Snd = window.MJSound;
const { h, cls } = U;
const pct = v => Math.round(v * 100) + '%';
const fix2 = v => v.toFixed(2);
const score = v => fmtScore(Math.round(v / 100) * 100);
const widthOf = t => Array.from(t).reduce((a, c) => a + (/[ -~｡-ﾟ]/.test(c) ? 0.6 : 1), 0);
const DIST = ['#f3dc9f', '#b89a4e', '#6b7385', '#c0574f'];

/* m = { key, periods: playerPeriods の結果, id: はじめに見せる期間, carry: 繰越, hands: tbPlayerStats, date(ms): 日付の文字 }
   again: 期間を切り替えたとき（帯は出さず、すぐ見せる） */
function open(m, again) {
  const period = m.periods.find(p => p.id === m.id) || m.periods[m.periods.length - 1];
  if (!period) return;
  const view = playerView(period, m.carry, m.key), { st, a, form, d } = view, hs = m.hands ? m.hands(view.sessions, m.key) : null, still = Show.still();
  const go = id => { if (id !== period.id) open(Object.assign({}, m, { id }), true); };
  let timers = [], raf = 0, done = false, lastSe = 0, watch = null;
  const t0 = Date.now(), nums = [], secs = [];
  const at = (ms, fn) => timers.push(setTimeout(fn, ms));
  const se = (name, k) => { if (!still) Snd.se(name, k); };

  /* ---- 数字: from から v まで動かす ---- */
  function num(v, fmt, from) {
    const el = h('span', null, fmt(still ? v : (from || 0)));
    nums.push({ el, v, fmt, from: from || 0, at: 0, ms: 900 });
    el.num = nums[nums.length - 1];
    return el;
  }
  function roll(root, gap) {
    nums.filter(n => !n.at && !n.end && root.contains(n.el)).forEach((n, i) => { n.at = performance.now() + i * (gap || 0); });
    if (!raf) raf = requestAnimationFrame(tick);
  }
  let clock = 0;
  function tick(now) {
    raf = 0; let on = false, moved = false;
    nums.forEach(n => {
      if (!n.at || n.end) return;
      const k = Math.min(1, Math.max(0, (now - n.at) / n.ms)), t = n.fmt(k < 1 ? n.from + (n.v - n.from) * (1 - Math.pow(1 - k, 4)) : n.v);
      if (n.el.textContent !== t) { n.el.textContent = t; moved = true; }
      if (k < 1) on = true; else n.end = true;
    });
    if (moved && now - clock > 55) { clock = now; se('tick'); }
    if (on) raf = requestAnimationFrame(tick);
  }

  /* ---- 部品 ---- */
  // 場面 = 英字の見出し + 日本語の見出し。見えたら in が付いて動き出す。pops: 鳴らす音の数（順に出るものの数）
  function sec(en, ja, pops, ...body) {
    const el = h('section.ps-sec', null, h('div.ps-head', null, h('div.sw-m', { 'aria-hidden': 'true' }, h('span', null, en)), h('h4', null, ja)), body);
    secs.push({ el, pops });
    return el;
  }
  const fig = (label, value, sub, tone) => h('div.ps-fig', null, h('span', null, label), h('b', { class: tone || null }, value), sub ? h('small', null, sub) : null);
  const times = n => [num(n, v => String(Math.round(v))), h('em', null, '回')];
  const delay = (k, more) => ({ style: Object.assign({ '--k': k }, more) });

  /* ---- 1枚目 ---- */
  const pt = num(st.total, fmtPt1);
  const typed = form.type, part = st.games > form.games;   // part: 期間の一部（直近）だけでタイプを決めた
  const basis = `${form.games < ANALYSIS_ROUGH ? '参考 ・ ' : ''}${period.ended ? `全${form.games}試合` : `直近${form.games}試合`}で判定`;
  const now = (v, fmt) => (part ? `直近 ${fmt(v)}` : null);
  const hero = h('div.sw-champ.ps-hero', { style: { '--n': Math.max(4.6, widthOf(st.name)).toFixed(1) } },
    h('div.ps-range', null, period.kind === 'recent' ? period.name : `${period.name} ・ ${st.games}試合`),
    h('div.sw-name', null, Array.from(st.name).map((c, k) => h('span.sw-m', null, h('span', { style: { '--k': k } }, c === ' ' ? '\u00a0' : c)))),
    h('div.sw-cpt', { class: st.total < 0 ? 'neg' : null }, h('span.sw-m', null, h('span', null, h('b', null, pt), h('small', null, 'pt')))),
    st.carryPt ? h('div.ps-carry', null, `繰越 ${fmtPt1(st.carryPt)} を含む`) : null,
    h('div.ps-type', null,
      typed ? [
        h('div.ps-stamp', null, h('b', null, form.type.name), h('small', null, basis)),
        h('p', null, form.type.note),
        form.traits.length ? h('div.ps-traits', null, form.traits.map((t, k) => h('span', Object.assign(delay(k), { class: t.good ? 'good' : null }), t.label))) : null
      ] : h('p', null, `雀風のタイプと仲間内の比較は、${ANALYSIS_MIN}試合から出ます（あと${ANALYSIS_MIN - st.games}試合）。`)),
    h('div.ps-figs.ps-main', null,
      fig('平均順位', num(st.avgRank, fix2, 4), now(form.avgRank, fix2)), fig('トップ率', num(st.topRate, pct), now(form.topRate, pct)), fig('ラス率', num(st.lastRate, pct, 1), now(form.lastRate, pct))),
    h('div.ps-down', { 'aria-hidden': 'true' }, h('span', null, 'SCROLL'), h('i')));

  /* ---- 仲間内の比較 ---- */
  const placeFmt = { avgRank: fix2, avgScore: score };
  const power = a && a.places.length >= 3 ? sec('POWER', '仲間内の比較', a.places.length,
    radar(a.places),
    h('div.ps-key', null, h('i'), st.name, h('i.avg'), '仲間の平均'),
    h('div.ps-rows', null, a.places.map((p, k) => h('div.ps-row', delay(k),
      h('span', null, p.label), h('b', null, num(p.value, placeFmt[p.id] || pct)),
      h('span.ps-place', { class: p.rank === 1 ? 'first' : null }, h('b', null, String(p.rank)), `位 / ${p.of}人`))))) : null;

  /* ---- 順位 ---- */
  const most = Math.max(...st.rankCounts, 1);
  const result = sec('RESULT', '順位の分布', 4,
    h('div.ps-bars', null, st.rankCounts.map((c, k) => h('div.ps-bar', delay(k, { '--v': c / most, '--c': DIST[k] }),
      h('span', null, `${k + 1}位`), h('i', null, h('u')), h('b', null, num(c / st.games, pct)), h('small', null, `${c}回`)))),
    h('div.ps-figs', null, fig('平均pt', num(st.avgPt, fmtPt1), null, cls(st.avgPt)), fig('連対率', num(st.top2Rate, pct), '2位以上'), fig('ラス回避率', num(1 - st.lastRate, pct))));

  /* ---- 推移 ---- */
  const recent = d.games.slice(-10);
  const graph = U.chart([d.series], [st.name], { colors: ['#e6c47a'], labels: false, area: true, height: 200, aria: `${st.name}さんのポイント推移`, empty: '2試合以上で推移が出ます' });
  const line = graph.querySelector('polyline'); if (line) line.setAttribute('pathLength', '1');
  const race = sec('RACE', 'ポイントの推移', 0, h('div.ps-graph', null, graph),
    h('div.ps-sub', null, `最近の${recent.length}試合（右が新しい）`),
    h('div.ps-recent', { role: 'list' }, recent.map((g, k) => h('span.rk', Object.assign(delay(k), { role: 'listitem', class: 'r' + g.rank, 'aria-label': `${g.rank}位 ${fmtPt1(g.pt)}ポイント` }), String(g.rank)))));

  /* ---- シーズンごと（押すと、そのシーズンに切り替わる） ---- */
  const seasonsOf = m.periods.filter(p => p.kind === 'season');
  const seasons = seasonsOf.length > 1 ? sec('SEASONS', 'シーズンごとの成績', Math.min(5, seasonsOf.length),
    h('div.ps-seasons', null, seasonsOf.map((p, k) => {
      const v = p === period ? view : playerView(p, [], m.key);
      return h('button.ps-season', Object.assign(delay(Math.min(k, 8)), { type: 'button', class: p === period ? 'on' : null, 'aria-current': p === period ? 'true' : null, onclick: () => go(p.id) }),
        h('b', null, p.name), h('strong', { class: cls(v.st.total) || null }, num(v.st.total, fmtPt1)),
        h('small', null, `${v.st.games}試合 ・ 平均${fix2(v.st.avgRank)}位 ・ トップ${pct(v.st.topRate)}`), h('span', null, v.form.type ? v.form.type.name : '-'));
    }))) : null;

  /* ---- 持ち点 ---- */
  const top = a && a.scored ? Math.max(50000, a.topScore || 0) : 1;
  const scoreBar = (label, v, k, c) => (v === null ? null : h('div.ps-bar.wide', delay(k, { '--v': Math.max(0, v) / top, '--c': c }), h('span', null, label), h('i', null, h('u')), h('b', { class: v < 0 ? 'neg' : null }, num(v, score))));
  const points = a && a.scored ? sec('SCORE', a.scored < a.games ? `終わったときの持ち点（点数の残る${a.scored}試合）` : '終わったときの持ち点', 3,
    h('div.ps-bars', null, scoreBar('トップのとき', a.topScore, 0, DIST[0]), scoreBar('平均', a.avgScore, 1, DIST[1]), scoreBar('ラスのとき', a.lastScore, 2, DIST[3])),
    h('div.ps-figs.two', null, fig('トビ率', num(a.busts / a.scored, pct), `${a.busts}回`), fig('4万点以上', num(a.bigs / a.scored, pct), `${a.bigs}回`))) : null;

  /* ---- 接戦 ---- */
  const c = a ? a.close : null, duels = c ? c.win + c.lose : 0;
  const clutch = duels ? sec('CLUTCH', '接戦の強さ', 2,
    h('div.ps-duel', null, h('div.ps-duel-n', null, num(c.rate, pct), h('small', null, `${fmtScore(CLOSE_GAP)}点以内の差で、`, h('br'), '上の順位を取れた率')),
      h('div.ps-tug', { style: { '--v': c.rate } }, h('i'), h('u')),
      h('div.ps-tug-l', null, h('span', null, `${c.win}勝`), h('span', null, `${c.lose}敗`))),
    h('div.ps-figs.two', null, fig('惜しい2着', times(c.missTop), 'トップと僅差'), fig('ラスを回避', times(c.safeLast), '僅差の3着'))) : null;

  /* ---- 場面 ---- */
  const scenes = a ? [['afterLast', 'ラスの次'], ['afterTop', 'トップの次'], ['first', '1試合目'], ['final', '最終戦']].filter(x => a.scenes[x[0]]) : [];
  const scene = scenes.length ? sec('SCENE', `場面ごとの平均順位（通算 ${fix2(a.avgRank)}位）`, scenes.length,
    h('div.ps-scenes', null, scenes.map(([id, label], k) => {
      const x = a.scenes[id], up = Math.round((a.avgRank - x.avgRank) * 100) / 100, few = x.games < 5;
      return h('div.ps-scene', Object.assign(delay(k, { '--v': Math.min(1, Math.abs(up) / 0.8) }), { class: few || !up ? 'even' : (up > 0 ? 'up' : 'down') }),
        h('span', null, label, h('small', null, `${x.games}試合${few ? '・参考' : ''}`)), h('i', { class: up < 0 ? 'left' : null }, h('u')),
        h('b', null, num(x.avgRank, fix2, a.avgRank)), h('small', null, up ? `${Math.abs(up).toFixed(2)} ${up > 0 ? '上' : '下'}` : '同じ'));
    })),
    h('p.ps-note', null, '右にのびるほど、通算よりいい順位です。')) : null;

  /* ---- 相性 ---- */
  const rivals = d.opponents.length ? sec('RIVALS', '相性（どちらが上の順位だったか）', Math.min(5, d.opponents.length),
    h('div.ps-rivals', null, d.opponents.map((o, k) => {
      const n = o.win + o.lose, rate = n ? o.win / n : 0.5, w = a && a.with.get(o.key);
      return h('div.ps-rival', delay(Math.min(k, 8), { '--v': rate }),
        h('b', null, o.name), h('span', null, `${o.win}勝${o.lose}敗${o.draw ? o.draw + '分' : ''}`), h('strong', { class: rate > 0.5 ? 'pos' : (rate < 0.5 ? 'neg' : null) }, num(rate, pct)),
        h('div.ps-tug', null, h('i'), h('u')),
        h('small', null, `ptの差 ${fmtPt1(o.diff)}`, w ? ` ・ 同卓で平均${fix2(w.avgRank)}位${w.offGames ? `（いないとき ${fix2(w.offRank)}位）` : ''}` : ''));
    }))) : null;

  /* ---- 点棒モードの局の成績 ---- */
  const rate = (n, all) => (all ? num(n / all, pct) : '-'), mean = (sum, n) => (n ? num(sum / n, score) : '-');
  const hands = hs && hs.hands ? sec('HANDS', `局の成績（点棒モード ${hs.games}試合・${hs.hands}局）`, 3,
    h('div.ps-figs', null,
      fig('アガリ率', rate(hs.agari, hs.hands), `${hs.agari}回`), fig('放銃率', rate(hs.houju, hs.hands), `${hs.houju}回`), fig('リーチ率', rate(hs.riichi, hs.hands), `${hs.riichi}回`),
      fig('平均打点', mean(hs.winSum, hs.agari)), fig('平均の放銃', mean(hs.dealSum, hs.houju)), fig('ツモ率', rate(hs.tsumo, hs.agari), 'アガリのうち'),
      fig('流局テンパイ', rate(hs.tenpai, hs.draws), `${hs.draws}回の流局`),
      hs.best ? fig('最高のアガリ', num(hs.best.pts, score), hs.best.name || null) : null,
      hs.yakuman ? fig('役満', times(hs.yakuman)) : null)) : null;

  /* ---- 記録 ---- */
  const many = d.sessions.length > 1, when = x => (x.t ? m.date(x.t) : (x.title || '無題の対局'));
  const records = sec('RECORDS', '記録', 2, h('div.ps-figs.two', null,
    fig('1試合の最高', num(st.best, fmtPt1), null, cls(st.best)), fig('1試合の最低', num(st.worst, fmtPt1), null, cls(st.worst)),
    many ? fig('対局の最高', num(d.best.total, fmtPt1), when(d.best), cls(d.best.total)) : null, many ? fig('対局の最低', num(d.worst.total, fmtPt1), when(d.worst), cls(d.worst.total)) : null,
    d.topStreak > 1 ? fig('連続トップ', times(d.topStreak)) : null, fig('対局の回数', times(st.sessionCount))));

  const closeBtn = h('button.ps-x', { type: 'button', 'aria-label': 'とじる', onclick: () => frame.close() }, '×');
  const tabs = m.periods.length > 1 ? h('div.ps-tabs', { role: 'group', 'aria-label': '期間' }, m.periods.map(p =>
    h('button', { type: 'button', class: p === period ? 'on' : null, 'aria-pressed': p === period ? 'true' : 'false', onclick: () => go(p.id) }, p.name))) : null;
  const root = h('div.show.ps', { class: again ? 'again' : null,  role: 'dialog', 'aria-modal': 'true', tabindex: '-1', 'aria-label': `${st.name}さんのスタッツ。${period.name}、合計${fmtPt1(st.total)}ポイント` },
    h('div.sw-bg', { 'aria-hidden': 'true' }, h('i.sw-one', null, String(st.rank)), h('i.sw-beam')),
    h('div.ps-bar-top', null, h('div.sw-h', { 'aria-hidden': 'true' }, 'PLAYER STATS'), closeBtn, tabs),
    h('div.ps-in', null, hero, power, result, race, seasons, points, clutch, scene, rivals, hands, records,
      h('button.sw-btn.main.ps-end', { type: 'button', onclick: () => frame.close() }, 'とじる')),
    h('div.sw-blade', { 'aria-hidden': 'true' }, h('i'), h('i')));

  /* ---- 進み方 ---- */
  function show(s) {
    if (s.on) return;
    s.on = true; s.el.classList.add('in'); roll(s.el, 70);
    const now = Date.now();
    if (now - lastSe > 300) { lastSe = now; se('rise'); for (let k = 0; k < s.pops; k++) at(140 + k * 80, () => se('pop', k)); }
    if (s.el === race) recent.forEach((g, k) => at(700 + k * 70, () => se('pop', 4 - g.rank)));
  }
  function ready() {
    if (done) return;
    done = true;
    // 見えたところから順に出す
    if (still || !window.IntersectionObserver) { secs.forEach(s => { s.on = true; s.el.classList.add('in'); }); return; }
    watch = new IntersectionObserver(list => list.forEach(e => { if (!e.isIntersecting) return; watch.unobserve(e.target); show(secs.find(s => s.el === e.target)); }), { root, rootMargin: '0px 0px -22% 0px' });
    secs.forEach(s => watch.observe(s.el));
  }
  // 出だしの途中でタップ: 1枚目をすぐ全部出す
  function skip() {
    if (done) return;
    timers.forEach(clearTimeout); timers = [];
    root.classList.add('now', 'on-champ', 'on-type', 'on-main');
    nums.forEach(n => { if (hero.contains(n.el)) { n.end = true; n.el.textContent = n.fmt(n.v); } });
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('now')));
    ready();
  }
  root.addEventListener('click', e => { if (!e.target.closest('button') && Date.now() - t0 > 350) skip(); });
  Snd.seOpen();
  const frame = Show.mount(root, {
    key(e) { if (e.key === 'Escape') { e.preventDefault(); frame.close(); } },
    onClose() { timers.forEach(clearTimeout); cancelAnimationFrame(raf); raf = 0; if (watch) watch.disconnect(); Snd.seClose(); }
  });
  const tab = tabs && tabs.querySelector('.on');
  if (tab) { tabs.scrollLeft = tab.offsetLeft - (tabs.clientWidth - tab.offsetWidth) / 2; if (again) tab.focus({ preventScroll: true }); }
  if (still) { root.classList.add('skip', 'on-champ', 'on-type', 'on-main'); ready(); return; }
  const T = again ? [60, 420, 700, 900] : [460, 1250, 1650, 1900];
  if (again) at(30, () => se('rise')); else at(30, () => { root.classList.add('on-blade'); se('sweep'); });
  at(T[0], () => { root.classList.add('on-champ'); se('hit'); roll(hero.querySelector('.sw-cpt')); U.buzz(); });
  at(T[1], () => { root.classList.add('on-type'); if (typed) { se('stamp'); U.buzz(); form.traits.forEach((t, k) => at(260 + k * 90, () => se('pop', k + 2))); } });
  at(T[2], () => { root.classList.add('on-main'); roll(hero, 90); if (st.rank === 1) se('shine'); });
  at(T[3], ready);
}

/* 仲間内の比較のレーダー。金 = 本人 / 点線 = 仲間の平均。外ほどよい。
   目盛りは項目ごとに決めた幅（まん中の値と、そこから外がわまでの差）にそろえる */
const AXIS = { avgRank: [2.5, -0.5], topRate: [0.25, 0.25], lastRate: [0.25, -0.25], avgScore: [25000, 9000], bustRate: [0.1, -0.1], close: [0.5, 0.35] };
const AXIS_NAME = { avgRank: '平均順位', topRate: 'トップ率', lastRate: 'ラス回避', avgScore: '持ち点', bustRate: 'トビ回避', close: '接戦' };
function radar(places) {
  const W = 340, H = 268, cx = W / 2, cy = H / 2 + 2, R = 96, n = places.length;
  const P = (k, r) => { const t = -Math.PI / 2 + k * 2 * Math.PI / n; return [cx + Math.cos(t) * R * r, cy + Math.sin(t) * R * r]; };
  const path = f => places.map((p, k) => P(k, f(p, k)).map(v => v.toFixed(1)).join(',')).join(' ');
  const size = (id, v) => Math.min(1, Math.max(0.08, 0.5 + 0.5 * (v - AXIS[id][0]) / AXIS[id][1]));
  const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ps-radar', role: 'img', 'aria-label': '仲間内の比較: ' + places.map(p => `${p.label} ${p.rank}位`).join('、') });
  [1 / 3, 2 / 3, 1].forEach(r => svg.appendChild(h('polygon', { points: path(() => r), class: 'web' })));
  places.forEach((p, k) => { const [x, y] = P(k, 1); svg.appendChild(h('line', { x1: cx, y1: cy, x2: x.toFixed(1), y2: y.toFixed(1), class: 'web' })); });
  svg.appendChild(h('polygon', { points: path(p => size(p.id, p.avg)), class: 'avg' }));
  svg.appendChild(h('polygon', { points: path(p => size(p.id, p.value)), class: 'me' }));
  places.forEach((p, k) => {
    const [x, y] = P(k, size(p.id, p.value)), [lx, ly] = P(k, 1.13), side = Math.abs(lx - cx) < 8 ? 'middle' : (lx > cx ? 'start' : 'end');
    svg.appendChild(h('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 3.6, class: 'dot', style: { '--k': k } }));
    svg.appendChild(h('text', { x: lx.toFixed(1), y: (ly + (side === 'middle' ? (ly < cy ? 0 : 9) : 4)).toFixed(1), 'text-anchor': side, class: p.rank === 1 ? 'first' : null }, AXIS_NAME[p.id]));
  });
  return svg;
}

window.MJStats = { open };
})();
