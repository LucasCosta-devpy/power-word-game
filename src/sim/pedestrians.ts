/**
 * Pedestres. Não são corpos físicos: caminham pelo circuito das calçadas,
 * percebem eventos ao redor e reagem conforme a personalidade de cada um.
 */
import { GRID, PITCH, CITY_HALF } from '../shared/constants';
import { lerpAngle, clamp, type Vec3 } from '../shared/math';
import { PedState } from '../shared/protocol';
import { sidewalkCorner, type PedSpawn } from '../shared/worldgen';
import { GROUPS, type SimContext } from './context';

export type Danger = 'explosion' | 'destruction' | 'power';

export interface Ped {
  def: PedSpawn;
  x: number; z: number; yaw: number;
  state: PedState;
  timer: number;
  block: number;
  corner: number;
  dir: 1 | -1;
  /** Memória do último perigo percebido. */
  danger: { x: number; z: number; age: number } | null;
  pending: { state: PedState; delay: number; line: string | null } | null;
  knockX: number; knockZ: number;
  detour: number;
}

const LINES = {
  flee: ['Socorro!', 'Corre!', 'Sai daí!', 'Meu Deus!', 'Chamem a polícia!'],
  cower: ['Alguém me ajuda!', 'Por favor, não!', 'Vou me esconder!'],
  watch: ['Que incrível!', 'Você viu isso?!', 'Grava, grava!', 'É um herói?', 'Uau!'],
  chat: ['E aí, tudo bem?', 'Que dia bonito.', 'Viu o jornal hoje?', 'Bora um café?'],
};

export class Pedestrians {
  readonly list: Ped[] = [];
  private sayCooldown = 0;

  constructor(private ctx: SimContext) {
    for (const def of ctx.def.peds) {
      const a = sidewalkCorner(def.block, def.corner);
      const b = sidewalkCorner(def.block, def.corner + def.dir);
      this.list.push({
        def, x: a.x + (b.x - a.x) * def.t, z: a.z + (b.z - a.z) * def.t, yaw: 0,
        state: PedState.Walk, timer: 0, block: def.block, corner: def.corner + def.dir, dir: def.dir,
        danger: null, pending: null, knockX: 0, knockZ: 0, detour: 0,
      });
    }
  }

  near(x: number, z: number, radius: number): boolean {
    return this.list.some((p) => Math.abs(p.x - x) < radius && Math.abs(p.z - z) < radius);
  }

  private say(i: number, line: string) {
    if (this.sayCooldown > 0) return;
    this.sayCooldown = 0.35;
    this.ctx.events.push({ t: 'say', ped: i, text: line });
  }

  /** Anuncia um acontecimento; cada pessoa decide como reagir. */
  notify(at: Vec3, radius: number, kind: Danger) {
    const { rng } = this.ctx;
    this.list.forEach((p) => {
      if (p.state === PedState.Down) return;
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d > radius) return;
      const { bravery, curiosity } = p.def;
      let state: PedState;
      if (kind === 'power') {
        if (p.state === PedState.Flee || p.state === PedState.Cower) return;
        if (curiosity > 0.4) state = PedState.Watch;
        else if (bravery < 0.3) state = PedState.Flee;
        else return;
      } else {
        p.danger = { x: at.x, z: at.z, age: 0 };
        if (curiosity > 0.85 && d > radius * 0.55) state = PedState.Watch;
        else if (bravery < 0.2) state = PedState.Cower;
        else state = PedState.Flee;
      }
      if (p.state === state) { p.timer = Math.max(p.timer, 4); return; }
      const pool = state === PedState.Flee ? LINES.flee : state === PedState.Cower ? LINES.cower : LINES.watch;
      p.pending = { state, delay: rng.range(0.1, 0.8), line: rng.chance(0.5) ? rng.pick(pool) : null };
    });
  }

  knock(i: number, vx: number, vz: number) {
    const p = this.list[i]!;
    if (p.state === PedState.Down) return;
    p.state = PedState.Down;
    p.pending = null;
    p.timer = this.ctx.rng.range(3, 6);
    p.knockX = clamp(vx, -9, 9);
    p.knockZ = clamp(vz, -9, 9);
    p.danger = { x: p.x - vx, z: p.z - vz, age: 0 };
  }

  private blockedAhead(p: Ped, yaw: number): boolean {
    const { R, world } = this.ctx;
    const ray = new R.Ray({ x: p.x, y: 0.9, z: p.z }, { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) });
    return world.castRay(ray, 1.6, true, undefined, GROUPS.staticOnly) !== null;
  }

  private walkToward(p: Ped, yaw: number, speed: number, dt: number, check: boolean) {
    if (check) {
      // Contorna obstáculos mudando o rumo até achar caminho livre.
      if (this.blockedAhead(p, yaw + p.detour)) {
        const options = [1.2, -1.2, 2.2, -2.2, Math.PI];
        p.detour = options.find((o) => !this.blockedAhead(p, yaw + o)) ?? Math.PI;
      } else if (p.detour !== 0 && !this.blockedAhead(p, yaw)) p.detour = 0;
    }
    p.yaw = lerpAngle(p.yaw, yaw + p.detour, Math.min(1, dt * 8));
    p.x += Math.sin(p.yaw) * speed * dt;
    p.z += Math.cos(p.yaw) * speed * dt;
  }

  private resume(p: Ped) {
    // Volta ao circuito do quarteirão mais próximo.
    const i = clamp(Math.floor((p.x + CITY_HALF) / PITCH), 0, GRID - 1);
    const j = clamp(Math.floor((p.z + CITY_HALF) / PITCH), 0, GRID - 1);
    p.block = j * GRID + i;
    let best = 0;
    let bestD = Infinity;
    for (let c = 0; c < 4; c++) {
      const s = sidewalkCorner(p.block, c);
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < bestD) { bestD = d; best = c; }
    }
    p.corner = best;
    p.state = PedState.Walk;
  }

  private arrive(i: number) {
    const p = this.list[i]!;
    const { rng } = this.ctx;
    if (rng.chance(0.25)) {
      // Atravessa a rua para o quarteirão vizinho.
      const bx = p.block % GRID;
      const bz = Math.floor(p.block / GRID);
      const c = ((p.corner % 4) + 4) % 4;
      const horizontal = rng.chance(0.5);
      const nx = bx + (horizontal ? (c === 1 || c === 2 ? 1 : -1) : 0);
      const nz = bz + (horizontal ? 0 : c >= 2 ? 1 : -1);
      if (nx >= 0 && nx < GRID && nz >= 0 && nz < GRID) {
        p.block = nz * GRID + nx;
        p.corner = horizontal ? c ^ 1 : 3 - c;
        return;
      }
    }
    p.corner += p.dir;
    if (rng.chance(0.15)) {
      p.state = PedState.Chat;
      p.timer = rng.range(2.5, 6);
      if (rng.chance(0.4)) this.say(i, rng.pick(LINES.chat));
    }
  }

  update(dt: number, step: number, player: Vec3, hazards: { x: number; y: number; z: number; vx: number; vz: number; r: number }[]) {
    this.sayCooldown -= dt;
    this.list.forEach((p, i) => {
      for (const h of hazards) {
        if (p.state !== PedState.Down && h.y < 2.5 && Math.abs(h.x - p.x) < h.r && Math.abs(h.z - p.z) < h.r) {
          this.knock(i, h.vx * 0.5, h.vz * 0.5);
        }
      }
      // Atualização por distância: quem está longe roda a 10 Hz.
      const far = Math.hypot(p.x - player.x, p.z - player.z) > 110;
      if (far && (step + i) % 6 !== 0) return;
      const d = far ? dt * 6 : dt;
      const check = !far && (step + i) % 8 === 0;
      if (p.danger) {
        p.danger.age += d;
        if (p.danger.age > 30) p.danger = null;
      }
      if (p.pending) {
        p.pending.delay -= d;
        if (p.pending.delay <= 0) {
          p.state = p.pending.state;
          p.timer = p.state === PedState.Watch ? this.ctx.rng.range(3, 6) : this.ctx.rng.range(5, 9);
          p.detour = 0;
          if (p.pending.line) this.say(i, p.pending.line);
          p.pending = null;
        }
      }
      p.timer -= d;
      switch (p.state) {
        case PedState.Walk: {
          const t = sidewalkCorner(p.block, p.corner);
          if (Math.hypot(t.x - p.x, t.z - p.z) < 0.6) this.arrive(i);
          else {
            // Quem lembra de um perigo recente anda mais depressa.
            const hurry = p.danger ? 1.5 : 1;
            this.walkToward(p, Math.atan2(t.x - p.x, t.z - p.z), (1.2 + p.def.bravery * 0.6) * hurry, d, check);
          }
          break;
        }
        case PedState.Flee: {
          const from = p.danger ?? player;
          this.walkToward(p, Math.atan2(p.x - from.x, p.z - from.z), 4 + p.def.bravery, d, check);
          if (p.timer <= 0) this.resume(p);
          break;
        }
        case PedState.Watch:
          p.yaw = lerpAngle(p.yaw, Math.atan2(player.x - p.x, player.z - p.z), Math.min(1, d * 6));
          if (p.timer <= 0) this.resume(p);
          break;
        case PedState.Cower:
        case PedState.Chat:
          if (p.timer <= 0) this.resume(p);
          break;
        case PedState.Down:
          p.x += p.knockX * d;
          p.z += p.knockZ * d;
          p.knockX *= Math.pow(0.04, d);
          p.knockZ *= Math.pow(0.04, d);
          if (p.timer <= 0) {
            p.state = PedState.Flee;
            p.timer = 5;
          }
          break;
      }
      // Abre espaço para o herói.
      const dx = p.x - player.x;
      const dz = p.z - player.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.9 && dist > 0.01 && player.y < 3 && p.state !== PedState.Down) {
        p.x += (dx / dist) * (0.9 - dist);
        p.z += (dz / dist) * (0.9 - dist);
      }
    });
  }
}
