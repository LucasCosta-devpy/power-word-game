/**
 * Prédios destrutíveis, carregados por quarteirão. Cada módulo (parede, vidro,
 * laje) tem colisor próprio e resistência. Ao quebrar, vira escombro físico.
 * Módulos sem caminho de apoio até o chão, ou acima de um andar muito
 * danificado, desabam. O que foi destruído é lembrado após descarregar.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import { SLAB_T } from '../shared/constants';
import type { Vec3 } from '../shared/math';
import { ChunkKind, type BlockDef, type BuildingDef, type ChunkDef } from '../shared/worldgen';
import { GROUPS, type SimContext } from './context';
import type { DebrisPool } from './debris';

export const STRENGTH: Record<ChunkKind, number> = { [ChunkKind.Wall]: 6, [ChunkKind.Glass]: 1, [ChunkKind.Slab]: 9 };
/** Fração mínima de paredes estruturais para um andar sustentar o que está acima. */
const COLLAPSE_RATIO = 0.4;
const FALLS_PER_STEP = 14;
const SLAB_COLOR = 0xaaa59a;

/** Identificador global: quarteirão e índice local. */
export const chunkId = (block: number, local: number) => block * 4096 + local;
const blockOf = (id: number) => Math.floor(id / 4096);
const localIndex = (id: number) => id % 4096;

interface Loaded {
  def: BlockDef;
  alive: Uint8Array;
  hp: Float32Array;
  colliders: (RAPIER.Collider | null)[];
  neighbors: number[][];
}

export class Destruction {
  private loaded = new Map<number, Loaded>();
  /** Módulos destruídos de cada quarteirão, mesmo descarregado. */
  readonly destroyed = new Map<number, Set<number>>();
  private dirty = new Set<string>();
  private fallQueue: number[] = [];
  private queued = new Set<number>();
  private broken = new Map<number, number[]>();
  private debrisBudget = 0;
  onCollapse: (at: Vec3, size: number) => void = () => {};

  constructor(private ctx: SimContext, private debris: DebrisPool) {}

  load(def: BlockDef) {
    const { R, world, registry } = this.ctx;
    const n = def.chunks.length;
    const block: Loaded = { def, alive: new Uint8Array(n).fill(1), hp: new Float32Array(n), colliders: new Array(n).fill(null), neighbors: [] };
    this.loaded.set(def.key, block);
    const gone = this.destroyed.get(def.key);
    for (const c of def.chunks) {
      block.neighbors.push([]);
      block.hp[c.id] = STRENGTH[c.kind];
      if (gone?.has(c.id)) {
        block.alive[c.id] = 0;
        // Reavalia o apoio: um desabamento pode ter sido interrompido.
        this.dirty.add(`${def.key}:${c.building}`);
        continue;
      }
      const collider = world.createCollider(R.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z).setCollisionGroups(GROUPS.static));
      block.colliders[c.id] = collider;
      registry.set(collider.handle, { type: 'chunk', i: chunkId(def.key, c.id) });
    }
    const touch = (a: ChunkDef, o: ChunkDef) => {
      // Paredes de andares vizinhos se apoiam através da espessura da laje.
      const gap = a.kind !== ChunkKind.Slab && o.kind !== ChunkKind.Slab ? SLAB_T + 0.05 : 0.05;
      return Math.abs(a.x - o.x) <= a.hx + o.hx + 0.25 && Math.abs(a.y - o.y) <= a.hy + o.hy + gap && Math.abs(a.z - o.z) <= a.hz + o.hz + 0.25;
    };
    for (const b of def.buildings) {
      for (let i = b.first; i < b.first + b.count; i++) {
        for (let j = i + 1; j < b.first + b.count; j++) {
          if (touch(def.chunks[i]!, def.chunks[j]!)) {
            block.neighbors[i]!.push(j);
            block.neighbors[j]!.push(i);
          }
        }
      }
    }
  }

  unload(key: number) {
    const block = this.loaded.get(key);
    if (!block) return;
    for (const collider of block.colliders) {
      if (!collider) continue;
      this.ctx.registry.delete(collider.handle);
      this.ctx.world.removeCollider(collider, false);
    }
    this.loaded.delete(key);
  }

  chunk(id: number): ChunkDef | null {
    return this.loaded.get(blockOf(id))?.def.chunks[localIndex(id)] ?? null;
  }

  isAlive(id: number): boolean {
    const block = this.loaded.get(blockOf(id));
    if (block) return block.alive[localIndex(id)] === 1;
    return !this.destroyed.get(blockOf(id))?.has(localIndex(id));
  }

  private remove(id: number): ChunkDef | null {
    const block = this.loaded.get(blockOf(id));
    const local = localIndex(id);
    const collider = block?.colliders[local];
    if (!block || !collider) return null;
    this.ctx.registry.delete(collider.handle);
    this.ctx.world.removeCollider(collider, true);
    block.colliders[local] = null;
    block.alive[local] = 0;
    const key = block.def.key;
    const set = this.destroyed.get(key) ?? new Set<number>();
    this.destroyed.set(key, set.add(local));
    const list = this.broken.get(key) ?? [];
    this.broken.set(key, list);
    list.push(local);
    return block.def.chunks[local]!;
  }

  damage(id: number, amount: number, velocity: Vec3): boolean {
    const block = this.loaded.get(blockOf(id));
    const local = localIndex(id);
    if (!block || !block.alive[local]) return false;
    block.hp[local]! -= amount;
    if (block.hp[local]! > 0) {
      const c = block.def.chunks[local]!;
      this.ctx.events.push({ t: 'fx', kind: 'dust', x: c.x, y: c.y, z: c.z, s: 0.4 });
      return false;
    }
    this.breakChunk(id, velocity);
    return true;
  }

  private breakChunk(id: number, velocity: Vec3) {
    const block = this.loaded.get(blockOf(id));
    const c = this.remove(id);
    if (!c || !block) return;
    this.dirty.add(`${block.def.key}:${c.building}`);
    const { rng, events } = this.ctx;
    if (c.kind === ChunkKind.Glass) {
      events.push({ t: 'fx', kind: 'glass', x: c.x, y: c.y, z: c.z, s: 1 });
      return;
    }
    events.push({ t: 'fx', kind: 'dust', x: c.x, y: c.y, z: c.z, s: 1 });
    if (this.debrisBudget <= 0) return;
    const color = c.kind === ChunkKind.Slab ? SLAB_COLOR : block.def.buildings[c.building]!.color;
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
        this.debris.spawn(color, pos, half, {
          x: velocity.x + rng.range(-1.5, 1.5), y: velocity.y + rng.range(-0.5, 2), z: velocity.z + rng.range(-1.5, 1.5),
        });
      }
    }
  }

  private findUnstable(block: Loaded, b: BuildingDef) {
    const chunks = block.def.chunks;
    const { alive, neighbors } = block;
    const end = b.first + b.count;
    const supported = new Set<number>();
    const stack: number[] = [];
    const total = new Array<number>(b.levels).fill(0);
    const standing = new Array<number>(b.levels).fill(0);
    for (let id = b.first; id < end; id++) {
      const c = chunks[id]!;
      if (c.kind === ChunkKind.Wall) {
        total[c.level]!++;
        if (alive[id]) standing[c.level]!++;
      }
      if (alive[id] && c.kind !== ChunkKind.Glass && c.y - c.hy < 0.05) {
        supported.add(id);
        stack.push(id);
      }
    }
    while (stack.length) {
      for (const n of neighbors[stack.pop()!]!) {
        if (!alive[n] || supported.has(n)) continue;
        supported.add(n);
        if (chunks[n]!.kind !== ChunkKind.Glass) stack.push(n);
      }
    }
    // Lajes não se sustentam em cadeia: precisam de parede no próprio andar,
    // ou de uma laje vizinha que tenha.
    const onWall = new Set<number>();
    for (let id = b.first; id < end; id++) {
      const c = chunks[id]!;
      if (c.kind !== ChunkKind.Slab || !supported.has(id)) continue;
      const held = neighbors[id]!.some((n) => {
        const o = chunks[n]!;
        return o.kind === ChunkKind.Wall && o.level === c.level && supported.has(n);
      });
      if (held) onWall.add(id);
    }
    for (let id = b.first; id < end; id++) {
      if (chunks[id]!.kind !== ChunkKind.Slab || onWall.has(id)) continue;
      if (!neighbors[id]!.some((n) => onWall.has(n) && chunks[n]!.level === chunks[id]!.level)) supported.delete(id);
    }
    let weak = Infinity;
    for (let l = 0; l < b.levels; l++) {
      if (total[l]! > 0 && standing[l]! / total[l]! < COLLAPSE_RATIO) { weak = l; break; }
    }
    const falling: number[] = [];
    for (let id = b.first; id < end; id++) {
      const global = chunkId(block.def.key, id);
      if (!alive[id] || this.queued.has(global)) continue;
      const c = chunks[id]!;
      const crushed = c.level > weak || (c.level === weak && c.kind === ChunkKind.Slab);
      if (!supported.has(id) || crushed) falling.push(global);
    }
    if (!falling.length) return;
    falling.sort((a, z) => chunks[localIndex(a)]!.y - chunks[localIndex(z)]!.y);
    for (const id of falling) this.queued.add(id);
    this.fallQueue.push(...falling);
    if (falling.length > 6) this.onCollapse({ x: b.x, y: 2, z: b.z }, falling.length);
  }

  update() {
    this.debrisBudget = 48;
    for (const entry of this.dirty) {
      const [key, building] = entry.split(':').map(Number) as [number, number];
      const block = this.loaded.get(key);
      if (block) this.findUnstable(block, block.def.buildings[building]!);
    }
    this.dirty.clear();
    for (const id of this.fallQueue.splice(0, FALLS_PER_STEP)) {
      this.queued.delete(id);
      this.breakChunk(id, { x: 0, y: -2, z: 0 });
    }
  }

  takeBroken(): [number, number[]][] {
    const out = [...this.broken];
    this.broken.clear();
    return out;
  }
}
