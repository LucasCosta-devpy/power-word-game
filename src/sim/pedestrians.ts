/**
 * Pessoas. Não são corpos físicos: caminham, conversam, sentam, vendem,
 * correm, percebem o que acontece ao redor e reagem conforme a personalidade.
 */
import { MAX_PEDS, PITCH } from '../shared/constants';
import { clamp, lerpAngle, type Vec3 } from '../shared/math';
import { PedState } from '../shared/protocol';
import { THEMES } from '../shared/themes';
import { PropType, isCity, sidewalkCorner, themeAt, type BlockDef } from '../shared/worldgen';
import { GROUPS, type SimContext } from './context';

export type Danger = 'explosion' | 'destruction' | 'power';

export interface Ped {
  uid: number;
  /** Quarteirão que criou a pessoa (some junto com ele). */
  origin: number;
  x: number; z: number; yaw: number;
  state: PedState;
  /** Atividade para a qual volta depois de um susto. */
  habit: PedState;
  home: { x: number; z: number; yaw: number };
  timer: number;
  i: number; j: number;
  corner: number;
  dir: 1 | -1;
  bravery: number;
  curiosity: number;
  danger: { x: number; z: number; age: number } | null;
  pending: { state: PedState; delay: number; line: string | null } | null;
  knockX: number; knockZ: number;
  detour: number;
  /** Uid de quem conversa com ela. */
  partner: number;
  talk: number;
  line: number;
  topic: number;
}

const LINES = {
  flee: ['Socorro!', 'Corre!', 'Sai daí!', 'Meu Deus!', 'Chama a polícia!'],
  cower: ['Alguém me ajuda!', 'Por favor, não!', 'Vou me esconder!'],
  watch: ['Que incrível!', 'Você viu isso?!', 'Grava, grava!', 'É um herói?', 'Uau!'],
  vendor: ['Olha o pastel quentinho!', 'Água de coco geladinha!', 'Três por dez, freguês!', 'Pipoca doce e salgada!'],
  phone: ['Alô? Tô chegando!', 'Depois te ligo.', 'Sério? Não acredito!', 'Manda a localização.'],
};

const TALKS = [
  ['Viu o jogo ontem?', 'Vi! Que virada!', 'Quase morri do coração.', 'Domingo tem mais.'],
  ['Será que vai chover?', 'Tomara que não.', 'Deixei roupa no varal.', 'Corre pra casa então!'],
  ['Já almoçou?', 'Ainda não.', 'Bora naquele lugar?', 'Só se você pagar.'],
  ['Viu aquele herói voando?', 'Juro que vi!', 'Passou rasgando o céu.', 'A cidade anda agitada.'],
  ['Como foi o trabalho?', 'Nem me fala.', 'Reunião o dia todo.', 'Sexta chega logo.'],
  ['Seu cachorro cresceu!', 'Come igual um leão.', 'Que coisa mais fofa.', 'Só quando dorme.'],
  ['O trânsito tá um caos.', 'Derrubaram um prédio?', 'Dizem que foi um soco.', 'Um soco? Sei...'],
];

export class Pedestrians {
  readonly slots: (Ped | null)[] = new Array(MAX_PEDS).fill(null);
  private nextUid = 1;
  private sayCooldown = 0;
  onDogWalker: (origin: number, owner: number, x: number, z: number) => void = () => {};

  constructor(private ctx: SimContext) {}

  get list(): Ped[] {
    return this.slots.filter((p): p is Ped => p !== null);
  }

  add(origin: number, x: number, z: number, habit: PedState, yaw = 0): Ped | null {
    const slot = this.slots.indexOf(null);
    if (slot < 0) return null;
    const { rng } = this.ctx;
    const ped: Ped = {
      uid: this.nextUid++, origin, x, z, yaw, state: habit, habit, home: { x, z, yaw }, timer: rng.range(1, 6),
      i: Math.floor(x / PITCH), j: Math.floor(z / PITCH), corner: rng.int(0, 3), dir: rng.chance(0.5) ? 1 : -1,
      bravery: rng.next(), curiosity: rng.next(), danger: null, pending: null, knockX: 0, knockZ: 0, detour: 0,
      partner: 0, talk: rng.range(0, 4), line: 0, topic: 0,
    };
    this.slots[slot] = ped;
    return ped;
  }

  populate(def: BlockDef) {
    if (!def.people) return;
    const { rng } = this.ctx;
    const cx = def.i * PITCH + PITCH / 2;
    const cz = def.j * PITCH + PITCH / 2;
    const open = def.kind === 'praca' || def.kind === 'parque';
    let left = def.people;
    const spot = () => {
      if (open) return { x: cx + rng.range(-9, 9), z: cz + rng.range(-9, 9) };
      const c = rng.int(0, 3);
      const a = sidewalkCorner(def.i, def.j, c);
      const b = sidewalkCorner(def.i, def.j, c + 1);
      const t = rng.range(0.1, 0.9);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    };
    const add = (x: number, z: number, habit: PedState, yaw?: number) => {
      left--;
      return this.add(def.key, x, z, habit, yaw);
    };

    for (const p of def.props) {
      if (p.type === PropType.Cart) add(p.x - Math.sin(p.yaw) * 1.1, p.z - Math.cos(p.yaw) * 1.1, PedState.Vendor, p.yaw);
      else if (p.type === PropType.Bench && left > 0 && rng.chance(0.65)) {
        const side = rng.chance(0.5) ? 0.45 : -0.45;
        add(p.x + Math.cos(p.yaw) * side, p.z - Math.sin(p.yaw) * side, PedState.Sit, p.yaw);
      }
    }
    for (let pairs = Math.ceil(def.people * 0.16); pairs > 0 && left >= 2; pairs--) {
      const s = spot();
      const a = add(s.x - 0.6, s.z, PedState.Chat, Math.PI / 2);
      const b = add(s.x + 0.6, s.z, PedState.Chat, -Math.PI / 2);
      if (a && b) { a.partner = b.uid; b.partner = a.uid; }
    }
    if (left > 2 && rng.chance(0.7)) { const s = spot(); add(s.x, s.z, PedState.Phone, rng.range(-3, 3)); }
    if (open) for (let k = 0; k < 2 && left > 0; k++) add(cx + rng.range(-10, 10), cz + (k ? 10 : -10), PedState.Jog);
    while (left > 0) {
      const s = spot();
      const p = add(s.x, s.z, PedState.Walk);
      if (p && rng.chance(0.14)) this.onDogWalker(def.key, p.uid, p.x, p.z);
    }
  }

  depopulate(origin: number) {
    this.slots.forEach((p, i) => { if (p?.origin === origin) this.slots[i] = null; });
  }

  find(uid: number): Ped | null {
    return this.slots.find((p) => p?.uid === uid) ?? null;
  }

  near(x: number, z: number, radius: number): boolean {
    return this.slots.some((p) => p !== null && Math.abs(p.x - x) < radius && Math.abs(p.z - z) < radius);
  }

  private say(slot: number, line: string, force = false) {
    if (this.sayCooldown > 0 && !force) return;
    this.sayCooldown = 0.35;
    this.ctx.events.push({ t: 'say', ped: slot, text: line, voice: (this.slots[slot]!.uid * 37) % 100 });
  }

  /** Anuncia um acontecimento; cada pessoa decide como reagir. */
  notify(at: Vec3, radius: number, kind: Danger) {
    const { rng } = this.ctx;
    for (const p of this.slots) {
      if (!p || p.state === PedState.Down) continue;
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d > radius) continue;
      let state: PedState;
      if (kind === 'power') {
        if (p.state === PedState.Flee || p.state === PedState.Cower) continue;
        if (p.curiosity > 0.4) state = PedState.Watch;
        else if (p.bravery < 0.3) state = PedState.Flee;
        else continue;
      } else {
        p.danger = { x: at.x, z: at.z, age: 0 };
        if (p.curiosity > 0.85 && d > radius * 0.55) state = PedState.Watch;
        else if (p.bravery < 0.2) state = PedState.Cower;
        else state = PedState.Flee;
      }
      if (p.state === state) { p.timer = Math.max(p.timer, 4); continue; }
      const pool = state === PedState.Flee ? LINES.flee : state === PedState.Cower ? LINES.cower : LINES.watch;
      p.pending = { state, delay: rng.range(0.1, 0.8), line: rng.chance(0.45) ? rng.pick(pool) : null };
    }
  }

  knock(slot: number, vx: number, vz: number) {
    const p = this.slots[slot];
    if (!p || p.state === PedState.Down) return;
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
    const moving = p.habit === PedState.Walk || p.habit === PedState.Jog;
    // Quem estava parado num lugar volta a caminhar pela calçada mais próxima.
    if (!moving) p.habit = PedState.Walk;
    p.partner = 0;
    p.i = Math.floor(p.x / PITCH);
    p.j = Math.floor(p.z / PITCH);
    let best = 0;
    let bestD = Infinity;
    for (let c = 0; c < 4; c++) {
      const s = sidewalkCorner(p.i, p.j, c);
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < bestD) { bestD = d; best = c; }
    }
    p.corner = best;
    p.state = p.habit;
  }

  private arrive(p: Ped) {
    const { rng } = this.ctx;
    if (rng.chance(0.22)) {
      // Atravessa a rua para o quarteirão vizinho.
      const c = ((p.corner % 4) + 4) % 4;
      const horizontal = rng.chance(0.5);
      const ni = p.i + (horizontal ? (c === 1 || c === 2 ? 1 : -1) : 0);
      const nj = p.j + (horizontal ? 0 : c >= 2 ? 1 : -1);
      if (isCity(ni, nj)) {
        p.i = ni;
        p.j = nj;
        p.corner = horizontal ? c ^ 1 : 3 - c;
        return;
      }
    }
    p.corner += p.dir;
  }

  private converse(slot: number, p: Ped, player: Vec3, dt: number) {
    const other = this.find(p.partner);
    if (!other || other.state !== PedState.Chat) return;
    p.yaw = lerpAngle(p.yaw, Math.atan2(other.x - p.x, other.z - p.z), Math.min(1, dt * 5));
    // Só um dos dois controla o ritmo do papo.
    if (p.uid > other.uid) return;
    p.talk -= dt;
    if (p.talk > 0) return;
    p.talk = this.ctx.rng.range(2.4, 3.2);
    if (Math.hypot(p.x - player.x, p.z - player.z) > 26) return;
    if (p.line === 0) p.topic = this.ctx.rng.int(0, TALKS.length - 1);
    const talk = TALKS[p.topic]!;
    const speaker = p.line % 2 === 0 ? slot : this.slots.indexOf(other);
    this.say(speaker, talk[p.line]!, true);
    p.line = (p.line + 1) % talk.length;
    if (p.line === 0) p.talk = this.ctx.rng.range(5, 9);
  }

  update(dt: number, step: number, player: Vec3, hazards: { x: number; y: number; z: number; vx: number; vz: number; r: number }[]) {
    this.sayCooldown -= dt;
    const { rng } = this.ctx;
    this.slots.forEach((p, i) => {
      if (!p) return;
      for (const h of hazards) {
        if (p.state !== PedState.Down && h.y < 2.5 && Math.abs(h.x - p.x) < h.r && Math.abs(h.z - p.z) < h.r) {
          this.knock(i, h.vx * 0.5, h.vz * 0.5);
        }
      }
      const toPlayer = Math.hypot(p.x - player.x, p.z - player.z);
      // Atualização por distância: quem está longe roda a 10 Hz.
      const far = toPlayer > 90;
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
          p.timer = p.state === PedState.Watch ? rng.range(3, 6) : rng.range(5, 9);
          p.detour = 0;
          if (p.pending.line) this.say(i, p.pending.line);
          p.pending = null;
        }
      }
      p.timer -= d;
      // Cumprimenta o herói que passa perto.
      if (toPlayer < 3.2 && player.y < 3 && p.timer < -4 && (p.state === PedState.Walk || p.state === PedState.Phone)) {
        p.timer = 8;
        if (rng.chance(0.5)) this.say(i, rng.pick(THEMES[themeAt(p.x, p.z)]!.hello));
      }
      switch (p.state) {
        case PedState.Walk:
        case PedState.Jog: {
          const t = sidewalkCorner(p.i, p.j, p.corner);
          if (Math.hypot(t.x - p.x, t.z - p.z) < 0.6) this.arrive(p);
          else {
            const pace = p.state === PedState.Jog ? 3.4 : (1.1 + p.bravery * 0.6) * (p.danger ? 1.5 : 1);
            this.walkToward(p, Math.atan2(t.x - p.x, t.z - p.z), pace, d, check);
          }
          break;
        }
        case PedState.Flee: {
          const from = p.danger ?? player;
          this.walkToward(p, Math.atan2(p.x - from.x, p.z - from.z), 4 + p.bravery, d, check);
          if (p.timer <= 0) this.resume(p);
          break;
        }
        case PedState.Watch:
          p.yaw = lerpAngle(p.yaw, Math.atan2(player.x - p.x, player.z - p.z), Math.min(1, d * 6));
          if (p.timer <= 0) this.resume(p);
          break;
        case PedState.Cower:
          if (p.timer <= 0) this.resume(p);
          break;
        case PedState.Chat:
          this.converse(i, p, player, d);
          break;
        case PedState.Vendor:
        case PedState.Phone:
          p.talk -= d;
          if (p.talk <= 0) {
            p.talk = rng.range(6, 14);
            if (toPlayer < 24) this.say(i, rng.pick(p.state === PedState.Vendor ? LINES.vendor : LINES.phone));
          }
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
      if (dist < 0.9 && dist > 0.01 && player.y < 3 && p.state !== PedState.Down && p.state !== PedState.Sit) {
        p.x += (dx / dist) * (0.9 - dist);
        p.z += (dz / dist) * (0.9 - dist);
      }
    });
  }
}
