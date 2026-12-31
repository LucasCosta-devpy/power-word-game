/** Bichos: cães (alguns de coleira), gatos, pombos e animais de fazenda. Nunca se ferem, só fogem. */
import { MAX_ANIMALS } from '../shared/constants';
import { clamp, lerpAngle, type Vec3 } from '../shared/math';
import { AnimalState, type Card, type SoundKind } from '../shared/protocol';
import { findPerson, fullName } from '../shared/society';
import { AnimalKind, type BlockDef } from '../shared/worldgen';
import type { SimContext } from './context';
import type { Pedestrians } from './pedestrians';

export interface Animal {
  uid: number;
  origin: number;
  kind: AnimalKind;
  x: number; y: number; z: number; yaw: number;
  state: AnimalState;
  home: { x: number; z: number };
  target: { x: number; z: number };
  timer: number;
  /** Uid do dono, para cães passeando. */
  owner: number;
}

const WALK: Record<AnimalKind, number> = {
  [AnimalKind.Dog]: 1.6, [AnimalKind.Cat]: 1.1, [AnimalKind.Pigeon]: 0.5,
  [AnimalKind.Cow]: 0.6, [AnimalKind.Horse]: 1.2, [AnimalKind.Camel]: 0.9,
};
const VOICE: Partial<Record<AnimalKind, SoundKind>> = {
  [AnimalKind.Dog]: 'bark', [AnimalKind.Cat]: 'meow', [AnimalKind.Cow]: 'moo', [AnimalKind.Horse]: 'neigh',
};
const SPECIES: Record<AnimalKind, string> = {
  [AnimalKind.Dog]: 'Cachorro', [AnimalKind.Cat]: 'Gato', [AnimalKind.Pigeon]: 'Pombo',
  [AnimalKind.Cow]: 'Vaca', [AnimalKind.Horse]: 'Cavalo', [AnimalKind.Camel]: 'Camelo',
};
const PET_NAMES = ['Paçoca', 'Thor', 'Mel', 'Bidu', 'Luna', 'Pipoca', 'Nina', 'Faísca', 'Bolinha', 'Zeca', 'Amora', 'Rex', 'Mimosa', 'Trovão', 'Jujuba'];
const SHY: Partial<Record<AnimalKind, number>> = { [AnimalKind.Cat]: 3, [AnimalKind.Pigeon]: 5 };

export class Animals {
  readonly slots: (Animal | null)[] = new Array(MAX_ANIMALS).fill(null);
  private nextUid = 1;

  constructor(private ctx: SimContext, private people: Pedestrians) {}

  add(origin: number, kind: AnimalKind, x: number, z: number, owner = 0) {
    const slot = this.slots.indexOf(null);
    if (slot < 0) return;
    const { rng } = this.ctx;
    this.slots[slot] = {
      uid: this.nextUid++, origin, kind, x, y: 0, z, yaw: rng.range(-3.1, 3.1), state: AnimalState.Idle,
      home: { x, z }, target: { x, z }, timer: rng.range(0.5, 5), owner,
    };
  }

  populate(def: BlockDef) {
    for (const a of def.animals) this.add(def.key, a.kind, a.x, a.z);
  }

  depopulate(origin: number) {
    this.slots.forEach((a, i) => { if (a?.origin === origin) this.slots[i] = null; });
  }

  /** O bicho que está na linha de mira, a até 30 metros. */
  aimed(from: Vec3, dir: Vec3): AnimalKind | null {
    let best: AnimalKind | null = null;
    let closest = 30;
    for (const a of this.slots) {
      if (!a) continue;
      const to = { x: a.x - from.x, y: a.y + 0.5 - from.y, z: a.z - from.z };
      const d = Math.hypot(to.x, to.y, to.z);
      if (d < closest && (to.x * dir.x + to.y * dir.y + to.z * dir.z) / d > 0.97) { closest = d; best = a.kind; }
    }
    return best;
  }

  private sound(a: Animal) {
    const kind = a.kind === AnimalKind.Pigeon ? 'flutter' : VOICE[a.kind];
    if (kind) this.ctx.events.push({ t: 'sound', kind, x: a.x, y: a.y + 0.4, z: a.z });
  }

  private flee(a: Animal, from: { x: number; z: number }) {
    const away = Math.atan2(a.x - from.x, a.z - from.z) + this.ctx.rng.range(-0.6, 0.6);
    const wasCalm = a.state !== AnimalState.Flee && a.state !== AnimalState.Fly;
    a.state = a.kind === AnimalKind.Pigeon ? AnimalState.Fly : AnimalState.Flee;
    a.owner = 0;
    a.yaw = away;
    a.timer = this.ctx.rng.range(3.5, 6);
    a.target = { x: a.x + Math.sin(away) * 20, z: a.z + Math.cos(away) * 20 };
    if (wasCalm) this.sound(a);
  }

  scare(at: Vec3, radius: number) {
    for (const a of this.slots) if (a && Math.hypot(a.x - at.x, a.z - at.z) < radius) this.flee(a, at);
  }

  private move(a: Animal, speed: number, dt: number): boolean {
    const dx = a.target.x - a.x;
    const dz = a.target.z - a.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.3) return true;
    a.yaw = lerpAngle(a.yaw, Math.atan2(dx, dz), Math.min(1, dt * 7));
    const step = Math.min(d, speed * dt);
    a.x += Math.sin(a.yaw) * step;
    a.z += Math.cos(a.yaw) * step;
    return false;
  }

  update(dt: number, player: Vec3) {
    const { rng } = this.ctx;
    for (const a of this.slots) {
      if (!a) continue;
      a.timer -= dt;
      const toPlayer = Math.hypot(a.x - player.x, a.z - player.z);
      const calm = a.state === AnimalState.Idle || a.state === AnimalState.Walk;
      if (calm && toPlayer < (SHY[a.kind] ?? 0) && player.y < 4) this.flee(a, player);
      if (calm && toPlayer < 18 && rng.chance(dt * 0.04)) this.sound(a);

      if (a.state === AnimalState.Fly) {
        this.move(a, 6, dt);
        a.y += (clamp(a.timer > 1.6 ? 7 : 0, 0, 7) - a.y) * Math.min(1, dt * 1.6);
        if (a.timer <= -1.5) { a.y = 0; a.state = AnimalState.Idle; a.home = { x: a.x, z: a.z }; a.timer = 2; }
        // Volta para perto de casa na descida.
        if (a.timer < 2 && a.timer > 1.9) a.target = { x: a.home.x + rng.range(-3, 3), z: a.home.z + rng.range(-3, 3) };
        continue;
      }
      if (a.state === AnimalState.Flee) {
        if (this.move(a, WALK[a.kind] * 3.5, dt) || a.timer <= 0) { a.state = AnimalState.Idle; a.timer = 3; a.home = { x: a.x, z: a.z }; }
        continue;
      }
      const owner = a.owner ? this.people.find(a.owner) : null;
      if (owner) {
        // Segue ao lado do dono, sem se enroscar nas pernas.
        a.target = { x: owner.x + Math.cos(owner.yaw) * 0.8 - Math.sin(owner.yaw) * 0.4, z: owner.z - Math.sin(owner.yaw) * 0.8 - Math.cos(owner.yaw) * 0.4 };
        const still = this.move(a, 4.5, dt);
        a.state = still ? AnimalState.Idle : AnimalState.Walk;
        continue;
      }
      if (a.state === AnimalState.Walk) {
        if (this.move(a, WALK[a.kind], dt) || a.timer <= 0) { a.state = AnimalState.Idle; a.timer = rng.range(2, 7); }
      } else if (a.timer <= 0) {
        const r = a.kind === AnimalKind.Cow || a.kind === AnimalKind.Horse || a.kind === AnimalKind.Camel ? 9 : a.kind === AnimalKind.Pigeon ? 2.5 : 6;
        a.target = { x: a.home.x + rng.range(-r, r), z: a.home.z + rng.range(-r, r) };
        a.state = AnimalState.Walk;
        a.timer = rng.range(2, 8);
      }
    }
  }

  describe(slot: number): Card | null {
    const a = this.slots[slot];
    if (!a) return null;
    const owner = a.owner ? this.people.find(a.owner) : null;
    const who = owner ? findPerson(this.people.worldSeed, owner.person) : null;
    const name = who?.pet ?? PET_NAMES[(a.uid * 7) % PET_NAMES.length]!;
    const age = 1 + ((a.uid * 5) % 12);
    const fleeing = a.state === AnimalState.Flee || a.state === AnimalState.Fly;
    const path = ['Instinto', ...(fleeing ? ['Há perigo?', 'Fugir'] : who ? ['Tem dono por perto?', 'Seguir o dono'] : a.state === AnimalState.Walk ? ['Está calmo', 'Explorar o território'] : ['Está calmo', 'Descansar'])];
    return {
      uid: a.uid,
      title: name,
      subtitle: `${SPECIES[a.kind]} · ${age} ${age === 1 ? 'ano' : 'anos'}`,
      now: fleeing ? 'Fugindo assustado' : who ? `Passeando com ${fullName(who)}` : a.state === AnimalState.Walk ? 'Explorando' : 'Parado, observando',
      thought: fleeing ? '!!!' : who ? `${who.first} é a melhor pessoa do mundo.` : a.kind === AnimalKind.Pigeon ? 'Migalha?' : 'Que cheiro é esse?',
      path,
      family: who ? [{ relation: who.gender ? 'Dono' : 'Dona', name: fullName(who), age: who.age }] : [],
      story: [who ? `Foi adotado por ${fullName(who)} ainda filhote.` : 'Cresceu por estas ruas e conhece cada canto.'],
      memory: [],
    };
  }
}
