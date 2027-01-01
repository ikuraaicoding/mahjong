/* 麻雀精算: 結果発表の音（曲と効果音は snd/ の1本にまとめてある。演出の時刻は show.js の timelineOf と合わせてある）
 * ブラウザの決まりで、画面を1回もさわっていないと鳴らせない。さわったときに、鳴らせるようにしておく。
 * iPhone の消音モードでも鳴らす（そのあいだ、ほかのアプリの音楽は止まる）。曲を鳴らしていないときは、ほかの音楽をじゃましない。
 * 参加者のスマホは、はじめは音なし（同じ部屋で何台も、少しずれて鳴らないように）。
 */
(function () {
'use strict';
let KEY = 'mj_sound', def = true;
let ctx = null, unlocked = false, cur = null, busy = 0;
const raws = {}, bufs = {};

function on() { try { const v = localStorage.getItem(KEY); return v === null ? def : v === '1'; } catch (e) { return def; } }
// 参加画面で使う（設定は、ホストの画面とは別に覚える）
function guest() { KEY = 'mj_sound_guest'; def = false; }
function bindSwitch(el) {
  el.checked = on();
  el.addEventListener('change', () => {
    try { localStorage.setItem(KEY, el.checked ? '1' : '0'); } catch (e) { /* 覚えられなくても動く */ }
    if (el.checked) unlock(); else stop();
  });
}

// 音のあつかい（iPhone）: playback = 消音モードでも鳴る / ambient = 消音に従い、ほかの音楽を止めない
function session(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) { /* 対応していない端末 */ } }
function context() {
  if (ctx) return ctx;
  const A = window.AudioContext || window.webkitAudioContext;
  if (!A) return null;
  session('ambient');
  try { ctx = new A(); } catch (e) { ctx = null; }
  return ctx;
}
// 使わないあいだは止めておく（電池のため）
function idle() {
  const rest = () => { if (!cur) session('ambient'); };
  setTimeout(() => { if (!ctx || cur || busy) return; if (ctx.state === 'running') ctx.suspend().then(rest, rest); else rest(); }, 400);
}
function unlock() {
  if (!on() || (unlocked && ctx.state !== 'interrupted')) return;
  const c = context(); if (!c) return;
  c.resume().then(() => { unlocked = true; idle(); }, () => { /* 次にさわったときに、またためす */ });
  load('game').catch(() => { /* 鳴らすときに、また読む */ }); load('big').catch(() => { /* 同上 */ }); load('full').catch(() => { /* 同上 */ }); load('settle').catch(() => { /* 同上 */ });
}
['pointerup', 'touchend', 'click', 'keydown'].forEach(t => document.addEventListener(t, unlock, { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') stop(); });

// 曲のファイル（動画にもそのまま入れる）
function raw(name) {
  if (!raws[name]) raws[name] = fetch(`snd/${name}.m4a`).then(r => { if (!r.ok) throw new Error('sound'); return r.arrayBuffer(); }).catch(e => { delete raws[name]; throw e; });
  return raws[name];
}
function load(name) {
  if (!bufs[name]) bufs[name] = raw(name).then(b => context().decodeAudioData(b.slice(0))).catch(e => { delete bufs[name]; throw e; });
  return bufs[name];
}

function fade(p, sec) {
  if (!p.src) return;
  const t = ctx.currentTime, g = p.gain.gain;
  try { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + sec); p.src.onended = null; p.src.stop(t + sec + 0.02); } catch (e) { /* もう終わっている */ }
  p.src = null;
}
function begin(p, buf, from) {
  if (from >= buf.duration) { if (cur === p) cur = null; idle(); return; }
  p.src = ctx.createBufferSource(); p.gain = ctx.createGain();
  p.src.buffer = buf; p.src.connect(p.gain); p.gain.connect(ctx.destination);
  p.src.onended = () => { if (cur === p) cur = null; idle(); };
  p.src.start(0, Math.max(0, from));
}
/* 鳴らす。champ: 1位が出る時刻（秒）。jump() で、そこまで飛ばす（秒を渡すと、その時刻まで） */
function play(name, champ) {
  stop();
  if (!on() || !context()) return;
  session('playback');
  const p = cur = { t0: performance.now(), base: 0, champ, buf: null, src: null, gain: null };
  Promise.all([load(name), ctx.resume()]).then(([buf]) => {
    if (cur !== p) { idle(); return; }
    p.buf = buf; begin(p, buf, p.base + (performance.now() - p.t0) / 1000);   // 読むのが遅れたら、その分だけ先から
  }).catch(() => { if (cur === p) cur = null; idle(); });
}
function jump(sec) {
  const p = cur, to = sec === undefined ? (p && p.champ) : sec; if (!p || p.base + (performance.now() - p.t0) / 1000 >= to) return;
  p.base = to; p.t0 = performance.now();
  if (p.buf) { fade(p, 0.04); begin(p, p.buf, to); }
}
function stop() { const p = cur; cur = null; if (p) { fade(p, 0.25); idle(); } }

// 再生しながら録る動画（video.js）に、音を流しこむ。できない端末では null
async function tap(name) {
  const c = context(); if (!c || !c.createMediaStreamDestination) return null;
  busy++;
  try {
    const buf = await Promise.race([Promise.all([load(name), c.resume()]), new Promise((res, rej) => setTimeout(() => rej(new Error('wait')), 2500))]).then(r => r[0]);
    const dst = c.createMediaStreamDestination(), src = c.createBufferSource();
    src.buffer = buf; src.connect(dst);
    let over = false;
    return { track: dst.stream.getAudioTracks()[0], start() { src.start(); }, end() { if (over) return; over = true; try { src.stop(); } catch (e) { /* 始まる前 */ } busy--; idle(); } };
  } catch (e) { busy--; return null; }
}

window.MJSound = { on, guest, bindSwitch, play, jump, stop, raw, tap };
})();
