'use strict';
// Finds the tempo and the first beat of a recording with a steady tempo.
const Beat = (() => {
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let b = n >> 1;
      for (; j & b; b >>= 1) j ^= b;
      j ^= b;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const a = -2 * Math.PI / len, h = len >> 1;
      for (let k = 0; k < h; k++) {
        const c = Math.cos(a * k), s = Math.sin(a * k);
        for (let i = k; i < n; i += len) {
          const x = re[i + h] * c - im[i + h] * s, y = re[i + h] * s + im[i + h] * c;
          re[i + h] = re[i] - x; im[i + h] = im[i] - y; re[i] += x; im[i] += y;
        }
      }
    }
  }
  // onset strength, one value every hop samples
  function flux(d, hop) {
    const N = 1024, n = Math.max(0, Math.floor((d.length - N) / hop)), env = new Float32Array(n), win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N);
    let prev = new Float32Array(N / 2);
    for (let f = 0; f < n; f++) {
      const re = new Float32Array(N), im = new Float32Array(N), mag = new Float32Array(N / 2);
      for (let i = 0; i < N; i++) re[i] = d[f * hop + i] * win[i];
      fft(re, im);
      let s = 0;
      for (let k = 1; k < N / 2; k++) {
        mag[k] = Math.log(1 + 100 * Math.hypot(re[k], im[k]) / N);
        const up = mag[k] - prev[k];
        if (up > 0) s += up * (k < 8 ? 6 : 1); // the kick counts most
      }
      env[f] = f ? s : 0; prev = mag;
    }
    let m = 0;
    const out = new Float32Array(n), w = 40; // remove the slow part
    for (let i = 0; i < n + w; i++) { if (i < n) m += env[i]; if (i >= 2 * w) m -= env[i - 2 * w]; if (i >= w) out[i - w] = Math.max(0, env[i - w] - m / (2 * w)); }
    return out;
  }
  const power = (env, f) => { // f in cycles per frame
    let c = 0, s = 0;
    const w = 2 * Math.PI * f;
    for (let i = 0; i < env.length; i++) { c += env[i] * Math.cos(w * i); s += env[i] * Math.sin(w * i); }
    return Math.hypot(c, s);
  };

  function find(samples, rate) {
    // mono at about 22 kHz
    const q = Math.max(1, Math.round(rate / 22050)), sr = rate / q, d = new Float32Array(Math.floor(samples.length / q));
    for (let i = 0; i < d.length; i++) { let s = 0; for (let k = 0; k < q; k++) s += samples[i * q + k]; d[i] = s / q; }
    const hop = 256, fps = sr / hop, env = flux(d, hop);
    // rough tempo: autocorrelation at 1, 2 and 4 beats, preferring tempi near 110
    const ac = lag => { const a = Math.floor(lag), fr = lag - a; let s = 0; for (let i = 0; i + a + 1 < env.length; i++) s += env[i] * (env[i + a] * (1 - fr) + env[i + a + 1] * fr); return s / (env.length - a); };
    let best = 0, bpm = 120;
    for (let b = 70; b < 160; b *= 1.006) {
      const L = 60 / b * fps, v = (ac(L) + .8 * ac(2 * L) + .8 * ac(4 * L)) * Math.exp(-.5 * (Math.log2(b / 110) / .7) ** 2);
      if (v > best) { best = v; bpm = b; }
    }
    // fine tempo: the spectrum of the onsets over the whole song is very sharp in frequency
    const score = b => { const f = b / 60 / fps; return power(env, f) + power(env, 2 * f) + .5 * power(env, 4 * f); };
    const T = env.length / fps;
    let step = 60 / T / 10;
    best = 0;
    for (let b = bpm * .98, c = bpm; b < c * 1.02; b += step) { const v = score(b); if (v > best) { best = v; bpm = b; } }
    for (; step > .002; step /= 2) for (const b of [bpm - step, bpm + step]) { const v = score(b); if (v > best) { best = v; bpm = b; } }
    const round = Math.round(bpm);
    if (Math.abs(bpm - round) < .06 && score(round) > best * .985) bpm = round;
    // phase: fold millisecond energy rises over one beat; low frequencies weigh more
    const bin = Math.round(sr * .002), n = Math.floor(d.length / bin), P = 60 / bpm, B = Math.round(P / .002), fold = new Float32Array(B), halves = [new Float32Array(B), new Float32Array(B)];
    const k = 1 - Math.exp(-2 * Math.PI * 160 / sr);
    let lp = 0, lo = 0, hi = 0;
    for (let i = 0; i < n; i++) {
      let a = 0, b = 0;
      for (let j = 0; j < bin; j++) { const x = d[i * bin + j]; lp += k * (x - lp); a += lp * lp; b += (x - lp) ** 2; }
      a = Math.sqrt(a / bin); b = Math.sqrt(b / bin);
      const v = 3 * Math.max(0, a - lo) + Math.max(0, b - hi), at = Math.floor((i * bin / sr % P) / P * B) % B;
      lo = Math.max(a, lo * .985); hi = Math.max(b, hi * .97);
      fold[at] += v; halves[i * 2 < n ? 0 : 1][at] += v;
    }
    const peak = h => { let m = 0, at = 0; for (let i = 0; i < B; i++) { let s = 0; for (let j = -4; j <= 4; j++) s += h[(i + j + B) % B] * (5 - Math.abs(j)); if (s > m) { m = s; at = i; } } return at / B * P; };
    const offset = peak(fold), gap = Math.abs(peak(halves[0]) - peak(halves[1])), drift = Math.min(gap, P - gap);
    return { bpm: Math.round(bpm * 100) / 100, offset, steady: drift < .03 };
  }
  return { find };
})();
if (typeof module !== 'undefined') module.exports = Beat;
