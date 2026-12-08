// SampleCalc audio worklets: the sampling tap and the vintage converter/filter.
// Audio-track recording: the input's samples, stamped with the audio clock, posted in chunks while on.
class RecTap extends AudioWorkletProcessor {
  constructor() {
    super(); this.on = false; this.buf = null;
    this.port.onmessage = e => { if (e.data.t === 'on') { this.on = true; this.flush(); } else if (e.data.t === 'off') { this.flush(); this.on = false; this.port.postMessage({ t: 'done' }); } };
  }
  flush() { if (this.buf && this.buf.n) { const b = this.buf; this.port.postMessage({ t: 'chunk', at: b.at, L: b.L.slice(0, b.n), R: b.R.slice(0, b.n) }, []); } this.buf = null; }
  process(inputs) {
    const inp = inputs[0];
    if (!this.on) return true;
    const has = inp && inp[0], N = has ? inp[0].length : 128;
    if (!this.buf) this.buf = { at: currentTime, n: 0, L: new Float32Array(16384), R: new Float32Array(16384) };
    const b = this.buf;
    if (has) { b.L.set(inp[0], b.n); b.R.set(inp[1] || inp[0], b.n); } else { b.L.fill(0, b.n, b.n + N); b.R.fill(0, b.n, b.n + N); }
    b.n += N;
    if (b.n + N > b.L.length) this.flush();
    return true;
  }
}
registerProcessor('rec-tap', RecTap);

// Vintage sampler colour: drive, then the converter (sample-and-hold at a lower rate with no smoothing,
// so it aliases and rings like the old 12-bit machines), then a resonant 4-pole low-pass after it.
class Vintage extends AudioWorkletProcessor {
  constructor(o) { super(); this.v = (o.processorOptions && o.processorOptions.v) || {}; this.ph = 1; this.h = [0, 0]; this.f = [[0, 0, 0, 0], [0, 0, 0, 0]]; this.port.onmessage = e => { this.v = e.data; }; }
  process(inputs, outputs) {
    const out = outputs[0], inp = inputs[0];
    if (!out || !out[0]) return true;
    const N = out[0].length, v = this.v, rate = v.rate || 48000, bits = v.bits || 16, cut = v.cut == null ? 1 : v.cut, res = v.res || 0, drive = v.drive || 0;
    const on = !(rate >= 47999 && bits >= 16 && cut >= .999 && res <= 0 && drive <= 0);
    for (let c = 0; c < 2; c++) {
      const src = inp && inp[0] ? (inp[c] || inp[0]) : null, o = out[c] || out[0];
      if (!src) { o.fill(0); continue; }
      if (!on) { o.set(src); continue; }
      const step = Math.min(1, rate / sampleRate), q = Math.pow(2, Math.max(1, bits - 1)), dg = 1 + drive * 5, dn = (1 + drive * .6) / dg;
      const fc = Math.min(60 * Math.pow(20000 / 60, cut), sampleRate * .45), g = 1 - Math.exp(-2 * Math.PI * fc / sampleRate), k = res * 3.9, filt = cut < .999 || res > 0;
      const st = this.f[c]; let ph = this.ph, h = this.h[c];
      for (let i = 0; i < N; i++) {
        let s = src[i];
        if (drive > 0) s = Math.tanh(s * dg) * dn;
        ph += step; if (ph >= 1) { ph -= 1; h = bits < 16 ? Math.round(s * q) / q : s; }   // a new converter sample, held until the next
        s = h;
        if (filt) {
          const t = (y) => y > 3 ? 1 : y < -3 ? -1 : y * (27 + y * y) / (27 + 9 * y * y);
          const xin = t(s - k * st[3]);
          st[0] += g * (xin - t(st[0])); st[1] += g * (t(st[0]) - t(st[1])); st[2] += g * (t(st[1]) - t(st[2])); st[3] += g * (t(st[2]) - t(st[3]));
          s = st[3] * (1 + k * .3);
        }
        o[i] = s;
      }
      this.h[c] = h; if (c === 1 || !out[1]) this.ph = ph;
    }
    return true;
  }
}
registerProcessor('sc-vintage', Vintage);
