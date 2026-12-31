/** Os poderes de cada avatar (teclas V e G). */
import { Beast, FORMS, FormId } from '../shared/forms';
import { AnimalKind } from '../shared/worldgen';
import { add, normalize, scale, sub, type Vec3 } from '../shared/math';
import type { FxKind } from '../shared/protocol';
import { queryBall, type SimContext } from './context';
import type { DebrisPool } from './debris';
import type { Player } from './player';
import type { Props } from './props';
import { ShotKind, type Shots } from './shots';
import type { Vehicles } from './vehicles';

export interface PowerHost {
  player: Player;
  debris: DebrisPool;
  vehicles: Vehicles;
  props: Props;
  shots: Shots;
  beam(from: Vec3, dir: Vec3): Vec3;
  breath(from: Vec3, dir: Vec3): void;
  shockwave(center: Vec3, radius: number, power: number): void;
  impact(center: Vec3, radius: number, power: number, dir: Vec3): void;
  /** Fere (e opcionalmente paralisa) os inimigos numa esfera. */
  hit(center: Vec3, radius: number, damage: number, stun?: number): void;
  /** Distância até o primeiro inimigo na linha de tiro. */
  ray(from: Vec3, dir: Vec3, max: number): number;
  /** Posições de inimigos próximos, para poderes que perseguem. */
  targets(from: Vec3, radius: number): Vec3[];
  knockPeople(center: Vec3, radius: number, strength: number): void;
  cataclysm(center: Vec3): void;
  /** Espécie do bicho que está na mira, para o Metamorfo copiar. */
  aimedAnimal(from: Vec3, dir: Vec3): AnimalKind | null;
}

/** Ordem em que o Metamorfo troca de forma. */
const WHEEL = [FormId.Metamorfo as number, 10, 11, 12, 13, 14, 16, 15];
const COPIES: Record<AnimalKind, number> = {
  [AnimalKind.Dog]: 17, [AnimalKind.Cat]: 15, [AnimalKind.Pigeon]: 20, [AnimalKind.Cow]: 18, [AnimalKind.Horse]: 16, [AnimalKind.Camel]: 19,
};

interface Zone { kind: 'tornado' | 'well' | 'frost'; x: number; y: number; z: number; vx: number; vz: number; ttl: number; tick: number }

export class Powers {
  private zones: Zone[] = [];
  private wait = 0;
  private special = 0;
  /** Recarga do poder supremo e o golpe que está a caminho. */
  private rest = 0;
  private doom: { at: Vec3; delay: number; form: FormId } | null = null;
  private spikes: { at: Vec3; delay: number }[] = [];

  constructor(private ctx: SimContext, private host: PowerHost) {}

  private fx(kind: FxKind, at: Vec3, s = 1, dir?: Vec3) {
    this.ctx.events.push({ t: 'fx', kind, x: at.x, y: at.y, z: at.z, s, dir });
  }

  /** Onde a mira toca o mundo, até a distância dada. */
  private aimPoint(from: Vec3, dir: Vec3, reach: number): Vec3 {
    const { R, world } = this.ctx;
    const hit = world.castRay(new R.Ray(from, dir), reach, true, undefined, undefined, this.host.player.collider);
    return add(from, scale(dir, this.host.ray(from, dir, hit ? hit.timeOfImpact : reach)));
  }

  private spend(cost: number): boolean {
    const p = this.host.player;
    if (p.energy < cost) return false;
    p.energy -= cost;
    return true;
  }

  /** V segurado. Devolve o ponto final quando há um raio contínuo para desenhar. */
  primary(form: FormId, from: Vec3, dir: Vec3, dt: number): Vec3 | null {
    const h = this.host;
    const p = h.player;
    if (form === FormId.Aurora) {
      if (p.energy <= 0.5) return null;
      p.energy = Math.max(0, p.energy - 22 * dt);
      const end = h.beam(from, dir);
      h.hit(end, 1.2, 45 * dt);
      return end;
    }
    if (this.wait > 0) return null;
    if (FORMS[form]?.beast !== undefined) {
      this.maul(dir);
      return null;
    }
    if (form === FormId.Elastico) {
      if (!this.spend(5)) return null;
      this.wait = 0.34;
      // O braço estica até o alvo, a um quarteirão de distância.
      const at = this.aimPoint(from, dir, 34);
      this.fx('stretch', from, 1, at);
      h.hit(at, 1.6, 34, 0.5);
      h.impact(at, 1.4, 9, dir);
      return null;
    }
    const muzzle = add(from, scale(dir, form === FormId.Basalto ? 2 : 1));
    switch (form) {
      case FormId.Brasa:
        if (!this.spend(4)) return null;
        this.wait = 0.16;
        h.shots.fire(ShotKind.Fire, muzzle, scale(dir, 55), 0.45, 22, true);
        break;
      case FormId.Nevasca:
        if (!this.spend(4)) return null;
        this.wait = 0.14;
        h.shots.fire(ShotKind.Ice, muzzle, scale(dir, 65), 0.35, 12, true);
        break;
      case FormId.Basalto:
        if (!this.spend(12)) return null;
        this.wait = 0.55;
        h.shots.fire(ShotKind.Rock, muzzle, add(scale(dir, 42), { x: 0, y: 4, z: 0 }), 1, 90, true);
        break;
      case FormId.Faisca: {
        if (!this.spend(9)) return null;
        this.wait = 0.28;
        // Salta de alvo em alvo; sem inimigos, vai para onde se olha.
        let start = muzzle;
        const foes = h.targets(muzzle, 32);
        const chain = foes.length ? foes.slice(0, 4) : [this.aimPoint(from, dir, 40)];
        for (const at of chain) {
          this.fx('zap', start, 1, at);
          h.hit(at, 1.5, 24, 0.4);
          h.impact(at, 1.2, 7, dir);
          start = at;
        }
        break;
      }
      case FormId.Vortice: {
        if (!this.spend(14)) return null;
        this.wait = 0.6;
        const at = this.aimPoint(from, dir, 90);
        this.fx('lightning', at);
        h.hit(at, 4, 75, 0.6);
        h.shockwave(at, 4.5, 16);
        break;
      }
      case FormId.Umbra: {
        if (!this.spend(10)) return null;
        this.wait = 0.5;
        const flat = p.mode === 2 ? dir : normalize({ x: dir.x, y: Math.max(0, dir.y), z: dir.z });
        const end = this.aimPoint(from, flat, 30);
        const to = add(end, scale(flat, -1.2));
        this.fx('portal', p.pos, 1);
        p.teleport({ x: to.x, y: Math.max(0.95, to.y), z: to.z });
        this.fx('portal', p.pos, 1);
        h.hit(p.pos, 3.5, 30, 0.5);
        break;
      }
      case FormId.Colosso: {
        if (!this.spend(14)) return null;
        this.wait = 0.7;
        const base = { x: p.pos.x, y: 2.5, z: p.pos.z };
        const flat = normalize({ x: dir.x, y: 0, z: dir.z });
        for (let k = 1; k <= 4; k++) {
          const at = add(base, scale(flat, 4 + k * 4));
          h.impact(at, 3.2, 14, flat);
          h.hit(at, 3.5, 25);
          this.fx('dust', at, 2);
        }
        break;
      }
    }
    return null;
  }

  /** O ataque de cada bicho: bote, chifrada, pisão ou mordida. */
  private maul(dir: Vec3) {
    const h = this.host;
    const p = h.player;
    const { force, reach, size, beast } = p.form;
    if (!this.spend(5)) return;
    this.wait = 0.5;
    const flat = normalize({ x: dir.x, y: p.mode === 2 ? dir.y : 0, z: dir.z });
    // Salta para cima da presa.
    const lunge = beast === Beast.Touro || beast === Beast.Cavalo ? 30 : 16;
    p.vel.x = flat.x * lunge;
    p.vel.z = flat.z * lunge;
    const at = add(p.pos, scale(flat, 1.2 + reach));
    h.impact(at, 1.1 + reach * 0.6, 5 + force * 5, flat);
    h.hit(at, 1.4 + reach * 0.6, 14 + force * 16, 0.3);
    if (beast === Beast.Elefante || beast === Beast.Rex || beast === Beast.Gorila) h.shockwave({ x: at.x, y: Math.max(0.6, p.pos.y - size * 0.5), z: at.z }, 2.5 + reach, 4 * force);
  }

  /** B: o golpe que arrasa um bairro. Avisa antes de cair. */
  ultimate(form: FormId, from: Vec3, dir: Vec3) {
    const p = this.host.player;
    if (this.rest > 0 || p.energy < 80) {
      const text = this.rest > 0 ? `Poder supremo recarregando: ${Math.ceil(this.rest)} s` : 'Energia insuficiente para o poder supremo.';
      this.ctx.events.push({ t: 'toast', text });
      return;
    }
    p.energy -= 80;
    this.rest = 25;
    const aim = this.aimPoint(from, dir, 140);
    // Nunca em cima do próprio herói.
    const flat = normalize({ x: dir.x, y: 0, z: dir.z });
    const gap = Math.max(28, Math.hypot(aim.x - p.pos.x, aim.z - p.pos.z));
    const at = { x: p.pos.x + flat.x * gap, y: 0.5, z: p.pos.z + flat.z * gap };
    this.doom = { at, delay: 1.4, form };
    this.fx('omen', at, form);
  }

  /** G. */
  secondary(form: FormId, from: Vec3, dir: Vec3) {
    const h = this.host;
    const p = h.player;
    if (FORMS[form]?.beast !== undefined) {
      const seen = h.aimedAnimal(from, dir);
      let next = seen === null ? form : COPIES[seen];
      // Sem bicho novo na mira, segue a roda.
      if (next === form) next = WHEEL[(WHEEL.indexOf(form) + 1) % WHEEL.length]!;
      p.transform(next);
      return;
    }
    if (form === FormId.Elastico) {
      if (this.special > 0 || !this.spend(24)) return;
      this.special = 1.2;
      p.launch(add(scale(dir, 46), { x: 0, y: 16, z: 0 }));
      this.fx('stretch', p.pos, 1, add(p.pos, scale(dir, -6)));
      return;
    }
    if (this.special > 0 || !this.spend(form === FormId.Aurora ? 22 : 35)) return;
    this.special = form === FormId.Aurora ? 0.9 : 2;
    const feet = { x: p.pos.x, y: Math.max(0.6, p.pos.y - 0.3), z: p.pos.z };
    const flat = normalize({ x: dir.x, y: 0, z: dir.z });
    switch (form) {
      case FormId.Aurora:
        h.breath(from, dir);
        h.hit(add(from, scale(dir, 8)), 6, 30, 1);
        break;
      case FormId.Brasa:
        this.fx('fire', feet, 12);
        h.shockwave(feet, 12, 18);
        h.hit(feet, 12, 130);
        break;
      case FormId.Colosso:
        h.shockwave(feet, 17, 24);
        h.hit(feet, 17, 160, 1.2);
        break;
      case FormId.Faisca:
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          this.fx('zap', feet, 1, { x: feet.x + Math.cos(a) * 14, y: feet.y + 0.5, z: feet.z + Math.sin(a) * 14 });
        }
        h.hit(feet, 14, 70, 3);
        h.shockwave(feet, 7, 8);
        break;
      case FormId.Nevasca: {
        const at = this.aimPoint(from, dir, 40);
        this.zones.push({ kind: 'frost', x: at.x, y: Math.max(1, at.y), z: at.z, vx: 0, vz: 0, ttl: 5, tick: 0 });
        break;
      }
      case FormId.Basalto:
        for (let k = 1; k <= 7; k++) this.spikes.push({ at: add({ x: p.pos.x, y: 0.6, z: p.pos.z }, scale(flat, k * 3.4)), delay: k * 0.07 });
        break;
      case FormId.Vortice:
        this.zones.push({ kind: 'tornado', x: p.pos.x + flat.x * 6, y: 0, z: p.pos.z + flat.z * 6, vx: flat.x * 7, vz: flat.z * 7, ttl: 8, tick: 0 });
        break;
      case FormId.Umbra: {
        const at = this.aimPoint(from, dir, 45);
        this.zones.push({ kind: 'well', x: at.x, y: Math.max(4, at.y), z: at.z, vx: 0, vz: 0, ttl: 3, tick: 0 });
        break;
      }
    }
  }

  /** Arrasta o que houver num raio. `swirl` gira em volta; `pull` puxa para o centro. */
  private drag(center: Vec3, radius: number, pull: number, swirl: number, lift: number) {
    const push = (at: Vec3): Vec3 => {
      const d = normalize(sub(center, at));
      return { x: d.x * pull - d.z * swirl, y: d.y * pull + lift, z: d.z * pull + d.x * swirl };
    };
    for (const e of queryBall(this.ctx, center, radius)) {
      if (e.type === 'car') {
        const car = this.host.vehicles.slots[e.i];
        if (!car || car.held) continue;
        this.host.vehicles.wake(e.i);
        car.body.applyImpulse(scale(push(car.body.translation()), car.body.mass()), true);
        car.prevVel = { ...car.body.linvel() };
      } else if (e.type === 'debris') {
        const s = this.host.debris.slots[e.i]!;
        if (s.held) continue;
        s.body.setEnabled(true);
        s.body.applyImpulse(scale(push(s.body.translation()), s.body.mass()), true);
      } else if (e.type === 'prop') {
        const at = this.host.props.position(e.i);
        if (at) this.host.props.topple(e.i, push(at));
      }
    }
  }

  update(dt: number) {
    this.wait -= dt;
    this.special -= dt;
    this.rest -= dt;
    if (this.doom && (this.doom.delay -= dt) <= 0) {
      this.fx('nova', this.doom.at, this.doom.form);
      this.host.cataclysm(this.doom.at);
      this.doom = null;
    }
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      const s = this.spikes[i]!;
      if ((s.delay -= dt) > 0) continue;
      this.spikes.splice(i, 1);
      this.fx('rock', s.at, 2);
      this.host.impact(s.at, 2.2, 16, { x: 0, y: 1, z: 0 });
      this.host.hit(s.at, 2.5, 40, 0.8);
    }
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i]!;
      z.ttl -= dt;
      z.x += z.vx * dt;
      z.z += z.vz * dt;
      z.tick -= dt;
      if (z.tick <= 0) {
        z.tick = 0.12;
        const at = { x: z.x, y: z.y, z: z.z };
        if (z.kind === 'tornado') {
          this.fx('tornado', at, 1);
          const core = { x: z.x, y: 4, z: z.z };
          this.drag(core, 8, 1.4, 4, 2.2);
          this.host.hit(core, 7, 8);
          this.host.knockPeople(core, 5, 6);
          this.host.impact(core, 3, 2.2, normalize({ x: z.vx, y: 0.3, z: z.vz }));
        } else if (z.kind === 'well') {
          this.fx('dark', at, 1);
          this.drag(at, 14, 3.4, 1.2, 0.6);
          this.host.hit(at, 9, 5, 0.3);
        } else {
          this.fx('ice', at, 7);
          this.host.hit(at, 9, 4, 1.5);
        }
      }
      if (z.ttl <= 0) {
        this.zones.splice(i, 1);
        if (z.kind === 'well') {
          const at = { x: z.x, y: z.y, z: z.z };
          this.fx('explosion', at, 5);
          this.host.shockwave(at, 9, 17);
          this.host.hit(at, 10, 110);
        }
      }
    }
  }

  /** Quantas zonas persistentes existem (usado nos testes). */
  get active() {
    return this.zones.length + this.spikes.length;
  }

  /** Impacto de um projétil do herói. */
  landed(kind: ShotKind, at: Vec3, damage: number, velocity: Vec3) {
    const dir = normalize(velocity);
    if (kind === ShotKind.Fire) {
      this.fx('fire', at, 2.5);
      this.host.impact(at, 1.8, 9, dir);
      this.host.hit(at, 2.4, damage);
    } else if (kind === ShotKind.Ice) {
      this.fx('ice', at, 1.6);
      this.host.impact(at, 1, 3, dir);
      this.host.hit(at, 2, damage, 2.5);
    } else if (kind === ShotKind.Rock) {
      this.fx('rock', at, 3);
      this.host.impact(at, 3, 24, dir);
      this.host.hit(at, 3.5, damage, 0.8);
    }
  }
}
