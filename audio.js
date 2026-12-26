'use strict';
// Racket and table sounds are recordings (samples.js). Everything else is synthesized, including five songs (bossa nova, waltz, synth-pop, hip-hop, disco).
const Snd = (() => {
  let ctx = null, sr = 44100, master, musicBus, sfxBus, verb;
  const vol = { music: 1, sfx: 1 }, out = {}; // out: per kind [dry, reverb send], set by the volume settings
  let bufs = {}, kit = {}, last = {}, muted = false, live = [], music = null, off = null, dry = false;

  // ---------- buffer helpers ----------
  const mk = (dur, fn) => {
    const b = ctx.createBuffer(1, Math.ceil(dur * sr), sr), d = b.getChannelData(0);
    fn(d);
    let p = 0;
    for (let i = 0; i < d.length; i++) p = Math.max(p, Math.abs(d[i]));
    const fade = Math.min(d.length, Math.floor(sr * 0.003));
    for (let i = 0; i < d.length; i++) d[i] *= 0.9 / (p || 1);
    for (let i = 0; i < fade; i++) d[d.length - 1 - i] *= i / fade;
    return b;
  };
  // damped resonances: [freq, amp, decay seconds]
  const modes = (d, list, at = 0) => {
    const s = Math.floor(at * sr);
    for (const [f, a, tau] of list) {
      const w = 2 * Math.PI * f / sr, n = Math.min(d.length - s, Math.ceil(tau * 7 * sr));
      for (let i = 0; i < n; i++) d[s + i] += a * Math.sin(w * i) * Math.exp(-i / (tau * sr));
    }
  };
  // band-passed noise with a frequency sweep: brush, whoosh, rattle
  const noise = (d, at, dur, f0, f1, q, amp, attack) => {
    const s = Math.floor(at * sr), n = Math.min(d.length - s, Math.floor(dur * sr));
    let lo = 0, bp = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n, f = 2 * Math.sin(Math.PI * Math.min(f0 * Math.pow(f1 / f0, u), sr / 6.5) / sr);
      const hi = (Math.random() * 2 - 1) - lo - q * bp;
      bp += f * hi; lo += f * bp;
      const env = u < attack ? u / attack : Math.pow(1 - (u - attack) / (1 - attack), 2);
      d[s + i] += amp * bp * env;
    }
  };
  const click = (d, at, dur, amp) => {
    const s = Math.floor(at * sr), n = Math.floor(dur * sr);
    for (let i = 0; i < n && s + i < d.length; i++) d[s + i] += amp * (Math.random() * 2 - 1) * (1 - i / n);
  };

  function makeSfx() {
    // Real recordings (samples.js), several takes of each sound.
    for (const [name, takes] of Object.entries(SAMPLES)) kit[name] = takes.map((b64, i) => {
      const raw = atob(b64), n = raw.length >> 1, b = ctx.createBuffer(1, n, 44100), d = b.getChannelData(0);
      for (let k = 0; k < n; k++) d[k] = ((raw.charCodeAt(k * 2) | raw.charCodeAt(k * 2 + 1) << 8) << 16 >> 16) / 32768;
      return bufs[name + i] = b;
    });
    // The rubber brushing the ball, laid thinly over the recorded hit of a cut.
    bufs.slice = mk(0.2, d => noise(d, 0, 0.19, 6200, 2200, .6, 1, .2));
    bufs.net = mk(0.32, d => {
      modes(d, [[130, .9, .045], [265, .4, .03]]);
      noise(d, 0, 0.25, 1500, 500, .6, .7, .03);
      for (let i = 0; i < 6; i++) click(d, .02 + i * .028, .004, .25 * (1 - i / 7));
    });
    bufs.whoosh = mk(0.2, d => noise(d, 0, .19, 700, 1700, .5, 1, .5));
    bufs.flip = mk(0.12, d => { click(d, 0, .002, .5); modes(d, [[900, .5, .008]]); click(d, .06, .002, .8); modes(d, [[620, .8, .012]], .06); });
    // Crowd: many gliding voices through the vowel's formants. o = { dur, voices, pitch(u, base), base, vowel, hiss, spread }
    const crowd = o => mk(o.dur, d => {
      const v = new Float32Array(d.length);
      for (let c = 0; c < o.voices; c++) {
        const base = o.base[0] * Math.pow(o.base[1] / o.base[0], Math.random()), at = Math.floor(Math.pow(Math.random(), 1.5) * o.spread * sr);
        const len = Math.floor((o.dur - o.spread - .1) * (.65 + Math.random() * .35) * sr), vib = 4.5 + Math.random() * 2, g = .5 + Math.random() * .5;
        let p = Math.random();
        for (let i = 0; i < len && at + i < v.length; i++) {
          const u = i / len, f = base * o.pitch(u) * (1 + .018 * Math.sin(2 * Math.PI * vib * i / sr));
          if ((p += f / sr) >= 1) p--;
          v[at + i] += g * (2 * p - 1 + o.hiss * (Math.random() * 2 - 1)) * Math.min(1, u * 9) * Math.min(1, (1 - u) * 2.5);
        }
      }
      for (const [fc, q, a] of o.vowel) {
        const f = 2 * Math.sin(Math.PI * fc / sr);
        let lo = 0, bp = 0;
        for (let i = 0; i < v.length; i++) { const hi = v[i] - lo - q * bp; bp += f * hi; lo += f * bp; d[i] += a * bp; }
      }
    });
    bufs.cheer = crowd({ dur: 3.4, voices: 46, base: [190, 520], spread: .5, hiss: .9, pitch: u => .8 + .45 * Math.sin(Math.PI * Math.min(1, u * 1.15)), vowel: [[760, .16, 1], [1250, .14, .8], [2700, .14, .45]] });
    bufs.boo = crowd({ dur: 3, voices: 34, base: [95, 210], spread: .5, hiss: .25, pitch: u => 1.12 - .3 * u, vowel: [[310, .2, 1], [720, .16, .4], [2300, .2, .05]] });
    // Layers for winning shots: smash = weight under the racket hit, blast = the ball exploding, crack = the table breaking.
    const drop = (d, lo, hi, bend, tau, amp) => { let ph = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; ph += 2 * Math.PI * (lo + hi * Math.exp(-t / bend)) / sr; d[i] += amp * Math.sin(ph) * Math.exp(-t / tau); } };
    const drive = (d, k) => { for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * k); };
    bufs.smash = mk(.42, d => {
      drop(d, 48, 190, .022, .11, 1); click(d, 0, .004, 1.1);
      noise(d, 0, .11, 3400, 700, .6, 1, .01); modes(d, [[1150, .7, .02], [2300, .5, .012]]); drive(d, 2.2);
    });
    bufs.blast = mk(2.2, d => {
      drop(d, 29, 120, .06, .5, 1.3); click(d, 0, .007, 1.6);
      noise(d, 0, .5, 2600, 160, .7, 1.5, .01); noise(d, .02, 2, 420, 70, .8, 1.5, .02); drive(d, 2.6);
    });
    bufs.crack = mk(.75, d => {
      for (let i = 0; i < 22; i++) {
        const t = i < 5 ? i * .013 : .06 + Math.pow(Math.random(), 1.6) * .6, a = i < 5 ? 1 : .5 * (1 - t), f = 420 + Math.random() * 1500;
        click(d, t, .003, a); modes(d, [[f, a, .014], [f * 1.7, a * .6, .008]], t);
      }
    });
    bufs.clap = mk(1.5, d => {
      for (let i = 0; i < 110; i++) {
        const t = Math.pow(Math.random(), 1.3) * 1.3;
        noise(d, t, .03, 900 + Math.random() * 1100, 900, .4, (1 - t / 1.5) * (.3 + Math.random() * .7), .05);
      }
    });
  }

  // ---------- band ----------
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const guitar = m => bufs['g' + m] || (bufs['g' + m] = mk(1.6, d => {
    // Karplus-Strong string with a soft, nylon-like excitation
    const f = hz(m), D = sr / f - .5, N = Math.ceil(D) + 2, ex = new Float32Array(N);
    let lp = 0;
    for (let i = 0; i < N; i++) { lp += .32 * ((Math.random() * 2 - 1) - lp); ex[i] = lp; }
    const pick = Math.floor(N * .28), g = Math.pow(10, -3 / (f * 2.6)), whole = Math.floor(D), fr = D - whole;
    const at = i => i < 0 ? 0 : d[i];
    for (let i = 0; i < d.length; i++) {
      const x = i < N ? ex[i] - (i >= pick ? ex[i - pick] : 0) : 0;
      const a = at(i - whole) * (1 - fr) + at(i - whole - 1) * fr;
      const b = at(i - whole - 1) * (1 - fr) + at(i - whole - 2) * fr;
      d[i] = x + g * .5 * (a + b);
    }
  }));
  const bass = m => bufs['b' + m] || (bufs['b' + m] = mk(.9, d => {
    const f = hz(m);
    modes(d, [[f, 1, .38], [f * 2, .55, .24], [f * 3, .28, .13], [f * 4, .12, .07]]);
    noise(d, 0, .02, 900, 400, .6, .15, .1);
  }));
  const vibes = m => bufs['v' + m] || (bufs['v' + m] = mk(1.8, d => {
    const f = hz(m);
    modes(d, [[f, 1, .55], [f * 2, .12, .3], [f * 4, .22, .11], [f * 9.2, .04, .02]]);
    for (let i = 0; i < d.length; i++) d[i] *= Math.min(1, i / (sr * .003)) * (1 - .16 * (1 + Math.sin(2 * Math.PI * 5.2 * i / sr)) / 2);
  }));
  // band-limited saw or pulse voices through a decaying low-pass filter
  const synth = (id, m, dur, o) => bufs[id + m] || (bufs[id + m] = mk(dur, d => {
    const f = hz(m), blep = (p, w) => p < w ? (p /= w, p + p - p * p - 1) : p > 1 - w ? (p = (p - 1) / w, p * p + p + p + 1) : 0;
    for (const c of o.det) {
      const w = f * Math.pow(2, c / 1200) / sr;
      let p = Math.random();
      for (let i = 0; i < d.length; i++) {
        let v = 2 * p - 1 - blep(p, w);
        if (o.pulse) { const q = (p + o.pulse) % 1; v -= 2 * q - 1 - blep(q, w); }
        d[i] += v;
        if ((p += w) >= 1) p--;
      }
    }
    let l1 = 0, l2 = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, k = 1 - Math.exp(-2 * Math.PI * (o.fc + (o.top - o.fc) * Math.exp(-t / o.sweep)) / sr);
      l1 += k * (d[i] - l1); l2 += k * (l1 - l2);
      d[i] = l2 * Math.min(1, t / o.att) * Math.exp(-t / o.dec) * (1 - (o.trem || 0) * (1 + Math.sin(2 * Math.PI * 5.5 * t)) / 2);
    }
  }));
  const accordion = m => synth('acc', m, 2.4, { det: [-7, 7], pulse: .3, fc: 2600, top: 2600, sweep: 1, att: .03, dec: 5, trem: .12 });
  const pad = m => synth('pad', m, 2.6, { det: [-10, 0, 10], fc: 900, top: 1500, sweep: .6, att: .1, dec: 4 });
  const lead = m => synth('lead', m, 1.5, { det: [-5, 5], fc: 1800, top: 5000, sweep: .2, att: .004, dec: 1.2 });
  const arp = m => synth('arp', m, .35, { det: [0], pulse: .5, fc: 500, top: 4200, sweep: .05, att: .002, dec: .12 });
  const synBass = m => synth('sb', m, .6, { det: [-3, 3], fc: 320, top: 2200, sweep: .06, att: .003, dec: .5 });
  const strings = m => synth('str', m, 2, { det: [-13, -4, 5, 12], fc: 3000, top: 4200, sweep: .3, att: .035, dec: 3, trem: .08 });
  const rhodes = m => bufs['r' + m] || (bufs['r' + m] = mk(2, d => {
    const f = hz(m);
    modes(d, [[f, 1, .7], [f * 2, .28, .35], [f * 3, .1, .2], [f * 7, .07, .03]]);
    for (let i = 0; i < d.length; i++) d[i] *= Math.min(1, i / (sr * .004)) * (1 - .1 * (1 + Math.sin(2 * Math.PI * 4.4 * i / sr)));
  }));

  function makeDrums() {
    const kick = (lo, hi, bend, tau, snap) => mk(tau * 4, d => {
      let ph = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        ph += 2 * Math.PI * (lo + hi * Math.exp(-t / bend)) / sr;
        d[i] = Math.sin(ph) * Math.exp(-t / tau);
      }
      click(d, 0, .002, snap);
    });
    bufs.kick = kick(52, 75, .022, .085, .12);   // soft, bossa and waltz
    bufs.punch = kick(50, 160, .018, .1, .3);    // synth-pop and disco
    bufs.boom = kick(43, 110, .03, .16, .25);    // hip-hop
    // Cross-stick is tuned dark and woody so that it never masks the ball.
    bufs.rim = mk(.09, d => { click(d, 0, .001, .2); modes(d, [[510, 1, .013], [835, .6, .010]]); });
    bufs.shake = mk(.08, d => noise(d, 0, .075, 6200, 6000, .9, 1, .35));
    bufs.hat = mk(.06, d => { noise(d, 0, .05, 6700, 6700, .6, 1, .01); });
    bufs.open = mk(.24, d => { noise(d, 0, .23, 6700, 6200, .6, 1, .01); });
    bufs.brush = mk(.16, d => { noise(d, 0, .15, 3200, 2600, 1, 1, .12); });
    bufs.snare = mk(.2, d => { modes(d, [[190, .8, .035], [330, .4, .025]]); noise(d, 0, .17, 2600, 1800, 1, .9, .01); });
    bufs.gated = mk(.26, d => { // big 80s snare: long noise that is cut off
      modes(d, [[175, .9, .05], [280, .4, .03]]);
      for (let i = 0, l = 0, n = sr * .2; i < n; i++) { l += .45 * ((Math.random() * 2 - 1) - l); d[i] += l * .9 * (1 - .5 * i / n) * Math.min(1, (n - i) / (sr * .02)); }
    });
    bufs.hands = mk(.18, d => { for (const t of [0, .011, .021]) noise(d, t, .012, 1500, 1300, .5, .8, .02); noise(d, .03, .14, 1500, 1100, .6, 1, .01); });
    bufs.crackle = mk(1, d => { for (let i = 0; i < 26; i++) click(d, Math.random() * .98, .0007, .2 + Math.random() * .8); });
  }

  const CH = { // [bass root, bass fifth, voicing]
    C: [36, 43, [52, 59, 62, 67]], Dm: [38, 45, [53, 57, 60, 64]], G13: [43, 38, [53, 59, 64, 69]],
    Em: [40, 47, [55, 59, 62, 67]], A7: [45, 40, [55, 58, 61, 64]], F: [41, 36, [52, 57, 60, 64]],
    Fm6: [41, 36, [53, 56, 60, 62]], Am: [45, 40, [55, 59, 60, 64]], D9: [38, 45, [54, 57, 60, 64]],
    E7: [40, 47, [56, 59, 62, 65]], Bh: [47, 41, [53, 57, 59, 62]], G: [43, 38, [54, 57, 59, 62]],
    Bm: [47, 42, [54, 57, 62, 66]], Em9: [40, 47, [55, 59, 62, 66]],
    am: [45, 40, [57, 60, 64]], dm: [38, 45, [57, 62, 65]], e7: [40, 47, [56, 59, 62]], g7: [43, 38, [55, 59, 65]],
    c: [36, 43, [55, 60, 64]], f: [41, 36, [57, 60, 65]], g: [43, 38, [55, 59, 62]]
  };
  // Steps are 8th notes. bar/len = steps in a bar and in a phrase. slow = flight of one shot at the steady pace. groove = syncopated hits in a phrase.
  const COMMON = { bar: 8, len: 16, slow: 4 };
  // melody entries: step, midi note, length. Every song is 16 bars long.
  const SONGS = [
    { ...COMMON, name: 'BOSSA NOVA', vol: 1.1, groove: [0, 3, 6, 10, 13], ch: 'C C Dm G13 Em A7 Dm G13 F Fm6 Em A7 Dm G13 C C', band: bossa,
      mel: [[0,76,3],[3,79,3],[6,83,4],[10,81,3],[13,79,3],[16,77,3],[19,81,3],[22,84,4],[26,83,3],[29,81,3],[32,79,3],[35,83,3],[38,86,4],[42,85,3],[45,82,3],[48,81,3],[51,77,3],[54,74,4],[58,71,3],[61,74,3],
        [64,81,6],[70,79,2],[72,80,6],[78,77,2],[80,79,6],[86,76,2],[88,73,3],[91,76,3],[94,79,2],[96,77,3],[99,76,3],[102,74,2],[104,76,3],[107,77,3],[110,81,2],[112,79,8]] },
    { bar: 6, len: 24, slow: 6, name: 'WALTZ', vol: 1.15, groove: [0, 3, 6, 12, 15, 18], ch: 'am am dm dm e7 e7 am am dm g7 c f dm e7 am e7', band: waltz,
      mel: [[0,76,4],[4,72,2],[6,81,4],[10,76,2],[12,77,4],[16,76,1],[17,77,1],[18,81,4],[22,77,2],[24,76,2],[26,74,2],[28,71,2],[30,68,4],[34,71,2],[36,72,4],[40,71,2],[42,69,6],
        [48,74,2],[50,77,2],[52,81,2],[54,83,4],[58,81,2],[60,79,4],[64,76,2],[66,81,6],[72,77,2],[74,74,2],[76,71,2],[78,76,2],[80,80,2],[82,83,2],[84,81,6],[90,80,3],[93,76,3]] },
    { ...COMMON, name: 'SYNTH-POP', vol: 1.1, groove: [0, 3, 6, 8, 11, 14], ch: 'am f c g am f c g dm am f g dm am e7 e7', band: synthpop,
      mel: [[0,76,2],[2,76,1],[3,79,3],[6,81,2],[8,79,3],[11,76,3],[14,74,2],[16,72,3],[19,74,3],[22,76,2],[24,74,6],[32,76,2],[34,76,1],[35,79,3],[38,81,2],[40,84,3],[43,81,3],[46,79,2],[48,76,3],[51,79,3],[54,76,2],[56,74,6],
        [64,77,3],[67,76,3],[70,74,2],[72,76,6],[78,72,2],[80,81,3],[83,79,3],[86,77,2],[88,79,6],[96,77,3],[99,79,3],[102,81,2],[104,84,3],[107,83,3],[110,81,2],[112,80,6],[120,83,4],[124,76,4]] },
    { ...COMMON, name: 'HIP-HOP', vol: 0.92, groove: [0, 2, 6, 8, 10, 14], ch: 'Dm Em F Em Dm Em Am A7 Dm Em F Em Dm G13 Am Am', band: hiphop,
      mel: [[2,74,1],[3,77,1],[4,81,4],[10,79,2],[12,76,3],[18,72,1],[19,74,1],[20,76,2],[22,72,2],[24,71,5],[34,74,1],[35,77,1],[36,81,2],[38,84,2],[42,83,2],[44,79,3],[48,76,3],[51,74,1],[52,72,3],[58,73,2],[60,76,2],[62,79,2],
        [64,81,3],[67,79,1],[68,77,3],[74,76,2],[76,79,3],[80,77,3],[83,76,1],[84,72,3],[90,71,2],[92,74,3],[96,69,1],[97,72,1],[98,74,2],[100,77,3],[106,79,2],[108,83,3],[112,81,6]] },
    { ...COMMON, name: 'DISCO', vol: 0.8, groove: [0, 2, 4, 6, 8, 11, 14], ch: 'Am D9 G Em9 Am D9 Bm E7 C D9 Bm Em9 Am D9 G E7', band: disco,
      mel: [[0,84,3],[3,83,1],[4,81,2],[6,79,2],[8,78,3],[11,81,5],[16,83,3],[19,81,1],[20,79,2],[22,78,2],[24,76,3],[27,79,5],[32,84,3],[35,83,1],[36,81,2],[38,76,2],[40,78,3],[43,74,5],[48,78,3],[51,81,1],[52,83,4],[56,80,3],[59,83,5],
        [64,76,2],[66,79,2],[68,84,4],[72,81,2],[74,78,2],[76,74,4],[80,74,2],[82,78,2],[84,83,4],[88,79,2],[90,78,2],[92,76,4],[96,72,2],[98,76,2],[100,81,4],[104,78,2],[106,81,2],[108,84,4],[112,83,7],[120,80,2],[122,83,2],[124,86,4]] }
  ];
  SONGS.forEach(s => { s.ch = s.ch.split(' '); s.at = {}; s.mel.forEach(n => s.at[n[0]] = n); s.block = s.slow * 2; });

  function play(b, t, gain, pan = 0, rate = 1, bus = musicBus, len = 0, wet = .12) {
    if (!b || !ctx || dry) return null;
    t = Math.max(t, ctx.currentTime);
    const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner(), w = ctx.createGain();
    s.buffer = b; s.playbackRate.value = rate; g.gain.value = gain; p.pan.value = pan; w.gain.value = wet;
    if (len) { g.gain.setValueAtTime(gain, t + len); g.gain.setTargetAtTime(0, t + len, .05); }
    s.connect(g); g.connect(p); p.connect(bus); p.connect(w); w.connect(out[bus === sfxBus ? 'sfx' : 'music'][1]);
    s.start(t);
    return s;
  }

  // ---------- transport ----------
  // plan(p) describes phrase p: { song, key, bpm, mode, f }, where f is the phrase's place in the song.
  // track (custom music): { buffer, offset of the first beat, start position, gain }
  function startMusic(plan, songs, track) {
    stopMusic();
    songs.forEach(preload);
    musicBus.gain.cancelScheduledValues(0);
    musicBus.gain.value = .62;
    music = { plan, ph: [], next: 0, t0: ctx.currentTime + .25 };
    if (track) {
      const s = ctx.createBufferSource(), g = ctx.createGain(), from = track.start || 0;
      s.buffer = track.buffer; g.gain.value = track.gain; s.connect(g); g.connect(musicBus); s.start(music.t0, from);
      Object.assign(music, { src: s, from, began: music.t0, end: music.t0 + track.buffer.duration - from, t0: music.t0 + track.offset - from });
      while (stepTime(music.next) < music.began) music.next++;
    }
    music.timer = setInterval(pump, 25);
    pump();
  }
  function phrase(p) {
    const list = music.ph;
    while (list.length <= p) {
      const q = music.plan(list.length), song = q.custom || SONGS[q.song], a = list[list.length - 1];
      list.push({ ...q, p: list.length, song, idx: q.song, len: song.len, sd: 30 / q.bpm, s0: a ? a.s0 + a.len : 0, t0: a ? a.t0 + a.len * a.sd : music.t0 });
    }
    return list[p];
  }
  function phraseOf(k) { let p = 0; while (phrase(p).s0 + phrase(p).len <= k) p++; return phrase(p); }
  const stepTime = k => { const q = phraseOf(k); return q.t0 + (k - q.s0) * q.sd; };
  function stepAt(t) { // fractional step for a clock time
    let p = 0;
    while (phrase(p + 1).t0 <= t) p++;
    return phrase(p).s0 + (t - phrase(p).t0) / phrase(p).sd;
  }
  function pump() {
    if (!music || ctx.state !== 'running') return;
    while (stepTime(music.next) < ctx.currentTime + .18) { const q = phraseOf(music.next); band(q, music.next - q.s0, stepTime(music.next)); music.next++; }
  }
  function preload([idx, key]) { // walk through the song silently so that every note is rendered up front
    const song = SONGS[idx];
    dry = true;
    for (let k = 0; k < song.bar * 16; k++) band({ song, key, sd: .2, f: Math.floor(k / song.len) }, k % song.len, 0);
    dry = false;
  }

  function band(q, ph, t) {
    if (q.custom) { // the music is a recording; the preview adds a click on every beat
      if (q.custom.click && ph % 2 === 0) sfx(ph % 8 ? 'far' : 'table', t, 1);
      return;
    }
    const { song, key, sd } = q, abs = q.f * song.len + ph, form = abs % (song.bar * 16), bar = Math.floor(form / song.bar);
    const up = c => [c[0] + key, c[1] + key, c[2].map(n => n + key)];
    const hum = () => .9 + Math.random() * .2;
    const n = song.at[form], sings = n && Math.floor(abs / (song.bar * 16)) % 3 !== 2; // the melody rests in every third round
    song.band({
      t, sd, ph, bar, i: form % song.bar, ch: up(CH[song.ch[bar]]), nx: up(CH[song.ch[(bar + 1) % 16]]), mel: sings ? [n[1] + key, n[2]] : null, hum,
      // buffer, delay in steps, gain, pan, length in steps, reverb
      p: (b, at, gain, pan = 0, len = 0, wet = .06) => play(b, t + at * sd, gain * song.vol, pan, 1, musicBus, len * sd, wet)
    });
  }

  function bossa({ i, ph, ch, nx, mel, hum, p }) {
    // kick on 1, 2&, 3, 4& - hat on 2 and 4 - shaker eighths - cross-stick clave
    if (i === 0 || i === 4) p(bufs.kick, 0, .8);
    if (i === 3 || i === 7) p(bufs.kick, 0, .42);
    if (i === 2 || i === 6) p(bufs.hat, 0, .22, .25);
    p(bufs.shake, 0, (i % 2 ? .10 : .19) * hum(), .35);
    if ([0, 3, 6, 10, 13].includes(ph)) p(bufs.rim, 0, .42, -.4, 0, .2);
    // bass: root and fifth, pushing into the next bar
    if (i === 0) p(bass(ch[0]), 0, .62, 0, 2.6);
    if (i === 3) p(bass(ch[1]), 0, .36, 0, .8);
    if (i === 4) p(bass(ch[1]), 0, .56, 0, 2.6);
    if (i === 7) p(bass(nx[0]), 0, .36, 0, .8);
    if ([0, 3, 6, 10, 13].includes(ph)) ch[2].forEach((n, j) => p(guitar(n), j * .02, .2 * hum(), -.18, 1.7, .2));
    if (mel) p(vibes(mel[0]), 0, .17 * hum(), .2, mel[1], .35);
  }
  function waltz({ i, ph, ch, mel, hum, p }) {
    // oom-pah-pah: bass on 1, guitar and brushes on 2 and 3
    if (i === 0) { p(bufs.kick, 0, .75); p(bass(ch[ph % 12 ? 1 : 0]), 0, .72, 0, 3.4); }
    if (i === 2 || i === 4) {
      p(bufs.brush, 0, i === 2 ? .3 : .22, .3);
      ch[2].forEach((n, j) => p(guitar(n), j * .015, .3 * hum(), -.2, 1.1, .15));
    }
    if (i === 5 && ph > 18) p(bufs.brush, 0, .14, .3);
    if (mel) p(accordion(mel[0]), 0, .17, .15, mel[1], .25);
  }
  function synthpop({ i, bar, ch, mel, hum, p }) {
    if (i === 0 || i === 4 || (i === 3 && bar % 2)) p(bufs.punch, 0, .8);
    if (i === 2 || i === 6) p(bufs.gated, 0, .34, 0, 0, .25);
    p(bufs.hat, 0, i % 2 ? .22 : .12, .3);
    p(synBass(ch[0] - (ch[0] > 42 ? 12 : 0) + (i % 2 ? 12 : 0)), 0, .4, 0, .75);
    const up = [...ch[2], ch[2][0] + 12];
    for (const h of [0, 1]) p(arp(up[(i * 2 + h) % 4] + 12), h * .5, .12 * hum(), h ? .45 : -.45, 0, .25);
    if (i === 0) ch[2].forEach((n, j) => p(pad(n), 0, .1, j * .3 - .3, 7.6, .3));
    if (mel) p(lead(mel[0]), 0, .17, 0, mel[1], .3);
  }
  function hiphop({ i, ph, ch, mel, hum, p }) {
    const sw = .6; // swung sixteenths
    if (ph === 0 || ph === 5 || ph === 8 || ph === 11) p(bufs.boom, 0, .85);
    if (ph === 2 || ph === 13) p(bufs.boom, sw, .5);
    if (i === 2 || i === 6) { p(bufs.snare, 0, .5, 0, 0, .12); p(bufs.hands, 0, .16); }
    p(bufs.hat, 0, .24 * hum(), .25);
    if (i % 4 === 1 || ph === 14) p(bufs.hat, sw, .13 * hum(), .25);
    if (ph === 0 || ph === 8) p(bufs.crackle, 0, .06, 0, 0, 0);
    if (i === 0) p(bass(ch[0]), 0, .85, 0, 2.4);
    if (i === 3) p(bass(ch[0]), sw, .5, 0, .8);
    if (i === 5) p(bass(ch[1]), 0, .65, 0, 1.6);
    if (i === 0 || i === 3) ch[2].forEach((n, j) => p(rhodes(n), i ? sw : j * .015, .15 * hum(), -.2, i ? 2.6 : 2, .2));
    if (mel) p(vibes(mel[0]), 0, .2 * hum(), .2, mel[1], .35);
  }
  function disco({ i, bar, ch, mel, hum, p }) {
    // four on the floor, open hat on every "and", octave bass
    if (i % 2 === 0) p(bufs.punch, 0, .85); else p(bufs.open, 0, .24, .25);
    if (i === 2 || i === 6) p(bufs.hands, 0, .36, 0, 0, .2);
    p(bufs.hat, .5, .1 * hum(), .25);
    p(bass(ch[0] + (i % 2 ? 12 : 0)), 0, .62, 0, .75);
    if (i === 7) p(bass(ch[1]), .5, .36, 0, .4);
    for (const [k, h, g] of [[0, .5, .8], [1, 0, 1], [2, .5, .7], [3, 0, 1], [4, .5, .8], [5, 0, 1], [6, .5, .7], [7, 0, .8]])
      if (k === i) ch[2].forEach(n => p(guitar(n + 12), h, .11 * g * hum(), -.4, .22, .08));
    if (i === 0 && bar % 2 === 0) ch[2].forEach((n, j) => p(strings(n), 0, .045, j * .25 - .35, 7, .3));
    if (mel) { p(strings(mel[0]), 0, .13, .2, mel[1], .35); p(strings(mel[0] - 12), 0, .08, -.2, mel[1], .3); }
  }
  function stopMusic() {
    cancelSfx();
    if (!music) return;
    clearInterval(music.timer);
    if (music.src) music.src.stop(ctx.currentTime + .4);
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    music = null;
    musicBus.gain.setTargetAtTime(0, ctx.currentTime, .08);
  }

  const LEVEL = 1.25;
  function sfx(name, t = 0, gain = 1, pan = 0) {
    if (!ctx) return;
    let b = bufs[name], rate = .98 + Math.random() * .04;
    if (kit[name]) { // never the same take twice in a row
      let i = Math.floor(Math.random() * kit[name].length);
      if (i === last[name]) i = (i + 1) % kit[name].length;
      b = kit[name][last[name] = i];
      if (name === 'cut') { rate *= .92; sfx('slice', t, gain * .3, pan); }
      if (name === 'floor') rate *= .85;
    }
    const s = play(b, t, gain * LEVEL, pan, rate, sfxBus, 0, ['clap', 'cheer', 'boo'].includes(name) ? .4 : .1);
    if (!s) return;
    live.push(s);
    s.onended = () => { live = live.filter(x => x !== s); };
  }
  // Pull the music down from t0 to t1 so that a hit lands in a hole.
  function duck(t0, t1, level) {
    musicBus.gain.setTargetAtTime(.62 * level, Math.max(t0, ctx.currentTime), .008);
    musicBus.gain.setTargetAtTime(.62, Math.max(t1, ctx.currentTime), .12);
  }
  function cancelSfx() { live.forEach(s => { try { s.stop(); } catch (e) {} }); live = []; }

  function init() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    sr = ctx.sampleRate;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : .9;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -5; lim.ratio.value = 12; lim.attack.value = .002; lim.release.value = .1;
    master.connect(lim); lim.connect(ctx.destination);
    for (const k in vol) out[k] = [ctx.createGain(), ctx.createGain()];
    musicBus = ctx.createGain(); musicBus.connect(out.music[0]);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 1; sfxBus.connect(out.sfx[0]);
    verb = ctx.createConvolver();
    const ir = ctx.createBuffer(2, Math.floor(sr * .9), sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < d.length; i++) { lp += .35 * ((Math.random() * 2 - 1) - lp); d[i] = lp * Math.exp(-i / (sr * .16)); }
    }
    verb.buffer = ir; verb.connect(master);
    for (const k in vol) { out[k][0].connect(master); out[k][1].connect(verb); setVolume(k, vol[k]); }
    makeSfx(); makeDrums();
  }

  function setVolume(kind, v) { // v from 0 to 1; squared, so the slider feels even
    vol[kind] = v;
    if (ctx) for (const n of out[kind]) n.gain.value = v * v;
  }

  // Clock of what the player hears right now (output latency removed), smoothed between audio blocks.
  function now(perf = performance.now()) {
    const raw = ctx.currentTime - performance.now() / 1000;
    if (off === null || Math.abs(raw - off) > .06) off = raw; else off += (raw - off) * .05;
    return perf / 1000 + off - Math.min(.5, ctx.outputLatency || ctx.baseLatency || 0);
  }

  return {
    init, sfx, setVolume, duck, cancelSfx, startMusic, stopMusic, stepTime, stepAt, phrase, phraseOf, now, SONGS, COMMON,
    resume: () => { off = null; return ctx.resume(); },
    suspend: () => ctx.suspend(),
    decode: data => ctx.decodeAudioData(data),
    get end() { return music.end; },
    get position() { return ctx.currentTime - music.began + music.from; },
    mute: m => { muted = m; if (master) master.gain.value = m ? 0 : .9; },
    get playing() { return !!music; }, get ctx() { return ctx; }, get bufs() { return bufs; }
  };
})();
if (typeof module !== 'undefined') module.exports = Snd;
