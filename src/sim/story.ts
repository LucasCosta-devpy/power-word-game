/**
 * O que acontece na cidade: eventos que surgem com aviso e motivo (vilões,
 * monstros, invasões), a resposta a um jogador vilão e as missões.
 */
import { LEVEL, MACRO, PITCH, blockCenter, blockIndex } from '../shared/constants';
import { distance, type Vec3 } from '../shared/math';
import { MissionId, MISSIONS } from '../shared/missions';
import type { Incident } from '../shared/protocol';
import { cityPopulation, fullName, type Person } from '../shared/society';
import { createRng } from '../shared/rng';
import { THEMES } from '../shared/themes';
import { THREATS, ThreatKind, ThreatState, isGang, isLaw, isTransport } from '../shared/threats';
import { ChunkKind, isCity, isMoon, segment, themeAt, type BlockDef, type BuildingDef } from '../shared/worldgen';
import type { SimContext } from './context';
import type { Destruction } from './destruction';
import { chunkId } from './destruction';
import type { Player } from './player';
import type { Threat, Threats } from './threats';
import type { Vehicles } from './vehicles';

export interface StoryHost {
  seed: number;
  player: Player;
  threats: Threats;
  destruction: Destruction;
  vehicles: Vehicles;
  blocks: Map<number, BlockDef>;
  fame(): number;
  addFame(delta: number): void;
  remember(person: number, text: string): void;
  /** Assalta um passante entre as duas distâncias. */
  mug(min: number, max: number): { x: number; z: number; name: string } | null;
}

type EventKind = 'vilao' | 'monstro' | 'invasao' | 'gangue';
interface WorldEvent { kind: EventKind; warning: number; site: Vec3; threat: number; age: number; villain: Person | null; tag: number; kills: number }

export interface MissionState {
  id: MissionId;
  tag: number;
  time: number;
  done: number;
  total: number;
  /** Onde a seta deve apontar. */
  marker: Vec3 | null;
  /** Dados próprios de cada missão. */
  stage: number;
  building: { block: number; b: BuildingDef } | null;
  wrecks: Set<number>;
}

const FIRST_EVENT = 75;
/** Fama a partir da qual a polícia é chamada. */
const WANTED_FAME = -30;
/** Quanto calor vale cada estrela. */
const STAR_HEAT = [9, 22, 40, 60, 80];
/** O que cada nível põe na rua: [tipo, quantos ao mesmo tempo]. */
const FORCES: [ThreatKind, number][][] = [
  [[ThreatKind.PoliceCar, 1]],
  [[ThreatKind.PoliceCar, 2]],
  [[ThreatKind.SwatVan, 2], [ThreatKind.PoliceCar, 1]],
  [[ThreatKind.Tank, 1], [ThreatKind.Heli, 1], [ThreatKind.ArmyTruck, 2]],
  [[ThreatKind.SuperSoldier, 4], [ThreatKind.Tank, 2], [ThreatKind.Heli, 1], [ThreatKind.ArmyTruck, 1]],
];
const ESCALATION = [
  '', 'Reforço policial a caminho.', 'Nível 3: a Tropa de Choque entrou em ação.',
  'O governo chamou o Exército: tanques e helicóptero nas ruas!', 'Nível máximo: os supersoldados do Projeto Égide foram ativados!',
];
const VILLAIN_KINDS = [ThreatKind.Piro, ThreatKind.Golias, ThreatKind.Vendaval, ThreatKind.Demolisher, ThreatKind.Specter];
const ORIGINS = [
  'sobreviveu a uma explosão no laboratório e nunca mais foi a mesma pessoa',
  'perdeu o emprego, roubou um experimento e jurou vingança',
  'tocou num fragmento caído do céu',
];

export class Story {
  event: WorldEvent | null = null;
  mission: MissionState | null = null;
  /** Calor do que o herói anda aprontando: chama a polícia. */
  heat = 0;
  private nextEvent = FIRST_EVENT;
  /** Sem ocorrências automáticas (usado nos testes da cidade em repouso). */
  calm = false;
  private nextTag = 10;
  private dispatch = 0;
  private called = false;
  private outOfSight = 0;
  /** Maior nível já anunciado nesta perseguição. */
  private announced = 0;
  private nextCrime = 35;
  /** Ocorrências espalhadas pelas cidades, esperando alguém chegar. */
  incidents: (Incident & { ttl: number })[] = [];
  private nextIncident = 4;
  private nextIncidentId = 1;
  private blazes: number[] = [];
  private listed = '';
  /** Sorteios à parte, para o mapa não mexer no acaso do resto do mundo. */
  private dice: ReturnType<typeof createRng>;
  private crime: { threat: number; name: string } | null = null;
  /** Onde o ladrão está, para a seta. */
  crimeAt: Vec3 | null = null;

  constructor(private ctx: SimContext, private host: StoryHost) {
    this.dice = createRng((host.seed ^ 0x6d61700a) >>> 0);
  }

  private news(text: string) {
    this.ctx.events.push({ t: 'news', text });
  }

  private sound(kind: 'siren' | 'roar', at: Vec3) {
    this.ctx.events.push({ t: 'fx', kind, x: at.x, y: at.y, z: at.z, s: 1 });
  }

  /** Quanto o herói assustou a cidade há pouco, de 0 a 5. */
  get wanted() {
    return STAR_HEAT.filter((h) => this.heat > h).length;
  }

  /** As estrelas de procurado: só contam contra quem já é vilão. */
  get stars() {
    return this.host.fame() <= WANTED_FAME ? this.wanted : 0;
  }

  /** Chamado quando o herói faz algo que assusta a cidade. */
  offend(amount: number) {
    this.heat = Math.min(100, this.heat + amount);
  }

  private cityCenter() {
    const p = this.host.player.pos;
    const macro = (v: number) => Math.floor((blockIndex(v) + MACRO / 2) / MACRO);
    const [mx, mz] = [macro(p.x), macro(p.z)];
    return { mx, mz, x: blockCenter(mx * MACRO), z: blockCenter(mz * MACRO) };
  }

  /** Um ponto de rua a certa distância do herói. */
  private away(min: number, max: number): Vec3 {
    const { rng } = this.ctx;
    const p = this.host.player.pos;
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(min, max);
    return { x: Math.round((p.x + Math.sin(a) * r) / PITCH) * PITCH, y: 0, z: p.z + Math.cos(a) * r };
  }

  /** Um morador adulto que vira vilão, com a sua história. */
  private villain(): Person {
    const { mx, mz } = this.cityCenter();
    const city = cityPopulation(this.host.seed, mx, mz);
    for (;;) {
      const p = this.ctx.rng.pick(city.people);
      if (p.age >= 22 && p.age < 65) return p;
    }
  }

  private spawnVillain(tag: number): { threat: Threat | null; person: Person; kind: ThreatKind } {
    const person = this.villain();
    const kind = VILLAIN_KINDS[person.index % VILLAIN_KINDS.length]!;
    const at = this.away(35, 60);
    const threat = this.host.threats.spawn(kind, at.x, 0, at.z, tag, 2);
    if (threat) threat.goal = { x: at.x, y: 0, z: at.z };
    this.host.remember(person.id, 'Depois do que aconteceu comigo, a cidade vai me ouvir.');
    this.news(`${fullName(person)}, ${person.age}, ${ORIGINS[person.index % ORIGINS.length]}. Agora atende por ${THREATS[kind].name}.`);
    this.sound('siren', at);
    return { threat, person, kind };
  }

  private spawnMonster(tag: number, at: Vec3): Threat | null {
    const kind = this.ctx.rng.chance(0.5) ? ThreatKind.Golem : ThreatKind.Serpe;
    const threat = this.host.threats.spawn(kind, at.x, 0, at.z, tag, 6);
    const c = this.cityCenter();
    if (threat) threat.goal = { x: c.x, y: 0, z: c.z };
    this.sound('roar', at);
    this.news(`${THREATS[kind].name.toUpperCase()} emerge do subsolo e avança em direção ao centro!`);
    return threat;
  }

  private spawnShip(tag: number): Threat | null {
    const c = this.cityCenter();
    const threat = this.host.threats.spawn(ThreatKind.Ship, c.x, 34, c.z, tag, 7);
    if (threat) threat.goal = { x: c.x, y: 34, z: c.z };
    this.sound('siren', { x: c.x, y: 20, z: c.z });
    this.news('A nave desce sobre a praça. Os invasores estão desembarcando!');
    return threat;
  }

  /** Dois bandos frente a frente numa rua. */
  private spawnGangs(tag: number, site: Vec3, size: number) {
    const { rng } = this.ctx;
    const x = Math.round(site.x / PITCH) * PITCH;
    for (const [kind, end] of [[ThreatKind.GangRed, -1], [ThreatKind.GangBlue, 1]] as const) {
      for (let k = 0; k < size; k++) {
        const t = this.host.threats.spawn(kind, x + rng.range(-3, 3), 0, site.z + end * (9 + k * 1.8), tag);
        if (t) t.goal = { x, y: 0, z: site.z };
      }
    }
    this.sound('siren', site);
    this.news(`Guerra de gangues em ${THEMES[themeAt(site.x, site.z)]!.city}: tiros e coquetéis no meio da rua!`);
  }

  private building(min: number, max: number, test: (b: BuildingDef) => boolean = () => true): { block: number; b: BuildingDef } | null {
    const p = this.host.player.pos;
    const list: { block: number; b: BuildingDef }[] = [];
    for (const def of this.host.blocks.values()) {
      for (const b of def.buildings) {
        const d = Math.hypot(b.x - p.x, b.z - p.z);
        const alive = this.host.destruction.isAlive(chunkId(def.key, b.first));
        if (d > min && d < max && alive && test(b)) list.push({ block: def.key, b });
      }
    }
    return list.length ? this.ctx.rng.pick(list) : null;
  }

  private standing(at: { block: number; b: BuildingDef }) {
    const def = this.host.blocks.get(at.block);
    if (!def) return 1;
    let total = 0;
    let alive = 0;
    for (let i = at.b.first; i < at.b.first + at.b.count; i++) {
      if (def.chunks[i]!.kind === ChunkKind.Slab) continue;
      total++;
      if (this.host.destruction.isAlive(chunkId(at.block, i))) alive++;
    }
    return alive / total;
  }

  abandon() {
    if (!this.mission) return;
    this.host.threats.clear(this.mission.tag);
    this.mission = null;
    this.ctx.events.push({ t: 'toast', text: 'Missão abandonada.' });
  }

  start(id: number) {
    const info = MISSIONS[id];
    if (!info) return;
    this.abandon();
    if (this.event) {
      this.host.threats.clear(this.event.tag);
      this.event = null;
    }
    const tag = this.nextTag++;
    const m: MissionState = { id: info.id, tag, time: info.time, done: 0, total: 1, marker: null, stage: 0, building: null, wrecks: new Set() };
    const threats = this.host.threats;
    const player = this.host.player.pos;
    switch (info.id) {
      case MissionId.Resgate: {
        const used = new Set<BuildingDef>();
        for (let k = 0; k < 3; k++) {
          const at = this.building(18, 150, (b) => b.levels >= 2 && !used.has(b));
          if (!at) break;
          used.add(at.b);
          threats.spawn(ThreatKind.Victim, at.b.x, at.b.levels * LEVEL, at.b.z, tag);
        }
        m.total = used.size;
        break;
      }
      case MissionId.Incendio: {
        const at = this.building(15, 90, (b) => b.levels >= 2);
        if (at) {
          const [w, d] = [at.b.nx * 1.5 + 0.6, at.b.nz * 1.5 + 0.6];
          const spots: [number, number, number][] = [[w, 0.2, 0], [-w, 0.2, 0], [0, 0.2, d], [0, 0.2, -d], [w, 3.4, 2], [-2, 3.4, d]];
          for (const [x, y, z] of spots) threats.spawn(ThreatKind.Fire, at.b.x + x, y, at.b.z + z, tag);
          m.total = spots.length;
        }
        break;
      }
      case MissionId.Assalto:
      case MissionId.CarroForte: {
        const at = this.away(30, 45);
        const van = threats.spawn(ThreatKind.Van, at.x, 0, Math.round(at.z / PITCH) * PITCH, tag);
        if (van) van.dir = this.ctx.rng.int(0, 1) * 2;
        break;
      }
      case MissionId.Vilao:
        this.spawnVillain(tag);
        break;
      case MissionId.Gangues:
        this.spawnGangs(tag, this.away(30, 55), 6);
        m.total = 12;
        break;
      case MissionId.Monstro:
        this.spawnMonster(tag, this.away(80, 110));
        break;
      case MissionId.Invasao:
        this.spawnShip(tag);
        break;
      case MissionId.Demolicao:
        m.building = (this.building(20, 120, (b) => b.levels >= 3 && b.levels <= 12) ?? this.building(20, 120, (b) => b.levels >= 3));
        break;
      case MissionId.Caos:
        m.total = 5;
        for (const c of this.host.vehicles.list) if (c.exploded) m.wrecks.add(c.uid);
        break;
      case MissionId.Guardia: {
        const at = this.away(50, 70);
        const g = threats.spawn(ThreatKind.Guardian, at.x, 40, at.z, tag);
        if (g) g.goal = { ...player };
        this.news('A Guardiã Solar foi vista voando em sua direção.');
        break;
      }
    }
    this.mission = m;
    this.ctx.events.push({ t: 'toast', text: `Missão: ${info.name}` });
  }

  private finish(success: boolean) {
    const m = this.mission!;
    const info = MISSIONS[m.id]!;
    this.host.threats.clear(m.tag);
    this.mission = null;
    this.nextEvent = Math.max(this.nextEvent, 90);
    if (!success) {
      this.ctx.events.push({ t: 'toast', text: `Missão fracassada: ${info.name}` });
      return;
    }
    this.host.addFame(info.reward);
    if (info.side === 'vilão') this.offend(12);
    this.news(info.side === 'herói' ? `Missão cumprida: a cidade comemora (${info.name}).` : `Crime consumado: ${info.name}. A cidade está com medo.`);
  }

  /** Uma ameaça foi derrotada. */
  defeated(t: Threat, byHero = true) {
    const def = THREATS[t.kind];
    if (byHero && t.kind !== ThreatKind.Van && t.kind !== ThreatKind.Fire) this.host.addFame(def.fame);
    if (byHero && this.event?.tag === t.tag && isGang(t.kind)) this.event.kills++;
    if (isLaw(t.kind) && byHero) this.offend(THREATS[t.kind].hp > 400 ? 10 : 5);
    if (t.kind === ThreatKind.Robber && this.crime?.threat === t.uid && byHero) {
      this.news(`Ladrão contido. ${this.crime.name} recuperou o que perdeu.`);
      this.crime = null;
    }
    if (def.boss && t.kind !== ThreatKind.Van) this.news(`${def.name} foi derrotad${t.kind === ThreatKind.Ship || t.kind === ThreatKind.Guardian ? 'a' : 'o'}!`);
    if (this.event?.threat === t.uid) {
      if (this.event.villain) this.host.remember(this.event.villain.id, 'Você me deteve. Talvez tenha sido melhor assim.');
      this.host.threats.clear(this.event.tag);
      this.event = null;
    }
  }

  private updateMission(dt: number) {
    const m = this.mission!;
    const info = MISSIONS[m.id]!;
    const player = this.host.player.pos;
    const mine = this.host.threats.list.filter((t) => t.tag === m.tag && t.state !== ThreatState.Dying);
    const closest = () => {
      let best: Threat | null = null;
      for (const t of mine) if (t.kind !== ThreatKind.Alien && (!best || distance(t, player) < distance(best, player))) best = t;
      return best ? { x: best.x, y: best.y + 2, z: best.z } : null;
    };
    m.marker = closest();
    if (info.time > 0 && (m.time -= dt) <= 0) return this.finish(false);

    switch (m.id) {
      case MissionId.Resgate:
        for (const t of mine) {
          if (distance({ x: t.x, y: t.y + 1, z: t.z }, player) > 3.2) continue;
          this.ctx.events.push({ t: 'fx', kind: 'portal', x: t.x, y: t.y + 1, z: t.z, s: 1 });
          this.ctx.events.push({ t: 'toast', text: 'Pessoa salva!' });
          this.host.threats.slots[this.host.threats.slots.indexOf(t)] = null;
          m.done++;
        }
        if (m.done >= m.total) this.finish(true);
        break;
      case MissionId.Incendio:
        m.done = m.total - mine.length;
        if (!mine.length) this.finish(true);
        break;
      case MissionId.Assalto:
        if (!mine.length) this.finish(true);
        else if (distance(mine[0]!, player) > 420) this.finish(false);
        break;
      case MissionId.Vilao:
      case MissionId.Monstro:
      case MissionId.Guardia:
        if (!mine.length) this.finish(true);
        break;
      case MissionId.Gangues:
        m.done = m.total - mine.length;
        if (!mine.length) this.finish(true);
        break;
      case MissionId.Invasao:
        if (!mine.some((t) => t.kind === ThreatKind.Ship)) this.finish(true);
        break;
      case MissionId.Demolicao: {
        if (!m.building) return this.finish(false);
        const { b } = m.building;
        m.marker = { x: b.x, y: b.levels * LEVEL + 3, z: b.z };
        m.total = 100;
        m.done = Math.min(100, Math.round(((1 - this.standing(m.building)) / 0.7) * 100));
        if (m.done >= 100) this.finish(true);
        break;
      }
      case MissionId.CarroForte: {
        m.total = 2;
        if (m.stage === 0) {
          // Guarda onde o carro-forte está para saber onde o dinheiro cai.
          if (mine.length) this.loot = { x: mine[0]!.x, y: 1, z: mine[0]!.z };
          else m.stage = 1;
        } else if (m.stage === 1) {
          m.marker = this.loot;
          if (distance(player, this.loot) < 4) {
            m.stage = 2;
            m.done = 1;
            this.loot = { ...this.away(120, 160), y: 1 };
            this.ctx.events.push({ t: 'toast', text: 'Dinheiro pego! Leve ao esconderijo.' });
            this.offend(20);
          }
        } else {
          m.marker = this.loot;
          if (Math.hypot(player.x - this.loot.x, player.z - this.loot.z) < 6 && player.y < 8) this.finish(true);
        }
        break;
      }
      case MissionId.Caos:
        for (const c of this.host.vehicles.list) if (c.exploded && !m.wrecks.has(c.uid)) { m.wrecks.add(c.uid); m.done++; this.offend(5); }
        if (m.done >= m.total) this.finish(true);
        break;
    }
  }

  private loot: Vec3 = { x: 0, y: 1, z: 0 };

  /** Um cruzamento com rua, longe o bastante para a viatura vir de fora. */
  private roadFar(): { x: number; z: number; dir: number } | null {
    for (let tries = 0; tries < 16; tries++) {
      const at = this.away(75, 120);
      const [ix, iz] = [Math.round(at.x / PITCH), Math.round(at.z / PITCH)];
      const dirs = [0, 1, 2, 3].filter((d) => segment(ix, iz, d));
      if (dirs.length) return { x: ix * PITCH, z: iz * PITCH, dir: this.ctx.rng.pick(dirs) };
    }
    return null;
  }

  private dismiss(text: string) {
    const threats = this.host.threats;
    for (const t of threats.list) if (isLaw(t.kind)) threats.slots[threats.slots.indexOf(t)] = null;
    this.heat = Math.min(this.heat, 6);
    this.called = false;
    this.announced = 0;
    this.ctx.events.push({ t: 'toast', text });
  }

  /**
   * A polícia só vem atrás de um vilão: alguém chama, a viatura leva um tempo
   * para chegar pelas ruas e desiste quando perde o herói de vista. Quanto mais
   * o vilão apronta, mais pesada fica a resposta.
   */
  private updatePolice(dt: number) {
    const threats = this.host.threats;
    const law = threats.list.filter((t) => isLaw(t.kind));
    const player = this.host.player.pos;
    const gap = (t: Threat) => Math.hypot(t.x - player.x, t.z - player.z);
    // Com a tropa em cima, o susto demora a passar.
    this.heat = Math.max(0, this.heat - dt * (law.some((t) => gap(t) < 60) ? 0.1 : 0.35));
    const wanted = this.stars;
    const lost = law.length > 0 && law.every((t) => gap(t) > 110);
    this.outOfSight = lost ? this.outOfSight + dt : 0;
    if (law.length && (wanted === 0 || this.outOfSight > 8)) return this.dismiss(wanted ? 'A polícia perdeu você de vista.' : 'A polícia encerrou a perseguição.');
    for (const t of law) t.goal = { x: player.x, y: 0, z: player.z };
    if (!wanted) { this.called = false; this.announced = 0; return; }
    if (!this.called) {
      this.called = true;
      this.announced = 1;
      this.dispatch = 12;
      this.ctx.events.push({ t: 'toast', text: 'Alguém chamou a polícia. As viaturas estão a caminho.' });
      return;
    }
    if (wanted > this.announced) {
      this.announced = wanted;
      if (wanted >= 4) this.news(ESCALATION[wanted - 1]!);
      else this.ctx.events.push({ t: 'toast', text: ESCALATION[wanted - 1]! });
      this.dispatch = Math.min(this.dispatch, 5);
    }
    if ((this.dispatch -= dt) > 0) return;
    this.dispatch = wanted >= 4 ? 7 : 16;
    // Não adianta mandar mais gente se a rua já está cheia.
    const troops = law.filter((t) => !isTransport(t.kind) && t.kind !== ThreatKind.Tank && t.kind !== ThreatKind.Heli).length;
    for (const [kind, quota] of FORCES[wanted - 1]!) {
      if (law.filter((t) => t.kind === kind).length >= quota || (isTransport(kind) && troops >= 12)) continue;
      return this.deploy(kind);
    }
  }

  private deploy(kind: ThreatKind) {
    const threats = this.host.threats;
    if (kind === ThreatKind.Heli || kind === ThreatKind.SuperSoldier) {
      // Chegam pelo ar, de longe.
      const at = this.away(70, 100);
      const t = threats.spawn(kind, at.x, 45, at.z, 1);
      if (t && kind === ThreatKind.SuperSoldier) this.dispatch = 2;
      return;
    }
    const at = this.roadFar();
    if (!at) return;
    const t = threats.spawn(kind, at.x, 0, at.z, 1);
    if (t) t.dir = at.dir;
    this.sound('siren', { x: at.x, y: 1, z: at.z });
  }

  /** Crimes miúdos do dia a dia: um assalto perto de quem pode impedir. */
  private updateCrime(dt: number) {
    const threats = this.host.threats;
    const player = this.host.player.pos;
    if (this.crime) {
      const t = threats.find(this.crime.threat);
      if (!t) {
        this.crime = null;
        this.crimeAt = null;
        this.ctx.events.push({ t: 'toast', text: 'O ladrão escapou.' });
      } else this.crimeAt = t.state === ThreatState.Dying ? null : { x: t.x, y: 1, z: t.z };
      return;
    }
    this.crimeAt = null;
    if (this.calm || this.mission || this.event || (this.nextCrime -= dt) > 0) return;
    this.nextCrime = this.ctx.rng.range(50, 100);
    if (player.y > 30) return;
    const victim = this.host.mug(8, 45);
    if (!victim) return;
    const thief = threats.spawn(ThreatKind.Robber, victim.x + 1.2, 0, victim.z + 0.8, this.nextTag++);
    if (!thief) return;
    thief.goal = { x: victim.x, y: 0, z: victim.z };
    this.crime = { threat: thief.uid, name: victim.name };
    this.ctx.events.push({ t: 'toast', text: `Assalto! ${victim.name} está pedindo socorro. Derrube o ladrão de preto.` });
  }

  private updateEvent(dt: number) {
    const e = this.event;
    const player = this.host.player.pos;
    if (!e) {
      if (this.calm || this.mission || (this.nextEvent -= dt) > 0) return;
      const { rng } = this.ctx;
      this.nextEvent = rng.range(90, 170);
      const c = this.cityCenter();
      // Só acontece onde há cidade para ser ameaçada.
      if (Math.hypot(player.x - c.x, player.z - c.z) > 600) return;
      const roll = rng.next();
      const kind: EventKind = roll < 0.35 ? 'gangue' : roll < 0.72 ? 'vilao' : roll < 0.87 ? 'monstro' : 'invasao';
      const gang = kind === 'gangue';
      const site = gang ? this.away(45, 75) : this.away(90, 130);
      this.event = { kind, warning: gang ? 5 : 14, site, threat: 0, age: 0, villain: null, tag: this.nextTag++, kills: 0 };
      const city = THEMES[themeAt(c.x, c.z)]!.city;
      this.news(gang ? `Plantão: duas gangues armadas estão se reunindo em ${city}.` : kind === 'vilao' ? `Plantão: explosão estranha num laboratório de ${city}.`
        : kind === 'monstro' ? `Plantão: tremores fortes sob ${city}. Sismógrafos disparam.`
          : `Plantão: observatório detecta um objeto entrando na atmosfera sobre ${city}.`);
      this.sound('siren', player);
      return;
    }
    e.age += dt;
    if (e.warning > 0) {
      const before = e.warning;
      e.warning -= dt;
      // Tremores cada vez mais fortes antes de o monstro sair.
      if (e.kind === 'monstro' && Math.floor(before / 3) !== Math.floor(e.warning / 3)) this.ctx.events.push({ t: 'fx', kind: 'collapse', x: e.site.x, y: 0.5, z: e.site.z, s: 1 });
      if (e.warning > 0) return;
      if (e.kind === 'gangue') return this.spawnGangs(e.tag, e.site, this.ctx.rng.int(5, 8));
      if (e.kind === 'vilao') {
        const v = this.spawnVillain(e.tag);
        e.threat = v.threat?.uid ?? 0;
        e.villain = v.person;
      } else e.threat = (e.kind === 'monstro' ? this.spawnMonster(e.tag, e.site) : this.spawnShip(e.tag))?.uid ?? 0;
      return;
    }
    if (e.kind === 'gangue') return this.updateWar(e);
    const t = this.host.threats.find(e.threat);
    if (!t || e.age > 280 || distance(t, player) > 600) {
      if (t) this.news(`${THREATS[t.kind].name} recuou, deixando um rastro de destruição.`);
      this.host.threats.clear(e.tag);
      this.event = null;
    }
  }

  /** A guerra acaba quando um dos lados cai, ou quando cansam. */
  private updateWar(e: WorldEvent) {
    const alive = this.host.threats.list.filter((t) => t.tag === e.tag && t.state !== ThreatState.Dying);
    const [red, blue] = [ThreatKind.GangRed, ThreatKind.GangBlue].map((k) => alive.filter((t) => t.kind === k).length);
    if (red! > 0 && blue! > 0 && e.age < 150 && distance(e.site, this.host.player.pos) < 500) return;
    if (e.kills >= 3) {
      this.host.addFame(8);
      this.news('A guerra de gangues acabou. Moradores agradecem a quem se meteu no meio.');
    } else this.news('As gangues se dispersaram, deixando a rua destruída.');
    this.host.threats.clear(e.tag);
    this.event = null;
  }

  private addIncident() {
    const rng = this.dice;
    const c = this.cityCenter();
    const p = this.host.player.pos;
    for (let tries = 0; tries < 12; tries++) {
      const i = (c.mx + rng.int(-1, 1)) * MACRO + rng.int(-6, 6);
      const j = (c.mz + rng.int(-1, 1)) * MACRO + rng.int(-6, 6);
      const [x, z] = [i * PITCH, blockCenter(j)];
      if (!isCity(i, j) || Math.hypot(x - p.x, z - p.z) < 220) continue;
      const roll = rng.next();
      const kind = roll < 0.3 ? 'fogo' : roll < 0.55 ? 'assalto' : roll < 0.8 ? 'gangue' : 'monstro';
      this.incidents.push({ id: this.nextIncidentId++, kind, x, z, ttl: rng.range(240, 420) });
      return;
    }
  }

  /** O herói chegou: a ocorrência passa a acontecer de verdade. */
  private materialize(incident: Incident): boolean {
    const site = { x: incident.x, y: 0, z: incident.z };
    if (incident.kind === 'assalto') {
      if (this.crime) return false;
      this.nextCrime = 0;
    } else if (incident.kind === 'fogo') {
      const at = this.building(0, 220, (b) => b.levels >= 2 && Math.hypot(b.x - site.x, b.z - site.z) < 75);
      if (!at) return false;
      const tag = this.nextTag++;
      const [w, d] = [at.b.nx * 1.5 + 0.6, at.b.nz * 1.5 + 0.6];
      for (const [x, y, z] of [[w, 0.2, 0], [-w, 0.2, 0], [0, 0.2, d], [0, 0.2, -d]] as const) this.host.threats.spawn(ThreatKind.Fire, at.b.x + x, y, at.b.z + z, tag);
      this.blazes.push(tag);
      this.ctx.events.push({ t: 'toast', text: 'Fogo! Apague as chamas com os seus poderes.' });
    } else {
      this.event = { kind: incident.kind === 'gangue' ? 'gangue' : 'monstro', warning: incident.kind === 'gangue' ? 0.5 : 6, site, threat: 0, age: 0, villain: null, tag: this.nextTag++, kills: 0 };
    }
    return true;
  }

  private updateIncidents(dt: number) {
    const player = this.host.player.pos;
    if (!this.calm) {
      for (const incident of this.incidents) incident.ttl -= dt;
      this.incidents = this.incidents.filter((i) => i.ttl > 0);
      if ((this.nextIncident -= dt) <= 0 && this.incidents.length < 6) {
        this.addIncident();
        // Os primeiros surgem logo, para o mapa não começar vazio.
        this.nextIncident = this.incidents.length < 3 ? 2 : this.dice.range(25, 45);
      }
      if (!this.mission && !this.event && player.y < 60) {
        const at = this.incidents.findIndex((i) => Math.hypot(i.x - player.x, i.z - player.z) < 100);
        if (at >= 0 && this.materialize(this.incidents[at]!)) this.incidents.splice(at, 1);
      }
    }
    this.blazes = this.blazes.filter((tag) => {
      if (this.host.threats.list.some((t) => t.tag === tag)) return true;
      this.host.addFame(6);
      this.news('Incêndio controlado. Os moradores agradecem.');
      return false;
    });
    const list: Incident[] = this.incidents.map(({ id, kind, x, z }) => ({ id, kind, x, z }));
    if (this.event) list.push({ id: 0, kind: this.event.kind, x: this.event.site.x, z: this.event.site.z });
    const signature = list.map((i) => `${i.id}${i.kind}`).join();
    if (signature !== this.listed) {
      this.listed = signature;
      this.ctx.events.push({ t: 'incidents', list });
    }
  }

  update(dt: number) {
    // Na Lua não há polícia nem ladrão: quem chega lá está limpo.
    if (isMoon(blockIndex(this.host.player.pos.z))) {
      this.heat = 0;
      if (this.mission) this.updateMission(dt);
      if (this.host.threats.list.some((t) => isLaw(t.kind))) this.dismiss('A polícia ficou na Terra.');
      return;
    }
    if (this.mission) this.updateMission(dt);
    this.updateIncidents(dt);
    this.updateEvent(dt);
    this.updatePolice(dt);
    this.updateCrime(dt);
  }
}
