/**
 * Prédios destrutíveis. Cada módulo (parede, vidro, laje) tem colisor próprio
 * e resistência. Ao quebrar, vira escombro físico. Módulos sem caminho de apoio
 * até o chão, ou acima de um andar muito danificado, desabam.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import { SLAB_T } from '../shared/constants';
import type { Vec3 } from '../shared/math';
import { ChunkKind, type BuildingDef, type ChunkDef } from '../shared/worldgen';
import { GROUPS, type SimContext } from './context';
import type { DebrisPool } from './debris';

export const STRENGTH: Record<ChunkKind, number> = { [ChunkKind.Wall]: 6, [ChunkKind.Glass]: 1, [ChunkKind.Slab]: 9 };
/** Fração mínima de paredes estruturais para um andar sustentar o que está acima. */
const COLLAPSE_RATIO = 0.4;
const FALLS_PER_STEP = 14;

export class Destruction {
  readonly alive: Uint8Array;
  private hp: Float32Array;
  private colliders: (RAPIER.Collider | null)[];
  private neighbors: number[][] = [];
  private dirty = new Set<number>();
  private fallQueue: number[] = [];
  private queued = new Set<number>();
  private broken: number[] = [];
  private debrisBudget = 0;
  onCollapse: (at: Vec3, size: number) => void = () => {};

  constructor(private ctx: SimContext, private debris: DebrisPool) {
    const n = ctx.def.chunks.length;
    this.alive = new Uint8Array(n).fill(1);
    this.hp = new Float32Array(n);
    this.colliders = new Array(n).fill(null);
    for (const c of ctx.def.chunks) this.hp[c.id] = STRENGTH[c.kind];
  }

  addBuilding(b: BuildingDef) {
    const { R, world, registry, def } = this.ctx;
    for (let id = b.first; id < b.first + b.count; id++) {
      const c = def.chunks[id]!;
      const collider = world.createCollider(R.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z).setCollisionGroups(GROUPS.static));
      this.colliders[id] = collider;
      registry.set(collider.handle, { type: 'chunk', i: id });
      this.neighbors[id] = [];
    }
    const touch = (a: ChunkDef, o: ChunkDef) => {
      // Paredes de andares vizinhos se apoiam através da espessura da laje.
      const gap = a.kind !== ChunkKind.Slab && o.kind !== ChunkKind.Slab ? SLAB_T + 0.05 : 0.05;
      return Math.abs(a.x - o.x) <= a.hx + o.hx + 0.25 && Math.abs(a.y - o.y) <= a.hy + o.hy + gap && Math.abs(a.z - o.z) <= a.hz + o.hz + 0.25;
    };
    for (let i = b.first; i < b.first + b.count; i++) {
      for (let j = i + 1; j < b.first + b.count; j++) {
        if (touch(def.chunks[i]!, def.chunks[j]!)) {
          this.neighbors[i]!.push(j);
          this.neighbors[j]!.push(i);
        }
      }
    }
  }

  private remove(id: number) {
    const collider = this.colliders[id];
    if (!collider) return false;
    this.ctx.registry.delete(collider.handle);
    this.ctx.world.removeCollider(collider, true);
    this.colliders[id] = null;
    this.alive[id] = 0;
    this.broken.push(id);
    return true;
  }

  /** Restaura um módulo já destruído em uma sessão salva, sem gerar escombros. */
  removeSilently(id: number) {
    this.remove(id);
  }

  damage(id: number, amount: number, velocity: Vec3): boolean {
    if (!this.alive[id]) return false;
    this.hp[id]! -= amount;
    if (this.hp[id]! > 0) {
      const c = this.ctx.def.chunks[id]!;
      this.ctx.events.push({ t: 'fx', kind: 'dust', x: c.x, y: c.y, z: c.z, s: 0.4 });
      return false;
    }
    this.breakChunk(id, velocity);
    return true;
  }

  private breakChunk(id: number, velocity: Vec3) {
    const c = this.ctx.def.chunks[id]!;
    if (!this.remove(id)) return;
    this.dirty.add(c.building);
    const { rng, events } = this.ctx;
    if (c.kind === ChunkKind.Glass) {
      events.push({ t: 'fx', kind: 'glass', x: c.x, y: c.y, z: c.z, s: 1 });
      return;
    }
    events.push({ t: 'fx', kind: 'dust', x: c.x, y: c.y, z: c.z, s: 1 });
    if (this.debrisBudget <= 0) return;
    // Paredes partem em 2 pedaços no eixo mais comprido; lajes, em 4.
    const slab = c.kind === ChunkKind.Slab;
    const alongX = c.hx >= c.hz;
    const nx = slab || alongX ? 2 : 1;
    const nz = slab || !alongX ? 2 : 1;
    const half = { x: c.hx / nx, y: c.hy, z: c.hz / nz };
    for (let i = 0; i < nx; i++) {
      for (let k = 0; k < nz; k++) {
        this.debrisBudget--;
        const pos = { x: c.x - c.hx + half.x * (2 * i + 1), y: c.y, z: c.z - c.hz + half.z * (2 * k + 1) };
        this.debris.spawn(id, pos, half, {
          x: velocity.x + rng.range(-1.5, 1.5), y: velocity.y + rng.range(-0.5, 2), z: velocity.z + rng.range(-1.5, 1.5),
        });
      }
    }
  }

  private findUnstable(b: BuildingDef) {
    const { def } = this.ctx;
    const end = b.first + b.count;
    const supported = new Set<number>();
    const stack: number[] = [];
    const total = new Array<number>(b.levels).fill(0);
    const standing = new Array<number>(b.levels).fill(0);
    for (let id = b.first; id < end; id++) {
      const c = def.chunks[id]!;
      if (c.kind === ChunkKind.Wall) {
        total[c.level]!++;
        if (this.alive[id]) standing[c.level]!++;
      }
      if (this.alive[id] && c.kind !== ChunkKind.Glass && c.y - c.hy < 0.05) {
        supported.add(id);
        stack.push(id);
      }
    }
    while (stack.length) {
      for (const n of this.neighbors[stack.pop()!]!) {
        if (!this.alive[n] || supported.has(n)) continue;
        supported.add(n);
        if (def.chunks[n]!.kind !== ChunkKind.Glass) stack.push(n);
      }
    }
    // Lajes não se sustentam em cadeia: precisam de parede no próprio andar,
    // ou de uma laje vizinha que tenha.
    const onWall = new Set<number>();
    for (let id = b.first; id < end; id++) {
      const c = def.chunks[id]!;
      if (c.kind !== ChunkKind.Slab || !supported.has(id)) continue;
      const held = this.neighbors[id]!.some((n) => {
        const o = def.chunks[n]!;
        return o.kind === ChunkKind.Wall && o.level === c.level && supported.has(n);
      });
      if (held) onWall.add(id);
    }
    for (let id = b.first; id < end; id++) {
      if (def.chunks[id]!.kind !== ChunkKind.Slab || onWall.has(id)) continue;
      if (!this.neighbors[id]!.some((n) => onWall.has(n) && def.chunks[n]!.level === def.chunks[id]!.level)) supported.delete(id);
    }
    let weak = Infinity;
    for (let l = 0; l < b.levels; l++) {
      if (total[l]! > 0 && standing[l]! / total[l]! < COLLAPSE_RATIO) { weak = l; break; }
    }
    const falling: number[] = [];
    for (let id = b.first; id < end; id++) {
      if (!this.alive[id] || this.queued.has(id)) continue;
      const c = def.chunks[id]!;
      const crushed = c.level > weak || (c.level === weak && c.kind === ChunkKind.Slab);
      if (!supported.has(id) || crushed) falling.push(id);
    }
    if (!falling.length) return;
    falling.sort((a, z) => def.chunks[a]!.y - def.chunks[z]!.y);
    for (const id of falling) this.queued.add(id);
    this.fallQueue.push(...falling);
    if (falling.length > 6) this.onCollapse({ x: b.x, y: 2, z: b.z }, falling.length);
  }

  update() {
    this.debrisBudget = 48;
    for (const id of this.dirty) this.findUnstable(this.ctx.def.buildings[id]!);
    this.dirty.clear();
    const batch = this.fallQueue.splice(0, FALLS_PER_STEP);
    for (const id of batch) {
      this.queued.delete(id);
      this.breakChunk(id, { x: 0, y: -2, z: 0 });
    }
  }

  get collapsing() {
    return this.fallQueue.length > 0;
  }

  takeBroken(): number[] {
    const out = this.broken;
    this.broken = [];
    return out;
  }

  destroyedIds(): number[] {
    const out: number[] = [];
    this.alive.forEach((a, i) => { if (!a) out.push(i); });
    return out;
  }
}
