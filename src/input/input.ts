/** Teclado e mouse convertidos no estado de entrada da simulação. */
import { emptyInput, type InputState } from '../shared/protocol';
import type { Vec3 } from '../shared/math';

const DOUBLE_TAP_MS = 300;
/** Pixels num único evento acima dos quais não é movimento de mão. */
const SPIKE = 600;
/** Distâncias de câmera (multiplicadores). Zero é primeira pessoa. */
const ZOOMS = [0, 0.4, 0.65, 1, 1.5, 2.2, 3.2, 4.5, 6.5];
/** Marchas de velocidade no voo e na corrida. */
export const BOOSTS = [1, 2, 3, 5];

/**
 * Trava o ponteiro pedindo o movimento bruto do mouse. No modo comum o Chrome
 * recoloca o cursor escondido no meio da janela e, se ele esbarra na borda da
 * tela, o giro para um dos lados para de responder.
 */
export async function lockPointer(canvas: HTMLCanvasElement) {
  try {
    await canvas.requestPointerLock({ unadjustedMovement: true });
  } catch (error) {
    // Sem suporte ao modo bruto: usa o comum. Recusa por outro motivo se resolve com um clique.
    if ((error as DOMException).name !== 'NotSupportedError') return;
    await Promise.resolve(canvas.requestPointerLock()).catch(() => {});
  }
}

export class Input {
  yaw = Math.PI;
  pitch = -0.12;
  sensitivity = 0.0022;
  enabled = false;
  private keys = new Set<string>();
  private attack = false;
  private beam = false;
  private edges = emptyInput();
  private lastSpace = 0;
  private zoomStep = 3;
  private gear = 0;

  get boost() {
    return BOOSTS[this.gear]!;
  }

  cycleBoost() {
    this.gear = (this.gear + 1) % BOOSTS.length;
    return this.boost;
  }

  get zoom() {
    return ZOOMS[this.zoomStep]!;
  }

  zoomBy(steps: number) {
    this.zoomStep = Math.max(0, Math.min(ZOOMS.length - 1, this.zoomStep + steps));
  }

  constructor(canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') {
        this.edges.jumpPressed = true;
        const now = performance.now();
        if (now - this.lastSpace < DOUBLE_TAP_MS) { this.edges.flyPressed = true; this.lastSpace = 0; }
        else this.lastSpace = now;
      }
      if (e.code === 'KeyF') this.edges.flyPressed = true;
      if (e.code === 'KeyE') this.edges.grabPressed = true;
      if (e.code === 'KeyQ') this.edges.slamPressed = true;
      if (e.code === 'KeyR') this.edges.speedPressed = true;
      if (e.code === 'KeyG') this.edges.breathPressed = true;
      if (e.code === 'KeyB') this.edges.ultimatePressed = true;
      if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoomBy(-1);
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoomBy(1);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.clear());
    window.addEventListener('wheel', (e) => {
      if (this.enabled && document.pointerLockElement === canvas) this.zoomBy(Math.sign(e.deltaY));
    }, { passive: true });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      if (this.enabled && e.button === 2) this.beam = true;
      if (!this.enabled || e.button !== 0) return;
      this.attack = true;
      this.edges.attackPressed = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.beam = false;
      if (e.button !== 0 || !this.attack) return;
      this.attack = false;
      this.edges.attackReleased = true;
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled || document.pointerLockElement !== canvas) return;
      // O Chrome às vezes entrega um salto enorme no sentido contrário: descarta.
      if (Math.abs(e.movementX) > SPIKE || Math.abs(e.movementY) > SPIKE) return;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch = Math.max(-1.3, Math.min(1.3, this.pitch - e.movementY * this.sensitivity));
    });
  }

  clear() {
    this.keys.clear();
    this.attack = false;
    this.beam = false;
    this.edges = emptyInput();
  }

  private down(...codes: string[]) {
    return codes.some((c) => this.keys.has(c));
  }

  /** Lê o estado atual e consome as bordas. */
  read(aimOrigin: Vec3, aimDir: Vec3): InputState {
    const state: InputState = {
      ...this.edges,
      moveZ: Number(this.down('KeyW', 'ArrowUp')) - Number(this.down('KeyS', 'ArrowDown')),
      moveX: Number(this.down('KeyD', 'ArrowRight')) - Number(this.down('KeyA', 'ArrowLeft')),
      up: this.down('Space'),
      // C em vez de Ctrl: Ctrl+W fecharia a aba do navegador.
      down: this.down('KeyC'),
      sprint: this.down('ShiftLeft', 'ShiftRight'),
      attackHeld: this.attack,
      beamHeld: this.beam || this.down('KeyV'),
      boost: this.boost,
      aimOrigin: { x: aimOrigin.x, y: aimOrigin.y, z: aimOrigin.z },
      aimDir: { x: aimDir.x, y: aimDir.y, z: aimDir.z },
    };
    this.edges = emptyInput();
    return state;
  }
}
