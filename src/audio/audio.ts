/** Todo o som é sintetizado com a Web Audio API, sem arquivos. */
import { MAX_CARS } from '../shared/constants';
import { CARS_AT, CAR_STRIDE, H, type FxKind, type SoundKind } from '../shared/protocol';
import { CarType } from '../shared/vehicles';

interface Burst { freq: number; type: BiquadFilterType; duration: number; gain: number; sweep?: number }

const SOUNDS: Partial<Record<FxKind, Burst[]>> = {
  punch: [{ freq: 220, type: 'lowpass', duration: 0.16, gain: 0.7, sweep: 60 }],
  glass: [{ freq: 5200, type: 'highpass', duration: 0.35, gain: 0.3 }, { freq: 3100, type: 'bandpass', duration: 0.18, gain: 0.3 }],
  crash: [{ freq: 900, type: 'bandpass', duration: 0.35, gain: 0.7, sweep: 250 }],
  explosion: [{ freq: 700, type: 'lowpass', duration: 1.5, gain: 1.4, sweep: 45 }],
  shockwave: [{ freq: 320, type: 'lowpass', duration: 0.6, gain: 1, sweep: 40 }],
  collapse: [{ freq: 260, type: 'lowpass', duration: 2.8, gain: 1.3, sweep: 70 }],
  dust: [{ freq: 500, type: 'lowpass', duration: 0.2, gain: 0.18 }],
  boom: [{ freq: 1800, type: 'lowpass', duration: 0.12, gain: 1.6 }, { freq: 180, type: 'lowpass', duration: 1.4, gain: 1.8, sweep: 35 }],
  breath: [{ freq: 500, type: 'bandpass', duration: 0.8, gain: 1.1, sweep: 2400 }],
  spark: [{ freq: 4200, type: 'highpass', duration: 0.06, gain: 0.12 }],
  fire: [{ freq: 900, type: 'lowpass', duration: 0.5, gain: 0.7, sweep: 120 }],
  ice: [{ freq: 6000, type: 'highpass', duration: 0.25, gain: 0.25 }, { freq: 1500, type: 'bandpass', duration: 0.2, gain: 0.2 }],
  zap: [{ freq: 3600, type: 'bandpass', duration: 0.14, gain: 0.45, sweep: 900 }],
  lightning: [{ freq: 5000, type: 'highpass', duration: 0.2, gain: 0.9 }, { freq: 300, type: 'lowpass', duration: 1.8, gain: 1.5, sweep: 40 }],
  tornado: [{ freq: 380, type: 'bandpass', duration: 0.5, gain: 0.5, sweep: 700 }],
  portal: [{ freq: 700, type: 'bandpass', duration: 0.5, gain: 0.7, sweep: 3500 }],
  rock: [{ freq: 250, type: 'lowpass', duration: 0.5, gain: 1, sweep: 60 }],
  dark: [{ freq: 130, type: 'lowpass', duration: 0.4, gain: 0.7 }],
  omen: [{ freq: 150, type: 'bandpass', duration: 1.4, gain: 1.4, sweep: 2600 }],
  nova: [{ freq: 2400, type: 'lowpass', duration: 0.3, gain: 2 }, { freq: 160, type: 'lowpass', duration: 3, gain: 2.4, sweep: 24 }, { freq: 700, type: 'bandpass', duration: 2.2, gain: 0.8, sweep: 90 }],
};

const ENGINES = 6;

export interface Listener { x: number; y: number; z: number; yaw: number }

export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private laser!: GainNode;
  private engines: { osc: OscillatorNode; sub: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode }[] = [];
  private lastPlayed = new Map<string, number>();
  private volume = 0.6;
  private listener: Listener = { x: 0, y: 0, z: 0, yaw: 0 };
  private nextBird = 0;
  private nextPass = 0;
  private nextHorn = 0;
  private nextChat = 0;
  private nextScream = 0;
  private nextSpeech = 0;
  /** Chaves do menu: desligado não sintetiza nada. */
  private enabled = true;
  private voices = false;
  private ambient = false;

  /** Liga ou desliga o som todo, as vozes e o som da rua. */
  configure(o: { sound: boolean; voices: boolean; ambient: boolean }) {
    this.enabled = o.sound;
    this.voices = o.voices;
    this.ambient = o.ambient;
    if (!o.voices) window.speechSynthesis?.cancel();
    if (!o.ambient) this.stopEngines();
    if (!o.sound) this.suspend();
  }

  /** Precisa ser chamado a partir de um clique do usuário. */
  start() {
    if (!this.enabled) return;
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const limiter = ctx.createDynamicsCompressor();
    this.master.connect(limiter).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const loop = (type: BiquadFilterType, freq: number, q: number) => {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.master);
      source.start(0, Math.random() * 2);
      return { gain, filter };
    };
    this.wind = loop('bandpass', 400, 1);
    // Zumbido da visão de calor.
    this.laser = ctx.createGain();
    this.laser.gain.value = 0;
    const cut = ctx.createBiquadFilter();
    cut.type = 'bandpass';
    cut.frequency.value = 900;
    cut.Q.value = 2;
    cut.connect(this.laser).connect(this.master);
    for (const f of [110, 113]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.connect(cut);
      osc.start();
    }

  }

  /** Os osciladores dos motores só existem com o som da rua ligado. */
  private startEngines() {
    const ctx = this.ctx!;
    for (let i = this.engines.length; i < ENGINES; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const sub = ctx.createOscillator();
      sub.type = 'square';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 300;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain).connect(pan).connect(this.master);
      osc.start();
      sub.start();
      this.engines.push({ osc, sub, filter, gain, pan });
    }
  }

  private stopEngines() {
    for (const e of this.engines) {
      e.osc.stop();
      e.sub.stop();
      e.pan.disconnect();
    }
    this.engines = [];
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
    if (v === 0) window.speechSynthesis?.cancel();
  }

  suspend() {
    void this.ctx?.suspend();
    window.speechSynthesis?.cancel();
  }

  /** Volume e lado de um som no mundo, do ponto de vista da câmera. */
  private place(x: number, y: number, z: number, reach: number) {
    const l = this.listener;
    const distance = Math.hypot(x - l.x, y - l.y, z - l.z);
    const bearing = Math.atan2(x - l.x, z - l.z) - l.yaw;
    return { gain: 1 / (1 + (distance / reach) ** 2), pan: -Math.sin(bearing) * Math.min(1, distance / 6), distance };
  }

  private out(pan: number) {
    const node = this.ctx!.createStereoPanner();
    node.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(this.master);
    return node;
  }

  private throttle(key: string, gap: number) {
    const now = this.ctx!.currentTime;
    if (now - (this.lastPlayed.get(key) ?? -1) < gap) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  /** Nota com envelope e deslizamento de altura: a base dos bichos, buzinas e vozes. */
  private tone(o: { type: OscillatorType; freqs: number[]; duration: number; gain: number; pan: number; at?: number; filter?: number; q?: number; vibrato?: number }) {
    const ctx = this.ctx!;
    const start = ctx.currentTime + (o.at ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(o.freqs[0]!, start);
    o.freqs.slice(1).forEach((f, i) => osc.frequency.exponentialRampToValueAtTime(f, start + ((i + 1) / (o.freqs.length - 1)) * o.duration));
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, o.gain), start + Math.min(0.03, o.duration / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + o.duration);
    let head: AudioNode = osc;
    if (o.filter) {
      const filter = ctx.createBiquadFilter();
      filter.type = o.q ? 'bandpass' : 'lowpass';
      filter.frequency.value = o.filter;
      filter.Q.value = o.q ?? 1;
      head = head.connect(filter);
    }
    if (o.vibrato) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = o.vibrato;
      const depth = ctx.createGain();
      depth.gain.value = o.freqs[0]! * 0.08;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(start);
      lfo.stop(start + o.duration);
    }
    head.connect(gain).connect(this.out(o.pan));
    osc.start(start);
    osc.stop(start + o.duration + 0.02);
  }

  private burst(b: Burst, level: number, pan: number, at = 0) {
    const ctx = this.ctx!;
    const now = ctx.currentTime + at;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = b.type;
    filter.frequency.setValueAtTime(b.freq, now);
    if (b.sweep) filter.frequency.exponentialRampToValueAtTime(b.sweep, now + b.duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(b.gain * level, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + b.duration);
    source.connect(filter).connect(gain).connect(this.out(pan));
    source.start(now, Math.random() * 2, b.duration);
  }

  /** Sirene (tom que sobe e desce) e rugido (grave que desaba). */
  private alarm(kind: 'siren' | 'roar', gain: number, pan: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = kind === 'siren' ? 'triangle' : 'sawtooth';
    const out = ctx.createGain();
    const side = ctx.createStereoPanner();
    side.pan.value = pan;
    const length = kind === 'siren' ? 3 : 2.6;
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(Math.min(1, gain) * (kind === 'siren' ? 0.12 : 0.6), t + 0.15);
    out.gain.exponentialRampToValueAtTime(0.001, t + length);
    if (kind === 'siren') for (let i = 0; i < 6; i++) osc.frequency.linearRampToValueAtTime(i % 2 ? 560 : 860, t + i * 0.5);
    else {
      osc.frequency.setValueAtTime(130, t);
      osc.frequency.exponentialRampToValueAtTime(34, t + length);
    }
    osc.connect(out).connect(side).connect(this.master);
    osc.start(t);
    osc.stop(t + length);
  }

  play(kind: FxKind, x: number, y: number, z: number) {
    if (!this.enabled) return;
    if (kind === 'siren' || kind === 'roar') {
      // Alarmes da cidade se ouvem de longe.
      if (this.ctx && this.throttle(kind, 2)) {
        const at = this.place(x, y, z, 120);
        this.alarm(kind, Math.max(0.35, at.gain), at.pan);
      }
      return;
    }
    if (kind === 'cheer' || kind === 'scream') {
      if (this.voices && this.ctx && this.throttle(kind, 1.5)) {
        const at = this.place(x, y, z, 30);
        if (at.gain > 0.03) this.uproar(kind, at.gain, at.pan);
      }
      return;
    }
    const bursts = SOUNDS[kind];
    // Evita dezenas de sons iguais no mesmo instante.
    if (!this.ctx || !bursts || !this.throttle(kind, 0.07)) return;
    const at = this.place(x, y, z, kind === 'omen' || kind === 'nova' ? 160 : 22);
    if (at.gain < 0.02) return;
    for (const b of bursts) this.burst(b, at.gain, at.pan);
  }

  animal(kind: SoundKind, x: number, y: number, z: number) {
    if (!this.enabled || !this.ambient || !this.ctx || !this.throttle(kind, kind === 'flutter' ? 0.4 : 0.25)) return;
    const { gain, pan } = this.place(x, y, z, 12);
    if (gain < 0.03) return;
    const t = (o: Omit<Parameters<Sfx['tone']>[0], 'pan'>) => this.tone({ ...o, gain: o.gain * gain, pan });
    if (kind === 'horn') {
      for (const f of [392, 494]) t({ type: 'square', freqs: [f, f], duration: 0.34, gain: 0.12, filter: 1800 });
    } else if (kind === 'bark') {
      for (const at of [0, 0.22]) {
        t({ type: 'sawtooth', freqs: [520, 210], duration: 0.13, gain: 0.45, at, filter: 900, q: 1.2 });
        this.burst({ freq: 1100, type: 'bandpass', duration: 0.09, gain: 0.3 }, gain, pan, at);
      }
    } else if (kind === 'meow') t({ type: 'sawtooth', freqs: [520, 820, 440], duration: 0.6, gain: 0.3, filter: 1300, q: 2.5 });
    else if (kind === 'moo') t({ type: 'sawtooth', freqs: [105, 140, 92], duration: 1.3, gain: 0.55, filter: 480 });
    else if (kind === 'neigh') t({ type: 'sawtooth', freqs: [900, 1100, 380], duration: 0.9, gain: 0.28, filter: 1600, vibrato: 14 });
    else for (let i = 0; i < 7; i++) this.burst({ freq: 1600, type: 'bandpass', duration: 0.05, gain: 0.35 }, gain, pan, i * 0.065);
  }

  /** Fala de um pedestre: balbucio posicionado e, de perto, a frase falada. */
  say(text: string, voice: number, x: number, z: number) {
    if (!this.enabled || !this.voices || !this.ctx) return;
    const { gain, pan, distance } = this.place(x, 1.6, z, 8);
    if (gain < 0.05) return;
    const pitch = voice % 2 ? 190 + (voice % 50) : 105 + (voice % 40);
    const spoken = distance < 11 && this.speakAloud(text, voice, gain);
    if (spoken || !this.throttle(`say${voice}`, 0.6)) return;
    const syllables = Math.min(9, Math.max(3, Math.round(text.length / 4)));
    for (let i = 0; i < syllables; i++) {
      const f = pitch * (0.85 + Math.random() * 0.35);
      this.tone({ type: 'sawtooth', freqs: [f, f * 0.92], duration: 0.11, gain: 0.5 * gain, pan, at: i * 0.125, filter: 450 + Math.random() * 1100, q: 3.5 });
    }
  }

  private speakAloud(text: string, voice: number, gain: number): boolean {
    const synth = window.speechSynthesis;
    const now = performance.now();
    if (!synth || synth.speaking || now < this.nextSpeech || this.volume === 0) return false;
    // Só vozes instaladas no computador: nada é enviado para fora.
    const voices = synth.getVoices().filter((v) => v.localService && v.lang.toLowerCase().startsWith('pt'));
    if (!voices.length) return false;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voices[voice % voices.length]!;
    u.lang = u.voice.lang;
    u.pitch = 0.75 + (voice % 10) / 12;
    u.rate = 1.05;
    u.volume = Math.min(1, this.volume * gain * 1.6);
    synth.speak(u);
    this.nextSpeech = now + 2200;
    return true;
  }

  private chirp(pan: number, level: number) {
    const base = 2300 + Math.random() * 2200;
    const notes = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < notes; i++) {
      this.tone({ type: 'sine', freqs: [base * (1 + Math.random() * 0.25), base * 0.8], duration: 0.07, gain: level, pan, at: i * 0.1 });
    }
  }

  /** No espaço não há ar: tudo se cala. */
  silence() {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const gain of [this.wind.gain.gain, this.laser.gain, ...this.engines.map((e) => e.gain.gain)]) gain.setTargetAtTime(0, now, 0.4);
  }

  /** Uma frase de voz sem palavras: sílabas com o formato de vogais. */
  private voice(pitch: number, syllables: number, gain: number, pan: number, at = 0) {
    for (let i = 0; i < syllables; i++) {
      const f = pitch * (0.85 + Math.random() * 0.35);
      const vowel = [650, 450, 900, 350, 1100][Math.floor(Math.random() * 5)]!;
      this.tone({ type: 'sawtooth', freqs: [f, f * (0.85 + Math.random() * 0.3)], duration: 0.09 + Math.random() * 0.08, gain, pan, at: at + i * 0.14, filter: vowel, q: 4 });
    }
  }

  private scream(gain: number, pan: number, at = 0) {
    const f = 480 + Math.random() * 520;
    this.tone({ type: 'sawtooth', freqs: [f, f * 1.7, f * 1.15], duration: 0.5 + Math.random() * 0.5, gain, pan, at, filter: 1300 + Math.random() * 600, q: 2, vibrato: 7 + Math.random() * 5 });
  }

  /** Gritaria (susto) ou comemoração de várias pessoas ao mesmo tempo. */
  private uproar(kind: 'cheer' | 'scream', gain: number, pan: number) {
    for (let i = 0; i < 9; i++) {
      const side = Math.max(-1, Math.min(1, pan + Math.random() * 0.8 - 0.4));
      const at = Math.random() * 0.9;
      if (kind === 'scream') this.scream(0.5 * gain, side, at);
      else {
        const f = 170 + Math.random() * 230;
        this.tone({ type: 'sawtooth', freqs: [f, f * 1.6, f * 1.45], duration: 0.55 + Math.random() * 0.4, gain: 0.45 * gain, pan: side, at, filter: 700 + Math.random() * 500, q: 2.5 });
      }
    }
  }

  /** Atualiza o ambiente e os motores a partir do estado atual do mundo. */
  update(s: Float32Array, listener: Listener, scene: { city: boolean; people: number; panic: number }) {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || ctx.state !== 'running') return;
    this.listener = listener;
    const now = ctx.currentTime;
    const speed = Math.hypot(s[H.vx]!, s[H.vy]!, s[H.vz]!);
    const height = Math.max(0, s[H.py]! - 2);
    const ground = 1 / (1 + (height / 30) ** 2);
    // Vento só quando o herói está mesmo cortando o ar.
    this.wind.gain.gain.setTargetAtTime(Math.min(0.45, Math.max(0, speed - 14) / 90), now, 0.15);
    this.wind.filter.frequency.setTargetAtTime(300 + speed * 18, now, 0.1);

    if (this.ambient && now > this.nextBird) {
      this.nextBird = now + (scene.city ? 4 : 1.4) + Math.random() * 4;
      this.chirp(Math.random() * 1.6 - 0.8, 0.04 * ground);
    }
    if (this.ambient && scene.city && ground > 0.15) {
      // Carros passando ao longe: um motor que chega agudo e se vai grave.
      if (now > this.nextPass) {
        this.nextPass = now + 0.5 + Math.random() * 1.4;
        const f = 55 + Math.random() * 75;
        this.tone({ type: 'sawtooth', freqs: [f * 1.25, f * 1.2, f * 0.8], duration: 1.6 + Math.random() * 1.8, gain: (0.05 + Math.random() * 0.06) * ground, pan: Math.random() * 1.8 - 0.9, filter: 420 + Math.random() * 300 });
      }
      if (now > this.nextHorn) {
        this.nextHorn = now + 4 + Math.random() * 9;
        const [pan, f] = [Math.random() * 1.8 - 0.9, 320 + Math.random() * 180];
        for (const at of Math.random() < 0.4 ? [0, 0.28] : [0]) {
          for (const k of [1, 1.26]) this.tone({ type: 'square', freqs: [f * k, f * k], duration: 0.22, gain: 0.03 * ground, pan, at, filter: 1500 });
        }
      }
    }
    // Conversa em volta: quanto mais gente, mais vozes.
    if (this.voices && scene.people && now > this.nextChat) {
      this.nextChat = now + 0.25 + (2.2 / (1 + scene.people * 0.35)) * Math.random();
      const low = Math.random() < 0.5;
      this.voice(low ? 100 + Math.random() * 50 : 180 + Math.random() * 80, 2 + Math.floor(Math.random() * 5), (0.08 + Math.random() * 0.1) * ground, Math.random() * 1.6 - 0.8);
    }
    if (this.voices && scene.panic && now > this.nextScream) {
      this.nextScream = now + 0.15 + (1.6 / scene.panic) * Math.random();
      this.scream((0.12 + Math.random() * 0.2) * ground, Math.random() * 1.6 - 0.8);
    }

    this.laser.gain.setTargetAtTime(s[H.beam] === 1 ? 0.22 : 0, now, 0.03);

    if (!this.ambient) return;
    this.startEngines();
    // Os motores disponíveis vão para os carros em movimento mais próximos.
    const nearest: { type: number; speed: number; gain: number; pan: number; uid: number }[] = [];
    for (let i = 0; i < MAX_CARS; i++) {
      const at = CARS_AT + i * CAR_STRIDE;
      if (!s[at] || s[at + 12]! < 0.5) continue;
      const p = this.place(s[at + 3]!, s[at + 4]!, s[at + 5]!, 9);
      if (p.distance < 70) nearest.push({ type: s[at + 1]!, speed: s[at + 12]!, gain: p.gain, pan: p.pan, uid: s[at]! });
    }
    nearest.sort((a, b) => b.gain - a.gain);
    this.engines.forEach((e, i) => {
      const car = nearest[i];
      if (!car) { e.gain.gain.setTargetAtTime(0, now, 0.2); return; }
      const heavy = car.type === CarType.Bus || car.type === CarType.Van || car.type === CarType.Pickup;
      const base = car.type === CarType.Moto ? 95 : heavy ? 38 : 55;
      const f = base + car.speed * (car.type === CarType.Moto ? 9 : 4.5) + (car.uid % 7);
      e.osc.frequency.setTargetAtTime(f, now, 0.12);
      e.sub.frequency.setTargetAtTime(f * 0.503, now, 0.12);
      e.filter.frequency.setTargetAtTime(180 + car.speed * 34, now, 0.12);
      e.gain.gain.setTargetAtTime(0.19 * car.gain * (heavy ? 1.35 : 1), now, 0.12);
      e.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, car.pan)), now, 0.1);
    });
  }
}
