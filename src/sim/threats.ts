/**
 * Vilões, monstros, alienígenas, polícia e alvos de missão. Não são corpos
 * físicos: andam, voam e atacam, e levam dano de tudo o que o herói fizer.
 */
import { MAX_THREATS, PITCH } from '../shared/constants';
import { distance, lerpAngle, normalize, sub, type Vec3 } from '../shared/math';
import { THREATS, ThreatKind, ThreatState, isGang, isHostile, isLaw, isTransport } from '../shared/threats';
import { segment } from '../shared/worldgen';
import { GROUPS, type SimContext } from './context';
import type { Player } from './player';
import { ShotKind, type Shot, type Shots } from './shots';

export interface Threat {
  uid: number;
  kind: ThreatKind;
  x: number; y: number; z: number;
  yaw: number;
  hp: number;
  state: ThreatState;
  timer: number;
  cooldown: number;
  stun: number;
  /** Carência para não levar várias vezes o mesmo encontrão. */
  rammed: number;
  /** Ponto para onde vai quando o herói está longe. */
  goal: Vec3;
  age: number;
  detour: number;
  dir: number;
  /** Marca quem pertence ao evento ou missão em andamento. */
  tag: number;
  /** Etapa do comportamento (a viatura já desembarcou, por exemplo). */
  stage: number;
}

export interface ThreatHost {
  player: Player;
  shots: Shots;
  shockwave(center: Vec3, radius: number, power: number): void;
  impact(center: Vec3, radius: number, power: number, dir: Vec3): void;
  alarm(at: Vec3, radius: number, kind: 'monster' | 'alien' | 'villain'): void;
  defeated(threat: Threat, byHero: boolean): void;
}

export class Threats {
  readonly slots: (Threat | null)[] = new Array(MAX_THREATS).fill(null);
  private nextUid = 1;

  constructor(private ctx: SimContext, private host: ThreatHost) {}

  get list(): Threat[] {
    return this.slots.filter((t): t is Threat => t !== null);
  }

  find(uid: number) {
    return this.slots.find((t) => t?.uid === uid) ?? null;
  }

  spawn(kind: ThreatKind, x: number, y: number, z: number, tag = 0, emerge = 0): Threat | null {
    const slot = this.slots.indexOf(null);
    if (slot < 0) return null;
    const def = THREATS[kind];
    const t: Threat = {
      uid: this.nextUid++, kind, x, y, z, yaw: 0, hp: def.hp, state: emerge > 0 ? ThreatState.Emerging : ThreatState.Moving,
      timer: emerge, cooldown: this.ctx.rng.range(1, 2.5), stun: 0, rammed: 0, goal: { x, y, z }, age: 0, detour: 0, dir: this.ctx.rng.int(0, 3), tag, stage: 0,
    };
    // O monstro começa debaixo da terra; a nave, lá no alto.
    if (emerge > 0) t.y = kind === ThreatKind.Ship ? y + 180 : y - def.height;
    this.slots[slot] = t;
    return t;
  }

  clear(tag: number) {
    this.slots.forEach((t, i) => { if (t?.tag === tag) this.slots[i] = null; });
  }

  /** Fere tudo o que estiver numa esfera. Fogo só apaga com vento ou gelo. */
  hit(center: Vec3, radius: number, damage: number, stun = 0, ram = false, byHero = true) {
    for (const t of this.slots) {
      if (!t || t.state === ThreatState.Dying || t.kind === ThreatKind.Victim) continue;
      const def = THREATS[t.kind];
      if (Math.hypot(t.x - center.x, t.z - center.z) > radius + def.radius) continue;
      if (center.y < t.y - radius || center.y > t.y + def.height + radius) continue;
      if (t.kind === ThreatKind.Fire && stun <= 0) continue;
      if (ram) {
        if (t.rammed > 0) continue;
        t.rammed = 0.6;
      }
      this.damage(t, damage, byHero);
      if (stun > 0 && !def.boss) t.stun = Math.max(t.stun, stun);
      else if (stun > 1) t.stun = Math.max(t.stun, stun * 0.35);
    }
  }

  damage(t: Threat, amount: number, byHero = true) {
    if (t.state === ThreatState.Dying || t.state === ThreatState.Emerging) return;
    t.hp -= amount;
    if (t.hp > 0) return;
    t.hp = 0;
    t.state = ThreatState.Dying;
    const def = THREATS[t.kind];
    t.timer = def.height > 10 ? 3 : 1.2;
    if (t.kind !== ThreatKind.Fire) {
      this.ctx.events.push({ t: 'fx', kind: t.kind === ThreatKind.Ship || t.kind === ThreatKind.Van ? 'explosion' : 'collapse', x: t.x, y: t.y + def.height / 2, z: t.z, s: Math.min(6, def.radius + 1) });
    }
    this.host.defeated(t, byHero);
  }

  /** Distância até a primeira ameaça no caminho do raio. */
  raycast(from: Vec3, dir: Vec3, max: number): number {
    let best = max;
    for (const t of this.slots) {
      if (!t || t.state === ThreatState.Dying || t.kind === ThreatKind.Victim) continue;
      const def = THREATS[t.kind];
      // Cilindro em pé cobrindo o corpo inteiro: o raio entra pelo lado ou pelas tampas.
      const radius = Math.max(def.radius, 0.7);
      const [ox, oz] = [from.x - t.x, from.z - t.z];
      const a = dir.x * dir.x + dir.z * dir.z;
      const b = ox * dir.x + oz * dir.z;
      const c = ox * ox + oz * oz - radius * radius;
      let enter = 0;
      let leave = best;
      if (a < 1e-9) {
        if (c > 0) continue;
      } else {
        const root = b * b - a * c;
        if (root < 0) continue;
        enter = Math.max(enter, (-b - Math.sqrt(root)) / a);
        leave = Math.min(leave, (-b + Math.sqrt(root)) / a);
      }
      const [low, high] = [t.y - 0.2, t.y + def.height + 0.2];
      if (Math.abs(dir.y) < 1e-9) {
        if (from.y < low || from.y > high) continue;
      } else {
        const [s0, s1] = [(low - from.y) / dir.y, (high - from.y) / dir.y];
        enter = Math.max(enter, Math.min(s0, s1));
        leave = Math.min(leave, Math.max(s0, s1));
      }
      if (enter <= leave) best = enter;
    }
    return best;
  }

  /** Um projétil do herói acertou alguém? */
  struckBy(shot: Shot): boolean {
    return this.slots.some((t) => {
      if (!t || t.state === ThreatState.Dying || t.kind === ThreatKind.Victim) return false;
      const def = THREATS[t.kind];
      return Math.hypot(t.x - shot.x, t.z - shot.z) < def.radius + shot.radius && shot.y > t.y - shot.radius && shot.y < t.y + def.height + shot.radius;
    });
  }

  private blocked(t: Threat, yaw: number) {
    const { R, world } = this.ctx;
    return world.castRay(new R.Ray({ x: t.x, y: 1, z: t.z }, { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) }), 2.5, true, undefined, GROUPS.staticOnly) !== null;
  }

  private move(t: Threat, to: Vec3, speed: number, dt: number, avoid: boolean) {
    const yaw = Math.atan2(to.x - t.x, to.z - t.z);
    if (avoid) {
      if (this.blocked(t, yaw + t.detour)) t.detour = [1.3, -1.3, 2.4, -2.4, Math.PI].find((o) => !this.blocked(t, yaw + o)) ?? Math.PI;
      else if (t.detour && !this.blocked(t, yaw)) t.detour = 0;
    }
    t.yaw = lerpAngle(t.yaw, yaw + t.detour, Math.min(1, dt * 5));
    t.x += Math.sin(t.yaw) * speed * dt;
    t.z += Math.cos(t.yaw) * speed * dt;
  }

  private shoot(t: Threat, kind: ShotKind, at: Vec3, height: number, speed: number, damage: number, radius: number, spread = 0) {
    const from = { x: t.x + Math.sin(t.yaw) * (THREATS[t.kind].radius + 0.4), y: t.y + height, z: t.z + Math.cos(t.yaw) * (THREATS[t.kind].radius + 0.4) };
    const { rng } = this.ctx;
    const d = normalize(sub({ x: at.x + rng.range(-spread, spread), y: at.y + rng.range(-spread, spread) * 0.4, z: at.z + rng.range(-spread, spread) }, from));
    this.host.shots.fire(kind, from, { x: d.x * speed, y: d.y * speed, z: d.z * speed }, radius, damage, false);
  }

  /** Segue as ruas, escolhendo nos cruzamentos: o furgão foge, a viatura persegue. */
  private drive(t: Threat, dt: number) {
    const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
    const step = THREATS[t.kind].speed * (t.stun > 0 ? 0.3 : 1) * dt;
    const [dx, dz] = dirs[t.dir]!;
    const along = dx ? t.x : t.z;
    const sign = dx || dz;
    const next = (sign > 0 ? Math.floor(along / PITCH) + 1 : Math.ceil(along / PITCH) - 1) * PITCH;
    if (Math.abs(next - along) <= step) {
      if (dx) t.x = next;
      else t.z = next;
      const [ix, iz] = [Math.round(t.x / PITCH), Math.round(t.z / PITCH)];
      const player = this.host.player.pos;
      const options = [0, 1, 2, 3].filter((d) => d !== (t.dir + 2) % 4 && segment(ix, iz, d));
      const chase = isLaw(t.kind);
      options.sort((a, b) => {
        const far = (d: number) => Math.hypot(t.x + dirs[d]![0] * PITCH - player.x, t.z + dirs[d]![1] * PITCH - player.z);
        return chase ? far(a) - far(b) : far(b) - far(a);
      });
      t.dir = options.length ? (this.ctx.rng.chance(chase ? 0.95 : 0.75) ? options[0]! : this.ctx.rng.pick(options)) : (t.dir + 2) % 4;
      return;
    }
    t.x += dx * step;
    t.z += dz * step;
    t.yaw = Math.atan2(dx, dz);
  }

  /** A viatura chega pelas ruas com a sirene, para e a tropa desce. */
  private patrol(t: Threat, dt: number, step: number) {
    // Depois de desembarcar, fica um tempo e vai embora.
    if (t.stage > 0) {
      if ((t.timer += dt) > 25) this.slots[this.slots.indexOf(t)] = null;
      return;
    }
    const player = this.host.player.pos;
    if (step % 180 === 0) this.ctx.events.push({ t: 'fx', kind: 'siren', x: t.x, y: 1, z: t.z, s: 1 });
    const flat = Math.hypot(player.x - t.x, player.z - t.z);
    // Se as ruas não levam mais perto, desembarcam onde deu.
    if (flat > 28 && !(t.age > 22 && flat < 80)) return this.drive(t, dt);
    t.stage = 1;
    t.timer = 0;
    const [rx, rz] = [Math.cos(t.yaw), -Math.sin(t.yaw)];
    const troop = t.kind === ThreatKind.SwatVan ? ThreatKind.Swat : t.kind === ThreatKind.ArmyTruck ? ThreatKind.Soldier : ThreatKind.Police;
    const count = troop === ThreatKind.Police ? 2 : 4;
    for (let k = 0; k < count; k++) {
      const side = k % 2 ? 1 : -1;
      const back = Math.floor(k / 2) * 1.6 - 0.8;
      this.spawn(troop, t.x + rx * side * 2.4 - Math.sin(t.yaw) * back, 0, t.z + rz * side * 2.4 - Math.cos(t.yaw) * back, t.tag);
    }
    if (troop === ThreatKind.Police) this.ctx.events.push({ t: 'toast', text: 'Polícia: “Parado! Mãos ao alto!”' });
  }

  /** O tanque avança pela rua até ter linha de tiro e então bombardeia. */
  private tank(t: Threat, dt: number, ready: boolean) {
    const player = this.host.player.pos;
    const flat = Math.hypot(player.x - t.x, player.z - t.z);
    if (flat > 34) return this.drive(t, dt);
    t.yaw = lerpAngle(t.yaw, Math.atan2(player.x - t.x, player.z - t.z), Math.min(1, dt * 2));
    if (ready && flat > 6) this.shoot(t, ShotKind.Shell, player, 2.3, 55, 20, 0.45, 1.5);
  }

  /** Foge do herói (ou da vítima) até sumir de vista. */
  private escape(t: Threat, dt: number, step: number) {
    const player = this.host.player.pos;
    const flat = Math.hypot(player.x - t.x, player.z - t.z);
    const from = flat < 30 ? player : t.goal;
    this.move(t, { x: t.x * 2 - from.x, y: 0, z: t.z * 2 - from.z }, THREATS[t.kind].speed, dt, step % 6 === 0);
    if (t.age > 45 || flat > 130) this.slots[this.slots.indexOf(t)] = null;
  }

  /** Integrante de gangue: troca tiros com a rival e não poupa quem se mete. */
  private brawl(t: Threat, dt: number, check: boolean, ready: boolean) {
    const def = THREATS[t.kind];
    const player = this.host.player.pos;
    const rival = t.kind === ThreatKind.GangRed ? ThreatKind.GangBlue : ThreatKind.GangRed;
    let foe: Threat | null = null;
    let gap = 60;
    for (const o of this.slots) {
      if (!o || o.kind !== rival || o.state === ThreatState.Dying) continue;
      const d = Math.hypot(o.x - t.x, o.z - t.z);
      if (d < gap) { gap = d; foe = o; }
    }
    const flat = Math.hypot(player.x - t.x, player.z - t.z);
    if (player.y < 9 && flat < Math.min(18, gap)) { foe = null; gap = flat; }
    else if (!foe) gap = Math.hypot(t.goal.x - t.x, t.goal.z - t.z);
    const at = foe ?? (gap === flat ? player : t.goal);
    t.y = 0;
    // Cada um luta de uma distância e se mexe de lado para não ficar parado.
    if (gap > 9 + (t.uid % 4) * 2) this.move(t, at, def.speed, dt, check);
    else {
      t.yaw = lerpAngle(t.yaw, Math.atan2(at.x - t.x, at.z - t.z), Math.min(1, dt * 7));
      const side = Math.sin(t.age * 1.7 + t.uid) * def.speed * 0.45 * dt;
      t.x += Math.cos(t.yaw) * side;
      t.z -= Math.sin(t.yaw) * side;
    }
    if (!ready || gap > 34 || (!foe && at === t.goal)) return;
    const target = { x: at.x, y: foe ? 1.2 : player.y, z: at.z };
    // Um em cada quatro arremessa coquetéis que arrebentam a rua.
    if (t.uid % 4 === 0) this.shoot(t, ShotKind.Fire, target, 1.6, 26, 7, 0.35, 2.5);
    else {
      this.shoot(t, ShotKind.Bullet, target, 1.3, 70, 3, 0.12, 1.5);
      if (foe && this.ctx.rng.chance(0.4)) this.damage(foe, 9, false);
    }
  }

  private act(t: Threat, dt: number, step: number) {
    const def = THREATS[t.kind];
    const player = this.host.player.pos;
    const flat = Math.hypot(player.x - t.x, player.z - t.z);
    const { rng } = this.ctx;
    const check = step % 6 === 0;
    const near = flat < (def.height > 10 ? 90 : 55);
    const prey = near ? player : t.goal;
    if (!near && Math.hypot(t.goal.x - t.x, t.goal.z - t.z) < 6) t.goal = { x: t.goal.x + rng.range(-45, 45), y: 6, z: t.goal.z + rng.range(-45, 45) };
    const ready = t.cooldown <= 0;
    if (ready) t.cooldown = def.cooldown * rng.range(0.85, 1.3);
    t.state = t.cooldown > def.cooldown - 0.5 ? ThreatState.Attacking : ThreatState.Moving;

    switch (t.kind) {
      case ThreatKind.GangRed:
      case ThreatKind.GangBlue:
        this.brawl(t, dt, check, ready);
        break;
      case ThreatKind.Demolisher: {
        // Avança sem desviar: o que estiver na frente vira entulho.
        if (flat > 4 || !near) this.move(t, prey, def.speed, dt, false);
        else t.yaw = lerpAngle(t.yaw, Math.atan2(player.x - t.x, player.z - t.z), Math.min(1, dt * 4));
        t.y = 0;
        const front = { x: t.x + Math.sin(t.yaw) * 2.4, y: 2.2, z: t.z + Math.cos(t.yaw) * 2.4 };
        if (step % 12 === 0) this.host.impact(front, 2.6, 15, { x: Math.sin(t.yaw), y: 0.2, z: Math.cos(t.yaw) });
        if (!ready) break;
        this.host.shockwave(front, 8, 17);
        if (distance(front, player) < 8) this.host.player.hurt(14);
        break;
      }
      case ThreatKind.Specter: {
        t.y = 0;
        t.yaw = Math.atan2(prey.x - t.x, prey.z - t.z);
        if (!ready) break;
        // Some e reaparece em outro ângulo antes de atirar.
        const a = rng.range(0, Math.PI * 2);
        this.ctx.events.push({ t: 'fx', kind: 'portal', x: t.x, y: 1.2, z: t.z, s: 1 });
        t.x = prey.x + Math.sin(a) * 14;
        t.z = prey.z + Math.cos(a) * 14;
        t.yaw = Math.atan2(prey.x - t.x, prey.z - t.z);
        this.ctx.events.push({ t: 'fx', kind: 'portal', x: t.x, y: 1.2, z: t.z, s: 1 });
        for (let k = 0; k < 3; k++) this.shoot(t, ShotKind.Dark, near ? player : { x: t.goal.x, y: rng.range(2, 14), z: t.goal.z }, 1.5, 30, 9, 0.55, 3);
        break;
      }
      case ThreatKind.Police:
      case ThreatKind.Swat:
      case ThreatKind.Soldier: {
        // Cada um cerca por um lado, e não atira em quem está fora de alcance.
        const side = t.uid * 2.4 + t.age * 0.12;
        const range = t.kind === ThreatKind.Swat ? 10 : t.kind === ThreatKind.Soldier ? 19 : 13;
        const post = near ? { x: player.x + Math.sin(side) * range, y: 0, z: player.z + Math.cos(side) * range } : t.goal;
        if (Math.hypot(post.x - t.x, post.z - t.z) > 2) this.move(t, post, def.speed, dt, check);
        else t.yaw = lerpAngle(t.yaw, Math.atan2(player.x - t.x, player.z - t.z), Math.min(1, dt * 6));
        t.y = 0;
        // A polícia dá voz de prisão antes do primeiro tiro; as tropas, não.
        const patience = t.kind === ThreatKind.Police ? 3.5 : 0.8;
        const [reach, ceiling] = t.kind === ThreatKind.Soldier ? [48, 40] : [32, 9];
        if (ready && t.age > patience && near && flat < reach && player.y < ceiling) this.shoot(t, ShotKind.Bullet, player, 1.3, 80, t.kind === ThreatKind.Police ? 4 : 5, 0.12, 1.4);
        break;
      }
      case ThreatKind.Tank:
        this.tank(t, dt, ready);
        break;
      case ThreatKind.Heli: {
        const angle = t.age * 0.35 + t.uid;
        const want = { x: player.x + Math.sin(angle) * 24, y: 0, z: player.z + Math.cos(angle) * 24 };
        if (Math.hypot(want.x - t.x, want.z - t.z) > 1.5) this.move(t, want, def.speed, dt, false);
        t.yaw = lerpAngle(t.yaw, Math.atan2(player.x - t.x, player.z - t.z), Math.min(1, dt * 4));
        t.y += (Math.max(18, player.y + 7) - t.y) * Math.min(1, dt * 0.8);
        // Rajadas curtas, com pausa.
        if (ready && flat < 55 && t.age % 3 < 1.4) this.shoot(t, ShotKind.Bullet, player, 0.4, 90, 3, 0.12, 2);
        break;
      }
      case ThreatKind.SuperSoldier: {
        // Voa atrás do herói e ataca de perto e de longe.
        const angle = t.uid * 2.1 + t.age * 0.6;
        const want = { x: player.x + Math.sin(angle) * 9, y: 0, z: player.z + Math.cos(angle) * 9 };
        if (Math.hypot(want.x - t.x, want.z - t.z) > 1) this.move(t, want, def.speed, dt, false);
        t.yaw = Math.atan2(player.x - t.x, player.z - t.z);
        t.y += (Math.max(0, player.y - 1) - t.y) * Math.min(1, dt * 2);
        if (!ready) break;
        if (distance(t, player) < 5) {
          this.host.shockwave({ x: t.x, y: t.y + 1, z: t.z }, 4.5, 12);
          this.host.player.hurt(12);
        } else if (flat < 60) this.shoot(t, ShotKind.Plasma, player, 1.5, 60, 10, 0.35, 0.8);
        break;
      }
      case ThreatKind.Piro:
      case ThreatKind.Alien: {
        const keep = 13;
        if (flat > keep || !near) this.move(t, prey, def.speed, dt, check);
        else t.yaw = lerpAngle(t.yaw, Math.atan2(player.x - t.x, player.z - t.z), Math.min(1, dt * 6));
        t.y = 0;
        if (!ready) break;
        const at = near ? player : { x: t.goal.x, y: rng.range(1, 8), z: t.goal.z };
        if (t.kind === ThreatKind.Piro) this.shoot(t, ShotKind.Fire, at, 1.4, 34, 11, 0.5, 1.5);
        else this.shoot(t, ShotKind.Plasma, at, 1.2, 42, 6, 0.28, 2);
        break;
      }
      case ThreatKind.Golias: {
        if (flat > 5 || !near) this.move(t, prey, def.speed, dt, false);
        t.y = 0;
        if (!ready) break;
        const at = { x: t.x + Math.sin(t.yaw) * 3, y: 1.4, z: t.z + Math.cos(t.yaw) * 3 };
        this.host.shockwave(at, 6.5, 15);
        if (distance(at, player) < 6.5) this.host.player.hurt(14);
        break;
      }
      case ThreatKind.Vendaval:
      case ThreatKind.Guardian: {
        const orbit = t.age * 0.5;
        const want = { x: prey.x + Math.sin(orbit) * 16, y: 0, z: prey.z + Math.cos(orbit) * 16 };
        const height = near ? Math.max(3, player.y + 3) : 16;
        if (Math.hypot(want.x - t.x, want.z - t.z) > 1) this.move(t, want, def.speed, dt, false);
        t.yaw = Math.atan2(prey.x - t.x, prey.z - t.z);
        t.y += (height - t.y) * Math.min(1, dt * 1.5);
        if (!ready) break;
        if (t.kind === ThreatKind.Guardian) this.shoot(t, ShotKind.Fire, near ? player : t.goal, 1.3, 48, 9, 0.4, 1);
        else {
          const at = near ? { x: player.x + rng.range(-3, 3), y: player.y, z: player.z + rng.range(-3, 3) } : { x: t.goal.x, y: 2, z: t.goal.z };
          this.ctx.events.push({ t: 'fx', kind: 'lightning', x: at.x, y: at.y, z: at.z, s: 1 });
          this.host.shockwave(at, 4, 13);
          if (distance(at, player) < 3.5) this.host.player.hurt(12);
        }
        break;
      }
      case ThreatKind.Golem:
      case ThreatKind.Serpe: {
        if (flat > def.radius + 3) this.move(t, prey, def.speed, dt, false);
        else t.yaw = lerpAngle(t.yaw, Math.atan2(player.x - t.x, player.z - t.z), Math.min(1, dt * 2));
        t.y = 0;
        if (!ready) break;
        const reach = def.radius + 1;
        const at = { x: t.x + Math.sin(t.yaw) * reach, y: 1.5, z: t.z + Math.cos(t.yaw) * reach };
        this.host.shockwave(at, 9, 17);
        if (Math.hypot(at.x - player.x, at.z - player.z) < 9 && player.y < 14) this.host.player.hurt(16);
        this.ctx.events.push({ t: 'fx', kind: 'collapse', x: at.x, y: 0.5, z: at.z, s: 0.6 });
        if (t.kind === ThreatKind.Serpe && near && rng.chance(0.6)) {
          for (let k = 0; k < 3; k++) this.shoot(t, ShotKind.Fire, player, 17, 40, 8, 0.9, 4);
        } else if (t.kind === ThreatKind.Golem && near && player.y > 6) this.shoot(t, ShotKind.Rock, player, 18, 45, 15, 1.4, 2);
        break;
      }
      case ThreatKind.Ship: {
        const hover = { x: t.goal.x + Math.sin(t.age * 0.2) * 25, y: 0, z: t.goal.z + Math.cos(t.age * 0.2) * 25 };
        this.move(t, hover, def.speed, dt, false);
        t.y += (34 - t.y) * Math.min(1, dt);
        if (!ready) break;
        if (near) this.shoot(t, ShotKind.Plasma, player, 0, 50, 7, 0.6, 3);
        const aliens = this.list.filter((o) => o.kind === ThreatKind.Alien && o.tag === t.tag).length;
        if (aliens < 7) this.spawn(ThreatKind.Alien, t.x + rng.range(-5, 5), 0, t.z + rng.range(-5, 5), t.tag);
        break;
      }
    }
  }

  update(dt: number, step: number) {
    for (let i = 0; i < MAX_THREATS; i++) {
      const t = this.slots[i];
      if (!t) continue;
      const def = THREATS[t.kind];
      t.age += dt;
      t.rammed -= dt;
      if (t.state === ThreatState.Dying) {
        if ((t.timer -= dt) <= 0) this.slots[i] = null;
        else if (t.kind === ThreatKind.Ship) t.y = Math.max(0, t.y - 30 * dt);
        continue;
      }
      if (t.state === ThreatState.Emerging) {
        const total = t.timer;
        t.timer -= dt;
        const goal = t.kind === ThreatKind.Ship ? 34 : 0;
        t.y += (goal - t.y) * Math.min(1, dt / Math.max(dt, total));
        if (t.kind !== ThreatKind.Ship && step % 8 === 0) this.ctx.events.push({ t: 'fx', kind: 'collapse', x: t.x, y: 0.5, z: t.z, s: 1.4 });
        if (t.timer <= 0) { t.state = ThreatState.Moving; t.y = goal; }
        continue;
      }
      // A polícia não assusta os moradores como um vilão.
      if (isHostile(t.kind) && !isLaw(t.kind) && step % 60 === i % 60) {
        this.host.alarm(t, isGang(t.kind) ? 24 : def.height > 10 || t.kind === ThreatKind.Ship ? 80 : 30, t.kind === ThreatKind.Alien || t.kind === ThreatKind.Ship ? 'alien' : def.height > 10 ? 'monster' : 'villain');
      }
      if (t.kind === ThreatKind.Fire) {
        if (step % 5 === 0) this.ctx.events.push({ t: 'fx', kind: 'fire', x: t.x, y: t.y + 0.5, z: t.z, s: 1.6 });
        continue;
      }
      if (t.stun > 0) {
        t.stun -= dt;
        t.state = ThreatState.Stunned;
        if (t.kind === ThreatKind.Van) this.drive(t, dt);
        continue;
      }
      if (t.kind === ThreatKind.Van) this.drive(t, dt);
      else if (isTransport(t.kind)) this.patrol(t, dt, step);
      else if (t.kind === ThreatKind.Robber) this.escape(t, dt, step + i);
      else if (isHostile(t.kind)) {
        t.cooldown -= dt;
        this.act(t, dt, step + i);
      }
    }
  }
}
