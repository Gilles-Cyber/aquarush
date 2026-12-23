// Sons entièrement synthétisés : aucun fichier à télécharger.
import type { Ski } from './physics.ts';

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engine!: { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode; gain: GainNode };
  private water!: { filter: BiquadFilterNode; gain: GainNode };
  private jet!: GainNode;
  private noise!: AudioBuffer;
  muted: boolean;
  constructor(muted: boolean) { this.muted = muted; }

  /** À appeler depuis un clic : les navigateurs bloquent le son avant. */
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.5;
    const limiter = c.createDynamicsCompressor();
    this.master.connect(limiter).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const filter = c.createBiquadFilter(), gain = c.createGain(), a = c.createOscillator(), b = c.createOscillator();
    a.type = 'sawtooth'; b.type = 'square'; filter.type = 'lowpass'; gain.gain.value = 0;
    a.connect(filter); b.connect(filter); filter.connect(gain).connect(this.master); a.start(); b.start();
    this.engine = { a, b, filter, gain };
    const loop = (type: BiquadFilterType, freq: number) => {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.value = freq; g.gain.value = 0;
      s.connect(f).connect(g).connect(this.master); s.start();
      return { filter: f, gain: g };
    };
    this.water = loop('bandpass', 900);
    this.jet = loop('bandpass', 2600).gain;
  }

  setMuted(m: boolean) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05); }

  drive(k: Ski, throttle: number, active: boolean, beast = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = Math.min(k.speed / 40, 1.1), on = active ? 1 : 0, set = (p: AudioParam, x: number) => p.setTargetAtTime(x, t, 0.06);
    const f = 48 + v * 92 + throttle * 12 + (k.airborne ? 34 : 0) + (k.turboOn ? 14 : 0);
    set(this.engine.a.frequency, f); set(this.engine.b.frequency, f * 0.503);
    set(this.engine.filter.frequency, 260 + v * 900 + throttle * 350);
    set(this.engine.gain.gain, on * (beast ? 0 : 0.07 + throttle * 0.06 + v * 0.03));
    set(this.water.filter.frequency, 500 + v * 1500);
    set(this.water.gain.gain, on * (0.03 + (k.airborne ? 0 : v * 0.2 + (k.driftCharge > 0 ? 0.12 : 0))));
    set(this.jet.gain, on * (k.boost > 0 || k.turboOn ? 0.17 : 0));
  }

  private tone(freq: number, dur: number, delay = 0, type: OscillatorType = 'triangle', vol = 0.25, to = freq) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  splash(power: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise; f.type = 'lowpass'; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(300, t + 0.5);
    g.gain.setValueAtTime(Math.min(0.5, power * 0.04), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + 0.6);
  }
  play(name: string) {
    const n = (list: number[], step: number, dur = 0.14, type: OscillatorType = 'triangle', vol = 0.22) => list.forEach((f, i) => this.tone(f, dur, i * step, type, vol));
    switch (name) {
      case 'count': this.tone(440, 0.22, 0, 'square', 0.12); break;
      case 'go': this.tone(880, 0.6, 0, 'square', 0.14); break;
      case 'coin': n([1046, 1568], 0.05, 0.12, 'sine', 0.18); break;
      case 'gate': n([660, 990], 0.07); break;
      case 'lap': n([523, 659, 784, 1046], 0.09, 0.2); break;
      case 'box': n([392, 523, 659, 880], 0.045, 0.12); break;
      case 'pad': case 'boost': case 'speed': this.tone(180, 0.45, 0, 'sawtooth', 0.14, 900); break;
      case 'shield': n([659, 880, 1318], 0.05, 0.2); break;
      case 'trick': n([784, 988, 1318], 0.06, 0.18); break;
      case 'mine': case 'crash': this.tone(150, 0.5, 0, 'sawtooth', 0.3, 38); this.splash(12); break;
      case 'missed': n([330, 247], 0.14, 0.2, 'square', 0.1); break;
      case 'wrong': n([392, 294, 220], 0.16, 0.24, 'square', 0.13); break;
      case 'fire': case 'jetpack': this.tone(120, 0.7, 0, 'sawtooth', 0.2, 1400); this.splash(7); break;
      case 'warn': n([988, 988, 988], 0.14, 0.09, 'square', 0.12); break;
      case 'boom': this.tone(110, 0.7, 0, 'sawtooth', 0.32, 28); this.splash(13); break;
      case 'touch': n([659, 880, 1318, 1760], 0.06, 0.18); break;
      case 'bite': this.tone(520 + Math.random() * 260, 0.09, 0, 'square', 0.09, 180); this.splash(2.5); break;
      case 'feast': n([784, 1046, 1318], 0.05, 0.14, 'sine', 0.2); break;
      case 'frenzy': this.tone(90, 1.1, 0, 'sawtooth', 0.26, 520); n([523, 659, 784, 1046], 0.07, 0.24, 'square', 0.1); break;
      case 'zone': this.tone(130, 2.2, 0, 'sine', 0.24, 82); this.tone(330, 1.8, 0.15, 'sine', 0.1, 392); this.tone(196, 2, 0.4, 'triangle', 0.08, 147); break; // chant de baleine
      case 'hunt': [0, 0.5, 0.9, 1.2, 1.45, 1.65, 1.82].forEach((d) => { this.tone(73, 0.2, d, 'sawtooth', 0.26, 62); }); break;
      case 'bitten': this.tone(200, 0.45, 0, 'sawtooth', 0.36, 32); this.splash(14); break;
      case 'scared': case 'escaped': n([523, 784, 1046], 0.09, 0.22); break;
      case 'tide': n([392, 494, 587], 0.16, 0.5, 'sine', 0.2); break;
      case 'win': n([523, 659, 784, 1046, 784, 1046, 1318], 0.13, 0.32); break;
      case 'lose': n([523, 494, 440, 392], 0.16, 0.3); break;
      case 'buy': n([784, 1175], 0.07, 0.2); break;
      case 'no': this.tone(160, 0.18, 0, 'square', 0.1); break;
      default: this.tone(620, 0.06, 0, 'sine', 0.1);
    }
  }
}
