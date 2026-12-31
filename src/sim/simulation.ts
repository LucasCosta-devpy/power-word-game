/**
 * Orquestra a simulação. Não depende de DOM nem de Three.js: roda no worker
 * e nos testes.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import { CITY_HALF, DT } from '../shared/constants';
import { distance, normalize, scale, sub, type Vec3 } from '../shared/math';
import {
  CAR_STRIDE, DEBRIS_STRIDE, EDGE_KEYS, H, PED_STRIDE, PROP_STRIDE, SAVE_VERSION, emptyInput, snapshotLayout,
  type InputState, type SaveData, type SimEvent,
} from '../shared/protocol';
import { createRng } from '../shared/rng';
import { generateWorld, type WorldDef } from '../shared/worldgen';
import { GROUPS, queryBall, type Rapier, type SimContext } from './context';
import { DebrisPool } from './debris';
import { Destruction } from './destruction';
import { Pedestrians } from './pedestrians';
import { Player } from './player';
import { Props } from './props';
import { Vehicles } from './vehicles';

const MAX_CRATERS = 60;

export class Simulation {
  readonly def: WorldDef;
  readonly ctx: SimContext;
  readonly debris: DebrisPool;
  readonly destruction: Destruction;
  readonly vehicles: Vehicles;
  readonly props: Props;
  readonly pedestrians: Pedestrians;
  readonly player: Player;
  private input: InputState = emptyInput();
  private craters: SaveData['craters'] = [];
  private restored: SimEvent[] = [];
  private stepCount = 0;
  stepMs = 0;

  private constructor(R: Rapier, world: RAPIER.World, def: WorldDef) {
    this.def = def;
    this.ctx = { R, world, def, rng: createRng(def.seed ^ 0x9e3779b9), registry: new Map(), events: [] };
    const ground = world.createCollider(R.ColliderDesc.cuboid(CITY_HALF + 120, 2, CITY_HALF + 120).setTranslation(0, -2, 0).setFriction(0.9).setCollisionGroups(GROUPS.static));
    this.ctx.registry.set(ground.handle, { type: 'ground', i: 0 });
    this.debris = new DebrisPool(this.ctx);
    this.destruction = new Destruction(this.ctx, this.debris);
    this.props = new Props(this.ctx);
    this.vehicles = new Vehicles(this.ctx);
    this.pedestrians = new Pedestrians(this.ctx);
    this.player = new Player(this.ctx, {
      debris: this.debris, vehicles: this.vehicles, props: this.props,
      impact: (c, r, p, d) => this.impact(c, r, p, d),
      shockwave: (c, r, p) => this.shockwave(c, r, p),
      sweep: (p, v, r) => this.sweep(p, v, r),
      notifyPower: (at, r) => this.pedestrians.notify(at, r, 'power'),
    }, def.spawn);
    this.destruction.onCollapse = (at, size) => {
      this.ctx.events.push({ t: 'fx', kind: 'collapse', x: at.x, y: at.y, z: at.z, s: Math.min(3, size / 30) });
      this.pedestrians.notify(at, 55, 'destruction');
    };
  }

  /** Constrói o mundo aos poucos, informando o progresso. */
  static async create(R: Rapier, seed: number, save: SaveData | null = null, onProgress: (v: number) => void | Promise<void> = () => {}): Promise<Simulation> {
    const def = generateWorld(seed);
    const world = new R.World({ x: 0, y: -20, z: 0 });
    world.timestep = DT;
    const sim = new Simulation(R, world, def);
    for (let i = 0; i < def.buildings.length; i++) {
      sim.destruction.addBuilding(def.buildings[i]!);
      if (i % 8 === 7) await onProgress((i + 1) / def.buildings.length);
    }
    if (save) sim.load(save);
    world.step();
    return sim;
  }

  setInput(next: InputState) {
    // Bordas se acumulam até serem consumidas por um passo.
    const pending = EDGE_KEYS.map((k) => this.input[k]);
    this.input = { ...next };
    EDGE_KEYS.forEach((k, i) => { this.input[k] ||= pending[i]!; });
  }

  /** Destrói o que estiver no caminho de algo muito rápido. */
  private sweep(pos: Vec3, vel: Vec3, radius: number): number {
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    const ahead = { x: pos.x + vel.x * DT * 1.6, y: pos.y + vel.y * DT * 1.6, z: pos.z + vel.z * DT * 1.6 };
    let broken = 0;
    for (const e of queryBall(this.ctx, ahead, radius)) {
      if (e.type === 'chunk') {
        if (this.destruction.damage(e.i, speed * 0.34, scale(vel, 0.3))) broken++;
      } else if (e.type === 'prop') this.props.topple(e.i, vel);
      else if (e.type === 'car' && !this.vehicles.list[e.i]!.held && this.vehicles.list[e.i]!.route) {
        this.vehicles.wake(e.i);
        const body = this.vehicles.list[e.i]!.body;
        body.applyImpulse(scale(vel, body.mass() * 0.5), true);
        this.vehicles.damage(e.i, speed * 0.6, pos);
      }
    }
    if (broken > 2) this.pedestrians.notify(ahead, 30, 'destruction');
    return broken;
  }

  /** Golpe concentrado em uma direção. */
  private impact(center: Vec3, radius: number, power: number, dir: Vec3) {
    let hits = 0;
    for (const e of queryBall(this.ctx, center, radius)) {
      if (e.type === 'chunk') {
        this.destruction.damage(e.i, power, scale(dir, power * 1.1));
        hits++;
      } else if (e.type === 'car') {
        const car = this.vehicles.list[e.i]!;
        if (car.held) continue;
        this.vehicles.wake(e.i);
        const m = car.body.mass();
        car.body.applyImpulseAtPoint({ x: dir.x * m * power, y: m * (dir.y * power + power * 0.35), z: dir.z * m * power }, center, true);
        car.prevVel = { ...car.body.linvel() };
        this.vehicles.damage(e.i, power * 3, center);
        hits++;
      } else if (e.type === 'debris') {
        const s = this.debris.slots[e.i]!;
        if (s.held) continue;
        const m = s.body.mass();
        s.body.setEnabled(true);
        s.body.applyImpulse({ x: dir.x * m * power * 1.5, y: m * (dir.y * power + 3), z: dir.z * m * power * 1.5 }, true);
        hits++;
      } else if (e.type === 'prop') {
        const p = this.props.list[e.i]!;
        if (p.fixed) this.props.topple(e.i, scale(dir, power * 2));
        else p.body!.applyImpulse(scale(dir, p.body!.mass() * power), true);
        hits++;
      }
    }
    this.pedestrians.list.forEach((p, i) => {
      if (Math.hypot(p.x - center.x, p.z - center.z) < radius && center.y < 3.5) this.pedestrians.knock(i, dir.x * power, dir.z * power);
    });
    this.ctx.events.push({ t: 'fx', kind: 'punch', x: center.x, y: center.y, z: center.z, s: hits ? radius : radius * 0.4 });
    if (hits) this.pedestrians.notify(center, 24 + radius * 4, 'destruction');
  }

  /** Onda radial: empurra, derruba e quebra o que estiver por perto. */
  shockwave(center: Vec3, radius: number, power: number, ignoreCar = -1) {
    const falloff = (at: Vec3) => Math.max(0, 1 - distance(center, at) / (radius * 1.25));
    const outward = (at: Vec3, strength: number): Vec3 => {
      const d = normalize({ x: at.x - center.x, y: 0, z: at.z - center.z });
      return { x: d.x * strength, y: strength * 0.55, z: d.z * strength };
    };
    for (const e of queryBall(this.ctx, center, radius)) {
      if (e.type === 'chunk') {
        const c = this.def.chunks[e.i]!;
        this.destruction.damage(e.i, power * (0.45 + falloff(c)), outward(c, power * 0.6));
      } else if (e.type === 'car') {
        const car = this.vehicles.list[e.i]!;
        if (car.held || e.i === ignoreCar) continue;
        this.vehicles.wake(e.i);
        const at = car.body.translation();
        const f = falloff(at) + 0.25;
        car.body.applyImpulse(scale(outward(at, power * f), car.body.mass()), true);
        this.vehicles.damage(e.i, power * f * 3, center);
        car.prevVel = { ...car.body.linvel() };
      } else if (e.type === 'debris') {
        const s = this.debris.slots[e.i]!;
        if (s.held) continue;
        s.body.setEnabled(true);
        const at = s.body.translation();
        s.body.applyImpulse(scale(outward(at, power * (falloff(at) + 0.2)), s.body.mass()), true);
      } else if (e.type === 'prop') {
        const p = this.props.list[e.i]!;
        const at = p.body ? p.body.translation() : { x: p.def.x, y: 1, z: p.def.z };
        if (p.fixed) this.props.topple(e.i, outward(at, power * 1.5));
        else p.body!.applyImpulse(scale(outward(at, power * 0.6), p.body!.mass()), true);
      }
    }
    this.pedestrians.list.forEach((p, i) => {
      const d = Math.hypot(p.x - center.x, p.z - center.z);
      if (d < radius && center.y < 4) {
        const n = d > 0.01 ? { x: (p.x - center.x) / d, z: (p.z - center.z) / d } : { x: 1, z: 0 };
        this.pedestrians.knock(i, n.x * power * 0.6, n.z * power * 0.6);
      }
    });
    this.pedestrians.notify(center, radius * 4 + 10, 'destruction');
    this.ctx.events.push({ t: 'fx', kind: 'shockwave', x: center.x, y: center.y, z: center.z, s: radius });
    // Só marca o chão quando a onda nasce junto dele.
    if (center.y < 1) {
      const crater = { x: center.x, z: center.z, s: radius * 0.32 };
      this.craters.push(crater);
      if (this.craters.length > MAX_CRATERS) this.craters.shift();
      this.ctx.events.push({ t: 'fx', kind: 'crater', x: crater.x, y: 0, z: crater.z, s: crater.s });
    }
  }

  explode(center: Vec3, radius: number, ignoreCar = -1) {
    this.shockwave(center, radius, 15, ignoreCar);
    this.ctx.events.push({ t: 'fx', kind: 'explosion', x: center.x, y: center.y, z: center.z, s: radius });
    const d = distance(center, this.player.pos);
    if (d < radius * 1.3) this.player.hurt(34 * (1 - d / (radius * 1.3)) + 4);
    this.pedestrians.notify(center, 60, 'explosion');
  }

  /** Objetos rápidos quebram paredes antes de o motor resolver a colisão. */
  private sweepProjectiles() {
    const hazards: { x: number; y: number; z: number; vx: number; vz: number; r: number }[] = [];
    const check = (body: RAPIER.RigidBody, radius: number, destroys = true) => {
      const v = body.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      if (speed < 5) return;
      const p = body.translation();
      hazards.push({ x: p.x, y: p.y, z: p.z, vx: v.x, vz: v.z, r: radius });
      if (destroys && speed > 17) this.sweep(p, v, radius);
    };
    for (const car of this.vehicles.list) if (!car.route && !car.held && !car.body.isSleeping()) check(car.body, car.half.z);
    for (const s of this.debris.slots) {
      if (s.chunk < 0 || s.held || !s.body.isEnabled() || s.body.isSleeping()) continue;
      const radius = Math.max(s.hx, s.hz, s.hy) + 0.2;
      // Só o que foi arremessado destrói; senão um golpe vira reação em cadeia.
      check(s.body, radius, s.projectile);
      const v = s.body.linvel();
      if (s.projectile && Math.hypot(v.x, v.y, v.z) < 8) s.projectile = false;
    }
    return hazards;
  }

  step() {
    const start = performance.now();
    this.stepCount++;
    this.player.update(this.input, DT);
    for (const k of EDGE_KEYS) this.input[k] = false;
    this.vehicles.update(DT, this.stepCount, {
      playerPos: this.player.pos,
      pedestrianNear: (x, z, r) => this.pedestrians.near(x, z, r),
      explode: (at, r, ignore) => this.explode(at, r, ignore),
    });
    const hazards = this.sweepProjectiles();
    this.pedestrians.update(DT, this.stepCount, this.player.pos, hazards);
    this.destruction.update();
    if (this.stepCount % 30 === 0) this.debris.updateAdaptive(this.player.pos);
    this.ctx.world.step();
    this.vehicles.postStep(DT);
    this.stepMs = this.stepMs * 0.9 + (performance.now() - start) * 0.1;
  }

  takeEvents(): SimEvent[] {
    const events = this.restored.concat(this.ctx.events);
    this.restored = [];
    this.ctx.events.length = 0;
    const broken = this.destruction.takeBroken();
    if (broken.length) events.unshift({ t: 'broken', ids: broken });
    return events;
  }

  get layout() {
    return snapshotLayout(this.vehicles.list.length, this.pedestrians.list.length, this.props.list.length);
  }

  writeSnapshot(out: Float32Array) {
    const { carsAt, pedsAt, propsAt, debrisAt } = this.layout;
    const p = this.player;
    out[H.simMs] = this.stepMs;
    out[H.px] = p.pos.x; out[H.py] = p.pos.y; out[H.pz] = p.pos.z;
    out[H.vx] = p.vel.x; out[H.vy] = p.vel.y; out[H.vz] = p.vel.z;
    out[H.yaw] = p.yaw;
    out[H.mode] = p.mode;
    out[H.health] = p.health;
    out[H.energy] = p.energy;
    out[H.holding] = p.holding ? 1 : 0;
    out[H.charge] = p.charge;
    out[H.punch] = p.punchAnim;
    out[H.hint] = p.hint;
    out[H.debris] = this.debris.active;
    out[H.step] = this.stepCount;

    this.vehicles.list.forEach((c, i) => {
      const at = carsAt + i * CAR_STRIDE;
      const t = c.body.translation();
      const q = c.body.rotation();
      out[at] = t.x; out[at + 1] = t.y; out[at + 2] = t.z;
      out[at + 3] = q.x; out[at + 4] = q.y; out[at + 5] = q.z; out[at + 6] = q.w;
      out[at + 7] = c.health;
      out[at + 8] = c.exploded ? 1 : 0;
    });
    this.pedestrians.list.forEach((ped, i) => {
      const at = pedsAt + i * PED_STRIDE;
      out[at] = ped.x; out[at + 1] = 0; out[at + 2] = ped.z;
      out[at + 3] = ped.yaw;
      out[at + 4] = ped.state;
    });
    this.props.list.forEach((prop, i) => {
      const at = propsAt + i * PROP_STRIDE;
      out[at] = prop.body ? 1 : 0;
      if (!prop.body) return;
      const t = prop.body.translation();
      const q = prop.body.rotation();
      out[at + 1] = t.x; out[at + 2] = t.y; out[at + 3] = t.z;
      out[at + 4] = q.x; out[at + 5] = q.y; out[at + 6] = q.z; out[at + 7] = q.w;
    });
    this.debris.slots.forEach((s, i) => {
      const at = debrisAt + i * DEBRIS_STRIDE;
      out[at] = s.chunk;
      if (s.chunk < 0) return;
      const t = s.body.translation();
      const q = s.body.rotation();
      out[at + 1] = t.x; out[at + 2] = t.y; out[at + 3] = t.z;
      out[at + 4] = q.x; out[at + 5] = q.y; out[at + 6] = q.z; out[at + 7] = q.w;
      out[at + 8] = s.hx; out[at + 9] = s.hy; out[at + 10] = s.hz;
    });
  }

  serialize(): SaveData {
    const p = this.player;
    return {
      version: SAVE_VERSION,
      seed: this.def.seed,
      savedAt: Date.now(),
      player: { ...p.pos, health: p.health, flying: p.mode === 2 },
      broken: this.destruction.destroyedIds(),
      cars: this.vehicles.list.flatMap((c, i) => {
        if (c.route) return [];
        const t = c.body.translation();
        const q = c.body.rotation();
        return [{ i, x: t.x, y: t.y, z: t.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w, health: c.health, exploded: c.exploded }];
      }),
      props: this.props.list.flatMap((prop, i) => (prop.body ? [i] : [])),
      craters: this.craters.map((c) => ({ ...c })),
      rubble: this.debris.slots.flatMap((d) => {
        if (d.chunk < 0 || d.held) return [];
        const t = d.body.translation();
        const q = d.body.rotation();
        return [[d.chunk, t.x, t.y, t.z, q.x, q.y, q.z, q.w, d.hx, d.hy, d.hz]];
      }),
    };
  }

  private load(save: SaveData) {
    for (const id of save.broken) if (id >= 0 && id < this.def.chunks.length) this.destruction.removeSilently(id);
    for (const c of save.cars) {
      const car = this.vehicles.list[c.i];
      if (!car) continue;
      this.vehicles.wake(c.i);
      car.body.setTranslation({ x: c.x, y: c.y, z: c.z }, true);
      car.body.setRotation({ x: c.qx, y: c.qy, z: c.qz, w: c.qw }, true);
      car.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      car.prevVel = { x: 0, y: 0, z: 0 };
      car.health = c.health;
      car.exploded = c.exploded;
      if (c.exploded) this.restored.push({ t: 'burnt', car: c.i });
    }
    for (const r of save.rubble ?? []) {
      const [chunk, x, y, z, qx, qy, qz, qw, hx, hy, hz] = r as number[];
      if (r.length !== 11 || !r.every(Number.isFinite) || !this.def.chunks[chunk!]) continue;
      const slot = this.debris.spawn(chunk!, { x: x!, y: y!, z: z! }, { x: hx!, y: hy!, z: hz! }, { x: 0, y: 0, z: 0 }, { x: qx!, y: qy!, z: qz!, w: qw! });
      const body = this.debris.slots[slot]!.body;
      body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      body.sleep();
    }
    for (const i of save.props) {
      if (!this.props.list[i]) continue;
      const prop = this.props.topple(i);
      // Recoloca deitado no local de origem.
      prop.body!.setTranslation({ x: prop.def.x + 1.5, y: 0.35, z: prop.def.z }, true);
      prop.body!.setRotation({ x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 }, true);
      prop.body!.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    this.craters = save.craters.slice(-MAX_CRATERS);
    for (const c of this.craters) this.restored.push({ t: 'fx', kind: 'crater', x: c.x, y: 0, z: c.z, s: c.s });
    const at = sub(save.player, { x: 0, y: 0, z: 0 });
    this.player.teleport({ x: at.x, y: at.y + 0.1, z: at.z });
    this.player.health = save.player.health;
    if (save.player.flying) this.player.mode = 2;
  }
}
