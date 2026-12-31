/**
 * Miudezas da destruição, só visuais: lascas, cacos de vidro e vergalhões que
 * caem, e as bordas dentadas em volta do buraco. Os pedaços grandes, com
 * colisão, vêm da simulação. Tudo em pools de tamanho fixo.
 */
import * as THREE from 'three';
import { ChunkKind, type ChunkDef } from '../shared/worldgen';

const GRAVITY = 12;
/** Mais longe que isto a quebra não solta lascas. */
const RANGE = 110;
/** Peças quebradas no mesmo quadro que ainda ganham lascas. */
const PER_EVENT = 40;

const CONCRETE = 0x9b968d;
const PLASTER = 0xc9c3b6;
const BRICK = 0xa35a3f;
const STEEL = 0x6b4a3a;
const GLASS = 0xbfe3f2;

/** O que o mundo visível informa sobre as peças de um quarteirão. */
export interface Structure {
  piece(key: number, id: number): { c: ChunkDef; color: number } | null;
  solidAt(key: number, building: number, x: number, y: number, z: number): boolean;
  /** Fração do prédio ainda de pé. */
  standing(key: number, building: number): number;
  footprint(key: number, building: number): { x: number; z: number; w: number; d: number; levels: number; color: number } | null;
}

interface Bit {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  size: THREE.Vector3;
  life: number;
  color: number;
}

/** Dente preso à borda do buraco; some se a peça que o segura cair. */
interface Tooth {
  pos: THREE.Vector3;
  rot: THREE.Euler;
  size: THREE.Vector3;
  color: number;
  key: number;
  support: THREE.Vector3;
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

const bit = (): Bit => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3(), size: new THREE.Vector3(), life: 0, color: 0 });

/** Caixa amassada: cada canto puxado para um lado. */
function jagged(seed: number) {
  const g = new THREE.BoxGeometry(2, 2, 2).toNonIndexed();
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const n = 0.55 + 0.6 * Math.abs(Math.sin(x * 12.9 + y * 78.2 + z * 37.7 + seed));
    p.setXYZ(i, x * n, y * n, z * n);
  }
  g.computeVertexNormals();
  return g;
}

class Pool {
  private bits: Bit[];
  private cursor = 0;
  private mesh: THREE.InstancedMesh;
  private matrix = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private tint = new THREE.Color();

  constructor(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material, max: number) {
    this.bits = Array.from({ length: max }, bit);
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.setColorAt(0, this.tint.set(0xffffff));
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }

  next() {
    const b = this.bits[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.bits.length;
    return b;
  }

  update(dt: number) {
    let n = 0;
    for (const b of this.bits) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.vel.lengthSq() > 0) {
        b.vel.y -= GRAVITY * dt;
        b.pos.addScaledVector(b.vel, dt);
        b.rot.x += b.spin.x * dt;
        b.rot.y += b.spin.y * dt;
        b.rot.z += b.spin.z * dt;
        const floor = Math.min(b.size.x, b.size.y, b.size.z);
        if (b.pos.y < floor) {
          b.pos.y = floor;
          b.vel.y *= -0.3;
          b.vel.x *= 0.55;
          b.vel.z *= 0.55;
          b.spin.multiplyScalar(0.5);
          // Parou: fica deitado até sumir.
          if (b.vel.lengthSq() < 1.2) {
            b.vel.set(0, 0, 0);
            b.rot.x = 0;
            b.rot.z = 0;
          }
        }
      }
      const fade = Math.min(1, b.life);
      this.matrix.compose(b.pos, this.q.setFromEuler(b.rot), this.s.copy(b.size).multiplyScalar(fade));
      this.mesh.setMatrixAt(n, this.matrix);
      this.mesh.setColorAt(n, this.tint.setHex(b.color));
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

export class Rubble {
  private chips: Pool;
  private shards: Pool;
  private rods: Pool;
  private teeth: Tooth[] = [];
  private teethMesh: THREE.InstancedMesh;
  private dirty = false;
  private static readonly MAX_TEETH = 900;
  /** Montes que ficam no lugar de um prédio derrubado. */
  private heap: THREE.InstancedMesh;
  /** Prédio → posições usadas pelo monte dele. */
  private heaped = new Map<string, number[]>();
  private cursor = 0;
  private static readonly MAX_HEAP = 6000;

  constructor(scene: THREE.Scene) {
    const stone = new THREE.MeshLambertMaterial({ flatShading: true });
    const glass = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false, emissive: 0x24414d });
    const shard = new THREE.CircleGeometry(1, 3);
    this.chips = new Pool(scene, jagged(1), stone, 900);
    this.shards = new Pool(scene, shard, glass, 450);
    this.rods = new Pool(scene, new THREE.BoxGeometry(2, 2, 2), stone, 200);
    this.teethMesh = new THREE.InstancedMesh(jagged(4), stone, Rubble.MAX_TEETH);
    this.teethMesh.setColorAt(0, new THREE.Color(0xffffff));
    this.teethMesh.count = 0;
    this.teethMesh.frustumCulled = false;
    this.teethMesh.castShadow = false;
    this.teethMesh.receiveShadow = true;
    scene.add(this.teethMesh);
    this.heap = new THREE.InstancedMesh(jagged(7), stone, Rubble.MAX_HEAP);
    this.heap.setColorAt(0, new THREE.Color(0xffffff));
    this.heap.count = 0;
    this.heap.frustumCulled = false;
    this.heap.receiveShadow = true;
    scene.add(this.heap);
  }

  /** Entulho espalhado sobre o terreno, mais alto no meio. */
  private pile(at: { x: number; z: number; w: number; d: number; levels: number; color: number }) {
    const used: number[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const size = new THREE.Vector3();
    const tint = new THREE.Color();
    const height = Math.min(2.6, 0.3 + at.levels * 0.14);
    for (let i = Math.round(Math.min(110, Math.max(24, (at.w * at.d) / 3))); i > 0; i--) {
      const [u, v] = [rand(-0.6, 0.6), rand(-0.6, 0.6)];
      const peak = Math.max(0, 1 - Math.hypot(u, v) * 1.6);
      const rod = Math.random() < 0.08;
      pos.set(at.x + u * at.w, rand(0.05, 0.2) + Math.random() * peak * height, at.z + v * at.d);
      q.setFromEuler(new THREE.Euler(rand(-0.6, 0.6), rand(0, 6.3), rand(-0.6, 0.6)));
      const s = rand(0.2, 0.95);
      if (rod) size.set(0.03, rand(0.5, 1.4), 0.03);
      else size.set(s * rand(0.7, 1.5), s * rand(0.25, 0.7), s * rand(0.7, 1.3));
      const slot = this.cursor % Rubble.MAX_HEAP;
      this.cursor++;
      used.push(slot);
      this.heap.setMatrixAt(slot, m.compose(pos, q, size));
      this.heap.setColorAt(slot, tint.setHex(rod ? STEEL : pick([CONCRETE, CONCRETE, PLASTER, BRICK, at.color, at.color])));
    }
    this.heap.count = Math.min(this.cursor, Rubble.MAX_HEAP);
    this.heap.instanceMatrix.needsUpdate = true;
    this.heap.instanceColor!.needsUpdate = true;
    return used;
  }

  /** Os pedreiros repuseram peças: somem os dentes e o monte do prédio. */
  clear(world: Structure, key: number, ids: number[]) {
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const id of ids) {
      const found = world.piece(key, id);
      if (!found) continue;
      const { c } = found;
      const before = this.teeth.length;
      this.teeth = this.teeth.filter((t) => t.key !== key || Math.abs(t.support.x - c.x) > c.hx * 2 + 0.05 || Math.abs(t.support.y - c.y) > c.hy * 2 + 0.05 || Math.abs(t.support.z - c.z) > c.hz * 2 + 0.05);
      if (this.teeth.length !== before) this.dirty = true;
      const building = `${key}:${c.building}`;
      for (const slot of this.heaped.get(building) ?? []) this.heap.setMatrixAt(slot, none);
      if (this.heaped.delete(building)) this.heap.instanceMatrix.needsUpdate = true;
    }
  }

  /** Reage a peças que acabaram de quebrar. */
  burst(world: Structure, key: number, ids: number[], focus: THREE.Vector3) {
    const fresh: { c: ChunkDef; color: number }[] = [];
    for (const id of ids) {
      const found = world.piece(key, id);
      if (found) fresh.push(found);
    }
    // Primeiro saem os dentes que estavam presos no que caiu agora.
    for (const { c } of fresh) {
      const before = this.teeth.length;
      this.teeth = this.teeth.filter((t) => t.key !== key || Math.abs(t.support.x - c.x) > c.hx + 0.05 || Math.abs(t.support.y - c.y) > c.hy + 0.05 || Math.abs(t.support.z - c.z) > c.hz + 0.05);
      if (this.teeth.length !== before) this.dirty = true;
    }
    for (const building of new Set(fresh.map((f) => f.c.building))) {
      const id = `${key}:${building}`;
      if (this.heaped.has(id) || world.standing(key, building) > 0.55) continue;
      const at = world.footprint(key, building);
      if (!at) continue;
      this.heaped.set(id, this.pile(at));
    }
    let spent = 0;
    for (const { c, color } of fresh) {
      if (Math.hypot(c.x - focus.x, c.y - focus.y, c.z - focus.z) > RANGE || spent++ >= PER_EVENT) continue;
      this.spray(c, color);
      if (c.kind !== ChunkKind.Slab) this.frame(world, key, c, color);
    }
  }

  private spray(c: ChunkDef, facade: number) {
    const glass = c.kind === ChunkKind.Glass;
    const throwFrom = (b: Bit, speed: number) => {
      b.pos.set(c.x + rand(-c.hx, c.hx), c.y + rand(-c.hy, c.hy), c.z + rand(-c.hz, c.hz));
      b.vel.set(rand(-speed, speed), rand(-1, speed), rand(-speed, speed));
      b.rot.set(rand(0, 6.3), rand(0, 6.3), rand(0, 6.3));
      b.spin.set(rand(-9, 9), rand(-9, 9), rand(-9, 9));
      b.life = rand(5, 10);
      return b;
    };
    for (let i = glass ? 4 : 14; i > 0; i--) {
      const b = throwFrom(this.chips.next(), 4.5);
      const s = rand(0.04, 0.17);
      b.size.set(s * rand(0.7, 1.6), s * rand(0.5, 1), s * rand(0.7, 1.4));
      b.color = pick([CONCRETE, CONCRETE, PLASTER, BRICK, facade]);
    }
    if (glass) {
      for (let i = 0; i < 18; i++) {
        const b = throwFrom(this.shards.next(), 5);
        const s = rand(0.07, 0.24);
        b.size.set(s, s * rand(0.5, 1.8), s);
        b.color = GLASS;
      }
    } else if (Math.random() < 0.6) {
      const b = throwFrom(this.rods.next(), 3);
      b.size.set(0.025, rand(0.3, 0.8), 0.025);
      b.color = STEEL;
    }
  }

  /** Bordas irregulares e ferros à mostra onde o buraco encosta no que ficou. */
  private frame(world: Structure, key: number, c: ChunkDef, facade: number) {
    const alongX = c.face < 2;
    const half = alongX ? c.hx : c.hz;
    const thick = alongX ? c.hz : c.hx;
    const at = (u: number, y: number) => new THREE.Vector3(alongX ? c.x + u : c.x, y, alongX ? c.z : c.z + u);
    // [é lateral?, sentido]
    for (const [side, dir] of [[true, -1], [true, 1], [false, -1], [false, 1]] as const) {
      const edge = side ? half : c.hy;
      const length = side ? c.hy : half;
      const count = Math.max(3, Math.round(length * 2.4));
      for (let i = 0; i < count; i++) {
        const along = -length + ((i + rand(0.2, 0.8)) * length * 2) / count;
        const outside = dir * (edge + 0.3);
        const support = side ? at(outside, c.y + along) : at(along, c.y + outside);
        if (support.y < 0 || !world.solidAt(key, c.building, support.x, support.y, support.z)) continue;
        const depth = rand(0.06, 0.32);
        const width = rand(0.1, length / count + 0.12);
        const inside = dir * (edge - depth * 0.5);
        const pos = side ? at(inside, c.y + along) : at(along, c.y + inside);
        const [du, dy] = side ? [depth, width] : [width, depth];
        this.addTooth({
          pos, key, support,
          rot: new THREE.Euler(alongX ? 0 : rand(-0.3, 0.3), 0, alongX ? rand(-0.3, 0.3) : 0),
          size: new THREE.Vector3(alongX ? du : thick, dy, alongX ? thick : du),
          color: pick([CONCRETE, CONCRETE, PLASTER, BRICK, facade]),
        });
        if (Math.random() > 0.3) continue;
        const reach = rand(0.2, 0.55);
        const lean = rand(-0.5, 0.5);
        const tip = dir * (edge - reach);
        this.addTooth({
          pos: side ? at(tip, c.y + along + lean * reach) : at(along + lean * reach, c.y + tip), key, support,
          rot: new THREE.Euler(alongX ? 0 : side ? lean : -lean, 0, alongX ? (side ? lean : -lean) : 0),
          size: new THREE.Vector3(alongX && side ? reach : 0.022, side ? 0.022 : reach, !alongX && side ? reach : 0.022),
          color: STEEL,
        });
      }
    }
  }

  private addTooth(t: Tooth) {
    if (this.teeth.length >= Rubble.MAX_TEETH) this.teeth.shift();
    this.teeth.push(t);
    this.dirty = true;
  }

  private rebuild() {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const tint = new THREE.Color();
    this.teeth.forEach((t, i) => {
      this.teethMesh.setMatrixAt(i, m.compose(t.pos, q.setFromEuler(t.rot), t.size));
      this.teethMesh.setColorAt(i, tint.setHex(t.color));
    });
    this.teethMesh.count = this.teeth.length;
    this.teethMesh.instanceMatrix.needsUpdate = true;
    this.teethMesh.instanceColor!.needsUpdate = true;
    this.dirty = false;
  }

  update(dt: number) {
    this.chips.update(dt);
    this.shards.update(dt);
    this.rods.update(dt);
    if (this.dirty) this.rebuild();
  }
}
