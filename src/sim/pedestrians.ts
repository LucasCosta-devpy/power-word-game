/**
 * Pessoas. Não são corpos físicos: caminham, conversam, sentam, vendem,
 * correm, percebem o que acontece ao redor e reagem conforme a personalidade.
 */
import { MACRO, MAX_PEDS, PITCH, blockKey } from '../shared/constants';
import { clamp, lerpAngle, type Vec3 } from '../shared/math';
import { Gesture, PedState, Role, type Card } from '../shared/protocol';
import {
  ageGroup, biography, cityPopulation, familyOf, type FamilyStage, findPerson, fullName, presentAt, relatives, routine, cityOfPerson, type Person,
} from '../shared/society';
import { decide, seesHero, type Percept } from './brain';
import { PropType, cropStage, isCity, isWater, localOf, sidewalkCorner, type BlockDef } from '../shared/worldgen';
import { GROUPS, type SimContext } from './context';

export type Danger = 'explosion' | 'destruction' | 'power' | 'monster' | 'alien' | 'villain';

const THREAT_LINES: Partial<Record<Danger, string[]>> = {
  monster: ['UM MONSTRO!', 'Olha o tamanho daquilo!', 'Corre que vem vindo!'],
  alien: ['Alienígenas!', 'Vieram do céu!', 'Eu avisei que eles existiam!'],
  villain: ['É o vilão do jornal!', 'Ele vai destruir tudo!', 'Alguém detém esse maluco!'],
};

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
  /** Identidade do morador (ver shared/society). */
  person: number;
  gesture: Gesture;
  gestureTime: number;
  /** Intervalo antes de reagir ao herói de novo. */
  noticed: number;
  /** Uid de quem acompanha (pai, mãe ou par). */
  follow: number;
  action: string;
  thought: string;
  path: string[];
  /** Altura, para quem está num andar ou caindo. */
  y: number;
  role: Role;
  /** Onde trabalha e para onde vai agora. */
  site: { x: number; z: number; w: number; d: number } | null;
  task: { x: number; z: number; wait: number; carrying: boolean; vanish: boolean; stop: number };
  /** Protegido (menor, grávida ou com bebê): nunca é agarrado nem ferido. */
  minor: boolean;
  family: FamilyStage;
  /** Velocidade vertical, quando cai. */
  vy: number;
  /** Partes perdidas: braços (1, 2), pernas (4, 8) e cabeça (16). */
  lost: number;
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

/** Estados em que o corpo não obedece mais à própria pessoa. */
export const helpless = (s: PedState) => s === PedState.Trapped || s === PedState.Falling || s === PedState.Held || s === PedState.Dead;

const ARRIVAL = {
  good: ['É ELE!', 'Olha quem chegou!', 'Aaaah, não acredito!', 'O herói! O herói!', 'Tira foto, tira foto!', 'Gente, corre aqui!'],
  bad: ['É O VILÃO!', 'Socorro!', 'Ele voltou!', 'Corre, corre!', 'Sai todo mundo!'],
  fight: ['Aqui não!', 'Vai pra cima dele!', 'Não vou correr!', 'Defende a rua!', 'Toma isso!'],
};

export class Pedestrians {
  readonly slots: (Ped | null)[] = new Array(MAX_PEDS).fill(null);
  private nextUid = 1;
  private sayCooldown = 0;
  onDogWalker: (origin: number, owner: number, x: number, z: number) => void = () => {};
  onHurtByPlayer: () => void = () => {};
  /** O herói matou alguém. */
  onKilled: (ped: Ped, severed: boolean) => void = () => {};
  /** Com a violência desligada, ninguém morre nem sangra. */
  violence = true;
  /** O que cada morador lembra do herói. */
  private memories = new Map<number, string[]>();
  private holding = false;
  get worldSeed() { return this.seed; }
  /** Inimigo mais próximo que um morador corajoso poderia enfrentar. */
  findFoe: (x: number, z: number) => Vec3 | null = () => null;
  throwStone: (from: Vec3, at: Vec3) => void = () => {};
  /** Para perceber quando o herói chega voando ou correndo. */
  private heroWas = { x: 0, z: 0 };
  private aloft = false;
  private arrivalWait = 8;

  constructor(private ctx: SimContext, private seed: number, private hour: () => number, private fame: () => number, private day: () => number = () => 0) {}

  remember(person: number, text: string) {
    const h = this.hour();
    const stamp = `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
    const list = this.memories.get(person) ?? [];
    if (list.some((m) => m.endsWith(text))) return;
    list.push(`${stamp} · ${text}`);
    if (list.length > 6) list.shift();
    this.memories.set(person, list);
    if (this.memories.size > 200) this.memories.delete(this.memories.keys().next().value!);
  }

  savedMemories(): [number, string[]][] {
    return [...this.memories].map(([id, list]) => [id, [...list]]);
  }

  loadMemories(saved: [number, string[]][]) {
    this.memories = new Map(saved.slice(-200).filter((m) => Array.isArray(m) && Array.isArray(m[1])));
  }

  get list(): Ped[] {
    return this.slots.filter((p): p is Ped => p !== null);
  }

  private isActive(person: number) {
    return this.slots.some((p) => p?.person === person);
  }

  /** Morador qualquer da cidade daquela região que ainda não está na tela. */
  private stranger(x: number, z: number): Person {
    const city = cityPopulation(this.seed, Math.floor((Math.floor(x / PITCH) + MACRO / 2) / MACRO), Math.floor((Math.floor(z / PITCH) + MACRO / 2) / MACRO));
    for (let tries = 0; ; tries++) {
      const p = city.people[this.ctx.rng.int(0, city.people.length - 1)]!;
      if (tries > 20 || (p.age > 17 && !this.isActive(p.id))) return p;
    }
  }

  add(origin: number, x: number, z: number, habit: PedState, yaw = 0, person?: Person): Ped | null {
    const slot = this.slots.indexOf(null);
    if (slot < 0) return null;
    const { rng } = this.ctx;
    const ped: Ped = {
      uid: this.nextUid++, origin, x, z, yaw, state: habit, habit, home: { x, z, yaw }, timer: rng.range(1, 6),
      i: Math.floor(x / PITCH), j: Math.floor(z / PITCH), corner: rng.int(0, 3), dir: rng.chance(0.5) ? 1 : -1,
      bravery: rng.next(), curiosity: rng.next(), danger: null, pending: null, knockX: 0, knockZ: 0, detour: 0,
      partner: 0, talk: rng.range(0, 4), line: 0, topic: 0,
      person: 0, gesture: Gesture.None, gestureTime: 0, noticed: rng.range(0, 3), follow: 0, action: '', thought: '', path: [],
      y: 0, role: Role.Civil, site: null, task: { x, z, wait: 0, carrying: false, vanish: false, stop: 0 },
      minor: false, family: 0, vy: 0, lost: 0,
    };
    const who = person ?? this.stranger(x, z);
    ped.person = who.id;
    const { mx, mz } = cityOfPerson(who.id);
    ped.family = familyOf(cityPopulation(this.seed, mx, mz), who, this.day()).stage;
    ped.minor = who.age < 18 || ped.family > 0;
    ped.bravery = who.bravery;
    ped.curiosity = who.curiosity;
    this.slots[slot] = ped;
    return ped;
  }

  /** Lavradores do sítio: a tarefa de cada um segue o ciclo da lavoura. */
  private farm(def: BlockDef) {
    const cx = def.i * PITCH + PITCH / 2;
    const cz = def.j * PITCH + PITCH / 2;
    for (let k = 0; k < def.people; k++) {
      const ped = this.add(def.key, cx - 12 + k * 5, cz + 2 + k * 3.6, PedState.Work);
      if (!ped) return;
      ped.role = Role.Farmer;
      ped.site = { x: cx, z: cz, w: def.key, d: k };
      ped.task.x = ped.x;
      ped.task.z = ped.z;
    }
  }

  /** Astronautas montando a cidade lunar. */
  private crew(def: BlockDef) {
    const cx = def.i * PITCH + PITCH / 2;
    const cz = def.j * PITCH + PITCH / 2;
    for (let k = 0; k < def.people; k++) {
      const a = (k / def.people) * Math.PI * 2;
      const ped = this.add(def.key, cx + Math.cos(a) * 14, cz + Math.sin(a) * 14, PedState.Work);
      if (!ped) return;
      ped.role = Role.Astronaut;
      ped.minor = false;
      ped.family = 0;
      ped.site = { x: cx, z: cz, w: 30, d: 30 };
    }
  }

  /** Próximo lugar de trabalho, conforme o ofício. */
  private nextTask(p: Ped) {
    const { rng } = this.ctx;
    const site = p.site!;
    if (p.role === Role.Farmer) {
      const stage = cropStage(site.w, this.hour());
      const harvest = stage >= 0.65 && stage < 0.9;
      p.task.carrying = harvest && !p.task.carrying;
      if (p.task.carrying) {
        // Leva a colheita ao celeiro.
        Object.assign(p.task, { x: site.x + 7.5 + rng.range(-2, 2), z: site.z - 3.5, wait: 2 });
        p.action = 'Levando a colheita ao celeiro';
        return;
      }
      const row = rng.int(0, 8);
      Object.assign(p.task, { x: site.x + rng.range(-14, 0), z: site.z + 0.3 + row * 1.8, wait: rng.range(3, 7) });
      p.action = stage < 0.15 ? 'Plantando' : harvest ? 'Colhendo' : stage < 0.65 ? 'Cuidando da plantação' : 'Preparando a terra';
      return;
    }
    // Pedreiro: dá a volta na obra.
    const side = rng.int(0, 3);
    const t = rng.range(-0.5, 0.5);
    Object.assign(p.task, {
      x: site.x + (side < 2 ? (side ? 0.5 : -0.5) * site.w : t * site.w),
      z: site.z + (side < 2 ? t * site.d : (side === 2 ? 0.5 : -0.5) * site.d), wait: rng.range(2, 6),
    });
    p.action = p.role === Role.Astronaut ? rng.pick(['Montando um módulo', 'Instalando painéis solares', 'Coletando rochas', 'Testando o domo'])
      : rng.chance(0.5) ? 'Assentando blocos' : 'Levantando a parede';
  }

  private labour(p: Ped, dt: number, check: boolean) {
    const gap = Math.hypot(p.task.x - p.x, p.task.z - p.z);
    if (gap > 0.7) {
      this.walkToward(p, Math.atan2(p.task.x - p.x, p.task.z - p.z), 1.7, dt, check);
      return;
    }
    if ((p.task.wait -= dt) <= 0) this.nextTask(p);
  }

  populate(def: BlockDef) {
    if (!def.people) return;
    if (def.kind === 'fazenda') return this.farm(def);
    if (def.kind === 'base') return this.crew(def);
    const { rng } = this.ctx;
    const cx = def.i * PITCH + PITCH / 2;
    const cz = def.j * PITCH + PITCH / 2;
    const open = def.kind === 'praca' || def.kind === 'parque';
    // Moradores que a rotina coloca neste quarteirão agora; o resto é quem passa a caminho de algum lugar.
    const city = cityPopulation(this.seed, Math.floor((def.i + MACRO / 2) / MACRO), Math.floor((def.j + MACRO / 2) / MACRO));
    const hour = this.hour();
    const night = hour < 6 || hour >= 22;
    let left = night ? Math.ceil(def.people * 0.45) : def.people;
    const here = (presentAt(city, this.seed, hour).get(def.key) ?? []).map((i) => city.people[i]!);
    // Começa de um ponto qualquer da lista para não repetir sempre os mesmos.
    const from = here.length ? rng.int(0, here.length - 1) : 0;
    const queue = here.slice(from).concat(here.slice(0, from)).filter((p) => !this.isActive(p.id));
    const next = () => {
      for (let p = queue.shift(); p; p = queue.shift()) if (!this.isActive(p.id)) return p;
      return this.stranger(def.i * PITCH, def.j * PITCH);
    };
    const spot = () => {
      // Em volta do chafariz, nunca dentro dele.
      if (open) {
        const a = rng.range(0, Math.PI * 2);
        const r = rng.range(5.8, 10);
        return { x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r };
      }
      const c = rng.int(0, 3);
      const a = sidewalkCorner(def.i, def.j, c);
      const b = sidewalkCorner(def.i, def.j, c + 1);
      const t = rng.range(0.1, 0.9);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    };
    const grown = () => {
      for (let tries = 0; tries < 8; tries++) {
        const p = next();
        if (p.age > 17) return p;
      }
      return this.stranger(def.i * PITCH, def.j * PITCH);
    };
    // Sobram vagas para quem sai de um prédio em ruínas ou desce do ônibus.
    let free = this.slots.filter((p) => p === null).length - 28;
    const add = (x: number, z: number, habit: PedState, yaw?: number, who: Person = next()) => {
      left--;
      if (free-- <= 0) return null;
      return this.add(def.key, x, z, habit, yaw, who);
    };

    for (const p of def.props) {
      if (p.type === PropType.Cart) add(p.x - Math.sin(p.yaw) * 1.1, p.z - Math.cos(p.yaw) * 1.1, PedState.Vendor, p.yaw, grown());
      else if (p.type === PropType.Bench && left > 0 && rng.chance(0.65)) {
        const side = rng.chance(0.5) ? 0.45 : -0.45;
        add(p.x + Math.cos(p.yaw) * side, p.z - Math.sin(p.yaw) * side, PedState.Sit, p.yaw);
      }
    }
    for (let pairs = Math.ceil(def.people * 0.16); pairs > 0 && left >= 2; pairs--) {
      const s = spot();
      const first = next();
      // Conversa entre parentes quando dá; senão, entre conhecidos.
      const kin = first.partner ?? first.parents[0] ?? first.children[0];
      const second = kin !== undefined && kin !== null && !this.isActive(city.people[kin]!.id) && city.people[kin] !== first ? city.people[kin]! : next();
      const a = add(s.x - 0.6, s.z, PedState.Chat, Math.PI / 2, first);
      const b = add(s.x + 0.6, s.z, PedState.Chat, -Math.PI / 2, second);
      if (a && b) { a.partner = b.uid; b.partner = a.uid; }
    }
    if (left > 2 && rng.chance(0.7)) { const s = spot(); add(s.x, s.z, PedState.Phone, rng.range(-3, 3)); }
    if (open) for (let k = 0; k < 2 && left > 0; k++) add(cx + rng.range(-10, 10), cz + (k ? 10 : -10), PedState.Jog, undefined, grown());
    while (left > 0) {
      const s = spot();
      const who = next();
      const p = add(s.x, s.z, PedState.Walk, undefined, who);
      if (!p) break;
      // Quem tem família pode estar acompanhado: filho pequeno ou par.
      const companion = [...who.children, who.partner].map((i) => (i === null ? null : city.people[i]!))
        .find((c) => c && !this.isActive(c.id) && (c.age < 13 || c.index === who.partner));
      if (companion && left > 0 && rng.chance(0.6)) {
        const c = add(s.x + 0.7, s.z + 0.3, PedState.Walk, undefined, companion);
        if (c) c.follow = p.uid;
      } else if (who.pet && rng.chance(0.5)) this.onDogWalker(def.key, p.uid, p.x, p.z);
    }
  }

  depopulate(origin: number) {
    // Quem está no colo ou caindo continua existindo.
    this.slots.forEach((p, i) => { if (p?.origin === origin && p.state !== PedState.Held && p.state !== PedState.Falling) this.slots[i] = null; });
  }

  find(uid: number): Ped | null {
    return this.slots.find((p) => p?.uid === uid) ?? null;
  }

  near(x: number, z: number, radius: number): boolean {
    return this.slots.some((p) => p !== null && p.y < 2 && p.state !== PedState.Dead && Math.abs(p.x - x) < radius && Math.abs(p.z - z) < radius);
  }

  private say(slot: number, line: string, force = false) {
    if (this.sayCooldown > 0 && !force) return;
    this.sayCooldown = 0.35;
    this.ctx.events.push({ t: 'say', ped: slot, text: line, voice: (this.slots[slot]!.uid * 37) % 100 });
  }

  /** Um passante é assaltado: devolve onde e quem, para o ladrão fugir dali. */
  mug(player: Vec3, min: number, max: number): { x: number; z: number; name: string } | null {
    const options = this.slots.flatMap((p, i) => {
      if (!p || (p.state !== PedState.Walk && p.state !== PedState.Phone)) return [];
      const d = Math.hypot(p.x - player.x, p.z - player.z);
      return d > min && d < max ? [i] : [];
    });
    if (!options.length) return null;
    const slot = this.ctx.rng.pick(options);
    const p = this.slots[slot]!;
    p.state = PedState.Cower;
    p.pending = null;
    p.timer = 6;
    p.danger = { x: p.x, z: p.z, age: 0 };
    this.say(slot, this.ctx.rng.pick(['Socorro! Ladrão!', 'Minha bolsa!', 'Pega ladrão!']), true);
    return { x: p.x, z: p.z, name: findPerson(this.seed, p.person)?.first ?? 'alguém' };
  }

  /** Anuncia um acontecimento; cada pessoa decide como reagir. */
  notify(at: Vec3, radius: number, kind: Danger) {
    const { rng } = this.ctx;
    let frightened = 0;
    for (const p of this.slots) {
      if (!p || p.state === PedState.Down || p.state === PedState.Fight || helpless(p.state)) continue;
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
        if ((kind === 'villain' || kind === 'alien') && d < 30 && this.wouldFight(p)) state = PedState.Fight;
        else if (p.curiosity > 0.85 && d > radius * 0.55) state = PedState.Watch;
        else if (p.bravery < 0.2) state = PedState.Cower;
        else state = PedState.Flee;
        if (state !== PedState.Watch) frightened++;
      }
      if (p.state === state) { p.timer = Math.max(p.timer, 4); continue; }
      const pool = state === PedState.Fight ? ARRIVAL.fight : state === PedState.Flee ? THREAT_LINES[kind] ?? LINES.flee : state === PedState.Cower ? LINES.cower : LINES.watch;
      p.pending = { state, delay: rng.range(0.1, 0.8), line: rng.chance(0.45) ? rng.pick(pool) : null };
    }
    if (frightened >= 3) this.ctx.events.push({ t: 'fx', kind: 'scream', x: at.x, y: 1.5, z: at.z, s: 1 });
  }

  /** Adultos corajosos não fogem. */
  private wouldFight(p: Ped) {
    if (p.bravery < 0.72) return false;
    const who = findPerson(this.seed, p.person);
    return !p.family && !!who && who.age >= 18 && who.age < 62;
  }

  /** O herói acabou de pousar (ou frear) no meio das pessoas. */
  private arrival(player: Vec3) {
    const near = this.list.filter((p) => p.state !== PedState.Down && p.state !== PedState.Fight && !helpless(p.state) && Math.hypot(p.x - player.x, p.z - player.z) < 26);
    if (near.length < 2) return;
    const { rng } = this.ctx;
    const fame = this.fame();
    const feared = fame <= -20;
    for (const p of near) {
      const fights = fame <= -45 && this.wouldFight(p);
      const state = fights ? PedState.Fight : feared ? PedState.Flee : PedState.Watch;
      const line = rng.chance(0.5) ? rng.pick(fights ? ARRIVAL.fight : feared ? ARRIVAL.bad : ARRIVAL.good) : null;
      p.pending = { state, delay: rng.range(0.05, 1.2), line };
      if (feared) p.danger = { x: player.x, z: player.z, age: 0 };
      else { p.gesture = rng.pick([Gesture.Cheer, Gesture.Wave, Gesture.Photo, Gesture.Point]); p.gestureTime = rng.range(4, 8); }
    }
    this.ctx.events.push({ t: 'fx', kind: feared ? 'scream' : 'cheer', x: player.x, y: 1.5, z: player.z, s: 1 });
  }

  private watchArrival(dt: number, player: Vec3) {
    const speed = Math.hypot(player.x - this.heroWas.x, player.z - this.heroWas.z) / dt;
    this.heroWas = { x: player.x, z: player.z };
    this.arrivalWait -= dt;
    // Teleportes dão um salto impossível: não contam como chegada.
    if (player.y > 5 || (speed > 18 && speed < 600)) this.aloft = true;
    else if (this.aloft && player.y < 2 && speed < 7) {
      this.aloft = false;
      if (this.arrivalWait <= 0) {
        this.arrivalWait = 25;
        this.arrival(player);
      }
    }
  }

  /** Faz alguém fugir de um ponto. */
  panic(p: Ped, x: number, z: number, line: string | null) {
    p.state = PedState.Flee;
    p.pending = null;
    p.partner = 0;
    p.timer = this.ctx.rng.range(5, 9);
    p.danger = { x, z, age: 0 };
    if (line) this.say(this.slots.indexOf(p), line);
  }

  /** Volta à vida normal: caminha pela calçada mais próxima. */
  release(p: Ped) {
    p.habit = p.role === Role.Civil ? PedState.Walk : PedState.Work;
    this.resume(p);
  }

  /**
   * Golpe com intenção: 1 derruba, 2 mata quem já está caído, 3 mata e
   * 4 também arranca membros. Menores só se assustam.
   */
  hurt(slot: number, severity: number, vx: number, vz: number, byPlayer: boolean) {
    const p = this.slots[slot];
    if (!p || helpless(p.state)) return;
    if (this.violence && !p.minor && (severity >= 3 || (severity === 2 && p.state === PedState.Down))) {
      p.knockX = clamp(vx, -9, 9);
      p.knockZ = clamp(vz, -9, 9);
      this.kill(p, severity >= 4, byPlayer);
    } else this.knock(slot, vx, vz, byPlayer);
  }

  /**
   * Raio laser: corta o que estiver na altura atingida (cabeça, braço ou
   * perna). Passar o raio de novo num corpo corta mais. Protegidos só fogem.
   */
  slice(slot: number, height: number, from: Vec3, byPlayer: boolean, lethal = true) {
    const p = this.slots[slot];
    if (!p || p.state === PedState.Held || p.state === PedState.Falling) return;
    const dead = p.state === PedState.Dead;
    if (!this.violence || p.minor || (!lethal && !dead)) {
      if (!dead) this.knock(slot, p.x - from.x > 0 ? 2 : -2, p.z - from.z > 0 ? 2 : -2, byPlayer);
      return;
    }
    const side = this.ctx.rng.int(0, 1);
    const cut = height > 1.4 ? 16 : height > 0.85 ? 1 << side : 4 << side;
    if (dead) {
      if (p.lost & cut) return;
      p.lost |= cut;
      this.ctx.events.push({ t: 'fx', kind: 'blood', x: p.x, y: p.y + 0.4, z: p.z, s: 2 });
      return;
    }
    this.kill(p, true, byPlayer, cut);
  }

  private kill(p: Ped, sever: boolean, byPlayer: boolean, cut = 0) {
    const { rng } = this.ctx;
    p.state = PedState.Dead;
    p.timer = 30;
    p.pending = null;
    p.gesture = Gesture.None;
    p.follow = 0;
    if (sever) p.lost = cut || (1 << rng.int(0, 3)) | (rng.chance(0.6) ? 1 << rng.int(0, 3) : 0);
    this.ctx.events.push({ t: 'fx', kind: 'blood', x: p.x, y: p.y + 0.6, z: p.z, s: sever ? 3 : 1.5 });
    if (byPlayer) this.onKilled(p, sever);
  }

  /** Adulto ao alcance das mãos do herói. */
  grabbable(at: Vec3): { slot: number; distance: number } | null {
    let best: { slot: number; distance: number } | null = null;
    this.slots.forEach((p, slot) => {
      if (!p || p.minor || p.state === PedState.Dead || p.state === PedState.Held) return;
      const d = Math.hypot(p.x - at.x, p.y + 1 - at.y, p.z - at.z);
      if (d < 2.8 && (!best || d < best.distance)) best = { slot, distance: d };
    });
    return best;
  }

  /** O herói pega alguém no colo. */
  grab(slot: number): boolean {
    const p = this.slots[slot];
    if (!p || p.minor || p.state === PedState.Dead) return false;
    // Tirar alguém de um andar em perigo é resgate, não sequestro.
    p.task.stop = p.state === PedState.Trapped ? -1 : 0;
    p.state = PedState.Held;
    p.pending = null;
    p.follow = 0;
    p.partner = 0;
    p.gesture = Gesture.None;
    p.task.wait = 0;
    return true;
  }

  carry(slot: number, x: number, y: number, z: number, yaw: number) {
    const p = this.slots[slot];
    if (p?.state === PedState.Held) Object.assign(p, { x, y, z, yaw });
  }

  /** Solta ou arremessa quem estava no colo. */
  drop(slot: number, velocity: Vec3) {
    const p = this.slots[slot];
    if (p?.state !== PedState.Held) return;
    p.state = PedState.Falling;
    p.knockX = clamp(velocity.x, -60, 60);
    p.knockZ = clamp(velocity.z, -60, 60);
    p.vy = clamp(velocity.y, -60, 60);
    p.task.wait = 0;
  }

  /** Chamado quando o herói salva alguém ou abusa da força. */
  onRescue: (ped: Ped) => void = () => {};
  onKidnap: (ped: Ped) => void = () => {};

  private groundBelow(p: Ped): number {
    const { R, world } = this.ctx;
    const hit = world.castRay(new R.Ray({ x: p.x, y: p.y + 0.6, z: p.z }, { x: 0, y: -1, z: 0 }), p.y + 3, true, undefined, GROUPS.staticOnly);
    return hit ? Math.max(0, p.y + 0.6 - hit.timeOfImpact) : 0;
  }

  private fall(p: Ped, dt: number) {
    p.task.wait += dt;
    p.vy = Math.max(-55, p.vy - 20 * dt);
    p.x += p.knockX * dt;
    p.z += p.knockZ * dt;
    const ground = this.groundBelow(p);
    p.y += p.vy * dt;
    if (p.y > ground || p.vy > 0) return;
    const speed = Math.hypot(p.knockX, p.vy, p.knockZ);
    p.y = ground;
    p.origin = blockKey(Math.floor(p.x / PITCH), Math.floor(p.z / PITCH));
    const water = ground < 1 && isWater(p.x, p.z);
    if (water) this.ctx.events.push({ t: 'fx', kind: 'splash', x: p.x, y: 0.3, z: p.z, s: 3 });
    p.knockX *= 0.3;
    p.knockZ *= 0.3;
    p.vy = 0;
    const rescued = p.task.stop === -1 && speed < 11;
    p.task.stop = 0;
    if (!water && speed > 17 && this.violence) {
      this.kill(p, speed > 32, true);
    } else if (!water && speed > 8) {
      p.state = PedState.Down;
      p.timer = 6;
      p.danger = { x: p.x, z: p.z, age: 0 };
      this.onHurtByPlayer();
    } else if (rescued) {
      this.release(p);
      p.state = PedState.Watch;
      p.timer = 6;
      p.gesture = Gesture.Cheer;
      p.gestureTime = 5;
      this.say(this.slots.indexOf(p), 'Você me salvou!', true);
      this.onRescue(p);
    } else this.panic(p, p.x + 1, p.z + 1, 'Nunca mais faça isso!');
  }

  knock(slot: number, vx: number, vz: number, byPlayer = false) {
    const p = this.slots[slot];
    if (!p || p.state === PedState.Down || helpless(p.state)) return;
    if (p.minor) {
      // Crianças, grávidas e quem leva um bebê não se machucam: só correm.
      if (p.state !== PedState.Flee) this.panic(p, p.x - vx, p.z - vz, null);
      return;
    }
    if (byPlayer) {
      this.remember(p.person, 'Você me derrubou. Não vou esquecer.');
      this.onHurtByPlayer();
    }
    p.gesture = Gesture.None;
    p.follow = 0;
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
    // Quem estava em serviço volta para o serviço.
    if (p.role !== Role.Civil) {
      p.state = PedState.Work;
      p.habit = PedState.Work;
      p.follow = 0;
      return;
    }
    const moving = p.habit === PedState.Walk || p.habit === PedState.Jog;
    // Quem estava parado num lugar volta a caminhar pela calçada mais próxima.
    if (!moving) p.habit = PedState.Walk;
    p.partner = 0;
    p.follow = 0;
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

  private relativeNear(p: Ped, who: Person, test: (r: Person) => boolean): Ped | null {
    const kin = [...who.parents, ...who.children, who.partner];
    for (const other of this.slots) {
      if (!other || other === p || Math.hypot(other.x - p.x, other.z - p.z) > 12) continue;
      const o = findPerson(this.seed, other.person);
      if (o && o.household >= 0 && kin.includes(o.index) && cityOfPerson(o.id).mx === cityOfPerson(who.id).mx && test(o)) return other;
    }
    return null;
  }

  /** Roda a árvore de decisão de uma pessoa e aplica o resultado. */
  private think(slot: number, p: Ped, player: Vec3) {
    const who = findPerson(this.seed, p.person);
    if (!who) return;
    const { rng } = this.ctx;
    const distance = Math.hypot(p.x - player.x, p.z - player.z);
    const fighting = p.state === PedState.Fight;
    const danger = fighting || p.state === PedState.Flee || p.state === PedState.Cower;
    const sees = seesHero(distance, player.y - 1);
    const guardian = danger && who.age < 13 ? this.relativeNear(p, who, (r) => r.age > 17) : null;
    const child = danger && who.children.length ? this.relativeNear(p, who, (r) => r.age < 13) : null;
    const name = (ped: Ped | null) => (ped ? findPerson(this.seed, ped.person)!.first : null);
    const percept: Percept = {
      person: who, routine: routine(who, this.hour()), danger, fighting, distance, altitude: player.y - 1,
      holding: this.holding, fame: this.fame(), guardian: name(guardian), child: name(child),
      fallenNear: danger && this.slots.some((o) => o !== null && o.state === PedState.Down && Math.hypot(o.x - p.x, o.z - p.z) < 6),
      whim: rng.next(),
    };
    const { choice, path } = decide(percept);
    p.path = path;
    p.action = choice.action;
    p.thought = choice.thought;
    if (danger) {
      if (guardian) p.follow = guardian.uid;
      if (choice.say && rng.chance(0.08)) this.say(slot, choice.say);
      return;
    }
    if (!sees) {
      p.gesture = Gesture.None;
      return;
    }
    // Perto, todo mundo pelo menos vira a cabeça.
    if (p.gesture === Gesture.None) p.gesture = Gesture.Look;
    if (p.noticed > 0 || p.state === PedState.Down) return;
    p.noticed = rng.range(9, 18);
    p.gesture = choice.gesture;
    p.gestureTime = rng.range(2.5, 4.5);
    if (choice.say && rng.chance(0.6)) this.say(slot, choice.say);
    this.remember(p.person, this.fame() <= -45 ? 'Vi o vilão de perto e tive medo.' : player.y > 7 ? 'Vi você voando.' : 'Encontrei você na rua.');
    if (choice.stop && (p.state === PedState.Walk || p.state === PedState.Jog || p.state === PedState.Phone)) {
      p.state = PedState.Watch;
      p.timer = p.gestureTime;
    }
  }

  private nameOf(ped: Ped) {
    const who = findPerson(this.seed, ped.person);
    return who ? fullName(who) : '';
  }

  private familyStory(city: ReturnType<typeof cityPopulation>, who: Person): string[] {
    const f = familyOf(city, who, this.day());
    if (f.stage === 1) return [`Está grávida, no ${f.month}º mês.`];
    return f.stage === 2 ? [`Teve um bebê há pouco: ${f.baby}.`] : [];
  }

  describe(slot: number): Card | null {
    const p = this.slots[slot];
    const who = p && findPerson(this.seed, p.person);
    if (!p || !who) return null;
    const { mx, mz } = cityOfPerson(who.id);
    const city = cityPopulation(this.seed, mx, mz);
    const now = routine(who, this.hour());
    const leader = p.follow ? this.find(p.follow) : null;
    const state: Record<PedState, string> = {
      [PedState.Walk]: leader ? `Caminhando com ${this.nameOf(leader)}` : now.text, [PedState.Chat]: 'Conversando', [PedState.Flee]: 'Fugindo',
      [PedState.Cower]: 'Se protegendo', [PedState.Watch]: 'Olhando para você', [PedState.Down]: 'Caído no chão', [PedState.Sit]: 'Descansando no banco',
      [PedState.Phone]: 'No celular', [PedState.Jog]: 'Correndo para se exercitar', [PedState.Vendor]: 'Vendendo no carrinho', [PedState.Fight]: 'Enfrentando o perigo',
      [PedState.Work]: p.action || 'Trabalhando', [PedState.Wait]: p.action, [PedState.Trapped]: 'Presa no andar, pedindo socorro',
      [PedState.Falling]: 'Caindo!', [PedState.Held]: 'Nos seus braços', [PedState.Dead]: 'Sem vida',
    };
    const trade = ['', 'Lavrador', 'Pedreiro', 'Astronauta'][p.role];
    const where = (s: { i: number; j: number }) => {
      const [li, lj] = [localOf(s.i), localOf(s.j)];
      return li === 0 && lj === 0 ? 'na praça' : li === -2 && lj === 1 ? 'no parque' : li === -2 && lj === -2 ? 'na escola' : li === 2 && lj === -1 ? 'no hospital' : `no quarteirão ${li},${lj}`;
    };
    return {
      uid: p.uid,
      title: fullName(who),
      subtitle: `${who.age} anos · ${trade || who.job} · ${ageGroup(who.age)}`,
      now: state[p.state],
      thought: p.thought || now.text,
      path: p.path,
      family: relatives(city, who).slice(0, 10).map(({ relation, name, age }) => ({ relation, name, age })),
      story: [...this.familyStory(city, who), `Mora ${where(who.home)}, passa o dia ${where(who.work)}.`, ...(who.pet ? [`Tem um bicho de estimação: ${who.pet}.`] : []), ...biography(city, who)],
      memory: this.memories.get(who.id) ?? [],
    };
  }

  update(dt: number, step: number, player: Vec3, hazards: { x: number; y: number; z: number; vx: number; vz: number; r: number }[], holding = false) {
    this.holding = holding;
    this.sayCooldown -= dt;
    this.watchArrival(dt, player);
    const { rng } = this.ctx;
    this.slots.forEach((p, i) => {
      if (!p) return;
      for (const h of hazards) {
        if (p.state !== PedState.Down && !helpless(p.state) && p.y < 2 && h.y < 2.5 && Math.abs(h.x - p.x) < h.r && Math.abs(h.z - p.z) < h.r) {
          this.knock(i, h.vx * 0.5, h.vz * 0.5);
        }
      }
      const toPlayer = Math.hypot(p.x - player.x, p.z - player.z);
      // Atualização por distância: quem está longe roda a 10 Hz.
      const far = toPlayer > 90 && p.state !== PedState.Falling;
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
          p.timer = p.state === PedState.Watch ? rng.range(4, 9) : p.state === PedState.Fight ? rng.range(12, 20) : rng.range(5, 9);
          if (p.state === PedState.Fight) p.talk = rng.range(0.5, 1.5);
          p.detour = 0;
          if (p.pending.line) this.say(i, p.pending.line);
          p.pending = null;
        }
      }
      p.timer -= d;
      p.noticed -= d;
      if (p.gestureTime > 0 && (p.gestureTime -= d) <= 0) p.gesture = Gesture.None;
      // Decide cerca de quatro vezes por segundo, em turnos.
      if (!far && !helpless(p.state) && p.state !== PedState.Wait && (step + i * 3) % 15 === 0) this.think(i, p, player);
      switch (p.state) {
        case PedState.Walk:
        case PedState.Jog: {
          const leader = p.follow ? this.find(p.follow) : null;
          if (leader) {
            // Anda ao lado de quem acompanha.
            const tx = leader.x + Math.cos(leader.yaw) * 0.75;
            const tz = leader.z - Math.sin(leader.yaw) * 0.75;
            const gap = Math.hypot(tx - p.x, tz - p.z);
            if (gap > 0.25) this.walkToward(p, Math.atan2(tx - p.x, tz - p.z), Math.min(4, gap * 1.6), d, check);
            else p.yaw = lerpAngle(p.yaw, leader.yaw, Math.min(1, d * 6));
            p.i = leader.i; p.j = leader.j; p.corner = leader.corner; p.dir = leader.dir;
            break;
          }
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
          const guardian = p.follow ? this.find(p.follow) : null;
          if (guardian && Math.hypot(guardian.x - p.x, guardian.z - p.z) > 1) this.walkToward(p, Math.atan2(guardian.x - p.x, guardian.z - p.z), 4.6, d, check);
          else this.walkToward(p, Math.atan2(p.x - from.x, p.z - from.z), 4 + p.bravery, d, check);
          if (p.timer <= 0) this.resume(p);
          break;
        }
        case PedState.Watch:
          // Os curiosos se aproximam e formam uma rodinha.
          if (p.curiosity > 0.45 && toPlayer > 4.5 && toPlayer < 26 && player.y < 3 && this.fame() > -20) this.walkToward(p, Math.atan2(player.x - p.x, player.z - p.z), 2.4, d, check);
          else p.yaw = lerpAngle(p.yaw, Math.atan2(player.x - p.x, player.z - p.z), Math.min(1, d * 6));
          if (p.timer <= 0) this.resume(p);
          break;
        case PedState.Fight: {
          const foe = this.findFoe(p.x, p.z) ?? (this.fame() <= -45 && toPlayer < 30 ? player : null);
          if (!foe || p.timer <= 0) {
            if (foe) { p.state = PedState.Flee; p.timer = 6; }
            else this.resume(p);
            break;
          }
          const gap = Math.hypot(foe.x - p.x, foe.z - p.z);
          const toward = Math.atan2(foe.x - p.x, foe.z - p.z);
          if (gap > 11) this.walkToward(p, toward, 3.8, d, check);
          else if (gap < 4) this.walkToward(p, toward + Math.PI, 2.6, d, check);
          else p.yaw = lerpAngle(p.yaw, toward, Math.min(1, d * 8));
          if ((p.talk -= d) <= 0 && gap < 16) {
            p.talk = rng.range(1.6, 2.8);
            this.throwStone({ x: p.x + Math.sin(p.yaw) * 0.5, y: 1.7, z: p.z + Math.cos(p.yaw) * 0.5 }, foe);
            if (rng.chance(0.2)) this.say(i, rng.pick(ARRIVAL.fight));
          }
          break;
        }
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
        case PedState.Work:
          this.labour(p, d, check);
          break;
        case PedState.Wait: {
          const gap = Math.hypot(p.task.x - p.x, p.task.z - p.z);
          if (gap > 0.5) this.walkToward(p, Math.atan2(p.task.x - p.x, p.task.z - p.z), 1.8, d, check && !p.task.vanish);
          else if (!p.task.vanish) p.yaw = lerpAngle(p.yaw, -Math.PI / 2, Math.min(1, d * 5));
          // Entrou pela porta (do prédio ou do ônibus).
          if (p.task.vanish && (gap <= 0.7 || (p.task.wait -= d) <= 0)) this.slots[i] = null;
          break;
        }
        case PedState.Trapped:
          p.gesture = Gesture.Wave;
          p.gestureTime = 2;
          p.yaw = lerpAngle(p.yaw, Math.atan2(player.x - p.x, player.z - p.z), Math.min(1, d * 4));
          if ((p.task.wait -= d) <= 0) {
            p.task.wait = rng.range(3, 6);
            if (toPlayer < 60) this.say(i, rng.pick(['Aqui em cima!', 'Socorro, me tira daqui!', 'Não consigo descer!']), true);
          }
          // O piso cedeu.
          if (check && p.y - this.groundBelow(p) > 0.8) {
            p.state = PedState.Falling;
            p.vy = 0;
            p.knockX = p.knockZ = 0;
          }
          break;
        case PedState.Falling:
          this.fall(p, d);
          break;
        case PedState.Held:
          // Sequestro: a cidade percebe depois de alguns segundos.
          if (p.task.stop === 0 && p.task.wait >= 0 && (p.task.wait += d) > 4) {
            p.task.wait = -1;
            this.onKidnap(p);
          }
          if ((p.talk -= d) <= 0) {
            p.talk = rng.range(2, 4);
            this.say(i, rng.pick(p.task.stop === -1 ? ['Obrigado!', 'Cuidado comigo!', 'Que alto!'] : ['Me solta!', 'Socorro!', 'Para onde está me levando?!', 'Não, por favor!']), true);
          }
          break;
        case PedState.Dead:
          p.x += p.knockX * d;
          p.z += p.knockZ * d;
          p.knockX *= Math.pow(0.04, d);
          p.knockZ *= Math.pow(0.04, d);
          if (p.timer <= 0) this.slots[i] = null;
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
      if (dist < 0.9 && dist > 0.01 && player.y < 3 && p.y < 2 && p.state !== PedState.Down && p.state !== PedState.Sit && !helpless(p.state)) {
        p.x += (dx / dist) * (0.9 - dist);
        p.z += (dz / dist) * (0.9 - dist);
      }
    });
  }
}
