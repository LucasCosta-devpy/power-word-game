/**
 * Veículos num conjunto de vagas. No trânsito são cinemáticos (baratos e
 * previsíveis); atingidos ou levantados viram corpos dinâmicos, amassam e
 * explodem. O trânsito nasce e some em volta do jogador.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import { MAX_CARS, PITCH, ROAD, blockIndex, roadCoord } from '../shared/constants';
import { distance, lerpAngle, normalize, sub, yawQuat, type Quat, type Vec3 } from '../shared/math';
import type { SavedCar } from '../shared/protocol';
import { THEMES } from '../shared/themes';
import { CarType, PAINTS, TRAFFIC_MIX, VEHICLES } from '../shared/vehicles';
import { DIRS, LANE, isCity, segment, themeAt, type BlockDef } from '../shared/worldgen';
import { GROUPS, queryBall, queryBox, type SimContext } from './context';

interface Route {
  ix: number; iz: number; dir: number;
  path: { x: number; z: number }[];
  speed: number;
  blocked: number;
  ignoreCars: number;
  horn: number;
  /** Ônibus parado no ponto, e o último atendido. */
  dwell?: number;
  served?: number;
  /** Cruzamentos que ainda deve seguir em frente. */
  straight?: number;
}

export interface Car {
  uid: number;
  type: CarType;
  color: number;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  half: { x: number; y: number; z: number };
  route: Route | null;
  yaw: number;
  health: number;
  exploded: boolean;
  fuse: number;
  held: boolean;
  prevVel: Vec3;
  speed: number;
  rider: boolean;
  /** Vaga de estacionamento de origem, se houver. */
  spot: number | null;
  disturbed: boolean;
  /** Arremessado pelo herói: fere quem atingir. */
  missile?: boolean;
}

export function rotateByQuat(v: Vec3, q: Quat): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + q.y * tz - q.z * ty,
    y: v.y + q.w * ty + q.z * tx - q.x * tz,
    z: v.z + q.w * tz + q.x * ty - q.y * tx,
  };
}

export interface TrafficWorld {
  playerPos: Vec3;
  pedestrianNear(x: number, z: number, radius: number): boolean;
  busStop(x: number, z: number): number | null;
  busArrived(stop: number, x: number, z: number): void;
  explode(at: Vec3, radius: number, ignoreCar: number): void;
  riderThrown(x: number, z: number): void;
}

const DESPAWN = 230;
export const spotId = (block: number, index: number) => block * 8 + index;

export class Vehicles {
  readonly slots: (Car | null)[] = new Array(MAX_CARS).fill(null);
  /** Carros que o jogador moveu e estão longe demais para existir. */
  private wrecks: SavedCar[] = [];
  /** Vagas cujo carro já foi retirado. */
  readonly taken = new Set<number>();
  private nextUid = 1;

  constructor(private ctx: SimContext) {}

  get list(): Car[] {
    return this.slots.filter((c): c is Car => c !== null);
  }

  private create(type: CarType, color: number, x: number, y: number, z: number, rotation: Quat, traffic: boolean): number {
    const slot = this.slots.indexOf(null);
    if (slot < 0) return -1;
    const { R, world, registry } = this.ctx;
    const { half, mass } = VEHICLES[type];
    const desc = (traffic ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic()).setTranslation(x, y, z).setRotation(rotation);
    const body = world.createRigidBody(desc);
    const collider = world.createCollider(
      R.ColliderDesc.cuboid(half.x, half.y, half.z).setDensity(mass / (8 * half.x * half.y * half.z)).setFriction(0.7).setRestitution(0.1).setCollisionGroups(GROUPS.dynamic),
      body,
    );
    registry.set(collider.handle, { type: 'car', i: slot });
    this.slots[slot] = {
      uid: this.nextUid++, type, color, body, collider, half, route: null, yaw: 2 * Math.atan2(rotation.y, rotation.w),
      health: 100, exploded: false, fuse: -1, held: false, prevVel: { x: 0, y: 0, z: 0 }, speed: 0, rider: false, spot: null, disturbed: false,
    };
    return slot;
  }

  private remove(slot: number) {
    const car = this.slots[slot];
    if (!car) return;
    this.ctx.registry.delete(car.collider.handle);
    this.ctx.world.removeRigidBody(car.body);
    this.slots[slot] = null;
  }

  private save(car: Car): SavedCar {
    const t = car.body.translation();
    const q = car.body.rotation();
    return { type: car.type, color: car.color, x: t.x, y: t.y, z: t.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w, health: car.health, exploded: car.exploded };
  }

  private restore(s: SavedCar) {
    const slot = this.create(s.type, s.color, s.x, s.y, s.z, { x: s.qx, y: s.qy, z: s.qz, w: s.qw }, false);
    if (slot < 0) return false;
    const car = this.slots[slot]!;
    car.health = s.health;
    car.exploded = s.exploded;
    car.disturbed = true;
    car.body.sleep();
    return true;
  }

  savedCars(): SavedCar[] {
    return this.list.filter((c) => c.disturbed && !c.held).map((c) => this.save(c)).concat(this.wrecks).slice(0, 60);
  }

  loadSave(cars: SavedCar[], taken: number[]) {
    this.wrecks = cars.filter((c) => Object.values(c).every((v) => typeof v === 'boolean' || Number.isFinite(v)) && VEHICLES[c.type as CarType]);
    for (const id of taken) this.taken.add(id);
  }

  /** Cria os carros estacionados de um quarteirão que acabou de carregar. */
  loadBlock(def: BlockDef) {
    def.parked.forEach((p, index) => {
      const spot = spotId(def.key, index);
      if (this.taken.has(spot) || this.list.some((c) => c.spot === spot)) return;
      const slot = this.create(p.type, p.color, p.x, VEHICLES[p.type].half.y + 0.02, p.z, yawQuat(p.yaw), false);
      if (slot < 0) return;
      const car = this.slots[slot]!;
      car.spot = spot;
      car.yaw = p.yaw;
      car.body.sleep();
    });
    this.wrecks = this.wrecks.filter((w) => !(blockIndex(w.x) === def.i && blockIndex(w.z) === def.j && this.restore(w)));
  }

  /** Curva de Bézier do fim da faixa atual até o começo da próxima. */
  private planTurn(car: Car) {
    const r = car.route!;
    const { rng } = this.ctx;
    const options = [r.dir, r.dir, (r.dir + 1) % 4, (r.dir + 3) % 4].filter((d) => segment(r.ix, r.iz, d));
    let next = options.length ? rng.pick(options) : (r.dir + 2) % 4;
    if ((r.straight ?? 0) > 0 && options.includes(r.dir)) {
      r.straight!--;
      next = r.dir;
    }
    const [ax, az] = DIRS[r.dir]!;
    const [bx, bz] = DIRS[next]!;
    const cx = roadCoord(r.ix);
    const cz = roadCoord(r.iz);
    const start = { x: cx - (ax * ROAD) / 2 - az * LANE, z: cz - (az * ROAD) / 2 + ax * LANE };
    const end = { x: cx + (bx * ROAD) / 2 - bz * LANE, z: cz + (bz * ROAD) / 2 + bx * LANE };
    const turning = next % 2 !== r.dir % 2;
    const control = turning ? { x: cx - az * LANE - bz * LANE, z: cz + ax * LANE + bx * LANE } : { x: (start.x + end.x) / 2, z: (start.z + end.z) / 2 };
    r.path = [start];
    for (const t of [0.2, 0.4, 0.6, 0.8, 1]) {
      const u = 1 - t;
      r.path.push({ x: u * u * start.x + 2 * u * t * control.x + t * t * end.x, z: u * u * start.z + 2 * u * t * control.z + t * t * end.z });
    }
    r.dir = next;
    r.ix += bx;
    r.iz += bz;
  }

  /** Coloca um carro novo num trecho de rua próximo, fora do colo do jogador. */
  spawnTraffic(player: Vec3, min: number, max: number) {
    const { rng } = this.ctx;
    const pi = Math.round(player.x / 48);
    const pj = Math.round(player.z / 48);
    for (let attempt = 0; attempt < 12; attempt++) {
      const ix = pi + rng.int(-4, 4);
      const iz = pj + rng.int(-4, 4);
      const dir = rng.int(0, 3);
      if (!segment(ix, iz, dir)) continue;
      const [dx, dz] = DIRS[dir]!;
      const t = rng.range(0.3, 0.7);
      const x = roadCoord(ix) + dx * 48 * t - dz * LANE;
      const z = roadCoord(iz) + dz * 48 * t + dx * LANE;
      const d = Math.hypot(x - player.x, z - player.z);
      if (d < min || d > max) continue;
      if (this.list.some((c) => { const p = c.body.translation(); return Math.hypot(p.x - x, p.z - z) < 12; })) continue;
      let type = rng.pick(TRAFFIC_MIX);
      const theme = THEMES[themeAt(x, z)]!;
      const color = type === CarType.Taxi ? theme.taxi : type === CarType.Bus ? 0xf2a51f : rng.pick(PAINTS);
      if (!isCity(blockIndex(x), blockIndex(z)) && type === CarType.Taxi) type = CarType.Pickup;
      const yaw = Math.atan2(dx, dz);
      const slot = this.create(type, color, x, VEHICLES[type].half.y + 0.02, z, yawQuat(yaw), true);
      if (slot < 0) return false;
      const car = this.slots[slot]!;
      car.yaw = yaw;
      car.rider = type === CarType.Moto;
      car.route = { ix: ix + dx, iz: iz + dz, dir, path: [], speed: VEHICLES[type].speed * rng.range(0.85, 1.1), blocked: 0, ignoreCars: 0, horn: 0 };
      this.planTurn(car);
      return true;
    }
    return false;
  }

  /** Há um ônibus em serviço por perto deste ponto? */
  busNear(x: number, z: number, radius: number): boolean {
    return this.list.some((c) => c.type === CarType.Bus && c.route && Math.hypot(c.body.translation().x - x, c.body.translation().z - z) < radius);
  }

  /** Um ônibus vindo pela faixa do ponto, longe dos olhos se der. */
  spawnBus(x: number, stopZ: number, player: Vec3): boolean {
    const z = stopZ + (Math.hypot(player.x - x, player.z - stopZ) > 60 ? 16 : PITCH);
    if (this.list.some((c) => Math.hypot(c.body.translation().x - x, c.body.translation().z - z) < 12)) return false;
    const slot = this.create(CarType.Bus, 0xf2a51f, x, VEHICLES[CarType.Bus].half.y + 0.02, z, yawQuat(Math.PI), true);
    if (slot < 0) return false;
    const car = this.slots[slot]!;
    car.yaw = Math.PI;
    car.route = { ix: blockIndex(x), iz: blockIndex(z), dir: 3, path: [], speed: VEHICLES[CarType.Bus].speed, blocked: 0, ignoreCars: 0, horn: 0, straight: 1 };
    this.planTurn(car);
    return true;
  }

  /** Tira o carro do trânsito ou da vaga e o entrega à física. */
  wake(i: number, traffic?: TrafficWorld) {
    const car = this.slots[i];
    if (!car) return;
    car.disturbed = true;
    if (car.spot !== null) {
      this.taken.add(car.spot);
      car.spot = null;
    }
    if (!car.route) return;
    const speed = car.route.blocked > 0 ? 0 : car.route.speed;
    car.route = null;
    car.body.setBodyType(this.ctx.R.RigidBodyType.Dynamic, true);
    const vel = { x: Math.sin(car.yaw) * speed, y: 0, z: Math.cos(car.yaw) * speed };
    car.body.setLinvel(vel, true);
    car.prevVel = vel;
    if (car.rider) {
      car.rider = false;
      const p = car.body.translation();
      traffic?.riderThrown(p.x + 1, p.z);
    }
  }

  damage(i: number, amount: number, fromWorld: Vec3) {
    const car = this.slots[i];
    if (!car || car.exploded || amount <= 0) return;
    car.health = Math.max(0, car.health - amount);
    // Ponto de amassado em coordenadas locais do veículo.
    const q = car.body.rotation();
    const local = rotateByQuat(normalize(sub(fromWorld, car.body.translation())), { x: -q.x, y: -q.y, z: -q.z, w: q.w });
    this.ctx.events.push({
      t: 'dent', car: i, amount: Math.min(0.6, amount / 90),
      lx: local.x * car.half.x * 1.3, ly: local.y * car.half.y, lz: local.z * car.half.z * 1.2,
    });
    if (car.health <= 0 && car.fuse < 0) car.fuse = 1.1;
  }

  private obstacleAhead(i: number, traffic: TrafficWorld): 'car' | 'other' | null {
    const car = this.slots[i]!;
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    const p = car.body.translation();
    const front = { x: p.x + fx * (car.half.z + 3), y: 0.9, z: p.z + fz * (car.half.z + 3) };
    for (const d of [car.half.z + 1.4, car.half.z + 4]) {
      const x = p.x + fx * d;
      const z = p.z + fz * d;
      if (Math.hypot(traffic.playerPos.x - x, traffic.playerPos.z - z) < 1.8 && traffic.playerPos.y < 3) return 'other';
      if (traffic.pedestrianNear(x, z, 1.4)) return 'other';
    }
    // Corredor à frente, um pouco mais largo que o próprio veículo.
    for (const e of queryBox(this.ctx, front, { x: car.half.x + 0.1, y: 0.7, z: 2.8 }, car.yaw)) {
      if (e.type === 'car') {
        if (e.i === i) continue;
        if (!this.slots[e.i]?.route) return 'other';
        if (car.route!.ignoreCars <= 0) return 'car';
      } else return 'other';
    }
    return null;
  }

  private drive(i: number, dt: number, step: number, traffic: TrafficWorld) {
    const car = this.slots[i]!;
    const r = car.route!;
    r.ignoreCars -= dt;
    r.horn -= dt;
    if (car.type === CarType.Bus) {
      if ((r.dwell ?? 0) > 0) {
        r.dwell! -= dt;
        car.speed = 0;
        return;
      }
      const at = car.body.translation();
      const stop = Math.cos(car.yaw) < -0.95 ? traffic.busStop(at.x, at.z) : null;
      if (stop !== null && stop !== r.served) {
        r.served = stop;
        r.dwell = 6;
        traffic.busArrived(stop, at.x, at.z);
        return;
      }
    }
    // A checagem de obstáculo é escalonada entre os carros.
    if ((step + i) % 6 === 0) {
      const obstacle = this.obstacleAhead(i, traffic);
      if (!obstacle) r.blocked = 0;
      else {
        r.blocked += dt * 6;
        if (obstacle === 'other' && r.blocked > 1.2 && r.horn <= 0) {
          r.horn = this.ctx.rng.range(3, 8);
          const p = car.body.translation();
          this.ctx.events.push({ t: 'sound', kind: 'horn', x: p.x, y: p.y, z: p.z });
        }
        if (obstacle === 'car' && r.blocked > 3 + (i % 5) * 0.4) { r.ignoreCars = 2.5; r.blocked = 0; }
        else if (obstacle === 'other' && r.blocked > 3.5) this.turnAround(car);
      }
    }
    if (r.blocked > 0) { car.speed = 0; return; }
    car.speed = r.speed;
    const p = car.body.translation();
    let budget = r.speed * dt;
    let x = p.x;
    let z = p.z;
    for (let guard = 0; budget > 0 && guard < 8; guard++) {
      const target = r.path[0];
      if (!target) { this.planTurn(car); continue; }
      const dx = target.x - x;
      const dz = target.z - z;
      const d = Math.hypot(dx, dz);
      if (d <= budget) { x = target.x; z = target.z; budget -= d; r.path.shift(); continue; }
      x += (dx / d) * budget;
      z += (dz / d) * budget;
      car.yaw = lerpAngle(car.yaw, Math.atan2(dx, dz), 0.18);
      budget = 0;
    }
    car.body.setNextKinematicTranslation({ x, y: car.half.y + 0.02, z });
    car.body.setNextKinematicRotation(yawQuat(car.yaw));
  }

  /** Rua bloqueada: retorna pela faixa contrária. */
  private turnAround(car: Car) {
    const r = car.route!;
    const [ax, az] = DIRS[r.dir]!;
    const back = (r.dir + 2) % 4;
    const p = car.body.translation();
    r.ix -= ax;
    r.iz -= az;
    r.dir = back;
    r.blocked = 0;
    r.path = [{ x: p.x + az * LANE * 2 - ax * 3, z: p.z - ax * LANE * 2 - az * 3 }];
  }

  /** Remove o que ficou longe e repõe o trânsito. */
  private recycle(step: number, player: Vec3) {
    let traffic = 0;
    this.slots.forEach((car, i) => {
      if (!car) return;
      if (car.route) traffic++;
      if (car.held) return;
      const p = car.body.translation();
      const d = Math.hypot(p.x - player.x, p.z - player.z);
      // Carros parados e intocados somem antes, para sobrar vaga ao trânsito.
      if (d < (car.route || car.disturbed ? DESPAWN : 175) && p.y > -5) return;
      if (car.disturbed && !car.route) {
        this.wrecks.push(this.save(car));
        if (this.wrecks.length > 40) this.wrecks.shift();
      }
      this.remove(i);
    });
    const city = isCity(blockIndex(player.x), blockIndex(player.z));
    if (traffic < (city ? 30 : 10) && step % 8 === 0) this.spawnTraffic(player, 55, 190);
  }

  update(dt: number, step: number, traffic: TrafficWorld) {
    if (step % 8 === 0) this.recycle(step, traffic.playerPos);
    this.slots.forEach((car, i) => {
      if (!car) return;
      if (car.route) {
        this.drive(i, dt, step, traffic);
        // Algo rápido atingindo um carro em trânsito o joga na física.
        if ((step + i) % 2 === 0) {
          for (const e of queryBall(this.ctx, car.body.translation(), car.half.z + 0.3)) {
            const other = e.type === 'car' && e.i !== i ? this.slots[e.i] : null;
            if (other && !other.held && Math.hypot(other.body.linvel().x, other.body.linvel().z) > 14 && !other.route) { this.wake(i, traffic); break; }
          }
        }
      } else {
        const v = car.body.linvel();
        car.speed = Math.hypot(v.x, v.z);
      }
      if (car.fuse >= 0 && !car.exploded) {
        car.fuse -= dt;
        const p = car.body.translation();
        if (step % 6 === 0) this.ctx.events.push({ t: 'fx', kind: 'smoke', x: p.x, y: p.y + 1, z: p.z, s: 1 });
        if (car.fuse < 0 && !car.held) this.explodeCar(i, traffic);
        else if (car.fuse < 0) car.fuse = 0.1;
      }
      if (car.exploded && step % 20 === 0) {
        const p = car.body.translation();
        if (distance(p, traffic.playerPos) < 90) this.ctx.events.push({ t: 'fx', kind: 'smoke', x: p.x, y: p.y + 0.8, z: p.z, s: 1.2 });
      }
    });
  }

  private explodeCar(i: number, traffic: TrafficWorld) {
    const car = this.slots[i]!;
    car.exploded = true;
    this.wake(i, traffic);
    const p = { ...car.body.translation() };
    traffic.explode(p, car.type === CarType.Bus ? 8 : car.type === CarType.Moto ? 4 : 6, i);
    const m = car.body.mass();
    car.body.applyImpulse({ x: 0, y: m * 9, z: 0 }, true);
    car.body.applyTorqueImpulse({ x: m * 2, y: 0, z: m }, true);
  }

  /** Detecta colisões fortes pela mudança brusca de velocidade. */
  postStep(dt: number) {
    this.slots.forEach((car, i) => {
      if (!car || car.route || car.held || car.body.isSleeping()) return;
      const v = car.body.linvel();
      const prev = car.prevVel;
      const dv = Math.hypot(v.x - prev.x, v.y - prev.y + 20 * dt, v.z - prev.z);
      if (dv > 7) {
        const p = car.body.translation();
        this.wake(i);
        this.damage(i, (dv - 7) * 6, { x: p.x + prev.x, y: p.y + prev.y, z: p.z + prev.z });
        this.ctx.events.push({ t: 'fx', kind: 'crash', x: p.x, y: p.y, z: p.z, s: Math.min(2, dv / 15) });
      }
      car.prevVel = { x: v.x, y: v.y, z: v.z };
    });
  }
}
