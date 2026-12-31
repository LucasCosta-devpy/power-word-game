/**
 * Prédios destrutíveis, carregados por quarteirão. Cada módulo (parede, vidro,
 * laje) tem colisor próprio e resistência. Ao quebrar, vira escombro físico.
 * Módulos sem caminho de apoio até o chão, ou acima de um andar muito
 * danificado, desabam. O que foi destruído é lembrado após descarregar.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import { SLAB_T } from '../shared/constants';
import { clamp, type Vec3 } from '../shared/math';
import { ChunkKind, type BlockDef, type BuildingDef, type ChunkDef } from '../shared/worldgen';
import { GROUPS, type SimContext } from './context';
import type { DebrisPool } from './debris';

export const STRENGTH: Record<ChunkKind, number> = { [ChunkKind.Wall]: 6, [ChunkKind.Glass]: 1, [ChunkKind.Slab]: 9 };
/** Fração mínima de paredes estruturais para um andar sustentar o que está acima. */
const COLLAPSE_RATIO = 0.4;
const FALLS_PER_STEP = 14;
const SLAB_COLOR = 0xaaa59a;
const CONCRETE = 0x9b968d;
const BRICK = 0xa35a3f;
const GLASS = 0x9cc4d6;
/** Pedaços novos por passo da simulação. */
const DEBRIS_PER_STEP = 90;

/** Identificador global: quarteirão e índice local. */
export const chunkId = (block: number, local: number) => block * 4096 + local;
const blockOf = (id: number) => Math.floor(id / 4096);
export const localIndex = (id: number) => id % 4096;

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

  /** Um pedreiro repõe uma peça: ela volta a ter colisor e resistência. */
  restore(key: number, local: number): boolean {
    const block = this.loaded.get(key);
    if (!block || block.alive[local]) return false;
    const { R, world, registry } = this.ctx;
    const c = block.def.chunks[local]!;
    const collider = world.createCollider(R.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z).setCollisionGroups(GROUPS.static));
    block.colliders[local] = collider;
    block.alive[local] = 1;
    block.hp[local] = STRENGTH[c.kind];
    registry.set(collider.handle, { type: 'chunk', i: chunkId(key, local) });
    this.destroyed.get(key)?.delete(local);
    return true;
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
    const { events } = this.ctx;
    if (c.kind === ChunkKind.Glass) {
      events.push({ t: 'fx', kind: 'glass', x: c.x, y: c.y, z: c.z, s: 1 });
      return;
    }
    events.push({ t: 'fx', kind: 'dust', x: c.x, y: c.y, z: c.z, s: 1 });
    this.shatter(c, block.def.buildings[c.building]!.color, velocity);
  }

  /** Parte a peça numa grade de cortes tortos: muitos pedaços de tamanhos diferentes. */
  private shatter(c: ChunkDef, facade: number, velocity: Vec3) {
    const { rng } = this.ctx;
    const slab = c.kind === ChunkKind.Slab;
    const alongX = c.hx >= c.hz;
    // u e v são os dois lados largos da peça; o terceiro é a espessura.
    const u = slab || alongX ? c.hx : c.hz;
    const v = slab ? c.hz : c.hy;
    const cuts = (half: number, size: number) => {
      const n = clamp(Math.round((half * 2) / size), 2, 5);
      const out = [-half];
      for (let i = 1; i < n; i++) out.push(-half + ((i + rng.range(-0.3, 0.3)) * half * 2) / n);
      out.push(half);
      return out;
    };
    const across = cuts(u, slab ? 2 : 1);
    for (let i = 0; i < across.length - 1; i++) {
      // Cada coluna tem os próprios cortes, para as juntas não se alinharem.
      const up = cuts(v, slab ? 2 : 0.85);
      for (let k = 0; k < up.length - 1; k++) {
        if (this.debrisBudget <= 0) return;
        this.debrisBudget--;
        const [hu, mu] = [(across[i + 1]! - across[i]!) / 2, (across[i + 1]! + across[i]!) / 2];
        const [hv, mv] = [(up[k + 1]! - up[k]!) / 2, (up[k + 1]! + up[k]!) / 2];
        const half = slab ? { x: hu, y: c.hy, z: hv } : alongX ? { x: hu, y: hv, z: c.hz } : { x: c.hx, y: hv, z: hu };
        const pos = slab ? { x: c.x + mu, y: c.y, z: c.z + mv } : alongX ? { x: c.x + mu, y: c.y + mv, z: c.z } : { x: c.x, y: c.y + mv, z: c.z + mu };
        // Por dentro a parede é de concreto e tijolo, não da cor da fachada.
        const tone = rng.next();
        const skin = c.kind === ChunkKind.Glass && tone < 0.45 ? GLASS : facade;
        const color = slab ? SLAB_COLOR : tone < 0.62 ? skin : tone < 0.86 ? CONCRETE : BRICK;
        this.debris.spawn(color, pos, half, {
          x: velocity.x + rng.range(-2.5, 2.5), y: velocity.y + rng.range(-1, 2.5), z: velocity.z + rng.range(-2.5, 2.5),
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
    this.debrisBudget = DEBRIS_PER_STEP;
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
