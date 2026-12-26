'use strict';
// ---------- data ----------
// bpm: tempo at the first serve and the top tempo it climbs to.
// mode: even = steady hits, half = drives take 1 beat and cuts 2, groove = hits on the song's syncopated pattern,
// random = 1 or 2 beats, whatever the spin,
// off = the player always hits on an off-beat (drives take 1.5 beats, cuts 2.5), mix = 1, 1.5 or 2 beats at random
const BOTH = ['drive', 'cut'];
const STAGES = [
  { bg: '#9ffbff', bpm: [104, 124], song: 0, key: 0, mode: 'even', types: ['drive'], need: 6, goal: 3, hint: true },
  { bg: '#ffff2e', bpm: [144, 174], song: 1, key: 0, mode: 'even', types: ['cut'], need: 6, goal: 3, hint: true },
  { bg: '#ffb3c8', bpm: [112, 136], song: 2, key: 0, mode: 'even', types: BOTH, need: 8, goal: 3, hint: true },
  { bg: '#a6f0a0', bpm: [84, 102], song: 3, key: 0, mode: 'half', types: BOTH, need: 10, goal: 5 },
  { bg: '#ffcb3a', bpm: [106, 126], song: 4, key: 0, mode: 'half', types: BOTH, need: 12, goal: 5 },
  { bg: '#cdbbff', bpm: [116, 140], song: 0, key: -2, mode: 'half', types: BOTH, need: 12, goal: 5 },
  { bg: '#ff9d6b', bpm: [112, 134], song: 1, key: 2, mode: 'half', types: BOTH, need: 14, goal: 5 },
  { bg: '#7fe3c4', bpm: [118, 142], song: 2, key: 2, mode: 'groove', types: BOTH, need: 14, goal: 5 },
  { bg: '#ff8f9c', bpm: [98, 122], song: 3, key: -2, mode: 'random', types: BOTH, need: 16, goal: 5 },
  { bg: '#ffffff', bpm: [120, 146], song: 4, key: 2, mode: 'random', types: BOTH, need: 18, goal: 5 },
  { bg: '#ffd9a0', bpm: [112, 136], song: 0, key: 3, mode: 'off', types: BOTH, need: 14, goal: 5 },
  { bg: '#b9e6ff', bpm: [132, 158], song: 1, key: -3, mode: 'off', types: BOTH, need: 16, goal: 5 },
  { bg: '#e3ff8a', bpm: [124, 150], song: 2, key: -2, mode: 'off', types: BOTH, need: 18, goal: 5 },
  { bg: '#f7a8ff', bpm: [100, 126], song: 3, key: 2, mode: 'mix', types: BOTH, need: 18, goal: 5 },
  { bg: '#ffb52e', bpm: [126, 152], song: 4, key: -2, mode: 'mix', types: BOTH, need: 20, goal: 5 }
];
const ENDLESS = { bg: STAGES[0].bg, endless: true, types: BOTH };
const CLIMB = 16; // phrases until a stage reaches its top tempo
const KEYS = { q: ['drive', 0], w: ['drive', 1], a: ['cut', 0], s: ['cut', 1] }; // [type, side], 0 = left/backhand
const PERFECT = .045, GOOD = .11, EARLY = .22;
const RED = '#f0452f', BLACK = '#1d1a1a', INK = '#3a2320';
const W = 400, H = 480, T = { x0: 112, x1: 288, y0: 196, y1: 380, net: 288 };
const HAND = [33, -8], ME_Y = 398, OPP_Y = 122;

// ---------- rhythm ----------
function planOf(st) {
  if (st.custom) return p => ({ custom: st.custom, bpm: st.bpm, key: 0, mode: st.mode, f: p });
  if (!st.endless) return p => ({ song: st.song, key: st.key, mode: st.mode, f: p,
    bpm: st.bpm[0] + (st.bpm[1] - st.bpm[0]) * Math.min(1, Math.max(0, p - 1) / CLIMB) });
  // endless: a medley, eight phrases per song, always climbing
  return p => {
    const q = Math.max(0, p - 1), part = Math.floor(q / 8), song = part % 5;
    const modes = part < 3 ? ['even', 'half', 'groove', 'random'] : ['half', 'off', 'random', 'mix'];
    return { song, key: 0, mode: modes[(q >> 1) % 4], f: p ? q % 8 : 7, bpm: [104, 116, 112, 84, 106][song] * Math.min(1.5, 1 + q * .01) };
  };
}
const BEAT = 2; // steps in a beat, so an odd step is an off-beat
const pick = a => a[Math.floor(Math.random() * a.length)];
const inGroove = (q, at) => q.s0 + (q.song.groove.find(c => c > at) ?? q.len);
function arrival(s, type) { // step at which the opponent's shot reaches the player
  const q = Snd.phraseOf(s), drive = type === 'drive';
  switch (q.mode) {
    case 'groove': return inGroove(q, s - q.s0);
    case 'half': return s + (drive ? 2 : 4);
    case 'random': return s + pick([2, 4]);
    case 'off': return s + (drive ? 3 : 5);
    case 'mix': return s + pick([2, 3, 4]);
    default: return s + q.song.slow;
  }
}
function comeback(s, type, len) { // step at which the player's return reaches the opponent; len = flight of the shot before
  const q = Snd.phraseOf(s), at = s - q.s0;
  if (q.mode === 'groove') return inGroove(q, at);
  if (at % 2) return s + 3; // from an off-beat back onto the beat
  if (q.mode === 'half') return s + (type === 'drive' ? 2 : 4);
  if (q.mode === 'even') return s + q.song.slow;
  return s + (len === 2 ? 2 : 4);
}
const bounceStep = (a, b) => a + ({ 2: 1, 3: 2, 4: 2, 5: 4, 6: 4 })[b - a];
function pickType(st, s) {
  // in half mode drives come in pairs, so every block still starts with the opponent
  const q = Snd.phraseOf(s);
  if (q.mode === 'half' && (s - q.s0) % 8 === 4) return 'drive';
  return st.types[Math.floor(Math.random() * st.types.length)];
}
function serveStep(t) { // next place in the music where a rally can start, with room for the count-in
  for (let s = Math.ceil(Snd.stepAt(t) + 9); ; s++) {
    const q = Snd.phraseOf(s), at = s - q.s0;
    if (at % q.song.block === 0 && (q.mode !== 'groove' || q.song.groove.includes(at))) return s;
  }
}

// ---------- state ----------
const $ = id => document.getElementById(id);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('ping.' + k)) ?? d; } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem('ping.' + k, JSON.stringify(v)); } catch (e) {} }
};
let M = null, paused = false, muted = store.get('muted', false), screen = 'menu', onMain = null;

const rnd = (a, b) => a + Math.random() * (b - a);
const later = (t, fn) => { M.events.push({ t, fn }); M.events.sort((a, b) => a.t - b.t); };
const say = (text, t, x = 200, y = 318, big = false) => { M.pop = { text, t, x, y, big }; };

function start(st, idx) {
  Snd.init(); Snd.resume();
  M = {
    st, idx, me: 0, op: 0, returns: 0, perfect: 0, good: 0, energy: 0, events: [], ball: null, shot: null, pop: null, over: false,
    meP: { x: 200, tx: 200, swing: null }, opP: { x: 200, tx: 200, swing: null }, flip: [-9, -9], last: 0
  };
  paused = false;
  setBg(st.bg);
  FX = null;
  Snd.startMusic(planOf(st), st.custom ? [] : st.endless ? Snd.SONGS.map((_, i) => [i, 0]) : [[st.song, st.key]], st.track);
  songEnd();
  serve(Snd.phrase(1).s0);
  show('play');
}

// ---------- ball paths: ground points {x, y} plus height z ----------
const seg = (t0, t1, a, b, h) => ({ t0, t1, a, b, h });
function ballAt(ball, t) {
  let s = ball.segs[0];
  for (const q of ball.segs) if (t >= q.t0) s = q;
  const u = Math.max(0, Math.min(1, (t - s.t0) / (s.t1 - s.t0)));
  const L = (a, b) => a + (b - a) * u;
  return { x: L(s.a.x, s.b.x), y: L(s.a.y, s.b.y), z: L(s.a.z, s.b.z) + 4 * s.h * u * (1 - u), done: t > ball.segs[ball.segs.length - 1].t1 + .15 };
}
const meContact = side => ({ x: side ? 262 : 138, y: ME_Y + HAND[1] + 20, z: 20 });
const nearSpot = side => ({ x: side ? 246 : 154, y: 347, z: 0 });
// short flights stay low and long ones float, so the arc shows the timing
const arc = (drive, len) => (len <= 2 ? 12 : len === 3 ? 20 : len === 4 ? 30 : 36) + (drive ? 0 : 14);
const panOf = x => (x - 200) / 260;

function newOppSpot() { // where the opponent will meet the ball
  const side = Math.random() < .5 ? 0 : 1, body = rnd(165, 235);
  return { side, body, c: { x: body + (side ? HAND[0] : -HAND[0]), y: OPP_Y + HAND[1] + 32, z: 32 } };
}

function songEnd() { // custom music: the match lasts as long as the song
  if (!M.st.custom) return;
  const end = Snd.end - .4;
  later(end, () => { if (M.over) return; M.events = []; M.shot = M.ball = null; Snd.cancelSfx(); finish(M.me > M.op, end); });
}

function serve(s0) {
  if (M.st.custom && Snd.stepTime(s0) > Snd.end - 5) return; // too late for another rally
  const TT = Snd.stepTime, spot = newOppSpot();
  M.energy = 0; M.shot = null; M.serveAt = s0;
  // the serve bounces on the quarter notes before it and works as a count-in
  const hand = spot.c, spotT = { x: spot.c.x, y: 218, z: 0 }, segs = [];
  for (const k of [6, 4, 2]) {
    Snd.sfx('far', TT(s0 - k), .55, panOf(hand.x));
    segs.push(seg(TT(s0 - k - 1), TT(s0 - k), hand, spotT, 0), seg(TT(s0 - k), TT(s0 - k + 1), spotT, hand, 0));
  }
  segs.push(seg(TT(s0 - 1), TT(s0), hand, hand, 26));
  later(TT(s0 - 7) - .3, () => { M.opP.tx = spot.body; M.ball = null; });
  later(TT(s0 - 7), () => { M.ball = { segs, type: null }; });
  oppShot(s0, pickType(M.st, s0), spot);
}

function oppShot(s0, type, spot) {
  const TT = Snd.stepTime, s1 = arrival(s0, type), sb = bounceStep(s0, s1), side = Math.random() < .5 ? 0 : 1;
  const t0 = TT(s0), tb = TT(sb), t1 = TT(s1), B = nearSpot(side), C = meContact(side), drive = type === 'drive';
  Snd.sfx(type, t0, drive ? .75 : .8, panOf(spot.c.x));
  Snd.sfx('table', tb, .95, panOf(B.x));
  M.opP.swing = { t: t0, type, side: spot.side };
  later(t0, () => {
    // after the contact point the path continues to the floor; a successful return replaces it
    const F = { x: C.x + (C.x - B.x) * .6, y: ME_Y + 62, z: 0 }, G = { x: F.x + (side ? 18 : -18), y: ME_Y + 92, z: 0 };
    M.ball = { type, t0, segs: [seg(t0, tb, spot.c, B, arc(drive, s1 - s0)), seg(tb, t1, B, C, arc(drive, s1 - s0) / 2), seg(t1, t1 + .24, C, F, 4), seg(t1 + .24, t1 + .55, F, G, 26)] };
    const shot = M.shot = { type, side, t: t1, s0, s1, C, done: false };
    M.meP.tx = C.x + (side ? -HAND[0] : HAND[0]);
    later(t1 + GOOD, () => { if (!shot.done) miss(shot, 'MISS!', t1 + GOOD); });
  });
}

// ---------- player ----------
function press(k, t) {
  if (!M || paused || M.over) return;
  const [type, side] = KEYS[k], shot = M.shot;
  M.meP.swing = { t, type, side };
  const dt = shot && !shot.done ? t - shot.t : null;
  if (dt === null || dt < -EARLY || dt > GOOD) { Snd.sfx('whoosh', 0, .3); return; }
  if (dt < -GOOD) return Snd.sfx('whoosh', 0, .45), miss(shot, 'EARLY!', t);
  if (side !== shot.side) return Snd.sfx('whoosh', 0, .45), miss(shot, 'WRONG SIDE!', t);
  shot.done = true;
  Snd.sfx(type, 0, type === 'drive' ? 1 : 1.05, panOf(shot.C.x));
  if (type !== shot.type) return type === 'drive' ? netMiss(shot, t) : overMiss(shot, t);
  hit(shot, t, Math.abs(dt) <= PERFECT);
}

function hit(shot, t, perfect) {
  const TT = Snd.stepTime, st = M.st, drive = shot.type === 'drive';
  M.returns++; M[perfect ? 'perfect' : 'good']++; M.energy += perfect ? 2 : 1;
  say(perfect ? 'PERFECT' : 'GOOD', t);
  const s0 = comeback(shot.s1, shot.type, shot.s1 - shot.s0), sb = bounceStep(shot.s1, s0), tb = Math.max(TT(sb), t + .06), t0 = TT(s0);
  const win = !st.endless && M.energy >= st.need, spot = newOppSpot();
  if (win) { // out of the opponent's reach
    const right = M.opP.x < 200;
    spot.c = { x: right ? 330 : 70, y: 150, z: 26 };
    M.opP.tx = right ? 172 : 228;
  } else M.opP.tx = spot.body;
  const B = { x: 200 + (spot.c.x - 200) * .62, y: 233, z: 0 };
  Snd.sfx('far', tb, .8, panOf(B.x));
  const segs = [seg(t, tb, shot.C, B, arc(drive, s0 - shot.s1)), seg(tb, t0, B, spot.c, arc(drive, s0 - shot.s1) / 2)];
  if (win) {
    const F = { x: spot.c.x + (spot.c.x - 200) * .4, y: 128, z: 0 };
    segs.push(seg(t0, t0 + .28, spot.c, F, 4), seg(t0 + .28, t0 + .6, F, { x: F.x + (F.x - 200) * .25, y: 108, z: 0 }, 18));
    Snd.sfx('floor', t0 + .28, .4, panOf(F.x));
    M.opP.swing = { t: t0, type: shot.type, side: spot.c.x > 200 ? 1 : 0 };
    later(t0 + .1, () => point(true, t0 + .1));
  } else oppShot(s0, pickType(st, s0), spot);
  M.ball = { type: shot.type, t0: t, segs };
}

function miss(shot, text, t) {
  shot.done = true;
  say(text, t);
  const land = shot.t + .24;
  Snd.sfx('floor', land, .8, panOf(shot.C.x));
  Snd.sfx('floor', land + .31, .4, panOf(shot.C.x));
  later(land, () => point(false, land));
}
function netMiss(shot, t) {
  const N = { x: 200 + (shot.C.x - 200) * .8, y: T.net + 12, z: 10 }, D = { x: N.x, y: N.y + 8, z: 0 }, E = { x: N.x + 5, y: N.y + 22, z: 0 };
  M.ball = { type: 'drive', t0: t, segs: [seg(t, t + .15, shot.C, N, 3), seg(t + .15, t + .27, N, D, 3), seg(t + .27, t + .45, D, E, 7), seg(t + .45, t + .6, E, { ...E, y: E.y + 8 }, 3)] };
  Snd.sfx('net', t + .15, .9); Snd.sfx('table', t + .27, .3); Snd.sfx('table', t + .45, .16);
  later(t + .15, () => say('NET!', t + .15));
  later(t + .4, () => point(false, t + .4));
}
function overMiss(shot, t) {
  const F = { x: 200 + (200 - shot.C.x) * .9, y: 150, z: 0 }, G = { x: F.x + (F.x - 200) * .3, y: 100, z: 0 };
  M.ball = { type: 'cut', t0: t, segs: [seg(t, t + .7, shot.C, F, 120), seg(t + .7, t + 1.05, F, G, 24)] };
  Snd.sfx('floor', t + .7, .5, panOf(F.x)); Snd.sfx('floor', t + 1.05, .25, panOf(G.x));
  later(t + .35, () => say('OUT!', t + .35));
  later(t + .7, () => point(false, t + .7));
}

function point(mine, t) {
  if (M.over) return;
  M.shot = null;
  if (M.st.endless) return finish(false, t);
  M[mine ? 'me' : 'op']++;
  M.flip[mine ? 0 : 1] = t;
  Snd.sfx('flip', 0, .6);
  if (mine) { Snd.sfx('clap', 0, .32); say('POINT!', t, 200, 244, true); }
  if (Math.max(M.me, M.op) >= M.st.goal) return finish(M.me > M.op, t);
  serve(serveStep(t));
}

function finish(won, t) {
  M.over = true;
  const draw = M.st.custom && M.me === M.op;
  if (M.st.endless ? M.returns > store.get('best', 0) : won) { Snd.sfx('cheer', 0, .75); confetti(); }
  else Snd.sfx(draw ? 'clap' : 'boo', 0, draw ? .4 : .7);
  later(t + 1.4, () => {
    const st = M.st;
    const stats = `Returns ${M.returns}<br>Perfect ${M.perfect} · Good ${M.good}`;
    if (st.endless) {
      const best = Math.max(store.get('best', 0), M.returns);
      store.set('best', best);
      result('GAME OVER', `${stats}<br>Best ${best}`, 'RETRY', () => start(ENDLESS));
    } else if (st.custom) {
      result(draw ? 'DRAW' : won ? 'YOU WIN!' : 'YOU LOSE', `${M.me} : ${M.op}<br>${stats}`, 'AGAIN', () => start(st));
    } else if (won) {
      store.set('open', Math.max(store.get('open', 1), Math.min(STAGES.length, M.idx + 2)));
      const last = M.idx === STAGES.length - 1, i = last ? M.idx : M.idx + 1;
      result(last ? 'PinG KING!' : 'YOU WIN!', `${M.me} : ${M.op}<br>${stats}`, last ? 'AGAIN' : 'NEXT', () => start(STAGES[i], i));
    } else {
      const i = M.idx;
      result('YOU LOSE', `${M.me} : ${M.op}<br>${stats}`, 'RETRY', () => start(STAGES[i], i));
    }
  });
}

// ---------- screens ----------
const setBg = c => document.documentElement.style.setProperty('--bg', c);
function show(name) {
  screen = name;
  for (const id of ['menu', 'stages', 'help', 'keys', 'custom', 'paused', 'result']) $(id).classList.toggle('hide', id !== name);
  $('pauseBtn').classList.toggle('hide', name !== 'play');
  $('pad').classList.toggle('hide', ['menu', 'stages', 'help', 'keys', 'custom'].includes(name));
}
function result(title, html, label, fn) {
  $('rTitle').textContent = title; $('rText').innerHTML = html; $('rMain').textContent = label;
  onMain = fn;
  show('result');
}
function menu() {
  if (Snd.ctx) { Snd.stopMusic(); Snd.resume(); }
  M = null; paused = false; FX = null; previewing = false; waiting = null;
  setBg('#ffcb3a');
  const b = store.get('best', 0);
  $('best').textContent = b ? `Endless best ${b}` : '';
  show('menu');
}
// index.html?all opens every stage, for testing
const opened = () => location.search === '?all' ? STAGES.length : store.get('open', 1);
function stages() {
  const open = opened();
  $('grid').innerHTML = '';
  STAGES.forEach((st, i) => {
    const b = document.createElement('button');
    b.innerHTML = `${i + 1}<small>${Snd.SONGS[st.song].name}</small>`; b.style.background = st.bg; b.disabled = i >= open;
    b.onclick = () => start(st, i);
    $('grid').appendChild(b);
  });
  show('stages');
}
function pause() {
  if (!M || paused || M.over) return;
  paused = true;
  Snd.suspend();
  show('paused');
}
async function resume() {
  // the interrupted rally is void: serve it again on the next phrase
  Snd.cancelSfx();
  M.events = []; M.ball = null; M.shot = null; M.pop = null; M.opP.swing = M.meP.swing = null;
  await Snd.resume();
  if (!M) return;
  paused = false;
  songEnd();
  serve(serveStep(Snd.now()));
  show('play');
}
function drawMute() { $('waves').style.display = muted ? 'none' : ''; }

$('playBtn').onclick = stages;
$('endlessBtn').onclick = () => start(ENDLESS);
$('helpBtn').onclick = () => { drawKeys(); show('help'); };
$('muteBtn').onclick = () => { muted = !muted; store.set('muted', muted); Snd.mute(muted); drawMute(); };
$('pauseBtn').onclick = pause;
$('resumeBtn').onclick = resume;
$('rMain').onclick = () => onMain && onMain();
document.querySelectorAll('[data-go]').forEach(b => { b.onclick = menu; });

const pads = {};
document.querySelectorAll('#pad button').forEach(b => {
  pads[b.dataset.k] = b;
  b.addEventListener('pointerdown', e => { e.preventDefault(); input(b.dataset.k, e.timeStamp); });
});
function input(k, stamp) {
  pads[k].classList.add('on');
  setTimeout(() => pads[k].classList.remove('on'), 110);
  if (M && !paused) press(k, Snd.now(stamp));
}
addEventListener('keydown', e => {
  if (waiting) { e.preventDefault(); return setKey(e.code); }
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = Object.keys(keymap).find(k => keymap[k] === e.code); // physical keys, so the Korean input mode works too
  if (k && screen === 'play') { e.preventDefault(); return input(k, e.timeStamp); }
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (screen === 'paused') resume(); else back();
  } else if ((e.code === 'Space' || e.code === 'Enter') && !(document.activeElement instanceof HTMLButtonElement)) {
    e.preventDefault();
    if (screen === 'menu') stages();
    else if (screen === 'stages') { const i = opened() - 1; start(STAGES[i], i); }
    else if (screen === 'paused') resume();
    else if (screen === 'result') onMain();
    else if (screen === 'help' || screen === 'keys') menu();
  }
});
// a clicked button must not keep the focus, or Space would press it again
addEventListener('click', e => { if (e.detail && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
  if (!paused && Snd.ctx) document.hidden ? Snd.suspend() : Snd.resume();
});
// Escape, or the Back button of the Android app. Returns false when there is nothing left to go back to.
function back() {
  if (screen === 'menu') return false;
  if (screen === 'play' && M && !M.over) pause(); else menu();
  return true;
}

// ---------- key settings ----------
const DEFAULT_KEYS = { q: 'KeyQ', w: 'KeyW', a: 'KeyA', s: 'KeyS' };
let keymap = store.get('keys', DEFAULT_KEYS), waiting = null;
const keyName = k => {
  const c = keymap[k], names = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`' };
  return names[c] || c.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'NUM ').toUpperCase();
};
function drawKeys() {
  document.querySelectorAll('[data-key]').forEach(b => { b.textContent = waiting === b.dataset.key ? '...' : keyName(b.dataset.key); });
}
function setKey(code) {
  if (code !== 'Escape') { // a key that is already taken changes places
    const other = Object.keys(keymap).find(k => keymap[k] === code);
    keymap = { ...keymap, ...(other ? { [other]: keymap[waiting] } : {}), [waiting]: code };
    store.set('keys', keymap);
  }
  waiting = null; drawKeys();
}
document.querySelectorAll('[data-set]').forEach(b => { b.onclick = () => { waiting = b.dataset.set; drawKeys(); }; });
$('keysBtn').onclick = () => { drawKeys(); show('keys'); };
$('keysReset').onclick = () => { waiting = null; keymap = DEFAULT_KEYS; store.set('keys', keymap); drawKeys(); };

// ---------- custom music ----------
let track = null, previewing = false; // track: { name, id, buffer, gain, bpm, offset, steady }
const customSong = click => ({ ...Snd.COMMON, block: 8, groove: [0, 3, 6, 10, 13], name: track.name.slice(0, 20).toUpperCase(), click });
const sound = () => ({ buffer: track.buffer, gain: track.gain, offset: track.offset });
function drawCustom(status) {
  $('cStatus').textContent = status || (track ? track.name + (track.steady ? '' : ' (tempo drifts, beats may slip)') : 'Choose a song with a steady beat.');
  $('cEdit').classList.toggle('hide', !track);
  $('cStart').classList.toggle('hide', !track);
  if (!track) return;
  $('cBpm').value = track.bpm; $('cOffset').textContent = `${Math.round(track.offset * 1000)} ms`;
  $('cPreview').textContent = previewing ? 'STOP' : 'LISTEN';
}
async function loadTrack(file) {
  stopPreview();
  track = null; drawCustom('Finding the beat...');
  Snd.init(); Snd.resume();
  try {
    const buffer = await Snd.decode(await file.arrayBuffer()), d = new Float32Array(buffer.length), n = buffer.numberOfChannels;
    for (let c = 0; c < n; c++) { const x = buffer.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] += x[i] / n; }
    if (buffer.duration < 20) return drawCustom('The song must be at least 20 seconds long.');
    await new Promise(r => setTimeout(r, 30)); // let the message appear
    let e = 0;
    for (let i = 0; i < d.length; i += 7) e += d[i] * d[i];
    const id = `${file.name}|${file.size}`, saved = store.get('track.' + id, null);
    track = { name: file.name.replace(/\.[^.]+$/, ''), id, buffer, gain: Math.min(2, .21 / Math.sqrt(e / (d.length / 7) + 1e-9)), ...Beat.find(d, buffer.sampleRate), ...saved };
    drawCustom();
  } catch (err) { track = null; drawCustom('This file could not be opened.'); }
}
function edit(change) {
  Object.assign(track, change);
  track.bpm = Math.min(220, Math.max(50, Math.round(track.bpm * 100) / 100));
  const bar = 240 / track.bpm;
  track.offset = (track.offset % bar + bar) % bar;
  store.set('track.' + track.id, { bpm: track.bpm, offset: track.offset });
  if (previewing) preview(Snd.position);
  drawCustom();
}
function preview(from) {
  previewing = true;
  const song = customSong(true);
  Snd.resume();
  Snd.startMusic(p => ({ custom: song, bpm: track.bpm, key: 0, mode: 'even', f: p }), [], { ...sound(), start: Math.max(0, Math.min(from, track.buffer.duration - 5)) });
}
function stopPreview() { if (previewing) { previewing = false; Snd.stopMusic(); } }
$('musicBtn').onclick = () => { drawCustom(); show('custom'); };
$('cPick').onclick = () => $('cFile').click();
$('cFile').onchange = e => { if (e.target.files[0]) loadTrack(e.target.files[0]); e.target.value = ''; };
$('cBpm').onchange = e => edit({ bpm: +e.target.value || track.bpm });
$('cHalf').onclick = () => edit({ bpm: track.bpm / 2 });
$('cDouble').onclick = () => edit({ bpm: track.bpm * 2 });
$('cEarly').onclick = () => edit({ offset: track.offset - .01 });
$('cLate').onclick = () => edit({ offset: track.offset + .01 });
$('cShift').onclick = () => edit({ offset: track.offset + 30 / track.bpm });
$('cPreview').onclick = () => { if (previewing) stopPreview(); else preview(track.buffer.duration * .25); drawCustom(); };
$('cStart').onclick = () => {
  stopPreview();
  start({ bg: '#a9d8ff', custom: customSong(false), track: sound(), bpm: track.bpm, mode: $('cMode').value, types: BOTH, need: 12, goal: Infinity });
};

// ---------- confetti ----------
let FX = null;
const fx = $('fx'), fg = fx.getContext('2d');
function confetti() {
  const w = innerWidth, h = innerHeight, k = 2.2;
  FX = { t0: performance.now(), w, h, k, bits: Array.from({ length: 170 }, (_, i) => {
    const left = i % 2, a = rnd(.05, 1);
    return { x: left ? -10 : w + 10, y: h * rnd(.75, 1), vx: (left ? 1 : -1) * w * k * a * .75, vy: -h * k * rnd(.55, 1.1), s: rnd(7, 13), r: rnd(0, 6), vr: rnd(-7, 7), f: rnd(5, 12), wait: rnd(0, .35), white: Math.random() < .5 };
  }) };
}
function drawFx() {
  if (!FX) { if (fx.width) fx.width = 0; return; }
  const d = devicePixelRatio || 1, t = (performance.now() - FX.t0) / 1000, { w, h, k } = FX;
  fx.width = w * d; fx.height = h * d; // also clears
  if (t > 6) { FX = null; return; }
  fg.scale(d, d); fg.lineWidth = 1.2; fg.strokeStyle = INK; fg.globalAlpha = Math.min(1, 6 - t);
  for (const b of FX.bits) {
    const u = t - b.wait;
    if (u < 0) continue;
    const e = (1 - Math.exp(-k * u)) / k, fall = h * .24;
    fg.save();
    fg.translate(b.x + b.vx * e + 14 * Math.sin(b.f * .4 * u + b.r), b.y + (b.vy - fall) * e + fall * u);
    fg.rotate(b.r + b.vr * u); fg.scale(1, Math.cos(b.f * u));
    fg.fillStyle = b.white ? '#fff' : BLACK;
    fg.fillRect(-b.s / 2, -b.s / 3, b.s, b.s * .66); fg.strokeRect(-b.s / 2, -b.s / 3, b.s, b.s * .66);
    fg.restore();
  }
}

// ---------- drawing ----------
const cv = $('cv'), g = cv.getContext('2d');
const line = (w = 2, c = INK) => { g.lineWidth = w; g.strokeStyle = c; g.lineCap = g.lineJoin = 'round'; };
const circle = (x, y, r, fill = '#fff', w = 2) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill(); if (w) { line(w); g.stroke(); } };
const curve = (x0, y0, cx, cy, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke(); };
const ease = u => u < 0 ? 0 : u > 1 ? 1 : u * u * (3 - 2 * u);

// racket hand around the torso; contact is at u = .5
const PATH = { drive: [[28, 24], [46, -4], [12, -36]], cut: [[14, -42], [48, -16], [22, 42]] };
function handAt(type, side, u) {
  const p = PATH[type], v = 1 - u, q = i => v * v * p[0][i] + 2 * v * u * p[1][i] + u * u * p[2][i];
  return [(side ? 1 : -1) * q(0), q(1)];
}
const mix = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
const IDLE = [25, 6];
function pose(sw, t) { // hand position, racket face and swing trail
  if (!sw) return { h: IDLE };
  const d = t - sw.t, face = sw.type;
  if (d < -.42 || d > .5) return { h: IDLE };
  if (d < -.09) return { h: mix(IDLE, handAt(face, sw.side, 0), ease((d + .42) / .2)), face, side: sw.side };
  if (d < .13) { const u = d < 0 ? .5 + d / .18 : .5 + d / .26; return { h: handAt(face, sw.side, u), face, side: sw.side, trail: [Math.max(0, u - .6), u, 1] }; }
  if (d < .24) return { h: handAt(face, sw.side, 1), face, side: sw.side, trail: [.4 + (d - .13) * 5, 1, 1 - (d - .13) / .11] };
  return { h: mix(handAt(face, sw.side, 1), IDLE, ease((d - .24) / .26)), face, side: sw.side };
}

function person(p, y, t, bob, hat) {
  if (p.swing) bob *= .2 + .8 * Math.min(1, Math.abs(t - p.swing.t) / .3); // steady at contact, so the racket meets the ball
  const q = pose(p.swing, t), [hx, hy] = q.h, lean = Math.max(-1, Math.min(1, (p.tx - p.x) / 40)) + hx / 90;
  const low = bob / 4, knee = low * 5; // low: 1 = crouched on the beat
  const x = p.x, foot = y + 64, ty = y + bob, bx = x + lean * 3;
  line();
  // legs
  curve(bx - 5, ty + 9, x - 17 + lean * 6 - knee, y + 34, x - 16, foot); curve(bx + 5, ty + 9, x + 12 + lean * 8 + knee, y + 32, x + 23, foot);
  g.beginPath(); g.moveTo(x - 21, foot); g.lineTo(x - 13, foot); g.moveTo(x + 19, foot); g.lineTo(x + 28, foot); g.stroke();
  // free arm, on the side away from the racket
  const s = hx < 0 ? 1 : -1;
  curve(bx + s * 10, ty - 5, bx + s * 25, ty - 12, bx + s * 28, ty + 9 - hy * .15);
  // swing trail: a crescent in the racket's colour
  if (q.trail && q.trail[1] > q.trail[0]) {
    const [u0, u1, a] = q.trail, out = [], inn = [];
    for (let i = 0; i <= 12; i++) {
      const k = i / 12, [px, py] = handAt(q.face, q.side, u0 + (u1 - u0) * k), r = Math.hypot(px, py) || 1, w = 5.5 * Math.sin(Math.PI * Math.min(.85, k * .85));
      out.push([bx + px * (1 + w / r), ty + py * (1 + w / r)]); inn.unshift([bx + px * (1 - w / r), ty + py * (1 - w / r)]);
    }
    g.save(); g.globalAlpha = a; g.beginPath();
    out.concat(inn).forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b));
    g.closePath(); g.fillStyle = q.face === 'cut' ? BLACK : RED; g.fill(); line(1.5); g.stroke(); g.restore();
  }
  // torso with the small shade line, head
  g.beginPath(); g.ellipse(bx, ty, 12.5 + low * 1.2, 12.5 - low * 1.2, 0, 0, 7); g.fillStyle = '#fff'; g.fill(); g.stroke();
  line(1.5); curve(bx - 10, ty + 5, bx, ty + 11, bx + 10, ty + 5);
  const X = bx + lean * 4, Y = ty - 22 + bob * .4;
  circle(X, Y, 7);
  if (hat !== undefined) headgear(hat, X, Y);
  // racket arm and racket
  line();
  const ax = bx + (hx < 0 ? -10 : 10), px = bx + hx, py = ty + hy;
  curve(ax, ty - 4, (ax + px) / 2 + (hx < 0 ? -5 : 5), (ty + py) / 2 + 7, px, py);
  const dir = Math.atan2(hy - 4, hx);
  g.save(); g.translate(px, py); g.rotate(dir);
  line(3); g.beginPath(); g.moveTo(0, 0); g.lineTo(5, 0); g.stroke();
  g.beginPath(); g.ellipse(11, 0, 8, 7, 0, 0, 7); g.fillStyle = q.face === 'cut' ? BLACK : q.face ? RED : '#fff'; g.fill(); line(); g.stroke();
  g.restore();
}
function headgear(i, x, y) {
  g.fillStyle = INK; line();
  const box = (a, b, w, h, f = '#fff') => { g.fillStyle = f; g.fillRect(x + a, y + b, w, h); g.strokeRect(x + a, y + b, w, h); };
  if (i === 1) box(-7, -4, 14, 3);                                   // headband
  if (i === 2) { g.beginPath(); g.arc(x, y - 2, 7.5, Math.PI, 0); g.fill(); curve(x, y - 2, x + 8, y - 3, x + 13, y - 1); } // cap
  if (i === 3) { curve(x, y + 2, x - 4, y + 1, x - 7, y + 4); curve(x, y + 2, x + 4, y + 1, x + 7, y + 4); } // moustache
  if (i === 4) { circle(x - 3.5, y, 2.6, '#fff', 1.5); circle(x + 3.5, y, 2.6, '#fff', 1.5); }  // glasses
  if (i === 5) { box(-5, -17, 10, 10, INK); g.beginPath(); g.moveTo(x - 10, y - 6); g.lineTo(x + 10, y - 6); g.stroke(); } // top hat
  if (i === 6) for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(x + k * 1.6, y - 6); g.lineTo(x + k * 3.2, y - 14); g.stroke(); } // mohawk
  if (i === 7) { g.beginPath(); g.moveTo(x - 6, y + 3); g.lineTo(x, y + 14); g.lineTo(x + 6, y + 3); g.closePath(); g.fill(); } // beard
  if (i === 8) { g.beginPath(); g.ellipse(x, y - 6, 17, 5, 0, 0, 7); g.fillStyle = '#fff'; g.fill(); g.stroke(); }  // straw hat
  if (i === 9) { g.beginPath(); [[-7, -5], [-8, -15], [-3, -10], [0, -17], [3, -10], [8, -15], [7, -5]].forEach((p, k) => k ? g.lineTo(x + p[0], y + p[1]) : g.moveTo(x + p[0], y + p[1])); g.closePath(); g.fillStyle = '#ffcb3a'; g.fill(); g.stroke(); } // crown
  if (i === 10) { for (let k = 0; k < 5; k++) circle(x + 7 + 3.4 * Math.cos(k * 1.257), y - 6 + 3.4 * Math.sin(k * 1.257), 2.6, '#fff', 1.2); circle(x + 7, y - 6, 2, RED, 0); } // flower
  if (i === 11) { g.beginPath(); g.moveTo(x - 7, y + 7); g.lineTo(x + 7, y + 13); g.lineTo(x + 7, y + 7); g.lineTo(x - 7, y + 13); g.closePath(); g.fillStyle = BLACK; g.fill(); g.stroke(); } // bow tie
  if (i === 12) { box(-7, -3, 6, 4, BLACK); box(1, -3, 6, 4, BLACK); }  // sunglasses
  if (i === 13) { g.beginPath(); g.arc(x, y, 9.5, Math.PI, 0); g.stroke(); box(-11, -3, 4, 7, RED); box(7, -3, 4, 7, RED); } // headphones
  if (i === 14) { for (const [a, b, r] of [[-8, -3, 5], [-7, -10, 5.5], [0, -13, 6], [7, -10, 5.5], [8, -3, 5]]) circle(x + a, y + b, r, INK, 0); circle(x, y, 7); } // afro
}

function table() {
  const { x0, x1, y0, y1, net } = T, w = x1 - x0;
  g.fillStyle = '#0000000d'; g.fillRect(x0 - 4, y1, w + 8, 28);
  line(); g.beginPath(); g.moveTo(x0 + 9, y1); g.lineTo(x0 + 9, y1 + 26); g.moveTo(x1 - 9, y1); g.lineTo(x1 - 9, y1 + 26); g.stroke();
  g.fillStyle = '#fff'; g.fillRect(x0, y0, w, y1 - y0); g.strokeRect(x0, y0, w, y1 - y0);
  line(1.5); g.beginPath(); g.moveTo(200, y0); g.lineTo(200, y1); g.stroke();
  line(); g.fillStyle = '#fff'; g.fillRect(x0 - 11, net - 8, w + 22, 14); g.strokeRect(x0 - 11, net - 8, w + 22, 14);
  g.fillRect(x0 - 14, net - 10, 5, 19); g.strokeRect(x0 - 14, net - 10, 5, 19); g.fillRect(x1 + 9, net - 10, 5, 19); g.strokeRect(x1 + 9, net - 10, 5, 19);
}

function drawBall(ball, t) {
  const p = ballAt(ball, t);
  if (p.done) return;
  const r = 3.4 + (p.y - 120) / 300 * 2;
  g.fillStyle = '#00000026'; g.beginPath(); g.ellipse(p.x, p.y + 1, r, r * .45, 0, 0, 7); g.fill();
  if (ball.type === 'drive') { // long solid streak
    line(3, RED); g.beginPath(); g.moveTo(p.x, p.y - p.z);
    for (let i = 1; i <= 8; i++) { const q = ballAt(ball, Math.max(ball.t0, t - i * .011)); g.lineTo(q.x, q.y - q.z); }
    g.stroke();
  } else if (ball.type === 'cut') { // short spinning dashes
    for (let i = 1; i <= 4; i++) {
      const q = ballAt(ball, Math.max(ball.t0, t - i * .04)), a = t * 26 + i;
      line(2.2, BLACK); g.globalAlpha = 1 - i * .2; g.beginPath(); g.arc(q.x, q.y - q.z, r * .9, a, a + 2); g.stroke(); g.globalAlpha = 1;
    }
  }
  circle(p.x, p.y - p.z, r, '#fff', 1.8);
}

function score(t) {
  const box = (x, n, f) => {
    const d = t - f, k = d > 0 && d < .3 ? Math.abs(Math.cos(Math.PI * d / .3)) : 1;
    g.save(); g.translate(x, 32); g.scale(1, Math.max(.05, k));
    line(); g.fillStyle = '#ffffff80'; g.fillRect(-17, -18, 34, 36); g.strokeRect(-17, -18, 34, 36);
    text(d > 0 && d < .15 ? n - 1 : n, 0, 1, 28); line(1); g.beginPath(); g.moveTo(-17, 0); g.lineTo(17, 0); g.stroke();
    g.restore();
  };
  if (M.st.endless) return text(M.returns, 200, 32, 40);
  box(166, M.me, M.flip[0]); box(234, M.op, M.flip[1]); text(':', 200, 30, 26);
}
function text(s, x, y, size) {
  g.font = `900 ${size}px ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = INK; g.fillText(s, x, y);
}

function fit() {
  const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1, w = Math.round(r.width * d), h = Math.round(r.height * d);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const k = Math.min(w / W, h / H);
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
  g.setTransform(k, 0, 0, k, (w - W * k) / 2, (h - H * k) / 2);
}

function frame() {
  requestAnimationFrame(frame);
  drawFx();
  if (paused) return;
  fit();
  if (!M) { // title: a ball bouncing over the table
    const u = performance.now() / 1000 % 2, v = u % 1, down = u < 1;
    g.translate(200, 278); g.scale(.85, .85); g.translate(-200, -278); // leave room for the title and the buttons
    table();
    drawBall({ type: null, segs: [seg(0, 1, { x: 165, y: 228, z: 0 }, { x: 240, y: 352, z: 0 }, 70)] }, down ? v : 1 - v);
    return;
  }
  const t = Snd.now();
  while (M && M.events.length && M.events[0].t <= t) M.events.shift().fn();
  const step = Snd.stepAt(t), ph = Snd.phraseOf(Math.max(0, step)), dt = Math.min(.05, Math.max(0, t - M.last)), beat = step / 2;
  if (ph.song !== M.song) { // song title at the start, and at every change of the endless medley
    M.song = ph.song; say(ph.song.name, t, 200, 244, true);
    if (M.st.endless) setBg(STAGES[ph.idx].bg);
  }
  M.last = t;
  for (const p of [M.meP, M.opP]) p.x += (p.tx - p.x) * (1 - Math.exp(-dt * 13));
  // bounce: down on every beat, up in between; the waltz leans on its first beat
  const nth = Math.floor((step - ph.s0) / 2), amp = ph.song.bar === 6 ? (nth % 3 ? .6 : 1.2) : 1;
  const bob = amp * (4 - 11 * Math.abs(Math.sin(Math.PI * beat)));
  const hot = M.st.hint && M.shot && !M.shot.done ? Object.keys(KEYS).find(k => KEYS[k][0] === M.shot.type && KEYS[k][1] === M.shot.side) : null;
  for (const k in pads) pads[k].classList.toggle('cue', k === hot);

  score(t);
  text(`BPM ${Math.round(ph.bpm)}`, 350, 32, 13);
  person(M.opP, OPP_Y, t, bob, M.st.endless ? (ph.p >> 1) % 15 : M.st.custom ? M.st.custom.name.length % 15 : M.idx);
  table();
  person(M.meP, ME_Y, t, bob);
  if (hot) { // ring closing in on the contact point, with the key to press
    text(keyName(hot), M.shot.C.x + (M.shot.side ? 34 : -34), M.shot.C.y - M.shot.C.z, 24);
    const left = M.shot.t - t;
    if (left > 0 && left < .6) { line(2); g.globalAlpha = .6; g.beginPath(); g.arc(M.shot.C.x, M.shot.C.y - M.shot.C.z, 8 + left * 55, 0, 7); g.stroke(); g.globalAlpha = 1; }
  }
  if (M.ball) drawBall(M.ball, t);
  if (M.pop) {
    const d = t - M.pop.t;
    const life = M.pop.big ? 1.3 : .7;
    if (d < life) { g.globalAlpha = Math.min(1, (life - d) * 5); text(M.pop.text, M.pop.x, M.pop.y - Math.min(1, d * 6) * 8, M.pop.big ? 40 : 20); g.globalAlpha = 1; }
  }
}

// ---------- updates ----------
// The Mac and Android apps download new versions from GitHub and call this when one is ready.
function updateReady(version) { $('updateBtn').textContent = `UPDATE TO ${version}`; $('updateBtn').classList.remove('hide'); }
$('updateBtn').onclick = () => { if (window.Shell) Shell.update(); else webkit.messageHandlers.update.postMessage(''); };
$('version').textContent = `v${VERSION}`;

Snd.mute(muted); drawMute(); menu(); frame();
