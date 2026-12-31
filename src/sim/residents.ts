/**
 * A vida dentro e em volta dos prédios: gente que entra e sai de casa, foge
 * quando as paredes quebram, fica presa nos andares de cima e pega ônibus.
 */
import { CELL, LEVEL, PITCH, blockCenter, blockIndex, blockKey } from '../shared/constants';
import { distance, type Vec3 } from '../shared/math';
import { PedState, Role } from '../shared/protocol';
import { ChunkKind, PropType, doorOf, type BlockDef, type BuildingDef } from '../shared/worldgen';
import { localIndex } from './destruction';
import type { SimContext } from './context';
import type { Ped, Pedestrians } from './pedestrians';
import type { Props } from './props';
import type { Vehicles } from './vehicles';

export interface Stop {
  key: number;
  x: number;
  z: number;
}

export class Residents {
  /** Prédios que já foram esvaziados às pressas. */
  private evacuated = new Set<string>();
  /** Há quantos passos cada ponto tem gente esperando. */
  private waited = new Map<number, number>();

  constructor(
    private ctx: SimContext, private pedestrians: Pedestrians, private vehicles: Vehicles,
    private props: Props, private blocks: Map<number, BlockDef>,
  ) {}

  /** Pontos de ônibus ainda de pé num quarteirão. */
  private stopsOf(def: BlockDef): Stop[] {
    const down = this.props.down.get(def.key);
    return def.props.flatMap((p, i) => (p.type === PropType.Stop && !down?.has(i) ? [{ key: def.key, x: p.x, z: p.z }] : []));
  }

  get stops(): Stop[] {
    return [...this.blocks.values()].flatMap((def) => this.stopsOf(def));
  }

  private waitingAt(stop: Stop): Ped[] {
    return this.pedestrians.list.filter((p) => p.state === PedState.Wait && p.task.stop === stop.key && !p.task.vanish);
  }

  /** Manda alguém para a fila do ponto. */
  private queue(ped: Ped, stop: Stop) {
    const n = this.waitingAt(stop).length;
    ped.state = PedState.Wait;
    ped.partner = 0;
    ped.follow = 0;
    Object.assign(ped.task, { x: stop.x + 1 + (n % 2) * 0.8, z: stop.z - 1.8 + n * 0.9, wait: 0, vanish: false, stop: stop.key });
    ped.action = 'Esperando o ônibus';
  }

  populate(def: BlockDef) {
    for (const stop of this.stopsOf(def)) {
      for (let k = this.ctx.rng.int(1, 3); k > 0; k--) {
        const ped = this.pedestrians.add(def.key, stop.x + 1 + (k % 2) * 0.8, stop.z - 2 + k, PedState.Walk, -Math.PI / 2);
        if (ped) this.queue(ped, stop);
      }
    }
  }

  /** Ponto em que o ônibus, descendo a rua, deve parar agora. */
  busStop(x: number, z: number): number | null {
    const def = this.blocks.get(blockKey(blockIndex(x + 4), blockIndex(z)));
    const stop = def && this.stopsOf(def).find((s) => Math.abs(x - (s.x - 4.2)) < 1.6 && Math.abs(z - s.z) < 1.5);
    return stop ? stop.key : null;
  }

  /** Embarque e desembarque. */
  busArrived(key: number, x: number, z: number) {
    const def = this.blocks.get(key);
    const stop = def && this.stopsOf(def)[0];
    if (!stop) return;
    this.waited.delete(key);
    this.waitingAt(stop).forEach((p, i) => {
      Object.assign(p.task, { x: x + 1.7, z: z + 1.5 - i * 0.6, wait: 12, vanish: true });
      p.action = 'Entrando no ônibus';
    });
    for (let k = this.ctx.rng.int(0, 2); k > 0; k--) {
      const ped = this.pedestrians.add(key, x + 2.4, z - 1.6 * k, PedState.Walk, Math.PI / 2);
      if (ped) this.pedestrians.release(ped);
    }
  }

  private buses(stop: Stop) {
    return this.vehicles.busNear(stop.x - 4.2, stop.z, 90);
  }

  private transit(player: Vec3) {
    const { rng } = this.ctx;
    for (const stop of this.stops) {
      if (Math.hypot(stop.x - player.x, stop.z - player.z) > 90) continue;
      const waiting = this.waitingAt(stop);
      if (waiting.length < 4 && rng.chance(0.12)) {
        const walker = this.pedestrians.list.find((p) => p.state === PedState.Walk && p.role === Role.Civil && !p.follow && !p.minor && Math.hypot(p.x - stop.x, p.z - stop.z) < 14);
        if (walker) this.queue(walker, stop);
      }
      if (!waiting.length) continue;
      const steps = (this.waited.get(stop.key) ?? 0) + 30;
      this.waited.set(stop.key, steps);
      // Ninguém passa: a garagem manda um ônibus.
      if (steps > 60 * 12 && !this.buses(stop) && this.vehicles.spawnBus(stop.x - 4.2, stop.z, player)) this.waited.set(stop.key, 0);
    }
  }

  /** Alguém chega em casa ou sai para a rua pela porta. */
  private doors(player: Vec3) {
    const { rng } = this.ctx;
    const near = [...this.blocks.values()].filter((def) => def.buildings.length && Math.hypot(blockCenter(def.i) - player.x, blockCenter(def.j) - player.z) < PITCH * 1.6);
    if (!near.length) return;
    const def = rng.pick(near);
    const building = rng.pick(def.buildings);
    const door = doorOf(def, building);
    if (!door) return;
    const list = this.pedestrians.list;
    if (rng.chance(0.5)) {
      const ped = list.find((p) => p.state === PedState.Walk && p.role === Role.Civil && !p.follow && Math.hypot(p.x - door.x, p.z - door.z) < 14);
      if (!ped || list.some((p) => p.follow === ped.uid)) return;
      ped.state = PedState.Wait;
      Object.assign(ped.task, { x: door.x, z: door.z, wait: 14, vanish: true, stop: 0 });
      ped.action = 'Entrando em casa';
    } else if (list.filter((p) => p.origin === def.key).length < def.people + 3) {
      const ped = this.pedestrians.add(def.key, door.x, door.z, PedState.Walk);
      if (ped) this.pedestrians.release(ped);
    }
  }

  /** Paredes caíram: quem estava dentro corre para a rua ou fica preso no alto. */
  broken(key: number, ids: number[], player: Vec3) {
    const def = this.blocks.get(key);
    if (!def) return;
    for (const id of ids) {
      const c = def.chunks[localIndex(id)]!;
      const b = def.buildings[c.building]!;
      const tag = `${key}:${b.id}`;
      if (this.evacuated.has(tag) || b.style === 'ponte' || b.style === 'obra' || Math.hypot(c.x - player.x, c.z - player.z) > 90) continue;
      this.evacuated.add(tag);
      this.flee(def, b);
      // Só quem mora acima do térreo consegue ficar encurralado.
      if (b.levels >= 3 && c.kind !== ChunkKind.Slab) this.trap(def, b, Math.max(1, Math.min(c.level, b.levels - 1, 5)), c.x, c.z);
    }
  }

  private flee(def: BlockDef, b: BuildingDef) {
    const door = doorOf(def, b);
    if (!door) return;
    for (let k = this.ctx.rng.int(1, 3); k > 0; k--) {
      const ped = this.pedestrians.add(def.key, door.x + (k - 2) * 0.7, door.z, PedState.Walk);
      if (!ped) return;
      this.pedestrians.panic(ped, b.x, b.z, k === 1 ? this.ctx.rng.pick(['Socorro! O prédio!', 'Sai, vai cair!', 'Minha casa!']) : null);
    }
  }

  private trap(def: BlockDef, b: BuildingDef, level: number, x: number, z: number) {
    // Um passo para dentro da parede que se abriu.
    const toward = (from: number, center: number) => from + Math.sign(center - from) * Math.min(1.3, Math.abs(center - from));
    for (let k = 0; k < this.ctx.rng.int(1, 2); k++) {
      const ped = this.pedestrians.add(def.key, toward(x, b.x) + k * CELL * 0.25, toward(z, b.z), PedState.Walk);
      if (!ped) return;
      ped.y = level * LEVEL + 0.05;
      ped.state = PedState.Trapped;
      ped.task.wait = 1 + k;
    }
  }

  update(step: number, player: Vec3) {
    if (step % 30 === 0) this.transit(player);
    if (step % 75 === 0) this.doors(player);
    // Quem vai embora do mundo libera a memória dos prédios dele.
    if (step % 3600 === 0) {
      for (const tag of this.evacuated) if (!this.blocks.has(Number(tag.split(':')[0]))) this.evacuated.delete(tag);
    }
  }

  /** O ponto de interesse mais próximo, para o mapa. */
  trappedNear(player: Vec3): Ped[] {
    return this.pedestrians.list.filter((p) => p.state === PedState.Trapped && distance(player, { x: p.x, y: p.y, z: p.z }) < 200);
  }
}
