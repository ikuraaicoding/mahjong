/* 麻雀精算: 点棒モードの画面部品（対局画面 app.js と、参加画面 online.js で共通）
 * 決まりごと（点数の計算）は hand.js の tb〜。画面は ui.js と同じく DOM と textContent だけで組み立てる。
 * 計算は席の順（東・南・西・北）。名前と色は seats でメンバー（P1〜P4）に戻して出す。
 *
 * Table(root, o) … 卓（局・供託・4人の点数・リーチ・入力ボタン・推移・局の記録・点棒の流れ）
 *   o = { names(): メンバーの名前[4], canEdit(): 入力できるか, host: 前の局を直せるか,
 *         act(a): 入力を渡す, footer(live, run): 下に出すもの, me(): 自分のメンバー番号（参加画面）, segKey }
 *   a = { x:'hand', ev } | { x:'edit', i, ev } | { x:'del', i } | { x:'undo' } | { x:'riichi', s, on }  （どれも id・b = いまの局数 つき）
 * Seat(root, o) … 自分のスマホの画面（自分の点数が主役。アガったら申告して、払う人が承諾する）
 * openGame(o) … 記録した試合の「点数の動き」（o = { title, log, names, game }）
 * openResult(o) … 半荘が終わったときの結果（全員のスマホに出す）
 */
(function () {
'use strict';
const U = window.MJUI;
const { h, add, clear, PC, HEX } = U;
const $ = id => document.getElementById(id);
const SEATS = [0, 1, 2, 3];
const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const signed = n => (n > 0 ? '+' : (n < 0 ? '-' : '±')) + fmtScore(Math.abs(n));
const sgn = n => (n > 0 ? 'pos' : (n < 0 ? 'neg' : ''));
function who(L, names) {
  return { nm: s => names[L.seats[s]], pc: s => PC[L.seats[s]], hex: s => HEX[L.seats[s]] };
}
// 供託のリーチ棒（多いときは数で）
function sticks(n) {
  const box = h('span.tb-sticks', { 'aria-hidden': 'true' });
  for (let i = 0; i < Math.min(n, 4); i++) box.appendChild(h('i.stick'));
  if (n > 4) box.appendChild(h('small', null, '×' + n));
  return box;
}
function sec(title, note) { return h('div.tb-sec', null, title, note ? h('small', null, note) : null); }
// 入力のシート: 見出し、入力、記録したらどうなるか＋ボタン（縦向きでは下に貼りつき、横向きでは右に並ぶ）
function formBody(head, form, tail) { return [head, h('div.tb-ebody', null, h('div.tb-form', null, form), h('div#tb-tail', null, tail))]; }

/* ---------- 点数の推移（局ごと） ---------- */
function moveChart(L, R, names, opt) {
  opt = opt || {};
  const w = who(L, names);
  const series = SEATS.map(s => [L.start].concat(R.steps.map(st => st.after[s])));
  const xl = ['開始'].concat(R.steps.map((st, k) => (k === 0 || R.steps[k - 1].ri !== st.ri) ? tbRoundShort(st.ri) : ''));
  if (opt.final && R.pot.length) { SEATS.forEach(s => series[s].push(opt.final.scores[s])); xl.push('終局'); }
  return U.chart(series, SEATS.map(w.nm), {
    colors: SEATS.map(w.hex), base: L.start, span: 4000, xlabels: xl, yfmt: fmtScore, left: 46, dots: true,
    height: opt.height || 210, labels: opt.labels, aria: '局ごとの点数の推移', empty: '局を記録すると、ここに点数の動きが出ます'
  });
}

/* ---------- 局の記録（新しい順） ---------- */
function stepList(L, R, names, onOpen) {
  if (!R.steps.length) return h('div.empty', null, 'まだ局がありません');
  const w = who(L, names), box = h('div.tb-log');
  for (let k = R.steps.length - 1; k >= 0; k--) {
    const st = R.steps[k], detail = tbStepDetail(st, w.nm, L.opt.kiriage), r = st.ev.r || [];
    box.appendChild(h(onOpen ? 'button.tb-li' : 'div.tb-li', { type: onOpen ? 'button' : null, onclick: onOpen ? () => onOpen(k) : null },
      h('div.tb-li-top', null, h('span.tb-li-hand', null, tbHandName(st.ri, st.hb)), h('span.tb-li-title', null, tbStepTitle(st, w.nm))),
      detail || r.length ? h('div.tb-li-detail', null, detail, r.length ? h('span.tb-li-reach', null, `${st.ev.k === 'chombo' ? 'リーチ棒を戻す' : 'リーチ'} ${r.map(w.nm).join('・')}`) : null) : null,
      h('div.tb-li-deltas', null, SEATS.map(s => h('span', { class: sgn(st.delta[s]) || null, style: { '--pc': w.pc(s) } }, h('i', null, w.nm(s)), signed(st.delta[s]))))));
  }
  return box;
}

/* ---------- 点棒の流れ（半荘のあいだに、誰から誰へ動いたかの差し引き） ---------- */
function flowView(L, R, names, final) {
  const w = who(L, names), f = tbFlowSum(R.steps, final ? final.flows : null);
  if (!f.pairs.length) return h('div.empty', null, 'まだ点棒の動きがありません');
  const max = f.pairs[0].n;
  return h('div', null,
    h('div.tb-flows', null, f.pairs.map(p => h('div.tb-fl', null,
      h('span.tb-fl-who', null, h('span', { style: { color: w.pc(p.from) } }, w.nm(p.from)), h('span.tb-fl-arr', { 'aria-label': 'から' }, '→'), h('span', { style: { color: w.pc(p.to) } }, w.nm(p.to))),
      h('span.tb-fl-bar', { 'aria-hidden': 'true' }, h('i', { style: { width: (p.n / max * 100).toFixed(1) + '%' } })),
      h('b', null, fmtScore(p.n))))),
    h('div.tb-fl-sum', null, SEATS.map(s => h('div', { style: { '--pc': w.pc(s) } },
      h('i', null, w.nm(s)), h('span', null, '受 ', h('b.pos', null, fmtScore(f.got[s]))), h('span', null, '払 ', h('b.neg', null, fmtScore(f.paid[s])))))),
    h('p.hint', null, '2人のあいだで差し引きした点数です。リーチ棒は、それを取った人に渡ったものとして数えます。'));
}

// 翻・符（点数を見ながらえらぶ）。cur = いまの点数、set(p) でえらぶ
function hanFuPicker(cur, isD, tsumo, kiri, set) {
  const han = Array.isArray(cur) ? cur[0] : 0;
  const hans = [1, 2, 3, 4].map(n => h('button.tb-han', { type: 'button', class: han === n ? 'on' : null, 'aria-pressed': han === n ? 'true' : 'false',
    onclick: () => set([n, han && tbFuOk(n, cur[1], tsumo) ? cur[1] : 30]) }, h('b', null, n + '翻')))
    .concat(TB_LIMITS.map(l => h('button.tb-han', { type: 'button', class: cur === l.id ? 'on' : null, 'aria-pressed': cur === l.id ? 'true' : 'false', 'aria-label': `${l.name} ${tbPayText(l.id, isD, tsumo, kiri)}`, onclick: () => set(l.id) },
      h('b', null, l.short), h('small', null, tbPayText(l.id, isD, tsumo, kiri)))));
  const fus = han ? h('div.tb-fus', { role: 'group', 'aria-label': '符' }, TB_FU.map(x => {
    const ok = tbFuOk(han, x, tsumo);
    return h('button.tb-fu', { type: 'button', class: cur[1] === x ? 'on' : null, disabled: !ok, 'aria-pressed': cur[1] === x ? 'true' : 'false', onclick: () => set([han, x]) },
      h('b', null, x + '符'), h('small', null, ok ? tbPayText([han, x], isD, tsumo, kiri) : '―'));
  })) : null;
  return h('div.tb-ptp', null, h('div.tb-hans', { role: 'group', 'aria-label': '翻' }, hans), fus);
}
function segTabs(cur, items, pick) {
  return h('div.seg', { role: 'tablist' }, items.map(([k, t]) => h('button', { type: 'button', role: 'tab', class: cur === k ? 'on' : null, 'aria-selected': cur === k ? 'true' : 'false', onclick: () => pick(k) }, t)));
}
// 点数が数えながら変わる（ref.raf にアニメーションの番号を入れる）
function countUp(els, from, to, ref) {
  if (reduced() || from.every((v, s) => v === to[s])) return;
  const t0 = performance.now(), D = 650;
  const step = t => {
    const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3);
    els.forEach((el, s) => { if (el) el.textContent = fmtScore(Math.round((from[s] + (to[s] - from[s]) * e) / 100) * 100); });
    if (k < 1) ref.raf = requestAnimationFrame(step); else els.forEach((el, s) => { if (el) el.textContent = fmtScore(to[s]); });
  };
  ref.raf = requestAnimationFrame(step);
}

// 1局ぶんの点の動き（前 → 後）
function deltaRows(st, w) {
  return h('div.tb-dl', null, SEATS.map(s => h('div.tb-dr', { style: { '--pc': w.pc(s) } },
    h('span.tb-dr-n', null, h('i', null, tbWindOf(s, st.dealer)), h('span', null, w.nm(s))),
    h('span.tb-dr-b', null, fmtScore(st.before[s])),
    h('b', { class: sgn(st.delta[s]) || null }, signed(st.delta[s])),
    h('span.tb-dr-a', null, fmtScore(st.after[s])))));
}

/* =====================================================================
   卓
===================================================================== */
const SEGS = { chart: '推移', log: '局の記録', flow: '点棒の流れ' };
function Table(root, o) {
  let L = null, R = null, shown = null, seg = 'chart';
  const anim = { raf: 0 };
  try { const v = localStorage.getItem(o.segKey || 'mj_tb_seg'); if (SEGS[v]) seg = v; } catch (e) { /* 覚えられなくても動く */ }
  const act = a => o.act(Object.assign({ id: L.id, b: L.hands.length }, a));

  function render(live, animate) {
    cancelAnimationFrame(anim.raf);
    L = live; clear(root);
    if (!L) { R = null; shown = null; return; }
    R = tbRun(L);
    const names = o.names(), w = who(L, names), now = tbNow(L, R), edit = !!o.canEdit(), me = o.me ? o.me() : null;
    const last = R.steps[R.steps.length - 1] || null;
    // 横向きの画面では、左に局と4人の点数、右に入力と記録を並べる（縦向きでは上から順に）
    const side = h('div.tb-side'), work = h('div.tb-work');
    root.appendChild(h('div.tb-board', null, side, work));
    // 局・本場・供託
    side.appendChild(h('div.tb-head', null,
      h('div.tb-round', null, h('b', null, R.end ? '終局' : tbRoundName(R.ri)), R.end ? null : h('span', null, `${R.hb}本場`)),
      h('div.tb-pot', null, sticks(now.pot), h('span', null, '供託 ', h('b', null, fmtScore(now.pot * 1000)))),
      h('div.tb-meta', null, (R.end ? '' : `親 ${w.nm(R.dealer)} ・ `) + (L.hands.length ? `${L.hands.length}局を記録` : 'これから1局目'))));
    if (R.end) side.appendChild(h('div.tb-end', { role: 'status' }, h('b', null, R.end === 'tobi' ? '飛びで終局です' : '終局です'),
      h('span', null, '結果を記録しましょう。続けるときは、そのまま次の局を入れてください。')));
    else if (R.yame) side.appendChild(h('div.tb-end.soft', { role: 'status' }, h('b', null, 'オーラスの親がトップです'), h('span', null, 'アガリやめにするなら、ここで結果を記録できます。')));
    // 4人の点数（席の順。風は、いまの親から数える）
    const scoreEls = [];
    side.appendChild(h('div.tb-rows', null, SEATS.map(s => {
      const oya = !R.end && s === R.dealer, reach = L.riichi.indexOf(s) >= 0, d = last ? last.delta[s] : 0;
      const el = h('b.tb-pts', null, fmtScore(now.scores[s]));
      scoreEls[s] = el;
      const mine = me !== null && me !== undefined && L.seats[s] === me;
      return h('div.tb-row', { class: [oya ? 'oya' : '', reach ? 'reach' : '', mine ? 'me' : ''].join(' ').trim() || null, style: { '--pc': w.pc(s) } },
        h('span.tb-wind', { 'aria-label': `${tbWindOf(s, R.dealer)}家` }, tbWindOf(s, R.dealer)),
        h('span.tb-who', null, h('b', null, w.nm(s)), h('small', null, `${rankOf(now.scores, s)}位`, oya ? h('em', null, '親') : null, mine ? h('em.me', null, 'あなた') : null)),
        h('span.tb-score', null, el, d ? h('small', { class: sgn(d) }, signed(d)) : null),
        edit ? h('button.tb-reach', { type: 'button', class: reach ? 'on' : null, 'aria-pressed': reach ? 'true' : 'false', 'aria-label': `${w.nm(s)} のリーチ`, onclick: () => act({ x: 'riichi', s, on: !reach }) }, h('i.stick'), 'リーチ')
          : (reach ? h('span.tb-reach-tag', null, h('i.stick'), 'リーチ') : null));
    })));
    if (animate && shown && shown.id === L.id) countUp(scoreEls, shown.scores, now.scores, anim);
    shown = { id: L.id, scores: now.scores.slice() };
    // 申告の確認中（それぞれのスマホから）
    if (L.claim && L.claim.st === 'wait' && o.claimBar) add(work, o.claimBar(L, R));
    // 入力
    if (edit) {
      work.appendChild(h('div.tb-acts', null,
        h('button.tb-act.ron', { type: 'button', onclick: () => openEntry('ron') }, 'ロン'),
        h('button.tb-act.tsumo', { type: 'button', onclick: () => openEntry('tsumo') }, 'ツモ'),
        h('button.tb-act', { type: 'button', onclick: () => openEntry('draw') }, '流局'),
        h('button.tb-act', { type: 'button', onclick: () => openEntry('other') }, 'その他')));
      if (L.hands.length) work.appendChild(h('button.link.tb-undo', { type: 'button', onclick: () => act({ x: 'undo' }) }, '↶ 1局もどす'));
    }
    // 推移・局の記録・点棒の流れ
    const tabs = h('div.seg', { role: 'tablist', 'aria-label': '表示の切り替え' }, Object.keys(SEGS).map(k => h('button', {
      type: 'button', role: 'tab', class: seg === k ? 'on' : null, 'aria-selected': seg === k ? 'true' : 'false', tabindex: seg === k ? '0' : '-1',
      onclick: () => { seg = k; try { localStorage.setItem(o.segKey || 'mj_tb_seg', k); } catch (e) { /* 同上 */ } render(L, false); }
    }, SEGS[k], k === 'log' && L.hands.length ? h('span.count', null, String(L.hands.length)) : null)));
    const pane = seg === 'chart' ? moveChart(L, R, names) : (seg === 'log' ? stepList(L, R, names, openStep) : flowView(L, R, names, null));
    work.appendChild(h('div.card.tb-card', null, tabs, h('div', { role: 'tabpanel' }, pane)));
    if (o.footer) add(work, o.footer(L, R));
  }
  /* ---------- 局をタップ: くわしく・直す・消す ---------- */
  function openStep(k) {
    const st = R && R.steps[k]; if (!st) return;
    const w = who(L, o.names()), detail = tbStepDetail(st, w.nm, L.opt.kiriage), r = st.ev.r || [];
    const fix = o.host && o.canEdit();
    U.openSheet('tb-step', [
      h('div.sheet-head', null, h('h3', null, tbHandName(st.ri, st.hb)), h('span.tb-sh-note', null, `${k + 1}局目`)),
      h('p.tb-st-title', null, tbStepTitle(st, w.nm)),
      detail ? h('p.tb-st-detail', null, detail) : null,
      r.length ? h('p.tb-st-detail', null, `${st.ev.k === 'chombo' ? 'リーチ棒を戻す' : 'リーチ'}: ${r.map(w.nm).join('・')}`) : null,
      deltaRows(st, w),
      h('div.sheet-actions', null,
        fix ? h('button.btn', { type: 'button', onclick: () => openEntry(kindOf(st.ev), k) }, 'この局を直す') : null,
        fix ? h('button.btn.danger', { type: 'button', onclick: () => { U.closeSheet(); act({ x: 'del', i: k }); } }, 'この局を消す') : null,
        h('button.link', { type: 'button', onclick: U.closeSheet }, 'とじる'))
    ]);
  }
  const kindOf = e => (e.k === 'abort' ? 'draw' : (e.k === 'chombo' || e.k === 'move') ? 'other' : e.k);

  /* ---------- 局の結果を入れるシート（新しく入れる / editIdx の局を直す） ---------- */
  function openEntry(kind, editIdx) {
    if (!L || !o.canEdit()) return;
    const L0 = L, R0 = R, w = who(L0, o.names());
    const edit = Number.isInteger(editIdx) ? R0.steps[editIdx] : null;
    if (!edit && L0.hands.length >= TB_MAX_HANDS) { U.toast('これ以上は記録できません。この半荘を記録してください'); return; }
    const idx = edit ? editIdx : L0.hands.length, dealer = edit ? edit.dealer : R0.dealer;
    const kiri = L0.opt.kiriage, e0 = edit ? edit.ev : null;
    const f = {
      sub: e0 ? e0.k : ({ draw: 'draw', other: 'move' }[kind] || kind),
      w: e0 && e0.k === 'ron' ? e0.w.slice() : (e0 && e0.k === 'tsumo' ? [e0.w] : []),
      f: e0 && e0.k === 'ron' ? e0.f : -1,
      p: {},
      r: e0 ? (e0.r || []).slice() : L0.riichi.slice(),
      t: e0 && e0.k === 'draw' ? e0.t.slice() : (e0 ? (e0.r || []).slice() : L0.riichi.slice()),   // リーチした人は、はじめからテンパイ
      a: e0 && e0.k === 'abort' ? e0.a : '',
      s: e0 && e0.k === 'chombo' ? e0.s : -1,
      from: e0 && e0.k === 'move' ? e0.f : -1,
      to: e0 && e0.k === 'move' ? e0.t : -1,
      n: e0 && e0.k === 'move' ? e0.n : 0
    };
    if (e0 && e0.k === 'ron') e0.w.forEach((s, j) => { f.p[s] = e0.p[j]; });
    if (e0 && e0.k === 'tsumo') f.p[e0.w] = e0.p;
    const has = (a, s) => a.indexOf(s) >= 0;
    const toggle = (a, s) => (has(a, s) ? a.filter(x => x !== s) : a.concat([s]).sort((x, y) => x - y));
    const re = () => U.refillSheet(body());
    const refreshTail = () => { const t = $('tb-tail'); if (t) { clear(t); add(t, tail()); } };

    // 放銃した人から見て、ツモ順の近い和了者から並べる
    const ronOrder = () => f.w.slice().sort((a, b) => ((a - f.f + 4) % 4) - ((b - f.f + 4) % 4));
    function cand() {
      let e = null;
      if (f.sub === 'ron') {
        if (!f.w.length || f.f < 0 || f.w.some(s => !f.p[s])) return null;
        const ws = ronOrder();
        e = { k: 'ron', w: ws, f: f.f, p: ws.map(s => f.p[s]), r: f.r };
      } else if (f.sub === 'tsumo') {
        if (f.w.length !== 1 || !f.p[f.w[0]]) return null;
        e = { k: 'tsumo', w: f.w[0], p: f.p[f.w[0]], r: f.r };
      } else if (f.sub === 'draw') e = { k: 'draw', t: f.t, r: f.r };
      else if (f.sub === 'abort') { if (!f.a) return null; e = { k: 'abort', a: f.a, r: f.r }; }
      else if (f.sub === 'chombo') { if (f.s < 0) return null; e = { k: 'chombo', s: f.s, r: f.r }; }   // リーチしていた人の棒は戻す
      else if (f.sub === 'move') { if (f.from < 0 || f.to < 0) return null; e = { k: 'move', f: f.from, t: f.to, n: f.n }; }
      return e ? tbEvent(e) : null;
    }
    function waitText() {
      if (f.sub === 'ron') return !f.w.length ? 'アガった人をえらんでね' : (f.f < 0 ? '放銃した人をえらんでね' : '点数をえらんでね');
      if (f.sub === 'tsumo') return !f.w.length ? 'アガった人をえらんでね' : '点数をえらんでね';
      if (f.sub === 'abort') return '途中流局の種類をえらんでね';
      if (f.sub === 'chombo') return 'チョンボした人をえらんでね';
      if (f.sub === 'move') return f.from < 0 ? '渡す人をえらんでね' : (f.to < 0 ? '受け取る人をえらんでね' : '点数を100点単位で入れてね');
      return '';
    }
    // 人をえらぶボタン（4人）
    function pickRow(label, on, tap, dis) {
      return h('div.tb-pick', { role: 'group', 'aria-label': label }, SEATS.map(s => h('button.tb-pbtn', {
        type: 'button', class: on(s) ? 'on' : null, disabled: dis ? dis(s) : false, 'aria-pressed': on(s) ? 'true' : 'false', style: { '--pc': w.pc(s) }, onclick: () => tap(s)
      }, h('i', null, tbWindOf(s, dealer)), h('span', null, w.nm(s)))));
    }
    // 翻・符（点数を見ながらえらぶ）
    const ptPicker = (s, tsumo) => [tbDirect(f.p[s]) ? h('p.hint.flush', null, `点数で申告: ${tbPayText(f.p[s], s === dealer, tsumo, kiri)}（翻・符でえらび直せます）`) : null,
      hanFuPicker(f.p[s], s === dealer, tsumo, kiri, p => { f.p[s] = p; re(); })];
    function reachRow(draw) {
      return [sec('リーチした人', draw ? 'リーチした人はテンパイにもなります' : null),
        pickRow('リーチした人', s => has(f.r, s), s => { const on = !has(f.r, s); f.r = toggle(f.r, s); if (draw && on && !has(f.t, s)) f.t = toggle(f.t, s); re(); })];
    }
    function subSeg(items) {
      return h('div.seg.tb-subseg', { role: 'tablist' }, items.map(([k, t]) => h('button', { type: 'button', role: 'tab', class: f.sub === k ? 'on' : null, 'aria-selected': f.sub === k ? 'true' : 'false', onclick: () => { f.sub = k; re(); } }, t)));
    }
    function amountRow() {
      const inp = h('input.numin.tb-amt', { type: 'number', inputmode: 'numeric', step: '100', min: '100', placeholder: '点数（100点単位）', 'aria-label': '渡す点数' });
      if (f.n) inp.value = String(f.n);
      inp.addEventListener('input', () => { const v = parseInt(inp.value, 10); f.n = Number.isFinite(v) ? v : 0; refreshTail(); });
      return [h('div.tb-chips', null, [1000, 2000, 3000, 5000, 8000, 12000].map(v => h('button.tb-chip', { type: 'button', class: f.n === v ? 'on' : null, onclick: () => { f.n = v; re(); } }, fmtScore(v)))), inp];
    }
    const TITLE = { ron: 'ロン', tsumo: 'ツモ', draw: '流局', abort: '流局', chombo: 'その他', move: 'その他' };
    function body() {
      const head = h('div.sheet-head', null,
        h('h3', null, edit ? `${tbHandName(edit.ri, edit.hb)}を直す` : TITLE[f.sub], edit ? null : h('span.tb-sh-note', null, tbHandName(R0.ri, R0.hb))),
        h('button.pill', { type: 'button', onclick: U.closeSheet }, 'やめる'));
      const out = [];
      if (f.sub === 'draw' || f.sub === 'abort') out.push(subSeg([['draw', '流局'], ['abort', '途中流局']]));
      if (f.sub === 'move' || f.sub === 'chombo') out.push(subSeg([['move', '点棒を渡す'], ['chombo', 'チョンボ']]));
      if (f.sub === 'ron') {
        out.push(sec('アガった人', 'ダブロンは2人えらぶ'), pickRow('アガった人', s => has(f.w, s), s => { f.w = toggle(f.w, s); if (s === f.f) f.f = -1; re(); }));
        out.push(sec('放銃した人'), pickRow('放銃した人', s => f.f === s, s => { f.f = s; f.w = f.w.filter(x => x !== s); re(); }));
        f.w.forEach(s => out.push(sec(f.w.length > 1 ? `${w.nm(s)} の点数` : '点数', s === dealer ? '親のロン' : '子のロン'), ptPicker(s, false)));
        out.push(reachRow(false));
      } else if (f.sub === 'tsumo') {
        out.push(sec('アガった人'), pickRow('アガった人', s => f.w[0] === s, s => { f.w = [s]; re(); }));
        if (f.w.length) out.push(sec('点数', f.w[0] === dealer ? '親のツモ（オール）' : '子のツモ（子・親）'), ptPicker(f.w[0], true));
        out.push(reachRow(false));
      } else if (f.sub === 'draw') {
        out.push(sec('テンパイの人', 'ノーテンの人が 3,000点を分けて払います'), pickRow('テンパイの人', s => has(f.t, s), s => { f.t = toggle(f.t, s); re(); }));
        out.push(reachRow(true));
      } else if (f.sub === 'abort') {
        out.push(sec('途中流局の種類', '本場が1つ増えて、親はそのまま'), h('div.tb-chips', null, TB_ABORTS.map(a => h('button.tb-chip', { type: 'button', class: f.a === a.id ? 'on' : null, onclick: () => { f.a = a.id; if (a.id === 'riichi') f.r = [0, 1, 2, 3]; re(); } }, a.name))));
        out.push(reachRow(false));
      } else if (f.sub === 'chombo') {
        out.push(sec('チョンボした人', '満貫払い（親は4,000オール・子は親に4,000、子に2,000）。その局はやり直し'), pickRow('チョンボした人', s => f.s === s, s => { f.s = s; re(); }));
      } else if (f.sub === 'move') {
        out.push(sec('渡す人'), pickRow('渡す人', s => f.from === s, s => { f.from = s; if (f.to === s) f.to = -1; re(); }));
        out.push(sec('受け取る人'), pickRow('受け取る人', s => f.to === s, s => { f.to = s; re(); }, s => s === f.from));
        out.push(sec('点数'), amountRow());
      }
      return formBody(head, out, tail());
    }
    // 下に貼りついたまま: 記録したらどうなるかと、記録するボタン
    function tail() {
      const e = cand();
      return [preview(e), h('button.btn.primary', { type: 'button', disabled: !e, onclick: submit }, edit ? 'この内容で直す' : '記録する')];
    }
    // 記録したらどうなるか（点の動き・次の局）
    function preview(e) {
      if (!e) return h('div.tb-prev.wait', null, waitText());
      const hands = L0.hands.slice();
      if (edit) hands[idx] = e; else hands.push(e);
      const r2 = tbRun(Object.assign({}, L0, { hands })), st = r2.steps[idx];
      const notes = [];
      if (e.k === 'ron') e.w.forEach((s, j) => notes.push(`${w.nm(s)}: ${tbPtName(e.p[j], kiri)} ${tbPayText(e.p[j], s === st.dealer, false, kiri)}${st.hb ? `（＋${st.hb}本場 ${fmtScore(300 * st.hb)}）` : ''}`));
      if (e.k === 'tsumo') notes.push(`${tbPtName(e.p, kiri)} ${tbPayText(e.p, e.w === st.dealer, true, kiri)}${st.hb ? `（＋${st.hb}本場 ${fmtScore(100 * st.hb)}ずつ）` : ''}`);
      const pot = st.potBefore + ((e.k === 'chombo' || e.k === 'move') ? 0 : (e.r || []).length);
      if ((e.k === 'ron' || e.k === 'tsumo') && pot) notes.push(`供託 ${fmtScore(pot * 1000)} → ${w.nm(e.k === 'tsumo' ? e.w : e.w[0])}`);
      if (e.k === 'draw' && pot) notes.push(`供託 ${fmtScore(pot * 1000)} は次の局へ`);
      const next = r2.end ? `記録すると、${r2.end === 'tobi' ? '飛びで' : ''}終局です${L0.noAuto ? '' : '（試合として自動で記録します）'}`
        : `次は ${tbHandName(r2.ri, r2.hb)}（親 ${w.nm(r2.dealer)}）${r2.yame ? '・アガリやめもできます' : ''}`;
      return h('div.tb-prev', null,
        h('div.tb-pv', null, SEATS.map(s => h('div', { style: { '--pc': w.pc(s) } }, h('span', null, w.nm(s)), h('b', { class: sgn(st.delta[s]) || null }, signed(st.delta[s]))))),
        notes.length ? h('p.tb-pv-note', null, notes.join('\n')) : null,
        edit ? null : h('p.tb-pv-next', null, next));
    }
    function submit() {
      const e = cand(); if (!e) return;
      U.closeSheet();
      o.act(Object.assign({ id: L0.id, b: L0.hands.length }, edit ? { x: 'edit', i: idx, ev: e } : { x: 'hand', ev: e }));
    }
    U.openSheet('tb-entry', body());
  }

  return { render, openEntry, get live() { return L; } };
}

/* =====================================================================
   記録した試合の「点数の動き」
   o = { title, log, names: メンバーの名前[4], game: { scores, pts, ranks } | null }
===================================================================== */
function gameNodes(o) {
  const L = Object.assign({ riichi: [] }, o.log), R = tbRun(L), fin = tbFinal(R), w = who(L, o.names);
  const g = o.game;
  const mismatch = !!(g && g.scores && L.seats.some((p, k) => g.scores[p] !== fin.scores[k]));
  const order = SEATS.slice().sort((a, b) => fin.scores[b] - fin.scores[a] || a - b);
  return [
    h('p.tb-gmeta', null, `${tbOptText(L.opt)} ・ ${L.hands.length}局 ・ 起家 ${w.nm(0)}`),
    moveChart(L, R, o.names, { final: fin }),
    h('div.standings.tb-final', null, order.map(s => {
      const p = L.seats[s], pt = g ? g.pts[p] : null, rk = g ? g.ranks[p] : rankOf(fin.scores, s);
      return h('div.sd-row', { class: rk === 1 ? 'top' : null, style: { '--pc': w.pc(s) } },
        h('span.sd-rk', null, String(rk)), h('span.sd-nm', null, w.nm(s)),
        h('span.tb-fs', null, fmtScore(fin.scores[s])), pt !== null ? h('b', { class: sgn(pt) || null }, fmtPt1(pt)) : null);
    })),
    R.pot.length ? h('p.hint', null, `残った供託 ${fmtScore(R.pot.length * 1000)} はトップの ${w.nm(fin.top)} さんへ`) : null,
    mismatch ? h('p.note.mt', null, 'この試合の持ち点は、あとで手で直されています（局ごとの記録の点数とは合いません）。') : null,
    h('div.sheet-sec', null, '点棒の流れ'),
    flowView(L, R, o.names, fin),
    h('div.sheet-sec', null, '局ごとの記録'),
    stepList(L, R, o.names, null)
  ];
}
function openGame(o) {
  U.openSheet('tb-game', [h('h3', null, o.title)].concat(gameNodes(o), [
    h('div.sheet-actions', null, h('button.btn.primary', { type: 'button', onclick: U.closeSheet }, 'とじる'))
  ]));
}
// 小さな推移（履歴の一覧用）
function miniChart(log, names) {
  const L = Object.assign({ riichi: [] }, log), R = tbRun(L);
  return moveChart(L, R, names, { final: tbFinal(R), height: 120, labels: false });
}

/* =====================================================================
   はじめる前: 席（タップした2人を入れかえる）とルール
===================================================================== */
// seats[k] = 席 k の人。sel = えらんでいる席（-1 = なし）
function seatTable(seats, names, sel, onTap) {
  return h('div.tb-seats', { role: 'group', 'aria-label': '席順' },
    h('div.tb-felt', { 'aria-hidden': 'true' }, h('span', null, '卓')),
    SEATS.map(k => h('button.tb-seat.tb-s' + k, { type: 'button', class: [k === 0 ? 'oya' : '', sel === k ? 'sel' : ''].join(' ') || null, style: { '--pc': PC[seats[k]] },
      'aria-pressed': sel === k ? 'true' : 'false', 'aria-label': `${TB_WINDS[k]}家 ${names[seats[k]]}${k === 0 ? '（起家）' : ''}`, onclick: () => onTap(k) },
      h('i', null, TB_WINDS[k]), h('span', null, names[seats[k]]), k === 0 ? h('small', null, '起家') : null)));
}
// 2択のルール
function optRow(label, value, choices, onPick, note) {
  return h('div.tb-opt', null,
    h('span.tb-opt-l', null, label, note ? h('small', null, note) : null),
    h('div.tb-optseg', { role: 'radiogroup', 'aria-label': label }, choices.map(c => h('button', { type: 'button', role: 'radio', class: value === c[0] ? 'on' : null, 'aria-checked': value === c[0] ? 'true' : 'false', onclick: () => onPick(c[0]) }, c[1]))));
}
function optRows(opt, onChange) {
  const set = (k, v) => onChange(Object.assign({}, opt, { [k]: v }));
  return h('div.tb-opts', null,
    optRow('長さ', opt.len, [['ton', '東風戦'], ['han', '半荘戦']], v => set('len', v)),
    optRow('飛び', opt.tobi, [[true, 'あり'], [false, 'なし']], v => set('tobi', v), '0点を下回ったら終局'),
    optRow('切り上げ満貫', opt.kiriage, [[false, 'なし'], [true, 'あり']], v => set('kiriage', v), '30符4翻・60符3翻を満貫に'),
    optRow('流局のとき親は', opt.renchan, [['tenpai', 'テンパイで連荘'], ['agari', '親流れ']], v => set('renchan', v)),
    optRow('西入', opt.west, [[false, 'なし'], [true, 'あり']], v => set('west', v), '南4局で返し点に届かなければ延長'));
}

/* =====================================================================
   自分のスマホの画面（それぞれのスマホをつないだとき）
   自分の点数を大きく、ほかの3人は卓の上の位置（対面・上家・下家）に出す。点数のほかは出さない。
   アガったら自分のスマホで申告 → 払う人のスマホに承諾の画面が出て、承諾すると点数が動く。
   o = { names(), me(): 自分のメンバー番号（-1 = 席なし）, act(a), host,
         phone(seat): その席のスマホがつながっているか, proxy(): このスマホが代わりに承諾する席（ホスト: スマホのない人の分）,
         menu(L, R): メニューに足すもの [[名前, 説明, fn, danger]], chooseSeat(): 席をえらぶ }
   a = { x:'riichi', s, on } | { x:'claim', ev } | { x:'reply', cid, ok, ss:[席] } | { x:'cancel', cid } | { x:'pay', ev } | { x:'yame' }
===================================================================== */
const POS = { top: '対面', left: '上家', right: '下家' };
function claimTitle(c, nm) {
  const e = c.ev;
  if (e.k === 'ron') return e.w.length > 1 ? `${e.w.map(nm).join('・')} のダブロン` : `${nm(e.w[0])} のロン`;
  if (e.k === 'tsumo') return `${nm(e.w)} のツモ`;
  if (e.k === 'draw') return '流局';
  if (e.k === 'abort') { const a = TB_ABORTS.find(x => x.id === e.a); return `途中流局（${a ? a.name : ''}）`; }
  return '';
}
let sheetOwner = 0, seatSeq = 0;   // いま開いているシートを開いた Seat（Seatがいくつあっても、おたがいのシートを閉じないように）
function Seat(root, o) {
  let L = null, R = null, shown = null, hands = null;
  const sid = ++seatSeq, anim = { raf: 0 }, opened = { approve: '', wait: '', yame: '', note: '' };
  const openS = (kind, nodes) => { U.openSheet(kind, nodes); sheetOwner = sid; };
  // このSeatが開いたシートの種類（ほかのものが開いていれば 'other'）
  const myKind = () => { const k = U.sheetKind(); return !k ? null : (sheetOwner === sid ? k : 'other'); };
  const act = a => o.act(Object.assign({ id: L.id, b: L.hands.length }, a));
  const mySeat = () => (L ? L.seats.indexOf(o.me()) : -1);
  const names = () => o.names();

  function render(live, animate) {
    cancelAnimationFrame(anim.raf);
    const prevHands = L && live && L.id === live.id ? hands : null;
    L = live; clear(root);
    if (!L) { R = null; shown = null; hands = null; prompts(); return; }
    R = tbRun(L); hands = L.hands.length;
    const w = who(L, names()), now = tbNow(L, R), me = mySeat();
    // 参加者の画面: 新しい局が記録されたら知らせる（ホストは取り消しのお知らせが出るので出さない）
    if (!o.host && prevHands !== null && L.hands.length > prevHands) {
      const st = R.steps[R.steps.length - 1], d = me >= 0 ? st.delta[me] : 0;
      U.toast(`${tbHandName(st.ri, st.hb)}: ${tbStepTitle(st, w.nm)}${me >= 0 && d ? `（あなた ${signed(d)}）` : ''}`, 3800);
      if (me >= 0 && d) U.buzz();
    }
    if (me < 0) { noSeat(w, now); prompts(); return; }
    const last = R.steps[R.steps.length - 1] || null, els = [];
    const opp = (s, pos) => {
      const oya = !R.end && s === R.dealer, reach = L.riichi.indexOf(s) >= 0;
      els[s] = h('b.ps-o-score', null, fmtScore(now.scores[s]));
      return h('div.ps-opp.ps-' + pos, { class: [oya ? 'oya' : '', reach ? 'reach' : ''].join(' ').trim() || null, style: { '--pc': w.pc(s) },
        'aria-label': `${POS[pos]} ${w.nm(s)} ${fmtScore(now.scores[s])}点${oya ? '・親' : ''}${reach ? '・リーチ' : ''}` },
        h('div.ps-o-head', null, h('i.ps-wind', null, tbWindOf(s, R.dealer)), h('span.ps-o-name', null, w.nm(s)), o.phone && o.phone(s) ? h('i.ps-dot', { title: 'スマホでつながっています' }) : null),
        els[s],
        h('div.ps-o-foot', null, reach ? h('i.stick') : null, oya ? h('em', null, '親') : null));
    };
    // 卓を上から見たように: 対面・上家・下家と、手前に自分（自分の点数がいちばん大きい）
    const oya = !R.end && me === R.dealer, reach = L.riichi.indexOf(me) >= 0, d = last ? last.delta[me] : 0;
    els[me] = h('b.ps-me-score', null, fmtScore(now.scores[me]));
    root.appendChild(h('div.ps-table', null,
      opp((me + 2) % 4, 'top'), opp((me + 3) % 4, 'left'),
      h('div.ps-mid', null,
        h('b', null, R.end ? '終局' : tbRoundName(R.ri)), R.end ? null : h('span', null, `${R.hb}本場`),
        h('div.ps-pot', { 'aria-label': `供託 ${now.pot}本` }, sticks(now.pot), h('small', null, now.pot ? `供託 ${fmtScore(now.pot * 1000)}` : '供託なし'))),
      opp((me + 1) % 4, 'right'),
      h('div.ps-me', { class: [oya ? 'oya' : '', reach ? 'reach' : ''].join(' ').trim() || null, style: { '--pc': w.pc(me) } },
        h('div.ps-me-head', null, h('i.ps-wind', null, tbWindOf(me, R.dealer)), h('b', null, w.nm(me)), h('span', null, 'あなた'), oya ? h('em', null, '親') : null,
          h('span.ps-rank', null, `${rankOf(now.scores, me)}位`)),
        els[me],
        h('div.ps-me-delta', { class: sgn(d) || null }, d ? `前の局 ${signed(d)}` : (reach ? 'リーチ中' : ' ')))));
    const bar = statusBar(w, me);
    if (bar) root.appendChild(bar);
    // ボタンは画面の下（親指の届くところ）
    root.appendChild(h('div.ps-acts', null,
      h('button.ps-act.reach', { type: 'button', class: reach ? 'on' : null, 'aria-pressed': reach ? 'true' : 'false', onclick: () => act({ x: 'riichi', s: me, on: !reach }) }, h('i.stick'), reach ? 'リーチ中' : 'リーチ'),
      h('button.ps-act.agari', { type: 'button', onclick: () => openDeclare('agari') }, 'アガリ'),
      h('button.ps-act', { type: 'button', onclick: () => openDeclare('draw') }, '流局'),
      h('button.ps-act.more', { type: 'button', onclick: openMenu }, h('span.ps-dots', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), 'メニュー')));
    if (animate && shown && shown.id === L.id) countUp(els, shown.scores, now.scores, anim);
    shown = { id: L.id, scores: now.scores.slice() };
    prompts();
  }
  // 席がない（見るだけ）: 全員の点数を小さく
  function noSeat(w, now) {
    root.appendChild(h('div.ps-noseat', null,
      h('p', null, '自分の席をえらぶと、自分の点数が大きく出て、アガったときに自分のスマホから申告できます。'),
      o.chooseSeat ? h('button.btn.primary', { type: 'button', onclick: o.chooseSeat }, '自分の席をえらぶ') : null));
    root.appendChild(h('div.ps-list', null,
      h('div.ps-li.head', null, h('span', null, R.end ? '終局' : tbHandName(R.ri, R.hb)), h('span', null, `供託 ${fmtScore(now.pot * 1000)}`)),
      SEATS.map(s => h('div.ps-li', { style: { '--pc': w.pc(s) } }, h('i.ps-wind', null, tbWindOf(s, R.dealer)), h('span', null, w.nm(s)), L.riichi.indexOf(s) >= 0 ? h('i.stick') : null, h('b', null, fmtScore(now.scores[s]))))));
  }
  // 申告の確認中・差し戻し
  function statusBar(w, me) {
    const c = L.claim; if (!c) return null;
    if (c.st !== 'wait') {
      if (c.b !== L.hands.length) return null;
      return h('div.ps-status.warn', null, c.st === 'no' ? `${w.nm(c.nb)} さんが「ちがう」を押しました（${claimTitle(c, w.nm)}）` : `申告が取り消されました（${claimTitle(c, w.nm)}）`);
    }
    const mine = approveSeats(c), claimer = tbClaimers(c).indexOf(me) >= 0;
    return h('div.ps-status', null,
      h('span', null, h('b', null, claimTitle(c, w.nm)), ' ', c.any || !c.need.length ? 'だれか1人の確認待ち' : c.need.map(s => `${w.nm(s)}${c.ok.indexOf(s) >= 0 ? ' ✓' : ' …'}`).join('・')),
      mine.length ? h('button.pill.on', { type: 'button', onclick: () => openApprove(true) }, '確認する') : null,
      claimer ? h('button.pill', { type: 'button', onclick: () => openWait(true) }, '待っています') : null);
  }
  // このスマホで承諾する席（自分と、ホストが代わりに承諾するスマホのない人）
  function approveSeats(c) {
    if (!c || c.st !== 'wait') return [];
    const me = mySeat(), proxy = o.proxy ? o.proxy() : [];
    const mine = c.need.filter(s => c.ok.indexOf(s) < 0 && (s === me || proxy.indexOf(s) >= 0) && tbClaimers(c).indexOf(s) < 0);
    if (!c.any) return mine;
    if (c.ok.length) return [];
    return mine.indexOf(me) >= 0 ? [me] : mine.slice(0, 1);   // だれか1人の確認でよい
  }

  /* ---------- 前に出す画面（承諾・承諾待ち・アガリやめ）。開いたら同じものは何度も出さない ---------- */
  function prompts() {
    const kind = myKind();
    const c = L ? L.claim : null, me = mySeat();
    const mine = approveSeats(c);
    if (mine.length) {
      const key = c.id + JSON.stringify([c.ev, c.ok]);
      if (kind === 'tb-approve') U.refillSheet(approveNodes(c, mine));
      else if (opened.approve !== key) { opened.approve = key; openApprove(false); U.buzz(); }
      return;
    }
    if (kind === 'tb-approve') U.closeSheet();
    const waiting = c && c.st === 'wait' && me >= 0 && tbClaimers(c).indexOf(me) >= 0;
    if (waiting) {
      if (kind === 'tb-wait') U.refillSheet(waitNodes(c));
      else if (opened.wait !== c.id) { opened.wait = c.id; openWait(false); }
      return;
    }
    if (kind === 'tb-wait') U.closeSheet();
    // 差し戻し・取り消し（申告した人に、1回だけ知らせる）
    if (c && c.st !== 'wait' && c.b === (L ? L.hands.length : -1) && opened.note !== c.id + c.st && me >= 0 && tbClaimers(c).indexOf(me) >= 0) {
      opened.note = c.id + c.st;
      if (c.st === 'no') { U.toast(`${who(L, names()).nm(c.nb)} さんが「ちがう」を押しました。点数を見直して、もう一度申告してね`, 5000); U.buzz(); }
    }
    // オーラスの親がトップ: アガリやめにするか（親のスマホ・スマホがなければホスト）
    if (L && R && R.yame && !R.end && !c) {
      const proxy = o.proxy ? o.proxy() : [];
      const key = L.id + ':' + L.hands.length;
      if ((me === R.dealer || proxy.indexOf(R.dealer) >= 0) && opened.yame !== key && !kind) { opened.yame = key; openYame(); }
    } else if (kind === 'tb-yame') U.closeSheet();
  }
  function openApprove(force) {
    const c = L && L.claim, mine = approveSeats(c);
    if (!mine.length) return;
    openS('tb-approve', approveNodes(c, mine));
    if (force) opened.approve = c.id + JSON.stringify([c.ev, c.ok]);
  }
  function approveNodes(c, mine) {
    const w = who(L, names()), kiri = L.opt.kiriage, me = mySeat();
    const detail = tbStepDetail({ ev: c.ev, dealer: R.dealer }, w.nm, kiri);
    const pot = R.pot.length + L.riichi.length;
    const reply = ok => { U.closeSheet(); act({ x: 'reply', cid: c.id, ok, ss: mine }); };
    const amounts = mine.map(s => {
      const n = tbPayOf(c.ev, s, R.dealer, R.hb, kiri);
      return h('div.ps-ap-amt', null,
        h('small', null, s === me ? 'あなたが払う点' : `${w.nm(s)} さん（スマホなし）が払う点`),
        n ? [h('b', null, fmtScore(n)), h('span', null, '点')] : h('b.zero', null, '受け渡しなし'));
    });
    const notes = [];
    if (c.ev.k === 'ron' || c.ev.k === 'tsumo') {
      if (R.hb) notes.push(`${R.hb}本場（${c.ev.k === 'ron' ? fmtScore(300 * R.hb) : fmtScore(100 * R.hb) + 'ずつ'}）を含みます`);
      if (pot) notes.push(`供託 ${fmtScore(pot * 1000)} は ${w.nm(c.ev.k === 'tsumo' ? c.ev.w : [1, 2, 3].map(d => (c.ev.f + d) % 4).find(x => c.ev.w.indexOf(x) >= 0))} さんへ`);
    }
    if (c.ev.k === 'draw') notes.push(c.ev.t.length && c.ev.t.length < 4 ? `テンパイ: ${c.ev.t.map(w.nm).join('・')}` : (c.ev.t.length ? '全員テンパイ' : '全員ノーテン'));
    return [
      h('div.sheet-head', null, h('h3', null, claimTitle(c, w.nm)), h('span.tb-sh-note', null, tbHandName(R.ri, R.hb))),
      h('div.ps-ap-body', null,
        h('div.ps-ap-info', null,
          c.ev.k === 'ron' || c.ev.k === 'tsumo' ? h('p.ps-ap-from', null, `${tbClaimers(c).map(w.nm).join('・')} さんからの申告`) : h('p.ps-ap-from', null, `${w.nm(c.by)} さんからの申告`),
          detail ? h('p.ps-ap-detail', null, detail) : null,
          amounts,
          notes.length ? h('p.ps-ap-note', null, notes.join('\n')) : null),
        h('div.sheet-actions', null,
          h('button.btn.primary', { type: 'button', onclick: () => reply(true) }, '承諾する'),
          h('button.btn.danger', { type: 'button', onclick: () => reply(false) }, 'ちがう（差し戻す）')))
    ];
  }
  function openWait(force) {
    const c = L && L.claim; if (!c || c.st !== 'wait') return;
    openS('tb-wait', waitNodes(c));
    if (force) opened.wait = c.id;
  }
  function waitNodes(c) {
    const w = who(L, names()), kiri = L.opt.kiriage;
    const detail = tbStepDetail({ ev: c.ev, dealer: R.dealer }, w.nm, kiri);
    return [
      h('h3', null, '承諾を待っています'),
      h('p.ps-ap-from', null, claimTitle(c, w.nm)),
      detail ? h('p.ps-ap-detail', null, detail) : null,
      h('div.ps-wait', null, c.need.length ? c.need.map(s => h('div', { class: c.ok.indexOf(s) >= 0 ? 'ok' : null, style: { '--pc': w.pc(s) } },
        h('span', null, w.nm(s)), h('b', null, c.ok.indexOf(s) >= 0 ? '承諾 ✓' : (o.phone && !o.phone(s) ? 'ホストが確認中…' : '確認中…')))) : h('div', null, h('span', null, 'だれか1人が確認すると記録されます'))),
      c.any ? h('p.hint', null, 'だれか1人が確認すると記録されます。') : null,
      h('div.sheet-actions', null,
        h('button.btn', { type: 'button', onclick: () => { U.closeSheet(); act({ x: 'cancel', cid: c.id }); } }, '申告を取り消す'),
        h('button.link', { type: 'button', onclick: U.closeSheet }, 'とじる（そのまま待つ）'))
    ];
  }
  function openYame() {
    openS('tb-yame', [
      h('h3', null, 'アガリやめにしますか？'),
      h('p.sheet-text', null, 'オーラスの親で、トップです。ここで終局にすると、この半荘を試合として記録します。'),
      h('div.sheet-actions', null,
        h('button.btn.primary', { type: 'button', onclick: () => { U.closeSheet(); act({ x: 'yame' }); } }, 'ここで終局する'),
        h('button.btn', { type: 'button', onclick: U.closeSheet }, '続ける'))
    ]);
  }

  /* ---------- 申告する（アガリ・流局）、自分から払う（点棒を渡す・チョンボ） ---------- */
  function openDeclare(mode) {
    const me = mySeat();
    if (!L || me < 0) return;
    const pend = L.claim && L.claim.st === 'wait' ? L.claim : null;
    if (pend && !(mode === 'agari' && pend.ev.k === 'ron')) { U.toast('ほかの人の申告を確認中です。少し待ってね'); return; }
    if (pend && tbClaimers(pend).indexOf(me) >= 0) { openWait(true); return; }
    const L0 = L, R0 = R, w = who(L0, names()), dealer = R0.dealer, kiri = L0.opt.kiriage, isD = me === dealer;
    const others = SEATS.filter(s => s !== me);
    const f = { k: 'ron', from: pend ? pend.ev.f : -1, how: 'hf', p: null, d: { r: 0, k: 0, o: 0, a: 0 }, sub: 'draw', t: L0.riichi.slice(), a: '', to: -1, n: 0 };
    const re = () => U.refillSheet(body());
    const refreshTail = () => { const t = $('tb-tail'); if (t) { clear(t); add(t, tail()); } };
    const has = (a, s) => a.indexOf(s) >= 0;
    const toggle = (a, s) => (has(a, s) ? a.filter(x => x !== s) : a.concat([s]).sort((x, y) => x - y));
    const pickRow = (label, list, on, tap) => h('div.tb-pick' + (list.length === 3 ? '.three' : ''), { role: 'group', 'aria-label': label }, list.map(s => h('button.tb-pbtn', {
      type: 'button', class: on(s) ? 'on' : null, 'aria-pressed': on(s) ? 'true' : 'false', style: { '--pc': w.pc(s) }, onclick: () => tap(s)
    }, h('i', null, `${tbWindOf(s, dealer)}${s === me ? '' : '・' + POS[s === (me + 2) % 4 ? 'top' : (s === (me + 3) % 4 ? 'left' : 'right')]}`), h('span', null, s === me ? 'あなた' : w.nm(s)))));
    function pt() {
      if (f.how === 'hf') return f.p;
      if (f.k === 'ron') return f.d.r ? { r: f.d.r } : null;
      if (isD) return f.d.a ? { a: f.d.a } : null;
      return f.d.k && f.d.o ? { k: f.d.k, o: f.d.o } : null;
    }
    function cand() {
      let e = null;
      if (mode === 'agari') {
        const p = pt();
        if (!p || (f.k === 'ron' && f.from < 0)) return null;
        e = f.k === 'ron' ? { k: 'ron', w: [me], f: f.from, p: [p] } : { k: 'tsumo', w: me, p };
      } else if (mode === 'draw') e = f.sub === 'draw' ? { k: 'draw', t: f.t } : (f.a ? { k: 'abort', a: f.a } : null);
      else if (mode === 'move') e = f.to >= 0 ? { k: 'move', f: me, t: f.to, n: f.n } : null;
      else if (mode === 'chombo') e = { k: 'chombo', s: me };
      return e ? tbEvent(e) : null;
    }
    function waitText() {
      if (mode === 'agari') return f.k === 'ron' && f.from < 0 ? '誰から（放銃した人）をえらんでね' : (f.how === 'hf' ? '点数（翻・符）をえらんでね' : '点数を100点単位で入れてね');
      if (mode === 'draw') return '途中流局の種類をえらんでね';
      if (mode === 'move') return f.to < 0 ? '渡す相手をえらんでね' : '点数を100点単位で入れてね';
      return '';
    }
    function numField(key, label) {
      const inp = h('input.numin', { type: 'number', inputmode: 'numeric', step: '100', min: '100', placeholder: '例: ' + ({ r: '3900', a: '2000', k: '1000', o: '2000' }[key]), 'aria-label': label });
      if (f.d[key]) inp.value = String(f.d[key]);
      inp.addEventListener('input', () => { const v = parseInt(inp.value, 10); f.d[key] = Number.isFinite(v) ? v : 0; refreshTail(); });
      return h('label.field', null, h('span', null, label), inp);
    }
    function body() {
      const out = [];
      const title = { agari: 'アガリを申告', draw: '流局を申告', move: '点棒を渡す', chombo: 'チョンボ' }[mode];
      const head = h('div.sheet-head', null, h('h3', null, title, h('span.tb-sh-note', null, tbHandName(R0.ri, R0.hb))), h('button.pill', { type: 'button', onclick: U.closeSheet }, 'やめる'));
      if (mode === 'agari') {
        if (pend) out.push(h('p.note', null, `${claimTitle(pend, w.nm)}を確認中です。同じ人からのロンなら、ダブロンとして申告できます。`));
        out.push(segTabs(f.k, pend ? [['ron', 'ロン']] : [['ron', 'ロン'], ['tsumo', 'ツモ']], k => { f.k = k; re(); }));
        if (f.k === 'ron') out.push(sec('誰から？', '放銃した人'), pickRow('放銃した人', pend ? [pend.ev.f] : others, s => f.from === s, s => { f.from = s; re(); }));
        out.push(sec('点数', isD ? (f.k === 'ron' ? '親のロン' : '親のツモ（オール）') : (f.k === 'ron' ? '子のロン' : '子のツモ（子・親）')));
        out.push(h('div.ps-how', null, segTabs(f.how, [['hf', '翻・符でえらぶ'], ['num', '点数を入れる']], k => { f.how = k; re(); })));
        if (f.how === 'hf') out.push(hanFuPicker(f.p, isD, f.k === 'tsumo', kiri, p => { f.p = p; re(); }));
        else out.push(f.k === 'ron' ? h('div.ps-direct', null, numField('r', '放銃した人が払う点（本場はのぞく）'))
          : (isD ? h('div.ps-direct', null, numField('a', '1人あたり（オール）')) : h('div.ps-direct.two', null, numField('k', '子が払う点'), numField('o', '親が払う点'))));
        out.push(h('p.hint', null, '本場と供託（リーチ棒）は、自動で足します。'));
      } else if (mode === 'draw') {
        out.push(segTabs(f.sub, [['draw', '流局'], ['abort', '途中流局']], k => { f.sub = k; re(); }));
        if (f.sub === 'draw') out.push(sec('テンパイの人', 'リーチした人はテンパイ。ノーテンの人が 3,000点を分けて払います'), pickRow('テンパイの人', SEATS, s => has(f.t, s), s => { f.t = toggle(f.t, s); re(); }));
        else out.push(sec('途中流局の種類', '本場が1つ増えて、親はそのまま'), h('div.tb-chips', null, TB_ABORTS.map(a => h('button.tb-chip', { type: 'button', class: f.a === a.id ? 'on' : null, onclick: () => { f.a = a.id; re(); } }, a.name))));
      } else if (mode === 'move') {
        out.push(sec('誰に渡す？'), pickRow('受け取る人', others, s => f.to === s, s => { f.to = s; re(); }));
        const inp = h('input.numin.tb-amt', { type: 'number', inputmode: 'numeric', step: '100', min: '100', placeholder: '点数（100点単位）', 'aria-label': '渡す点数' });
        if (f.n) inp.value = String(f.n);
        inp.addEventListener('input', () => { const v = parseInt(inp.value, 10); f.n = Number.isFinite(v) ? v : 0; refreshTail(); });
        out.push(sec('点数'), h('div.tb-chips', null, [1000, 2000, 3000, 5000, 8000].map(v => h('button.tb-chip', { type: 'button', class: f.n === v ? 'on' : null, onclick: () => { f.n = v; re(); } }, fmtScore(v)))), inp);
      } else if (mode === 'chombo') {
        out.push(h('p.sheet-text', null, isD ? '親のチョンボは、満貫払い（4,000オール）です。その局はやり直しになります。' : 'チョンボは満貫払い（親に4,000、子に2,000ずつ）です。その局はやり直しになります。'));
      }
      return formBody(head, out, tail());
    }
    function tail() {
      const e = cand();
      const label = !e ? '送る' : (mode === 'agari' ? (e.k === 'ron' ? `${w.nm(e.f)} さんに送る` : '3人に送る') : (mode === 'draw' ? 'みんなに送る' : (mode === 'move' ? `${w.nm(e.t)} さんに渡す` : '満貫払いをする')));
      return [preview(e), h('button.btn.primary', { type: 'button', disabled: !e, onclick: submit }, label),
        h('p.ps-tail-note', null, mode === 'agari' || mode === 'draw' ? '払う人が「承諾」を押すと、点数が動きます' : 'すぐに点数が動きます')];
    }
    function preview(e) {
      if (!e) return h('div.tb-prev.wait', null, waitText());
      const ev = Object.assign({}, e);
      if (e.k !== 'move' && L0.riichi.length) ev.r = L0.riichi.slice();
      const r2 = tbRun(Object.assign({}, L0, { hands: L0.hands.concat([tbEvent(ev) || e]) })), st = r2.steps[r2.steps.length - 1];
      return h('div.tb-prev', null,
        h('div.tb-pv', null, SEATS.map(s => h('div', { class: s === me ? 'me' : null, style: { '--pc': w.pc(s) } }, h('span', null, s === me ? 'あなた' : w.nm(s)), h('b', { class: sgn(st.delta[s]) || null }, signed(st.delta[s]))))),
        h('p.tb-pv-next', null, r2.end ? '承諾されると終局して、試合として記録します' : `次は ${tbHandName(r2.ri, r2.hb)}（親 ${w.nm(r2.dealer)}）`));
    }
    function submit() {
      const e = cand(); if (!e) return;
      U.closeSheet();
      o.act({ id: L0.id, b: L0.hands.length, x: mode === 'agari' || mode === 'draw' ? 'claim' : 'pay', ev: e });
    }
    openS('tb-declare', body());
  }

  /* ---------- メニュー・記録 ---------- */
  function openMenu() {
    const items = [
      ['記録を見る', '点数の推移・局の記録・点棒の流れ', openRecords],
      ['点棒を渡す', 'あなたから誰かへ（罰符・ご祝儀など）', () => openDeclare('move')],
      ['チョンボ', 'あなたの満貫払い（その局はやり直し）', () => openDeclare('chombo')]
    ].concat(o.menu ? o.menu(L, R) : []);
    openS('tb-menu', [
      h('h3', null, 'メニュー'),
      h('div.ps-menu', null, items.map(([t, sub, fn, danger]) => h('button.ps-mi', { type: 'button', class: danger ? 'danger' : null, onclick: () => { U.closeSheet(); fn(); } }, h('b', null, t), sub ? h('small', null, sub) : null))),
      h('div.sheet-actions', null, h('button.link', { type: 'button', onclick: U.closeSheet }, 'とじる'))
    ]);
  }
  function openRecords() {
    if (!L) return;
    let seg = 'chart';
    const nodes = () => [
      h('h3', null, '記録', h('span.tb-sh-note', null, `${L.hands.length}局`)),
      segTabs(seg, Object.keys(SEGS).map(k => [k, SEGS[k]]), k => { seg = k; U.refillSheet(nodes()); }),
      seg === 'chart' ? moveChart(L, R, names()) : (seg === 'log' ? stepList(L, R, names(), null) : flowView(L, R, names(), null)),
      h('div.sheet-actions', null, h('button.btn.primary', { type: 'button', onclick: U.closeSheet }, 'とじる'))
    ];
    openS('tb-rec', nodes());
  }

  return { render, openDeclare, openRecords, prompts, get live() { return L; } };
}

/* =====================================================================
   半荘が終わったとき（全員のスマホに出す）
   o = { no: 第何試合, log, game: { scores, pts, ranks }, names, me: 自分のメンバー番号（-1 = なし）, actions: 下に足すボタン, meta: 説明の文 }
===================================================================== */
function openResult(o) {
  const g = o.game, parts = gameNodes({ log: o.log, names: o.names, game: g });
  const top = [0, 1, 2, 3].filter(i => g.ranks[i] === 1).map(i => o.names[i]).join('・');
  const me = Number.isInteger(o.me) && o.me >= 0 ? o.me : -1;
  U.openSheet('tb-result', [
    h('div.fin-hero', null,
      h('div.fin-crown', { 'aria-hidden': 'true' }, '♛'),
      h('h3', null, '半荘が終わりました'),
      h('p.fin-sub', null, `トップは ${top} さん`),
      h('p.fin-meta', null, o.meta || `第${o.no}試合として、局の記録ごと保存しました`)),
    me >= 0 ? h('div.ps-res-me', null, h('small', null, 'あなた'), h('b', null, `${g.ranks[me]}位`), h('span', { class: sgn(g.pts[me]) || null }, `${fmtPt1(g.pts[me])}pt`), h('small', null, `${fmtScore(g.scores[me])}点`)) : null,
    parts.slice(1, 4),
    h('div.sheet-actions', null, o.actions || h('button.btn.primary', { type: 'button', onclick: U.closeSheet }, 'とじる'))
  ]);
}

window.MJTenbou = { Table, Seat, openGame, openResult, gameNodes, miniChart, seatTable, optRows, moveChart, stepList, flowView, claimTitle };
})();
