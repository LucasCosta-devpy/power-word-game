/** Efeitos sonoros sintetizados com a Web Audio API, sem arquivos. */
import type { FxKind } from '../shared/protocol';

interface Burst { freq: number; type: BiquadFilterType; duration: number; gain: number; sweep?: number }

const SOUNDS: Partial<Record<FxKind, Burst[]>> = {
  punch: [{ freq: 220, type: 'lowpass', duration: 0.16, gain: 0.7, sweep: 60 }],
  glass: [{ freq: 5200, type: 'highpass', duration: 0.35, gain: 0.3 }, { freq: 3100, type: 'bandpass', duration: 0.18, gain: 0.3 }],
  crash: [{ freq: 900, type: 'bandpass', duration: 0.35, gain: 0.7, sweep: 250 }],
  explosion: [{ freq: 700, type: 'lowpass', duration: 1.5, gain: 1.4, sweep: 45 }],
  shockwave: [{ freq: 320, type: 'lowpass', duration: 0.6, gain: 1, sweep: 40 }],
  collapse: [{ freq: 260, type: 'lowpass', duration: 2.8, gain: 1.3, sweep: 70 }],
  dust: [{ freq: 500, type: 'lowpass', duration: 0.2, gain: 0.18 }],
};

export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private lastPlayed = new Map<FxKind, number>();
  private volume = 0.6;

  /** Precisa ser chamado a partir de um clique do usuário. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 400;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
    this.wind = { gain, filter };
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  suspend() {
    void this.ctx?.suspend();
  }

  setWind(speed: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.wind.gain.gain.setTargetAtTime(Math.min(0.5, Math.max(0, speed - 8) / 80), t, 0.1);
    this.wind.filter.frequency.setTargetAtTime(300 + speed * 18, t, 0.1);
  }

  play(kind: FxKind, distance: number) {
    const ctx = this.ctx;
    const bursts = SOUNDS[kind];
    if (!ctx || !bursts) return;
    const now = ctx.currentTime;
    // Evita dezenas de sons iguais no mesmo instante.
    if (now - (this.lastPlayed.get(kind) ?? -1) < 0.07) return;
    this.lastPlayed.set(kind, now);
    const attenuation = 1 / (1 + (distance / 22) ** 2);
    if (attenuation < 0.02) return;
    for (const b of bursts) {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      const filter = ctx.createBiquadFilter();
      filter.type = b.type;
      filter.frequency.setValueAtTime(b.freq, now);
      if (b.sweep) filter.frequency.exponentialRampToValueAtTime(b.sweep, now + b.duration);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(b.gain * attenuation, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + b.duration);
      source.connect(filter).connect(gain).connect(this.master);
      source.start(now, Math.random(), b.duration);
    }
  }
}
