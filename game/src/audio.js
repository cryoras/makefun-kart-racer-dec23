// Kawah Kart sound: every noise is synthesised with WebAudio, no audio files.
// Engine is a saw + sub oscillator through a lowpass, pitched by speed;
// events (countdown, pickup, boost, thud, fanfare) are short scheduled blips.
export class KartAudio {
  constructor() { this.ctx = null; this.muted = false; }

  // Must be called from a user gesture (the START ENGINE click).
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;
    this.master = ctx.createGain(); this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain); this.engineGain.connect(this.master);
    this.engineOsc = ctx.createOscillator(); this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 62;
    this.subOsc = ctx.createOscillator(); this.subOsc.type = 'square';
    this.subOsc.frequency.value = 31;
    const subGain = ctx.createGain(); subGain.gain.value = 0.55;
    this.engineOsc.connect(this.engineFilter);
    this.subOsc.connect(subGain); subGain.connect(this.engineFilter);
    this.engineOsc.start(); this.subOsc.start();
  }

  engine(speedRatio, boosting) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 58 + speedRatio * 210 + (boosting ? 46 : 0);
    this.engineOsc.frequency.setTargetAtTime(f, t, 0.06);
    this.subOsc.frequency.setTargetAtTime(f / 2, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(360 + speedRatio * 1500, t, 0.08);
    this.engineGain.gain.setTargetAtTime(this.muted ? 0 : 0.055 + speedRatio * 0.05, t, 0.1);
  }

  blip(freq, dur = 0.14, type = 'square', gain = 0.12, when = 0, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  noise(dur = 0.3, gain = 0.14, freq = 900) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const filter = ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(filter); filter.connect(g); g.connect(this.master);
    src.start(t0);
  }

  countBeep(final) { this.blip(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.14); }
  pickup() { [660, 880, 1320].forEach((f, i) => this.blip(f, 0.12, 'triangle', 0.13, i * 0.07)); }
  boost() { this.noise(0.55, 0.16, 1400); this.blip(300, 0.5, 'sawtooth', 0.06, 0, 900); }
  shieldUp() { this.blip(520, 0.35, 'sine', 0.14, 0, 1040); }
  dropSlick() { this.blip(700, 0.22, 'sine', 0.1, 0, 180); }
  spin() { this.blip(900, 0.55, 'square', 0.09, 0, 160); this.noise(0.4, 0.1, 700); }
  thud() { this.noise(0.16, 0.2, 220); this.blip(90, 0.18, 'sine', 0.18, 0, 45); }
  lap() { [523, 659, 784].forEach((f, i) => this.blip(f, 0.16, 'triangle', 0.13, i * 0.09)); }
  fanfare() {
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) =>
      this.blip(f, 0.3, 'triangle', 0.15, i * 0.14));
  }
}
