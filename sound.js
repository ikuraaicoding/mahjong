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

/* ---------- スタッツ画面の効果音（短い音なので、ファイルを使わずその場で作る） ----------
   seOpen() で鳴らせるようにして、画面を閉じるときに seClose() */
let seBus = null, seHold = false, noise = null;
function seOpen() {
  if (!on() || seHold || !context()) return;
  seHold = true; busy++; session('playback'); ctx.resume().catch(() => { /* 鳴らせなくても動く */ });
  if (!seBus) {
    const comp = ctx.createDynamicsCompressor(); comp.connect(ctx.destination);
    seBus = ctx.createGain(); seBus.gain.value = 0.55; seBus.connect(comp);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const x = noise.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1;
  }
}
function seClose() { if (!seHold) return; seHold = false; busy--; idle(); }
// 音の高さ f → f2、長さ sec、大きさ v。wait 秒あとに鳴らす
function tone(type, f, f2, sec, v, wait) {
  const t = ctx.currentTime + (wait || 0), o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + sec);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
  o.connect(g); g.connect(seBus); o.start(t); o.stop(t + sec + 0.02);
}
// 風を切る音。peak: いちばん大きくなるところ（0〜1）
function air(f, f2, sec, v, q, peak) {
  const t = ctx.currentTime, s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise; s.loop = true; b.type = 'bandpass'; b.Q.value = q;
  b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(f2, t + sec);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + Math.max(0.003, sec * peak)); g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
  s.connect(b); b.connect(g); g.connect(seBus); s.start(t, Math.random() * 0.5); s.stop(t + sec + 0.02);
}
const SCALE = [523.25, 587.33, 698.46, 783.99, 880, 1046.5, 1174.66, 1396.91];
const SE = {
  sweep() { air(260, 5200, 0.62, 0.5, 1.1, 0.62); },                                                    // 金の帯
  hit() { tone('sine', 150, 38, 0.5, 0.95); air(2600, 500, 0.16, 0.5, 0.6, 0.02); tone('triangle', 1046.5, 1046.5, 0.9, 0.07); tone('sine', 1567.98, 1567.98, 1.1, 0.05); },   // 名前
  stamp() { tone('sine', 210, 55, 0.2, 0.9); air(3400, 1200, 0.07, 0.6, 0.8, 0.02); tone('square', 95, 60, 0.07, 0.16); },   // タイプ
  shine() { [1046.5, 1396.91, 1760, 2093].forEach((f, k) => tone('sine', f, f, 0.7 - k * 0.06, 0.1, k * 0.07)); },           // 1位の人だけ
  rise() { air(700, 2600, 0.3, 0.14, 0.9, 0.5); },                                                      // 次の場面
  pop(k) { const f = SCALE[Math.min(SCALE.length - 1, k || 0)]; tone('sine', f * 1.5, f, 0.13, 0.17); tone('triangle', f * 2, f * 2, 0.05, 0.04); },   // 1つずつ出るもの
  tick() { tone('square', 2400, 1900, 0.014, 0.035); }                                                  // 数字が動くあいだ
};
function se(name, k) { if (!seHold || !ctx || ctx.state !== 'running') return; try { SE[name](k); } catch (e) { /* 鳴らせなくても動く */ } }

window.MJSound = { se, seOpen, seClose, on, guest, bindSwitch, play, jump, stop, raw, tap };
})();
