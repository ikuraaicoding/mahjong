/* 麻雀精算: 点棒モードの画面部品（対局画面 app.js と、参加画面 online.js で共通）
 * 決まりごと（点数の計算）は hand.js の tb〜。画面は ui.js と同じく DOM と textContent だけで組み立てる。
 * 計算は席の順（東・南・西・北）。名前と色は seats でメンバー（P1〜P4）に戻して出す。
 *
 * Table(root, o) … 卓（局・供託・4人の点数・リーチ・入力ボタン・推移・局の記録・点棒の流れ）
 *   o = { names(): メンバーの名前[4], canEdit(): 入力できるか, host: 前の局を直せるか,
 *         act(a): 入力を渡す, footer(live, run): 下に出すもの, me(): 自分のメンバー番号（参加画面）, segKey }
 *   a = { x:'hand', ev } | { x:'edit', i, ev } | { x:'del', i } | { x:'undo' } | { x:'riichi', s, on }  （どれも id・b = いまの局数 つき）
 * openGame(o) … 記録した試合の「点数の動き」（o = { title, log, names, game }）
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
  let L = null, R = null, shown = null, raf = 0, seg = 'chart';
  try { const v = localStorage.getItem(o.segKey || 'mj_tb_seg'); if (SEGS[v]) seg = v; } catch (e) { /* 覚えられなくても動く */ }
  const act = a => o.act(Object.assign({ id: L.id, b: L.hands.length }, a));

  function render(live, anim) {
    cancelAnimationFrame(raf);
    L = live; clear(root);
    if (!L) { R = null; shown = null; return; }
    R = tbRun(L);
    const names = o.names(), w = who(L, names), now = tbNow(L, R), edit = !!o.canEdit(), me = o.me ? o.me() : null;
    const last = R.steps[R.steps.length - 1] || null;
    // 局・本場・供託
    root.appendChild(h('div.tb-head', null,
      h('div.tb-round', null, h('b', null, R.end ? '終局' : tbRoundName(R.ri)), R.end ? null : h('span', null, `${R.hb}本場`)),
      h('div.tb-pot', null, sticks(now.pot), h('span', null, '供託 ', h('b', null, fmtScore(now.pot * 1000)))),
      h('div.tb-meta', null, (R.end ? '' : `親 ${w.nm(R.dealer)} ・ `) + (L.hands.length ? `${L.hands.length}局を記録` : 'これから1局目'))));
    if (R.end) root.appendChild(h('div.tb-end', { role: 'status' }, h('b', null, R.end === 'tobi' ? '飛びで終局です' : '終局です'),
      h('span', null, '結果を記録しましょう。続けるときは、そのまま次の局を入れてください。')));
    else if (R.yame) root.appendChild(h('div.tb-end.soft', { role: 'status' }, h('b', null, 'オーラスの親がトップです'), h('span', null, 'アガリやめにするなら、ここで結果を記録できます。')));
    // 4人の点数（席の順。風は、いまの親から数える）
    const scoreEls = [];
    root.appendChild(h('div.tb-rows', null, SEATS.map(s => {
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
    if (anim && shown && shown.id === L.id) countUp(scoreEls, shown.scores, now.scores);
    shown = { id: L.id, scores: now.scores.slice() };
    // 入力
    if (edit) {
      root.appendChild(h('div.tb-acts', null,
        h('button.tb-act.ron', { type: 'button', onclick: () => openEntry('ron') }, 'ロン'),
        h('button.tb-act.tsumo', { type: 'button', onclick: () => openEntry('tsumo') }, 'ツモ'),
        h('button.tb-act', { type: 'button', onclick: () => openEntry('draw') }, '流局'),
        h('button.tb-act', { type: 'button', onclick: () => openEntry('other') }, 'その他')));
      if (L.hands.length) root.appendChild(h('button.link.tb-undo', { type: 'button', onclick: () => act({ x: 'undo' }) }, '↶ 1局もどす'));
    }
    // 推移・局の記録・点棒の流れ
    const tabs = h('div.seg', { role: 'tablist', 'aria-label': '表示の切り替え' }, Object.keys(SEGS).map(k => h('button', {
      type: 'button', role: 'tab', class: seg === k ? 'on' : null, 'aria-selected': seg === k ? 'true' : 'false', tabindex: seg === k ? '0' : '-1',
      onclick: () => { seg = k; try { localStorage.setItem(o.segKey || 'mj_tb_seg', k); } catch (e) { /* 同上 */ } render(L, false); }
    }, SEGS[k], k === 'log' && L.hands.length ? h('span.count', null, String(L.hands.length)) : null)));
    const pane = seg === 'chart' ? moveChart(L, R, names) : (seg === 'log' ? stepList(L, R, names, openStep) : flowView(L, R, names, null));
    root.appendChild(h('div.card.tb-card', null, tabs, h('div', { role: 'tabpanel' }, pane)));
    if (o.footer) add(root, o.footer(L, R));
  }
  // 点数が数えながら変わる
  function countUp(els, from, to) {
    if (reduced()) return;
    if (from.every((v, s) => v === to[s])) return;
    const t0 = performance.now(), D = 650;
    const step = t => {
      const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3);
      els.forEach((el, s) => { el.textContent = fmtScore(Math.round((from[s] + (to[s] - from[s]) * e) / 100) * 100); });
      if (k < 1) raf = requestAnimationFrame(step); else els.forEach((el, s) => { el.textContent = fmtScore(to[s]); });
    };
    raf = requestAnimationFrame(step);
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
    function ptPicker(s, tsumo) {
      const cur = f.p[s], isD = s === dealer, han = Array.isArray(cur) ? cur[0] : 0;
      const set = p => { f.p[s] = p; re(); };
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
      const out = [h('div.sheet-head', null,
        h('h3', null, edit ? `${tbHandName(edit.ri, edit.hb)}を直す` : TITLE[f.sub], edit ? null : h('span.tb-sh-note', null, tbHandName(R0.ri, R0.hb))),
        h('button.pill', { type: 'button', onclick: U.closeSheet }, 'やめる'))];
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
      out.push(h('div#tb-tail', null, tail()));
      return out;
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
      const next = r2.end ? (r2.end === 'tobi' ? '記録すると、飛びで終局です' : '記録すると、終局です')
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

window.MJTenbou = { Table, openGame, gameNodes, miniChart, seatTable, optRows, moveChart, stepList, flowView };
})();
