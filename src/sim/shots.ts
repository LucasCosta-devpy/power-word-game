/** Projéteis de heróis e inimigos: bolas de fogo, rochas, gelo e plasma. */
import { MAX_SHOTS } from '../shared/constants';
import type { Vec3 } from '../shared/math';
import type { SimContext } from './context';

export const enum ShotKind { Fire, Rock, Ice, Plasma, Dark, Bullet, Pebble, Shell }

export interface Shot {
  kind: ShotKind;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  ttl: number;
  radius: number;
  damage: number;
  byPlayer: boolean;
}

export interface ShotHost {
  /** Primeiro inimigo ou o herói atingido no ponto; true se o projétil parou ali. */
  struck(shot: Shot): boolean;
  impact(shot: Shot, at: Vec3): void;
}

export class Shots {
  readonly slots: (Shot | null)[] = new Array(MAX_SHOTS).fill(null);
  private cursor = 0;

  constructor(private ctx: SimContext, private host: ShotHost, private exclude: () => import('@dimforge/rapier3d-compat').default.Collider) {}

  fire(kind: ShotKind, from: Vec3, velocity: Vec3, radius: number, damage: number, byPlayer: boolean) {
    this.slots[this.cursor] = { kind, x: from.x, y: from.y, z: from.z, vx: velocity.x, vy: velocity.y, vz: velocity.z, ttl: 4, radius, damage, byPlayer };
    this.cursor = (this.cursor + 1) % MAX_SHOTS;
  }

  update(dt: number) {
    const { R, world } = this.ctx;
    for (let i = 0; i < MAX_SHOTS; i++) {
      const s = this.slots[i];
      if (!s) continue;
      s.ttl -= dt;
      if (s.kind === ShotKind.Rock || s.kind === ShotKind.Pebble) s.vy -= 14 * dt;
      const speed = Math.hypot(s.vx, s.vy, s.vz);
      const dir = { x: s.vx / speed, y: s.vy / speed, z: s.vz / speed };
      const reach = speed * dt + s.radius * 0.5;
      // Os tiros inimigos não precisam ignorar o herói: é justamente nele que miram.
      const hit = world.castRay(new R.Ray(s, dir), reach, true, undefined, undefined, this.exclude());
      if (hit) {
        this.host.impact(s, { x: s.x + dir.x * hit.timeOfImpact, y: s.y + dir.y * hit.timeOfImpact, z: s.z + dir.z * hit.timeOfImpact });
        this.slots[i] = null;
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      if (this.host.struck(s) || s.y < 0.1) {
        this.host.impact(s, { x: s.x, y: Math.max(0.2, s.y), z: s.z });
        this.slots[i] = null;
      } else if (s.ttl <= 0) this.slots[i] = null;
    }
  }
}
