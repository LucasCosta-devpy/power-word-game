/**
 * Orquestra a simulação e o carregamento do mundo ao redor do jogador.
 * Não depende de DOM nem de Three.js: roda no worker e nos testes.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import { DEBRIS_MAX, CATACLYSM_RADIUS, DT, PITCH, LIFE_RADIUS, MAX_SHOTS, MAX_THREATS, SIM_RADIUS, blockIndex, blockKey, keyCoords } from '../shared/constants';
import { add, distance, normalize, scale, sub, type Vec3 } from '../shared/math';
import {
  ANIMALS_AT, ANIMAL_STRIDE, CARS_AT, CAR_STRIDE, DEBRIS_AT, DEBRIS_STRIDE, EDGE_KEYS, FALLEN_AT, FALLEN_STRIDE, H,
  PEDS_AT, PED_STRIDE, PedState, PlayerMode, SAVE_VERSION, SHOTS_AT, SHOT_STRIDE, THREATS_AT, THREAT_STRIDE, emptyInput, type InputState, type SaveData, type SimEvent,
} from '../shared/protocol';
import { createRng } from '../shared/rng';
import { THREATS, ThreatKind, ThreatState, isHostile, isLaw } from '../shared/threats';
import { ChunkKind, SPAWN, generateBlock, isMoon, isWater, terrainMesh, type BlockDef } from '../shared/worldgen';
import { Construction } from './construction';
import { Residents } from './residents';
import { Animals } from './animals';
import { GROUPS, queryBall, type Rapier, type SimContext } from './context';
import { DebrisPool } from './debris';
import { Destruction, chunkId } from './destruction';
import { Pedestrians } from './pedestrians';
import { Player } from './player';
import { Powers } from './powers';
import { ShotKind, Shots, type Shot } from './shots';
import { Props } from './props';
import { Story } from './story';
import { Threats } from './threats';
import { Vehicles, type TrafficWorld } from './vehicles';

const MAX_CRATERS = 60;
const GROUND_HALF = 600;

export class Simulation {
  readonly ctx: SimContext;
  readonly debris: DebrisPool;
  readonly destruction: Destruction;
  readonly vehicles: Vehicles;
  readonly props: Props;
  readonly pedestrians: Pedestrians;
  readonly animals: Animals;
  readonly player: Player;
  readonly powers: Powers;
  readonly shots: Shots;
  readonly threats: Threats;
  readonly story: Story;
  readonly construction: Construction;
  readonly residents: Residents;
  /** Colisores do relevo, por quarteirão de serra. */
  private terrain = new Map<number, RAPIER.Collider>();
  private splashWait = 0;
  /** Último passo em que o herói atacou algo. */
  private attackedAt = -999;
  /** Quarteirões com física ativa. */
  readonly blocks = new Map<number, BlockDef>();
  private populated = new Set<number>();
  private queue: number[] = [];
  private center = '';
  private ground: RAPIER.Collider;
  private groundAt = { x: 0, z: 0 };
  private input: InputState = emptyInput();
  private craters: SaveData['craters'] = [];
  private restored: SimEvent[] = [];
  private traffic: TrafficWorld;
  private stepCount = 0;
  stepMs = 0;
  /** Hora do dia no jogo: um segundo real é um minuto. */
  hour = 9;
  /** Quantos dias de jogo já passaram. */
  day = 0;
  fame = 0;
  private foughtAt = -10_000;
  /** Onda do poder supremo, que se abre aos poucos. */
  private blast: { x: number; z: number; radius: number; walls: number } | null = null;

  private constructor(R: Rapier, world: RAPIER.World, readonly seed: number) {
    this.ctx = { R, world, rng: createRng(seed ^ 0x9e3779b9), registry: new Map(), events: [] };
    this.ground = world.createCollider(R.ColliderDesc.cuboid(GROUND_HALF, 2, GROUND_HALF).setTranslation(0, -2, 0).setFriction(0.9).setCollisionGroups(GROUPS.static));
    this.ctx.registry.set(this.ground.handle, { type: 'ground', i: 0 });
    this.debris = new DebrisPool(this.ctx);
    this.destruction = new Destruction(this.ctx, this.debris);
    this.props = new Props(this.ctx);
    this.vehicles = new Vehicles(this.ctx);
    this.pedestrians = new Pedestrians(this.ctx, seed, () => this.hour, () => this.fame, () => this.day);
    this.pedestrians.onHurtByPlayer = () => {
      // Num combate, um esbarrão conta pouco.
      if (this.fighting) return this.addFame(-0.2);
      this.addFame(-1.5);
      this.story.offend(2.5);
    };
    this.pedestrians.findFoe = (x, z) => {
      let best: Vec3 | null = null;
      let closest = 32;
      for (const t of this.threats.slots) {
        // Pedra não resolve contra gigantes nem contra a nave; e ninguém ataca a polícia.
        if (!t || !isHostile(t.kind) || t.state === ThreatState.Dying || t.state === ThreatState.Emerging) continue;
        if (isLaw(t.kind) || THREATS[t.kind].height > 10 || t.kind === ThreatKind.Ship) continue;
        const d = Math.hypot(t.x - x, t.z - z);
        if (d < closest) { closest = d; best = { x: t.x, y: t.y + THREATS[t.kind].height * 0.6, z: t.z }; }
      }
      return best;
    };
    this.pedestrians.throwStone = (from, at) => {
      const d = sub(at, from);
      const time = Math.max(0.2, Math.hypot(d.x, d.z) / 22);
      // Arco: compensa a queda até o alvo.
      this.shots.fire(ShotKind.Pebble, from, { x: d.x / time, y: d.y / time + 7 * time, z: d.z / time }, 0.14, 4, false);
    };
    this.animals = new Animals(this.ctx, this.pedestrians);
    this.pedestrians.onDogWalker = (origin, owner, x, z) => this.animals.add(origin, 0, x, z, owner);
    this.construction = new Construction(this.ctx, this.destruction, this.pedestrians);
    this.residents = new Residents(this.ctx, this.pedestrians, this.vehicles, this.props, this.blocks);
    this.pedestrians.onKilled = (ped, severed) => {
      this.addFame(severed ? -14 : -10);
      this.story.offend(18);
      this.pedestrians.notify({ x: ped.x, y: ped.y, z: ped.z }, 40, 'villain');
      this.ctx.events.push({ t: 'toast', text: 'Você matou uma pessoa. A cidade não vai esquecer.' });
    };
    this.pedestrians.onKidnap = (ped) => {
      this.addFame(-4);
      this.story.offend(14);
      this.pedestrians.notify({ x: ped.x, y: ped.y, z: ped.z }, 35, 'villain');
    };
    this.pedestrians.onRescue = (ped) => {
      this.addFame(3);
      this.pedestrians.remember(ped.person, 'Você me tirou de um prédio em ruínas.');
    };
    this.player = new Player(this.ctx, {
      people: this.pedestrians,
      debris: this.debris, vehicles: this.vehicles, props: this.props,
      impact: (c, r, p, d) => this.impact(c, r, p, d),
      shockwave: (c, r, p) => this.shockwave(c, r, p, -1, true),
      sweep: (p, v, r) => this.sweep(p, v, r, true),
      primary: (form, from, dir, dt) => this.powers.primary(form, from, dir, dt),
      ultimate: (form, from, dir) => this.powers.ultimate(form, from, dir),
      secondary: (form, from, dir) => this.powers.secondary(form, from, dir),
      notifyPower: (at, r) => this.pedestrians.notify(at, r, 'power'),
      riderThrown: (x, z) => this.riderThrown(x, z),
    }, SPAWN);
    this.shots = new Shots(this.ctx, {
      struck: (shot) => this.shotStruck(shot),
      impact: (shot, at) => this.shotImpact(shot, at),
    }, () => this.player.collider);
    this.powers = new Powers(this.ctx, {
      player: this.player, debris: this.debris, vehicles: this.vehicles, props: this.props, shots: this.shots,
      beam: (from, dir) => this.beam(from, dir),
      cataclysm: (at) => { this.blast = { x: at.x, z: at.z, radius: 0, walls: 0 }; },
      aimedAnimal: (from, dir) => this.animals.aimed(from, dir),
      breath: (from, dir) => this.breath(from, dir),
      shockwave: (c, r, p) => this.shockwave(c, r, p, -1, true),
      impact: (c, r, p, d) => this.impact(c, r, p, d),
      hit: (c, r, damage, stun) => this.threats.hit(c, r, damage, stun),
      ray: (from, dir, max) => this.threats.raycast(from, dir, max),
      targets: (from, radius) => this.threats.list
        .filter((t) => isHostile(t.kind) && t.state !== ThreatState.Dying && distance(t, from) < radius)
        .map((t) => ({ x: t.x, y: t.y + Math.min(3, THREATS[t.kind].height / 2), z: t.z }))
        .sort((a, b) => distance(a, from) - distance(b, from)),
      knockPeople: (c, r, strength) => this.pedestrians.slots.forEach((ped, i) => {
        if (ped && Math.hypot(ped.x - c.x, ped.z - c.z) < r) this.pedestrians.hurt(i, this.severity(1), (ped.x - c.x) * strength * 0.4, (ped.z - c.z) * strength * 0.4, true);
      }),
    });
    this.threats = new Threats(this.ctx, {
      player: this.player,
      shots: this.shots,
      shockwave: (c, r, p) => this.shockwave(c, r, p),
      impact: (c, r, p, d) => this.impact(c, r, p, d, false),
      alarm: (at, r, kind) => {
        this.pedestrians.notify(at, r, kind);
        this.animals.scare(at, r * 0.6);
      },
      defeated: (t, byHero) => this.story.defeated(t, byHero),
    });
    this.story = new Story(this.ctx, {
      seed, player: this.player, threats: this.threats, destruction: this.destruction, vehicles: this.vehicles, blocks: this.blocks,
      fame: () => this.fame,
      addFame: (d) => this.addFame(d),
      remember: (person, text) => this.pedestrians.remember(person, text),
      mug: (min, max) => this.pedestrians.mug(this.player.pos, min, max),
    });
    this.traffic = {
      playerPos: this.player.pos,
      pedestrianNear: (x, z, r) => this.pedestrians.near(x, z, r),
      busStop: (x, z) => this.residents.busStop(x, z),
      busArrived: (stop, x, z) => this.residents.busArrived(stop, x, z),
      explode: (at, r, ignore) => this.explode(at, r, ignore),
      riderThrown: (x, z) => this.riderThrown(x, z),
    };
    this.destruction.onCollapse = (at, size) => {
      this.ctx.events.push({ t: 'fx', kind: 'collapse', x: at.x, y: at.y, z: at.z, s: Math.min(3, size / 30) });
      this.pedestrians.notify(at, 55, 'destruction');
      // Prédio derrubado logo depois de um golpe do herói: a cidade cobra.
      if (this.stepCount - this.attackedAt < 240) this.blame(1.5);
      this.animals.scare(at, 45);
    };
  }

  /** Carrega os arredores do ponto de partida, informando o progresso. */
  static async create(R: Rapier, seed: number, save: SaveData | null = null, onProgress: (v: number) => void | Promise<void> = () => {}): Promise<Simulation> {
    const world = new R.World({ x: 0, y: -20, z: 0 });
    world.timestep = DT;
    const sim = new Simulation(R, world, seed);
    if (save) sim.load(save);
    sim.recenter();
    sim.stream(0);
    const total = sim.queue.length;
    let done = 0;
    while (sim.queue.length) {
      sim.stream(2);
      done += 2;
      await onProgress(Math.min(1, done / total));
    }
    world.step();
    for (let n = 0; n < 60; n++) sim.vehicles.spawnTraffic(sim.player.pos, 22, 190);
    world.step();
    return sim;
  }

  private riderThrown(x: number, z: number) {
    const ped = this.pedestrians.add(blockKey(blockIndex(x), blockIndex(z)), x, z, PedState.Walk);
    if (ped) this.pedestrians.knock(this.pedestrians.slots.indexOf(ped), 4, 2);
  }

  /** O chão físico acompanha o jogador pelo mundo. */
  private recenter() {
    const { x, z } = this.player.pos;
    if (Math.abs(x - this.groundAt.x) < GROUND_HALF / 2 && Math.abs(z - this.groundAt.z) < GROUND_HALF / 2) return;
    this.groundAt = { x, z };
    this.ground.setTranslation({ x, y: -2, z });
  }

  /** Carrega e descarrega quarteirões conforme o jogador anda. */
  private stream(budget: number) {
    const pi = blockIndex(this.player.pos.x);
    const pj = blockIndex(this.player.pos.z);
    const ring = (i: number, j: number) => Math.max(Math.abs(i - pi), Math.abs(j - pj));
    const center = `${pi},${pj}`;
    if (center !== this.center) {
      this.center = center;
      this.queue = [];
      for (let a = -SIM_RADIUS; a <= SIM_RADIUS; a++) {
        for (let b = -SIM_RADIUS; b <= SIM_RADIUS; b++) {
          const key = blockKey(pi + a, pj + b);
          if (!this.blocks.has(key)) this.queue.push(key);
        }
      }
      const order = (key: number) => { const c = keyCoords(key); return Math.hypot(c.i - pi, c.j - pj); };
      this.queue.sort((a, b) => order(a) - order(b));
      for (const [key, def] of this.blocks) {
        if (ring(def.i, def.j) <= SIM_RADIUS + 1) continue;
        this.destruction.unload(key);
        this.props.unload(key);
        this.construction.unload(key);
        const ground = this.terrain.get(key);
        if (ground) {
          this.ctx.registry.delete(ground.handle);
          this.ctx.world.removeCollider(ground, false);
          this.terrain.delete(key);
        }
        this.blocks.delete(key);
      }
      for (const key of this.populated) {
        const c = keyCoords(key);
        if (ring(c.i, c.j) <= LIFE_RADIUS) continue;
        this.pedestrians.depopulate(key);
        this.animals.depopulate(key);
        this.populated.delete(key);
      }
    }
    while (budget-- > 0 && this.queue.length) {
      const c = keyCoords(this.queue.shift()!);
      const def = generateBlock(this.seed, c.i, c.j);
      this.blocks.set(def.key, def);
      if (def.kind === 'montanha') {
        const mesh = terrainMesh(def.i, def.j);
        const collider = this.ctx.world.createCollider(this.ctx.R.ColliderDesc.trimesh(mesh.position, mesh.index).setFriction(0.9).setCollisionGroups(GROUPS.static));
        this.ctx.registry.set(collider.handle, { type: 'ground', i: 0 });
        this.terrain.set(def.key, collider);
      }
      this.construction.prepare(def);
      this.destruction.load(def);
      this.props.load(def);
      this.vehicles.loadBlock(def);
    }
    // Gente e bichos aparecem nos quarteirões mais próximos primeiro.
    if (this.populated.size < (LIFE_RADIUS * 2 + 1) ** 2) {
      for (let r = 0; r <= LIFE_RADIUS; r++) {
        for (let a = -r; a <= r; a++) {
          for (let b = -r; b <= r; b++) {
            const key = blockKey(pi + a, pj + b);
            const def = this.blocks.get(key);
            if (!def || this.populated.has(key)) continue;
            this.populated.add(key);
            this.pedestrians.populate(def);
            this.residents.populate(def);
            this.animals.populate(def);
          }
        }
      }
    }
  }

  /** Há um combate de verdade por perto? Então o estrago é efeito colateral. */
  private get fighting() {
    if (this.threats.list.some((t) => isHostile(t.kind) && !isLaw(t.kind) && distance(t, this.player.pos) < 90)) this.foughtAt = this.stepCount;
    return this.stepCount - this.foughtAt < 600;
  }

  /**
   * Estrago causado pelo herói. Derrubar uma cidade lutando contra um vilão não
   * conta; virar vilão exige destruir muito por conta própria.
   */
  private blame(amount: number) {
    if (this.fighting) return;
    this.addFame(-amount);
    this.story.offend(amount * 1.6);
  }

  /** Em pleno combate ninguém morre por um golpe de raspão. */
  private severity(value: number) {
    return this.fighting ? 1 : value;
  }

  addFame(delta: number) {
    this.fame = Math.max(-100, Math.min(100, this.fame + delta));
  }

  private shotStruck(shot: Shot): boolean {
    if (shot.byPlayer) return this.threats.struckBy(shot);
    const p = this.player.pos;
    if (shot.kind === ShotKind.Pebble && this.threats.struckBy(shot)) return true;
    return Math.hypot(shot.x - p.x, shot.z - p.z) < shot.radius + 0.6 && Math.abs(shot.y - p.y) < shot.radius + 1.2;
  }

  private shotImpact(shot: Shot, at: Vec3) {
    const velocity = { x: shot.vx, y: shot.vy, z: shot.vz };
    if (shot.byPlayer) {
      this.attackedAt = this.stepCount;
      this.powers.landed(shot.kind, at, shot.damage, velocity);
      return;
    }
    if (shot.kind === ShotKind.Pebble) {
      // Pedrada de morador: incomoda, não quebra nada.
      this.ctx.events.push({ t: 'fx', kind: 'dust', x: at.x, y: at.y, z: at.z, s: 0.5 });
      this.threats.hit(at, 0.4, shot.damage, 0, false, false);
      if (distance(at, this.player.pos) < 1.3 && this.fame <= -45) this.player.hurt(2);
      return;
    }
    const dir = normalize(velocity);
    const fx = shot.kind === ShotKind.Fire ? 'fire' : shot.kind === ShotKind.Rock ? 'rock' : 'spark';
    this.ctx.events.push({ t: 'fx', kind: fx, x: at.x, y: at.y, z: at.z, s: shot.kind === ShotKind.Fire ? 1.5 : 1 });
    if (shot.kind === ShotKind.Fire) this.impact(at, 1.6, 8, dir, false);
    else if (shot.kind === ShotKind.Plasma) this.impact(at, 1, 5, dir, false);
    else if (shot.kind === ShotKind.Dark) {
      this.ctx.events.push({ t: 'fx', kind: 'dark', x: at.x, y: at.y, z: at.z, s: 3 });
      this.impact(at, 2.4, 13, dir, false);
    }
    else if (shot.kind === ShotKind.Rock) this.impact(at, 2.6, 18, dir, false);
    else if (shot.kind === ShotKind.Shell) {
      this.ctx.events.push({ t: 'fx', kind: 'explosion', x: at.x, y: at.y, z: at.z, s: 3 });
      this.impact(at, 3, 20, dir, false);
    }
    if (distance(at, this.player.pos) < shot.radius + 1.4) this.player.hurt(shot.damage);
  }

  /** Ficha do ser vivo que o jogador está observando. */
  inspect(target: 'ped' | 'animal', slot: number) {
    const card = target === 'ped' ? this.pedestrians.describe(slot) : this.animals.describe(slot);
    this.ctx.events.push({ t: 'card', card });
  }

  setInput(next: InputState) {
    // Bordas se acumulam até serem consumidas por um passo.
    const pending = EDGE_KEYS.map((k) => this.input[k]);
    this.input = { ...next };
    EDGE_KEYS.forEach((k, i) => { this.input[k] ||= pending[i]!; });
  }

  /** Destrói o que estiver no caminho de algo muito rápido. */
  private sweep(pos: Vec3, vel: Vec3, radius: number, byPlayer = false): number {
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    // Muito rápido, um passo cobre vários metros: examina o caminho em pedaços.
    const reach = DT * 1.6;
    const pieces = Math.max(1, Math.min(5, Math.ceil((speed * reach) / (radius * 1.5))));
    let broken = 0;
    for (let n = 1; n <= pieces; n++) {
      const t = (reach * n) / pieces;
      const ahead = { x: pos.x + vel.x * t, y: pos.y + vel.y * t, z: pos.z + vel.z * t };
      // Acima dos telhados não há no que bater.
      if (ahead.y < 60) broken += this.strike(ahead, vel, speed, radius, byPlayer);
    }
    if (broken > 2) this.pedestrians.notify(pos, 30, 'destruction');
    return broken;
  }

  private strike(ahead: Vec3, vel: Vec3, speed: number, radius: number, byPlayer: boolean): number {
    let broken = 0;
    if (byPlayer && ahead.y < 3) {
      this.pedestrians.slots.forEach((p, i) => {
        if (p && p.state !== PedState.Down && Math.hypot(p.x - ahead.x, p.z - ahead.z) < radius + 0.4) this.pedestrians.knock(i, vel.x * 0.2, vel.z * 0.2, true);
      });
      this.animals.scare(ahead, 6);
    }
    if (byPlayer) this.threats.hit(ahead, radius, speed * 1.6, 0.4, true);
    for (const e of queryBall(this.ctx, ahead, radius)) {
      if (e.type === 'chunk') {
        if (this.destruction.damage(e.i, speed * 0.34, scale(vel, 0.3))) broken++;
      } else if (e.type === 'prop') this.props.topple(e.i, vel);
      else if (e.type === 'car') {
        const car = this.vehicles.slots[e.i];
        // Carros parados só são lançados pelo herói: senão um arremesso os empurraria duas vezes.
        if (!car || car.held || (!car.route && !byPlayer)) continue;
        this.vehicles.wake(e.i, this.traffic);
        car.body.applyImpulse(scale(vel, car.body.mass() * Math.min(0.5, 25 / speed)), true);
        this.vehicles.damage(e.i, Math.min(60, speed * 0.6), ahead);
      }
    }
    return broken;
  }

  /** Visão de calor: corta adultos e fere objetos e construções. */
  private beam(from: Vec3, dir: Vec3): Vec3 {
    const { R, world, registry } = this.ctx;
    const hit = world.castRay(new R.Ray(from, dir), 150, true, undefined, undefined, this.player.collider);
    const world_ = hit ? hit.timeOfImpact : 150;
    const foe = this.threats.raycast(from, dir, world_);
    const end = add(from, scale(dir, foe));
    if (this.stepCount % 5 === 0) this.cut(from, dir, Math.min(foe, world_));
    if (foe < world_) return end;
    const e = hit && registry.get(hit.collider.handle);
    if (!e || this.stepCount % 5 !== 0) return end;
    this.ctx.events.push({ t: 'fx', kind: 'spark', x: end.x, y: end.y, z: end.z, s: 1 });
    if (e.type === 'chunk') this.destruction.damage(e.i, 5, scale(dir, 4));
    else if (e.type === 'car') {
      const car = this.vehicles.slots[e.i];
      if (car && !car.held) {
        this.vehicles.wake(e.i, this.traffic);
        this.vehicles.damage(e.i, 9, end);
      }
    } else if (e.type === 'prop') this.props.topple(e.i, scale(dir, 6));
    else if (e.type === 'debris') {
      const s = this.debris.slots[e.i]!;
      s.body.setEnabled(true);
      s.body.applyImpulse(scale(dir, s.body.mass() * 3), true);
    }
    this.animals.scare(end, 8);
    if (this.stepCount % 30 === 0) this.pedestrians.notify(end, 18, 'destruction');
    return end;
  }

  /** Quem está no caminho do raio, até onde ele chega. */
  private cut(from: Vec3, dir: Vec3, reach: number) {
    const flat = dir.x * dir.x + dir.z * dir.z;
    this.pedestrians.slots.forEach((p, i) => {
      if (!p) return;
      // Ponto do raio mais perto do eixo do corpo.
      const along = flat > 1e-6 ? ((p.x - from.x) * dir.x + (p.z - from.z) * dir.z) / flat : (p.y + 1 - from.y) / dir.y;
      const t = Math.max(0, Math.min(reach, along));
      const height = from.y + dir.y * t - p.y;
      // Corpo caído fica rente ao chão.
      const lying = p.state === PedState.Dead || p.state === PedState.Down;
      if (Math.hypot(from.x + dir.x * t - p.x, from.z + dir.z * t - p.z) > (lying ? 1 : 0.5) || height < -0.2 || height > (lying ? 0.8 : 2.1)) return;
      this.pedestrians.slice(i, lying ? 1 : height, from, true, !this.fighting);
    });
  }

  /** Super sopro: um cone de vento que arrasta o que encontra e estilhaça vidros. */
  private breath(from: Vec3, dir: Vec3) {
    const inCone = (at: Vec3) => {
      const d = sub(at, from);
      const length = Math.hypot(d.x, d.y, d.z);
      return length < 17 && (length < 2.5 || (d.x * dir.x + d.y * dir.y + d.z * dir.z) / length > 0.72);
    };
    const push = (strength: number, lift: number): Vec3 => ({ x: dir.x * strength, y: dir.y * strength + lift, z: dir.z * strength });
    for (const e of queryBall(this.ctx, add(from, scale(dir, 8)), 10)) {
      if (e.type === 'chunk') {
        const c = this.destruction.chunk(e.i);
        if (c && c.kind === ChunkKind.Glass && inCone(c)) this.destruction.damage(e.i, 9, push(9, 1));
      } else if (e.type === 'car') {
        const car = this.vehicles.slots[e.i];
        if (!car || car.held || !inCone(car.body.translation())) continue;
        this.vehicles.wake(e.i, this.traffic);
        car.body.applyImpulse(scale(push(17, 5), car.body.mass()), true);
        car.prevVel = { ...car.body.linvel() };
        this.vehicles.damage(e.i, 12, from);
      } else if (e.type === 'debris') {
        const s = this.debris.slots[e.i]!;
        if (s.held || !inCone(s.body.translation())) continue;
        s.body.setEnabled(true);
        s.body.applyImpulse(scale(push(20, 4), s.body.mass()), true);
      } else if (e.type === 'prop') {
        const at = this.props.position(e.i);
        if (!at || !inCone(at)) continue;
        const slot = this.props.topple(e.i, push(24, 3));
        const f = slot === null ? null : this.props.fallen[slot];
        if (f) f.body.applyImpulse(scale(push(12, 4), f.body.mass()), true);
      }
    }
    this.pedestrians.slots.forEach((p, i) => {
      if (p && inCone({ x: p.x, y: 1, z: p.z })) this.pedestrians.knock(i, dir.x * 14, dir.z * 14, true);
    });
    this.animals.scare(add(from, scale(dir, 8)), 14);
    this.pedestrians.notify(from, 35, 'power');
    this.ctx.events.push({ t: 'fx', kind: 'breath', x: from.x + dir.x, y: from.y - 0.1, z: from.z + dir.z, s: 1, dir });
  }

  /** Coloca o herói voando sobre outro lugar; o mundo carrega ao redor. */
  travel(to: Vec3) {
    this.player.teleport(to);
    this.player.mode = PlayerMode.Flying;
    this.player.energy = 100;
  }

  /** Golpe concentrado em uma direção. */
  private impact(center: Vec3, radius: number, power: number, dir: Vec3, byPlayer = true) {
    if (byPlayer) {
      this.attackedAt = this.stepCount;
      this.threats.hit(center, radius, power * 4);
    }
    let hits = 0;
    let walls = 0;
    for (const e of queryBall(this.ctx, center, radius)) {
      if (e.type === 'chunk') {
        if (this.destruction.damage(e.i, power, scale(dir, power * 1.1))) walls++;
        hits++;
      } else if (e.type === 'car') {
        const car = this.vehicles.slots[e.i];
        if (!car || car.held) continue;
        this.vehicles.wake(e.i, this.traffic);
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
        const slot = this.props.topple(e.i, scale(dir, power * 2));
        const f = slot === null ? null : this.props.fallen[slot];
        if (f) f.body.applyImpulse(scale(dir, f.body.mass() * power * 0.5), true);
        hits++;
      }
    }
    this.pedestrians.slots.forEach((p, i) => {
      // O golpe final (ou um ataque pesado) mata; um segundo golpe em quem caiu também.
      if (p && Math.hypot(p.x - center.x, p.z - center.z) < radius && Math.abs(center.y - p.y - 1) < 2.5) // Um soco não joga longe: a pessoa cai ali mesmo, ao alcance do próximo golpe.
        this.pedestrians.hurt(i, byPlayer ? this.severity(power >= 16 ? 3 : 2) : 1, dir.x * power * 0.35, dir.z * power * 0.35, byPlayer);
    });
    this.animals.scare(center, radius + 4);
    this.ctx.events.push({ t: 'fx', kind: 'punch', x: center.x, y: center.y, z: center.z, s: hits ? radius : radius * 0.4 });
    if (hits) this.pedestrians.notify(center, 24 + radius * 4, 'destruction');
    if (byPlayer && walls) this.blame(walls * 0.06);
  }

  /** Onda radial: empurra, derruba e quebra o que estiver por perto. */
  shockwave(center: Vec3, radius: number, power: number, ignoreCar = -1, byPlayer = false) {
    if (byPlayer) {
      this.attackedAt = this.stepCount;
      this.threats.hit(center, radius, power * 5, power > 14 ? 0.8 : 0);
    }
    let walls = 0;
    const falloff = (at: Vec3) => Math.max(0, 1 - distance(center, at) / (radius * 1.25));
    const outward = (at: Vec3, strength: number): Vec3 => {
      const d = normalize({ x: at.x - center.x, y: 0, z: at.z - center.z });
      return { x: d.x * strength, y: strength * 0.55, z: d.z * strength };
    };
    for (const e of queryBall(this.ctx, center, radius)) {
      if (e.type === 'chunk') {
        const c = this.destruction.chunk(e.i);
        if (c && this.destruction.damage(e.i, power * (0.45 + falloff(c)), outward(c, power * 0.6))) walls++;
      } else if (e.type === 'car') {
        const car = this.vehicles.slots[e.i];
        if (!car || car.held || e.i === ignoreCar) continue;
        this.vehicles.wake(e.i, this.traffic);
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
        const at = this.props.position(e.i);
        if (!at) continue;
        const push = outward(at, power * 1.5);
        const slot = this.props.topple(e.i, push);
        const f = slot === null ? null : this.props.fallen[slot];
        if (f) f.body.applyImpulse(scale(push, f.body.mass() * 0.4), true);
      }
    }
    this.pedestrians.slots.forEach((p, i) => {
      if (!p) return;
      const d = Math.hypot(p.x - center.x, p.z - center.z);
      if (d < radius && center.y < 4) {
        const n = d > 0.01 ? { x: (p.x - center.x) / d, z: (p.z - center.z) / d } : { x: 1, z: 0 };
        this.pedestrians.knock(i, n.x * power * 0.6, n.z * power * 0.6, byPlayer);
      }
    });
    this.pedestrians.notify(center, radius * 4 + 10, 'destruction');
    if (byPlayer && walls) this.blame(walls * 0.035);
    this.animals.scare(center, radius * 3 + 8);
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
    this.animals.scare(center, 50);
  }

  /** Varre o anel que a onda acabou de alcançar: nada de pé resiste no miolo. */
  private updateBlast() {
    const b = this.blast;
    if (!b || this.stepCount % 4 !== 0) return;
    const inner = b.radius;
    b.radius = Math.min(CATACLYSM_RADIUS, b.radius + 3);
    const { rng } = this.ctx;
    const inRing = (x: number, z: number) => {
      const d = Math.hypot(x - b.x, z - b.z);
      return d >= inner && d < b.radius ? d : -1;
    };
    const outward = (x: number, z: number, strength: number): Vec3 => {
      const n = normalize({ x: x - b.x, y: 0, z: z - b.z });
      return { x: n.x * strength, y: strength * 0.5, z: n.z * strength };
    };
    for (const def of this.blocks.values()) {
      if (Math.hypot(def.i * PITCH + PITCH / 2 - b.x, def.j * PITCH + PITCH / 2 - b.z) > b.radius + PITCH) continue;
      for (const c of def.chunks) {
        const d = inRing(c.x, c.z);
        // Nas bordas sobram ruínas.
        if (d < 0 || !rng.chance(Math.min(1, 2.6 * (1 - d / CATACLYSM_RADIUS) + 0.1))) continue;
        if (this.destruction.damage(chunkId(def.key, c.id), 1e4, outward(c.x, c.z, 11))) b.walls++;
      }
    }
    this.vehicles.slots.forEach((car, i) => {
      if (!car || car.held) return;
      const at = car.body.translation();
      if (inRing(at.x, at.z) < 0) return;
      this.vehicles.wake(i, this.traffic);
      car.body.applyImpulse(scale(outward(at.x, at.z, 24), car.body.mass()), true);
      this.vehicles.damage(i, 90, { x: b.x, y: 1, z: b.z });
      car.prevVel = { ...car.body.linvel() };
    });
    this.pedestrians.slots.forEach((p, i) => {
      if (!p || inRing(p.x, p.z) < 0) return;
      const v = outward(p.x, p.z, 9);
      this.pedestrians.knock(i, v.x, v.z, true);
    });
    for (const t of this.threats.list) if (inRing(t.x, t.z) >= 0) this.threats.damage(t, 900);
    for (const e of queryBall(this.ctx, { x: b.x, y: 1, z: b.z }, b.radius)) {
      if (e.type === 'prop') {
        const at = this.props.position(e.i);
        if (at && inRing(at.x, at.z) >= 0) this.props.topple(e.i, outward(at.x, at.z, 20));
      }
    }
    if (b.radius < CATACLYSM_RADIUS) return;
    this.attackedAt = this.stepCount;
    this.blame(Math.min(70, b.walls * 0.035));
    this.pedestrians.notify({ x: b.x, y: 0, z: b.z }, CATACLYSM_RADIUS * 2, 'explosion');
    this.blast = null;
  }

  /** Objetos rápidos quebram paredes antes de o motor resolver a colisão. */
  private sweepProjectiles() {
    const hazards: { x: number; y: number; z: number; vx: number; vz: number; r: number }[] = [];
    const check = (body: RAPIER.RigidBody, radius: number, destroys: boolean) => {
      const v = body.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      if (speed < 5) return;
      const p = body.translation();
      hazards.push({ x: p.x, y: p.y, z: p.z, vx: v.x, vz: v.z, r: radius });
      if (destroys && speed > 17) this.sweep(p, v, radius);
    };
    for (const car of this.vehicles.slots) {
      if (!car || car.route || car.held || car.body.isSleeping()) continue;
      check(car.body, car.half.z, true);
      if (!car.missile) continue;
      const v = car.body.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      if (speed < 8) car.missile = false;
      else this.threats.hit(car.body.translation(), car.half.z, speed * 7, 1, true);
    }
    for (const s of this.debris.slots) {
      if (s.color < 0 || s.held || !s.body.isEnabled() || s.body.isSleeping()) continue;
      // Só o que foi arremessado destrói; senão um golpe vira reação em cadeia.
      check(s.body, Math.max(s.hx, s.hz, s.hy) + 0.2, s.projectile);
      const v = s.body.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      if (s.projectile && speed < 8) s.projectile = false;
      else if (s.projectile) this.threats.hit(s.body.translation(), Math.max(s.hx, s.hz) + 0.3, speed * 3, 0.5, true);
    }
    return hazards;
  }

  step() {
    const start = performance.now();
    this.stepCount++;
    this.hour += DT / 60;
    if (this.hour >= 24) {
      this.hour -= 24;
      this.day++;
    }
    this.player.update(this.input, DT);
    for (const k of EDGE_KEYS) this.input[k] = false;
    this.recenter();
    this.stream(1);
    this.traffic.playerPos = this.player.pos;
    this.vehicles.update(DT, this.stepCount, this.traffic);
    const hazards = this.sweepProjectiles();
    this.pedestrians.update(DT, this.stepCount, this.player.pos, hazards, this.player.holding !== null);
    this.animals.update(DT, this.player.pos);
    this.destruction.update();
    this.shots.update(DT);
    this.powers.update(DT);
    this.updateBlast();
    this.threats.update(DT, this.stepCount);
    this.story.update(DT);
    this.construction.update(this.stepCount, this.blocks, this.player.pos, this.attackedAt);
    this.residents.update(this.stepCount, this.player.pos);
    this.wade();
    this.lunar();
    if (this.stepCount % 30 === 0) {
      this.debris.updateAdaptive(this.player.pos);
      this.props.updateAdaptive(this.player.pos);
    }
    this.ctx.world.step();
    this.vehicles.postStep(DT);
    this.stepMs = this.stepMs * 0.9 + (performance.now() - start) * 0.1;
  }

  /** Na Lua tudo cai devagar. */
  private lunar() {
    const moon = isMoon(blockIndex(this.player.pos.z));
    this.player.gravity = moon ? 0.17 : 1;
    this.ctx.world.gravity = { x: 0, y: moon ? -3.3 : -20, z: 0 };
  }

  /** Na água o herói nada: devagar e espirrando. */
  private wade() {
    const p = this.player;
    const wet = p.pos.y < 2 && isWater(p.pos.x, p.pos.z);
    p.wading = wet;
    this.splashWait -= DT;
    if (wet && this.splashWait <= 0 && Math.hypot(p.vel.x, p.vel.z) > 1.5) {
      this.splashWait = 0.18;
      this.ctx.events.push({ t: 'fx', kind: 'splash', x: p.pos.x, y: 0.3, z: p.pos.z, s: Math.min(3, Math.hypot(p.vel.x, p.vel.z) / 12 + 0.6) });
    }
  }

  takeEvents(): SimEvent[] {
    const broken: SimEvent[] = this.destruction.takeBroken().map(([block, ids]) => ({ t: 'broken', block, ids }));
    for (const e of broken) if (e.t === 'broken') this.residents.broken(e.block, e.ids, this.player.pos);
    const events = broken.concat(this.restored, this.ctx.events);
    this.restored = [];
    this.ctx.events.length = 0;
    return events;
  }

  writeSnapshot(out: Float32Array) {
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
    out[H.turbo] = p.turbo ? 1 : 0;
    out[H.beam] = p.beaming ? 1 : 0;
    out[H.bx] = p.beamEnd.x; out[H.by] = p.beamEnd.y; out[H.bz] = p.beamEnd.z;
    out[H.hour] = this.hour;
    out[H.fame] = this.fame;
    out[H.form] = p.form.id;
    const m = this.story.mission;
    out[H.mission] = m ? m.id : -1;
    out[H.mdone] = m?.done ?? 0;
    out[H.mtotal] = m?.total ?? 0;
    out[H.mtime] = m?.time ?? 0;
    const marker = m ? m.marker : this.story.crimeAt;
    out[H.marker] = marker ? 1 : 0;
    out[H.mx] = marker?.x ?? 0;
    out[H.my] = marker?.y ?? 0;
    out[H.mz] = marker?.z ?? 0;
    out[H.wanted] = this.story.stars;
    for (let i = 0; i < MAX_THREATS; i++) {
      const t = this.threats.slots[i];
      const at = THREATS_AT + i * THREAT_STRIDE;
      out[at] = t ? t.uid : 0;
      if (!t) continue;
      out[at + 1] = t.kind;
      out[at + 2] = t.x; out[at + 3] = t.y; out[at + 4] = t.z;
      out[at + 5] = t.yaw;
      out[at + 6] = t.hp / THREATS[t.kind].hp;
      out[at + 7] = t.state;
    }
    for (let i = 0; i < MAX_SHOTS; i++) {
      const s = this.shots.slots[i];
      const at = SHOTS_AT + i * SHOT_STRIDE;
      out[at] = s ? s.kind : -1;
      if (!s) continue;
      out[at + 1] = s.x; out[at + 2] = s.y; out[at + 3] = s.z;
      out[at + 4] = s.radius;
    }

    const pose = (at: number, body: RAPIER.RigidBody) => {
      const t = body.translation();
      const q = body.rotation();
      out[at] = t.x; out[at + 1] = t.y; out[at + 2] = t.z;
      out[at + 3] = q.x; out[at + 4] = q.y; out[at + 5] = q.z; out[at + 6] = q.w;
    };
    this.vehicles.slots.forEach((c, i) => {
      const at = CARS_AT + i * CAR_STRIDE;
      out[at] = c ? c.uid : 0;
      if (!c) return;
      out[at + 1] = c.type;
      out[at + 2] = c.color;
      pose(at + 3, c.body);
      out[at + 10] = c.health;
      out[at + 11] = c.exploded ? 1 : 0;
      out[at + 12] = c.held ? 0 : c.speed;
      out[at + 13] = c.rider ? 1 : 0;
    });
    this.pedestrians.slots.forEach((ped, i) => {
      const at = PEDS_AT + i * PED_STRIDE;
      out[at] = ped ? ped.uid : 0;
      if (!ped) return;
      out[at + 1] = ped.x; out[at + 2] = ped.y; out[at + 3] = ped.z;
      out[at + 4] = ped.yaw;
      out[at + 5] = ped.state;
      out[at + 6] = ped.person;
      out[at + 7] = ped.gesture;
      out[at + 8] = ped.role;
      out[at + 9] = ped.lost;
      out[at + 10] = ped.family;
    });
    this.animals.slots.forEach((a, i) => {
      const at = ANIMALS_AT + i * ANIMAL_STRIDE;
      out[at] = a ? a.uid : 0;
      if (!a) return;
      out[at + 1] = a.kind;
      out[at + 2] = a.x; out[at + 3] = a.y; out[at + 4] = a.z;
      out[at + 5] = a.yaw;
      out[at + 6] = a.state;
    });
    this.props.fallen.forEach((f, i) => {
      const at = FALLEN_AT + i * FALLEN_STRIDE;
      out[at] = f ? f.type : -1;
      if (f) pose(at + 1, f.body);
    });
    for (let i = 0; i < DEBRIS_MAX; i++) {
      const s = this.debris.slots[i]!;
      const at = DEBRIS_AT + i * DEBRIS_STRIDE;
      out[at] = s.color;
      if (s.color < 0) continue;
      pose(at + 1, s.body);
      out[at + 8] = s.hx; out[at + 9] = s.hy; out[at + 10] = s.hz;
    }
  }

  serialize(): SaveData {
    const p = this.player;
    const sets = (map: Map<number, Set<number>>): [number, number[]][] => [...map].map(([k, v]) => [k, [...v]]);
    return {
      version: SAVE_VERSION,
      seed: this.seed,
      savedAt: Date.now(),
      player: { ...p.pos, health: p.health, flying: p.mode === 2, form: p.form.id },
      broken: sets(this.destruction.destroyed),
      props: sets(this.props.down),
      cars: this.vehicles.savedCars(),
      taken: [...this.vehicles.taken],
      craters: this.craters.map((c) => ({ ...c })),
      hour: this.hour,
      day: this.day,
      fame: this.fame,
      memories: this.pedestrians.savedMemories(),
      rubble: this.debris.slots.flatMap((d) => {
        if (d.color < 0 || d.held) return [];
        const t = d.body.translation();
        const q = d.body.rotation();
        return [[d.color, t.x, t.y, t.z, q.x, q.y, q.z, q.w, d.hx, d.hy, d.hz]];
      }),
    };
  }

  /** Aplica o salvamento antes de o mundo ser carregado. */
  private load(save: SaveData) {
    this.hour = save.hour % 24;
    this.day = save.day ?? 0;
    this.fame = save.fame;
    this.pedestrians.loadMemories(save.memories);
    for (const [key, ids] of save.broken) this.destruction.destroyed.set(key, new Set(ids));
    for (const [key, ids] of save.props) this.props.down.set(key, new Set(ids));
    this.vehicles.loadSave(save.cars, save.taken);
    for (const r of save.rubble) {
      if (r.length !== 11 || !r.every(Number.isFinite)) continue;
      const [color, x, y, z, qx, qy, qz, qw, hx, hy, hz] = r as number[];
      const slot = this.debris.spawn(color!, { x: x!, y: y!, z: z! }, { x: hx!, y: hy!, z: hz! }, { x: 0, y: 0, z: 0 }, { x: qx!, y: qy!, z: qz!, w: qw! });
      const body = this.debris.slots[slot]!.body;
      body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      body.sleep();
    }
    this.craters = save.craters.slice(-MAX_CRATERS);
    for (const c of this.craters) this.restored.push({ t: 'fx', kind: 'crater', x: c.x, y: 0, z: c.z, s: c.s });
    this.player.teleport({ x: save.player.x, y: save.player.y + 0.1, z: save.player.z });
    this.player.health = save.player.health;
    this.player.transform(save.player.form ?? 0);
    this.ctx.events.length = 0;
    if (save.player.flying && this.player.form.flies) this.player.mode = 2;
  }
}
