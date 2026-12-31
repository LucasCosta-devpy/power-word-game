/** HUD em DOM: barras, poderes, dicas, balões de fala e medidor de desempenho. */
import { H, Hint, PlayerMode } from '../shared/protocol';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface PerfInfo { fps: number; frameMs: number; simMs: number; calls: number; triangles: number; debris: number }

export class Hud {
  private health = $('health-fill');
  private energy = $('energy-fill');
  private hint = $('hint');
  private charge = $('charge');
  private chargeFill = $('charge-fill');
  private strength = $('power-strength');
  private flight = $('power-flight');
  private perf = $('perf');
  private toastEl = $('toast');
  private bubbles: { el: HTMLDivElement; ped: number; until: number }[] = [];
  private nextBubble = 0;
  private toastTimer = 0;
  private lastHealth = 100;

  constructor() {
    const layer = $('bubbles');
    for (let i = 0; i < 8; i++) {
      const el = document.createElement('div');
      el.className = 'bubble';
      el.hidden = true;
      layer.append(el);
      this.bubbles.push({ el, ped: -1, until: 0 });
    }
  }

  show(visible: boolean) {
    $('hud').hidden = !visible;
  }

  togglePerf() {
    this.perf.hidden = !this.perf.hidden;
  }

  toast(text: string) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), 3200);
  }

  say(ped: number, text: string, time: number) {
    const b = this.bubbles.find((x) => x.ped === ped) ?? this.bubbles[this.nextBubble++ % this.bubbles.length]!;
    b.ped = ped;
    b.until = time + 2.6;
    b.el.textContent = text;
  }

  updateBubbles(time: number, project: (ped: number, out: { x: number; y: number }) => boolean) {
    const out = { x: 0, y: 0 };
    for (const b of this.bubbles) {
      const visible = b.until > time && project(b.ped, out);
      b.el.hidden = !visible;
      if (visible) b.el.style.transform = `translate(${out.x}px, ${out.y}px) translate(-50%, -100%)`;
    }
  }

  update(s: Float32Array) {
    const health = s[H.health]!;
    this.health.style.width = `${health}%`;
    this.energy.style.width = `${s[H.energy]}%`;
    $('health-value').textContent = String(Math.round(health));
    $('energy-value').textContent = String(Math.round(s[H.energy]!));
    if (health < this.lastHealth - 1) {
      const flash = $('damage');
      flash.classList.remove('on');
      void flash.offsetWidth;
      flash.classList.add('on');
    }
    this.lastHealth = health;
    const mode = s[H.mode]! as PlayerMode;
    this.flight.classList.toggle('on', mode === PlayerMode.Flying);
    this.strength.classList.toggle('on', s[H.holding] === 1 || s[H.punch]! > 0.1 || mode === PlayerMode.Slam);
    const hint = s[H.hint]! as Hint;
    const text = hint === Hint.Grab ? '<kbd>E</kbd> levantar' : hint === Hint.Throw ? 'Segure e solte o <kbd>clique</kbd> para arremessar · <kbd>E</kbd> soltar' : '';
    if (this.hint.innerHTML !== text) this.hint.innerHTML = text;
    const charge = s[H.charge]!;
    this.charge.hidden = charge <= 0;
    this.chargeFill.style.width = `${charge * 100}%`;
  }

  updatePerf(info: PerfInfo) {
    if (this.perf.hidden) return;
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    this.perf.textContent = [
      `FPS          ${info.fps.toFixed(0)}`,
      `quadro       ${info.frameMs.toFixed(1)} ms`,
      `simulação    ${info.simMs.toFixed(1)} ms`,
      `draw calls   ${info.calls}`,
      `triângulos   ${(info.triangles / 1000).toFixed(0)} mil`,
      `escombros    ${info.debris}`,
      `memória JS   ${heap ? `${(heap.usedJSHeapSize / 1048576).toFixed(0)} MB` : 'n/d'}`,
    ].join('\n');
  }
}
