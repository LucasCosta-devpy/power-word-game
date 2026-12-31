/**
 * Veículos. No trânsito são cinemáticos (baratos e previsíveis); ao serem
 * atingidos ou levantados viram corpos dinâmicos, deformam e podem explodir.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import { GRID, ROAD, roadCoord } from '../shared/constants';
import { distance, lerpAngle, normalize, sub, yawQuat, type Quat, type Vec3 } from '../shared/math';
import { DIRS, LANE, type CarSpawn } from '../shared/worldgen';
import { GROUPS, queryBall, queryBox, type SimContext } from './context';

export const CAR_HALF = { sedan: { x: 1, y: 0.7, z: 2.1 }, bus: { x: 1.3, y: 1.45, z: 4.4 } } as const;

interface Route {
  ix: number; iz: number; dir: number;
  path: { x: number; z: number }[];
  speed: number;
  blocked: number;
  ignoreCars: number;
}

export interface Car {
  spawn: CarSpawn;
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
  explode(at: Vec3, radius: number, ignoreCar: number): void;
}

export class Vehicles {
  readonly list: Car[] = [];

  constructor(private ctx: SimContext) {
    const { R, world, registry, def } = ctx;
    def.cars.forEach((spawn, i) => {
      const half = CAR_HALF[spawn.type];
      const desc = (spawn.traffic ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic())
        .setTranslation(spawn.x, half.y + 0.02, spawn.z)
        .setRotation(yawQuat(spawn.yaw));
      const body = world.createRigidBody(desc);
      const volume = 8 * half.x * half.y * half.z;
      const mass = spawn.type === 'bus' ? 4500 : 1100;
      const collider = world.createCollider(
        R.ColliderDesc.cuboid(half.x, half.y, half.z).setDensity(mass / volume).setFriction(0.7).setRestitution(0.1).setCollisionGroups(GROUPS.dynamic),
        body,
      );
      registry.set(collider.handle, { type: 'car', i });
      const car: Car = { spawn, body, collider, half, route: null, yaw: spawn.yaw, health: 100, exploded: false, fuse: -1, held: false, prevVel: { x: 0, y: 0, z: 0 } };
      if (spawn.traffic) {
        car.route = { ix: spawn.ix, iz: spawn.iz, dir: spawn.dir, path: [], speed: spawn.type === 'bus' ? 7 : 9.5, blocked: 0, ignoreCars: 0 };
        this.planTurn(car);
      } else {
        body.sleep();
      }
      this.list.push(car);
    });
  }

  /** Curva de Bézier do fim da faixa atual até o começo da próxima. */
  private planTurn(car: Car) {
    const r = car.route!;
    const { rng } = this.ctx;
    const inside = (d: number) => {
      const nx = r.ix + DIRS[d]![0];
      const nz = r.iz + DIRS[d]![1];
      return nx >= 0 && nx <= GRID && nz >= 0 && nz <= GRID;
    };
    const options = [r.dir, r.dir, (r.dir + 1) % 4, (r.dir + 3) % 4].filter(inside);
    const next = options.length ? rng.pick(options) : (r.dir + 2) % 4;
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

  /** Tira o carro do trânsito e o entrega à física. */
  wake(i: number) {
    const car = this.list[i]!;
    if (!car.route) return;
    const speed = car.route.blocked > 0 ? 0 : car.route.speed;
    car.route = null;
    car.body.setBodyType(this.ctx.R.RigidBodyType.Dynamic, true);
    const vel = { x: Math.sin(car.yaw) * speed, y: 0, z: Math.cos(car.yaw) * speed };
    car.body.setLinvel(vel, true);
    car.prevVel = vel;
  }

  damage(i: number, amount: number, fromWorld: Vec3) {
    const car = this.list[i]!;
    if (car.exploded || amount <= 0) return;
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
    const car = this.list[i]!;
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
        if (!this.list[e.i]!.route) return 'other';
        if (car.route!.ignoreCars <= 0) return 'car';
      } else return 'other';
    }
    return null;
  }

  private drive(i: number, dt: number, step: number, traffic: TrafficWorld) {
    const car = this.list[i]!;
    const r = car.route!;
    r.ignoreCars -= dt;
    // A checagem de obstáculo é escalonada entre os carros.
    if ((step + i) % 6 === 0) {
      const obstacle = this.obstacleAhead(i, traffic);
      if (!obstacle) r.blocked = 0;
      else {
        r.blocked += dt * 6;
        if (obstacle === 'car' && r.blocked > 3 + (i % 5) * 0.4) { r.ignoreCars = 2.5; r.blocked = 0; }
        else if (obstacle === 'other' && r.blocked > 3.5) this.turnAround(car);
      }
    }
    if (r.blocked > 0) return;
    const p = car.body.translation();
    let budget = r.speed * dt;
    let x = p.x;
    let z = p.z;
    while (budget > 0) {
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

  update(dt: number, step: number, traffic: TrafficWorld) {
    this.list.forEach((car, i) => {
      if (car.route) {
        this.drive(i, dt, step, traffic);
        // Algo rápido atingindo um carro em trânsito o joga na física.
        if ((step + i) % 2 === 0) {
          for (const e of queryBall(this.ctx, car.body.translation(), car.half.z + 0.3)) {
            if (e.type === 'chunk') continue;
            const other = e.type === 'car' && e.i !== i ? this.list[e.i]!.body : null;
            if (other && !this.list[e.i]!.held && Math.hypot(other.linvel().x, other.linvel().z) > 11) { this.wake(i); break; }
          }
        }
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
    const car = this.list[i]!;
    car.exploded = true;
    this.wake(i);
    const p = { ...car.body.translation() };
    this.ctx.events.push({ t: 'burnt', car: i });
    traffic.explode(p, car.spawn.type === 'bus' ? 8 : 6, i);
    const m = car.body.mass();
    car.body.applyImpulse({ x: 0, y: m * 9, z: 0 }, true);
    car.body.applyTorqueImpulse({ x: m * 2, y: 0, z: m }, true);
  }

  /** Detecta colisões fortes pela mudança brusca de velocidade. */
  postStep(dt: number) {
    this.list.forEach((car, i) => {
      if (car.route || car.held || car.body.isSleeping()) return;
      const v = car.body.linvel();
      const prev = car.prevVel;
      const dv = Math.hypot(v.x - prev.x, v.y - prev.y + 20 * dt, v.z - prev.z);
      if (dv > 7) {
        const p = car.body.translation();
        this.damage(i, (dv - 7) * 6, { x: p.x + prev.x, y: p.y + prev.y, z: p.z + prev.z });
        this.ctx.events.push({ t: 'fx', kind: 'crash', x: p.x, y: p.y, z: p.z, s: Math.min(2, dv / 15) });
      }
      car.prevVel = { x: v.x, y: v.y, z: v.z };
    });
  }
}
