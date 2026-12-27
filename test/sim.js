// Headless check: runs the real audio.js + game.js on a fake clock with a bot. Usage: node test/sim.js [a|b|c]
// a = stages 1-8, b = stages 9-15, c = the rest; without a part everything runs. The parts can run side by side.
const fs = require('fs'), path = require('path'), vm = require('vm'), dir = path.join(__dirname, '..');
let clock = 0, state = 'running', raf = null, timers = [], started = [];
const SR = 44100, P = v => ({ value: v, setValueAtTime() {}, setTargetAtTime(v, t) { this.len = t; }, cancelScheduledValues() {} });
const node = x => Object.assign({ connect(n) { this.out = n; } }, x);
class AC {
  constructor() { this.sampleRate = SR; this.destination = node({}); this.outputLatency = .02; }
  get currentTime() { return Math.floor(clock * SR / 128) * 128 / SR; }
  get state() { return state; }
  resume() { state = 'running'; return Promise.resolve(); } suspend() { state = 'suspended'; return Promise.resolve(); }
  createBuffer(c, n, sr) { const a = Array.from({ length: c }, () => new Float32Array(n)); return { getChannelData: i => a[i], length: n, duration: n / sr }; }
  createGain() { return node({ gain: P(1) }); } createStereoPanner() { return node({ pan: P(0) }); } createConvolver() { return node({}); }
  createDynamicsCompressor() { return node({ threshold: P(0), ratio: P(0), attack: P(0), release: P(0) }); }
  createBufferSource() { return node({ playbackRate: P(1), start(t) { started.push({ t, at: clock, b: this.buffer, g: this.out.gain.value, len: this.out.gain.len && this.out.gain.len - t, bus: this.out.out.out }); }, stop() {} }); }
}
const g2d = new Proxy({ getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) }, { get: (o, k) => k in o ? o[k] : (...a) => { a.forEach(v => { if (typeof v === 'number' && !isFinite(v)) throw Error('NaN drawn in ' + String(k)); }); }, set: (o, k, v) => (o[k] = v, true) });
const els = {};
const el = id => els[id] || (els[id] = { id, dataset: {}, style: { setProperty() {} }, h: {}, classList: { s: new Set(), contains: () => false, add() {}, remove() {}, toggle() {} },
  addEventListener() {}, appendChild() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 640 }), getContext: () => g2d });
const padEls = ['q', 'w', 'a', 's'].map(k => { const e = el('pad' + k); e.dataset.k = k; return e; });
const ls = {};
let pads = [];
const box = { console, atob, location: { search: '' }, Math, JSON, Promise, Object, Array, Float32Array, Error, HTMLButtonElement: class {}, HTMLInputElement: class {}, HTMLSelectElement: class {}, innerWidth: 500, innerHeight: 800, navigator: { getGamepads: () => pads }, matchMedia: () => ({ matches: false }), performance: { now: () => clock * 1000 },
  localStorage: { getItem: k => ls[k] ?? null, setItem: (k, v) => ls[k] = v }, addEventListener() {}, requestAnimationFrame: f => raf = f,
  setInterval: f => timers.push(f), clearInterval: i => timers[i - 1] = null, setTimeout: () => {}, devicePixelRatio: 2, AudioContext: AC,
  document: { getElementById: el, querySelectorAll: q => q === '#pad button' ? padEls : [], documentElement: el('root'), createElement: () => el('x' + Math.random()), addEventListener() {} } };
box.window = box; vm.createContext(box);
vm.runInContext(fs.readFileSync(dir + '/version.js', 'utf8') + fs.readFileSync(dir + '/samples.js', 'utf8') + fs.readFileSync(dir + '/beat.js', 'utf8') + fs.readFileSync(dir + '/audio.js', 'utf8') + fs.readFileSync(dir + '/game.js', 'utf8') +
  ';globalThis.T={hold,letGo,held,setTwoKeys,release,padUp,padDown,padsConnected,padName,setVolume,volume,pollPads,padInputs,get padmap(){return padmap},Beat,setKey,edit,keyName,back,loadTrack,get track(){return track},wait(k){waiting=k},get cam(){return cam},get screen(){return screen},STAGES,ENDLESS,start,press,Snd,KEYS,pause,resume,get M(){return M},get paused(){return paused}};', box);
const T = box.T, fail = [];
const ok = (c, m) => { if (!c) { fail.push(m); console.log('FAIL', m); } };
const step = () => { clock += 1 / 60; timers.forEach(f => f && f()); const f = raf; raf = null; f && f(); };

function run(st, idx, aim, limit) { // aim(shot) -> {key, dt} or null
  started = []; T.start(st, idx);
  const from = clock, lens = []; let lag = 0;
  let last = null, plan = null, hits = [], end = clock + limit, minLead = 9, oneBall = true, title = '';
  while (clock < end) {
    step();
    const M = T.M;
    if (!M.over && !M.wreck && M.ball && M.ball.type && M.last > T.cam.hold + .3) lag = Math.max(lag, M.last - M.v);
    if (M.shot && M.shot !== last && !M.shot.done) { last = M.shot; const a = aim(last, M); plan = a && { ...a, t: last.t + a.dt }; hits.push(last.s1); lens.push([last.type, last.s1 - last.s0]); minLead = Math.min(minLead, last.t - T.Snd.now()); }
    if (plan && T.Snd.now() >= plan.t - 1 / 120) { const p = plan; plan = null; T.press(p.key, p.t); }
    if (M.over && !M.events.length) break;
  }
  return { from, lens, lag, M: T.M, hits, minLead, over: T.M.over };
}
const right = s => Object.keys(T.KEYS).find(k => T.KEYS[k][0] === s.type && T.KEYS[k][1] === s.side);
const other = s => Object.keys(T.KEYS).find(k => T.KEYS[k][0] !== s.type && T.KEYS[k][1] === s.side);

const extra = ['net', 'whoosh', 'flip', 'clap', 'slice', 'cheer', 'boo'], isBall = n => /^(drive|cut|table|far|floor)\d/.test(n);
const isServe = s => /^far/.test(new Map(Object.entries(T.Snd.bufs).map(([k, v]) => [v, k])).get(s.b)) && s.g < .8;
const gapMax = () => { let m = 0; const f = started.filter(s => s.b === T.Snd.bufs.flip); const tb = started.filter(s => isServe(s)).map(s => s.t); for (const x of f) { const n = tb.filter(t => t > x.t); if (n.length) m = Math.max(m, Math.min(...n) - x.t); } return m; };
const bright = (d, i0, n) => { let l = 0, e = 0; const k = 1 - Math.exp(-2 * Math.PI * 1800 / SR); for (let i = i0; i < i0 + n && i < d.length; i++) { l += k * (d[i] - l); e += (d[i] - l) ** 2; } return Math.sqrt(e / n); };
function levels(a, b) { // loudness of the band alone
  const nm = new Map(Object.entries(T.Snd.bufs).map(([k, v]) => [v, k])), o = new Float32Array((b - a) * SR);
  for (const s of started) if (!isBall(nm.get(s.b)) && !extra.includes(nm.get(s.b))) { const d = s.b.getChannelData(0), k = Math.floor((s.t - a) * SR); const L = s.len ? s.len * SR : 1e9; for (let i = Math.max(0, -k); i < d.length && k + i < o.length; i++) o[k + i] += d[i] * s.g * (i > L ? Math.exp(-(i - L) / (.05 * SR)) : 1); }
  let e = 0, p = 0; for (const v of o) { e += v * v; p = Math.max(p, Math.abs(v)); }
  // how far each ball sound stands above the band's brightness (above 1.8 kHz, 20 ms windows, median)
  const w = SR * .02 | 0, at = []; for (let i = 0; i + w < o.length; i += w) at.push(.62 * bright(o, i, w));
  const mid = at.sort((x, y) => x - y)[at.length >> 1], over = {};
  for (const s of started) { const n = nm.get(s.b); if (isBall(n)) (over[n.replace(/\d/, '')] ??= []).push(20 * Math.log10(s.g * bright(s.b.getChannelData(0), 0, w) / mid)); }
  console.log('  ball above band: ' + Object.entries(over).map(([k, v]) => `${k} +${Math.min(...v).toFixed(0)}dB`).join(', '));
  return `band rms ${(.62 * Math.sqrt(e / o.length)).toFixed(3)} peak ${(.62 * p).toFixed(2)}`;
}
const part = process.argv[2];
T.STAGES.forEach((st, i) => {
  st = { ...st, ...st.four }; // this part plays with four keys
  if (part && part !== (i < 8 ? 'a' : 'b')) return;
  const r = run(st, i, s => ({ key: right(s), dt: (Math.random() - .5) * .16 }), 600);
  ok(r.over && r.M.me === st.goal && r.M.op === 0, `stage ${i + 1} perfect bot wins (${r.M.me}:${r.M.op})`);
  ok(r.M.wreck && !T.Snd.bufs.smash && !T.Snd.bufs.blast && !T.Snd.bufs.crack, `stage ${i + 1} last shot marks the table, no extra sounds`);
  ok(r.lag < .01, `stage ${i + 1} picture lag ${r.lag}`);
  const late = started.filter(s => s.t < s.at - .004).length;
  const song = T.Snd.SONGS[st.song], grid = r.hits.every(h => { const q = T.Snd.phraseOf(h), at = h - q.s0; return st.mode === 'groove' ? song.groove.includes(at) : st.mode === 'off' ? at % 2 === 1 : st.mode === 'mix' || at % 2 === 0; });
  const end = T.Snd.phraseOf(r.hits[r.hits.length - 1]), wait = gapMax();
  ok(end.bpm > st.bpm[0], `stage ${i + 1} speeds up`);
  const seen = [...new Set(r.lens.map(x => x[0] + ' ' + x[1] / 2))].sort().join(', ');
  if (st.mode === 'half') ok(seen === 'cut 2, drive 1', `stage ${i + 1} beats: ${seen}`);
  if (st.mode === 'random') ok(seen === 'cut 1, cut 2, drive 1, drive 2', `stage ${i + 1} beats: ${seen}`);
  if (st.mode === 'off') ok(seen === 'cut 2.5, drive 1.5', `stage ${i + 1} beats: ${seen}`);
  if (st.mode === 'mix') ok(r.lens.every(x => [2, 3, 4].includes(x[1])) && new Set(r.lens.map(x => x[1])).size === 3, `stage ${i + 1} beats: ${seen}`);
  console.log(`  beats per flight: ${seen}`);
  ok(grid, `stage ${i + 1} on the grid`); ok(!late, `stage ${i + 1} late sounds ${late}`);
  console.log(`stage ${i + 1} ${song.name}: bpm ${st.bpm[0]} -> ${end.bpm.toFixed(0)}, ${(clock - r.from).toFixed(0)}s, longest wait for a serve ${wait.toFixed(1)}s, ${levels(r.from + 8, r.from + 24)}, ${r.M.me}:${r.M.op} returns ${r.M.returns}, shortest flight ${r.minLead.toFixed(2)}s`);
});
if (part && part !== 'c') { console.log(fail.length ? `${fail.length} FAILED` : 'ALL PASSED'); process.exit(fail.length ? 1 : 0); }
let r = run(T.STAGES[2], 2, (s, M) => ({ key: other(s), dt: 0 }), 200);
ok(r.M.op === 3 && r.M.me === 0, 'wrong spin always loses');
r = run(T.STAGES[3], 3, () => null, 200); ok(r.M.op === 5, 'no input loses');
r = run(T.STAGES[3], 3, s => ({ key: right(s), dt: -.16 }), 200); ok(r.M.op === 5, 'early input loses');
r = run(T.ENDLESS, undefined, s => ({ key: right(s), dt: .03 }), 260); ok(!r.over && r.M.returns > 100, 'endless keeps going');
console.log('endless 260s: returns', r.M.returns, 'shortest flight', r.minLead.toFixed(2));
// mix check: ball level against the band
const bufs = T.Snd.bufs; ok(Object.keys(bufs).length > 100, 'songs preloaded'); 
for (const [k, b] of Object.entries(bufs)) { const d = b.getChannelData(0); ok(d.every(isFinite) && d.some(v => Math.abs(v) > .5), 'buffer ' + k); }
for (const k of ['drive0', 'cut0', 'table0', 'far0', 'floor0', 'slice', 'rim']) { // spectral centroid and length
  const d = bufs[k].getChannelData(0); let a = 0, c = 0;
  for (let f = 100; f < 14000; f *= 1.06) { let x = 0, y = 0; for (let i = 0; i < Math.min(d.length, 4000); i++) { x += d[i] * Math.cos(2 * Math.PI * f * i / SR); y += d[i] * Math.sin(2 * Math.PI * f * i / SR); } const p = (x * x + y * y) * f; a += p; c += p * f; }
  let L = d.length; while (L && Math.abs(d[L - 1]) < .03) L--;
  console.log(`${k}: centroid ${Math.round(c / a)} Hz, ${(L / SR * 1000).toFixed(0)} ms`);
}
let worst = 0;
for (const k of Object.keys(bufs).filter(k => /^g\d/.test(k))) { // guitar tuning by autocorrelation
  const d = bufs[k].getChannelData(0), f = 440 * 2 ** ((+k.slice(1) - 69) / 12), ac = L => { let s = 0; for (let i = 4000; i < 12000; i++) s += d[i] * d[i + L]; return s; };
  const c = Math.round(SR / f); let b = c; for (let L = c - 6; L <= c + 6; L++) if (ac(L) > ac(b)) b = L;
  const y0 = ac(b - 1), y1 = ac(b), y2 = ac(b + 1), pL = b + .5 * (y0 - y2) / (y0 - 2 * y1 + y2);
  worst = Math.max(worst, Math.abs(1200 * Math.log2(SR / pL / f)));
}
console.log('guitar worst detune', worst.toFixed(1), 'cents'); ok(worst < 12, 'guitar tuning');
// the tempo finder against our own songs, rendered at a known tempo and offset
const songOf = (idx, bpm, off, secs) => {
  started = []; const c0 = clock; T.Snd.startMusic(p => ({ song: idx, key: 0, bpm, mode: 'even', f: p }), [[idx, 0]]);
  const at = T.Snd.stepTime(0) - off; while (clock < at + secs) { clock += .05; timers.forEach(f => f && f()); }
  T.Snd.stopMusic();
  const o = new Float32Array(secs * SR);
  for (const s of started) { const d = s.b.getChannelData(0), k = Math.floor((s.t - at) * SR); for (let i = Math.max(0, -k); i < d.length && k + i < o.length; i++) o[k + i] += .4 * d[i] * s.g; }
  return o;
};
for (const [idx, bpm, off] of [[0, 117, .31], [2, 128, .12], [3, 92.4, .43], [4, 118.73, .05], [4, 124, .27]]) {
  const r = T.Beat.find(songOf(idx, bpm, off, 60), SR), P = 60 / bpm, e = ((r.offset - off) % P + P) % P, half = Math.min(e, P - e, Math.abs(e - P / 2));
  console.log(`beat finder ${T.Snd.SONGS[idx].name} ${bpm} @${off}: ${r.bpm} @${r.offset.toFixed(3)} (${(Math.min(e, P - e) * 1000).toFixed(0)}ms off) steady ${r.steady}`);
  ok(Math.abs(r.bpm - bpm) < .05 && half < .02 && r.steady, `beat finder ${bpm}`);
}
// two-key controls: drives are pressed on the beat, cuts are held and let go on the beat
function two(st, idx, aim, limit) { // aim(shot) -> list of [seconds from the beat, 'hold' or 'letGo', side]
  T.start(st, idx); let last = null, todo = []; const end = clock + limit;
  while (clock < end && !(T.M.over && !T.M.events.length)) {
    step(); const s = T.M.shot;
    if (s && s !== last && !s.done) { last = s; todo = todo.concat(aim(s).map(([d, f, side]) => [s.t + d, f, side])).sort((a, b) => a[0] - b[0]); }
    while (todo.length && T.Snd.now() >= todo[0][0] - 1 / 120) { const [at, f, side] = todo.shift(); T[f](side, at); }
  }
  return T.M;
}
const err = () => (Math.random() - .5) * .16, tap = s => { const e = err(); return [[e, 'hold', s.side], [e + .1, 'letGo', s.side]]; }, slice = s => [[-.2, 'hold', s.side], [err(), 'letGo', s.side]];
if (!part || part === 'c') {
  T.setTwoKeys(true);
  for (const i of [1, 9, 13, 14]) { const m = two(T.STAGES[i], i, s => s.type === 'cut' ? slice(s) : tap(s), 600); ok(m.over && m.me === T.STAGES[i].goal && m.op === 0, `two keys win stage ${i + 1} (${m.me}:${m.op})`); }
  const slow = s => [[Math.max(s.s0 && T.Snd.stepTime(s.s0) - s.t + .4, -.3), 'hold', s.side], [(Math.random() - .5) * .28, 'letGo', s.side]]; // sees the ball for .4 s, lets go up to .14 s off
  for (const i of [7, 9, 13, 14]) { const m = two(i === 7 ? { ...T.STAGES[7], mode: 'groove' } : T.STAGES[i], i, s => { if (s.type === 'cut') ok(s.s1 - s.s0 >= 3 && s.s1 - s.s0 <= 6, `cut of ${s.s1 - s.s0} steps`); return s.type === 'cut' ? slow(s) : tap(s); }, 600); ok(m.over && m.me === T.STAGES[i].goal && m.op === 0, `late hold and loose release win stage ${i + 1} (${m.me}:${m.op})`); }
  two(T.STAGES[7], 7, s => { ok(s.s1 - s.s0 === (s.type === 'cut' ? 4 : 2), `stage 8 with two keys: ${s.type} of ${s.s1 - s.s0} steps`); return s.type === 'cut' ? slice(s) : tap(s); }, 60);
  let m = two(T.STAGES[1], 1, tap, 200); ok(m.over && m.me === 0, 'tapping a cut loses');
  m = two(T.STAGES[0], 0, slice, 200); ok(m.over && m.me === 0, 'holding and letting go on a drive loses');
  m = two(T.STAGES[1], 1, s => [[-.2, 'hold', 1 - s.side], [0, 'letGo', 1 - s.side]], 200); ok(m.over && m.me === 0, 'wrong side loses');
  m = two(T.STAGES[0], 0, s => [[0, 'letGo', s.side], [0, 'hold', s.side]], 300); ok(m.me === 3 && m.op === 0, 'a drive key may be kept down until the next ball');
  T.setTwoKeys(false);
}
(async () => {
  // custom music from file to result
  const data = songOf(4, 120, .2, 60);
  AC.prototype.decodeAudioData = async () => ({ duration: 60, length: data.length, numberOfChannels: 1, sampleRate: SR, getChannelData: () => data });
  box.setTimeout = f => f(); await T.loadTrack({ name: 'My Song.mp3', size: 9, arrayBuffer: async () => 0 });
  ok(T.track && T.track.bpm === 120, 'custom track loaded'); T.edit({ offset: T.track.offset + .01 });
  const S = { bg: '#fff', custom: { ...T.Snd.COMMON, block: 8, groove: [0], name: 'X' }, track: { buffer: { duration: 60, getChannelData: () => data }, gain: 1, offset: .2 }, bpm: 120, mode: 'mix', types: ['drive', 'cut'], need: 12, goal: Infinity };
  const c = run(S, undefined, s => ({ key: right(s), dt: 0 }), 90);
  ok(c.over && c.M.me > 1 && c.M.op === 0 && T.screen === 'result'  , `custom match ends with the song ${c.M.me}:${c.M.op} ${T.screen}`);
  console.log(`custom match: ${c.M.me}:${c.M.op}, ${(clock - c.from).toFixed(0)}s of 60s`);
  T.wait('q'); T.setKey('KeyS'); ok(T.keyName('q') === 'S' && T.keyName('s') === 'Q', 'keys change places');
  const put = (k, c) => { T.wait(k); T.setKey(c); return T.keyName(k); };
  ok(put('w', 'Space') === 'W / SPACE' && put('w', 'KeyP') === 'SPACE / P', 'two keys for a shot, a third replaces the first');
  ok(put('a', 'KeyP') === 'A / P' && T.keyName('w') === 'SPACE' && put('a', 'KeyP') === 'A' && put('a', 'KeyA') === 'A', 'a key moves, goes away, but never the last one');
  put('w', 'KeyW'); put('w', 'Space');
  T.setVolume('music', 50); ok(T.volume.music === 50 && JSON.parse(ls['ping.volume']).music === 50 && T.volume.sfx === 100, 'volume saved');
  const out = started[started.length - 1].bus; ok(out && out.out, 'sounds reach the volume control');
  // gamepad: buttons, a stick-like D-pad, a hat switch, and a new assignment
  const pad = (b, a = [0, 0, 0, 0]) => ({ index: 0, connected: true, timestamp: 0, axes: a, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: b.includes(i), value: +b.includes(i) })) });
  const held = p => [...T.padInputs(p)].join();
  ok(held(pad([12, 3])) === 'B3,B12' && held(pad([], [0, -1, 0, 0])) === 'A1-', 'pad buttons and axes');
  const hat = v => ({ ...pad([], [0, 0, 0, 0, 0, 0, 0, 0, 0, v]), index: 1 });
  ok(held(hat(0)) === '' && held(hat(1.29)) === '' && held(hat(-1)) === 'HU' && held(hat(1 / 7)) === 'HD', 'pad hat switch');
  const stage = run(T.STAGES[4], 4, s => null, 14); const M = T.M; M.over = false;
  pads = [pad([])]; T.pollPads(); M.meP.swing = null; pads = [pad([3])]; T.pollPads();
  ok(M.meP.swing && M.meP.swing.type === 'drive' && M.meP.swing.side === 1, 'pad hits forehand drive');
  M.meP.swing = null; T.pollPads(); ok(!M.meP.swing, 'holding a button hits once');
  T.wait('q'); pads = [pad([3, 5])]; T.pollPads(); ok(T.padmap.q.join() === 'B12,A1-,HU,B5', 'second pad button assigned');
  pads = [];
  T.back(); if (T.screen !== 'menu') T.back(); ok(T.screen === 'menu' && !T.back(), 'back');
  // pause and resume mid-rally
  T.start(T.STAGES[0], 0); for (let i = 0; i < 400; i++) step();
  T.pause(); ok(T.paused, 'paused'); await T.resume(); ok(!T.paused, 'resumed');
  let seen = false; for (let i = 0; i < 700; i++) { step(); if (T.M.shot) seen = true; } ok(seen, 'serves again after pause');
  console.log(fail.length ? `${fail.length} FAILED` : 'ALL PASSED'); process.exit(fail.length ? 1 : 0);
})();
