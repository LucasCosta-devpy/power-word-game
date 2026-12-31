import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { PLAYER_FEET } from '../src/shared/constants';
import { MissionId, MISSIONS } from '../src/shared/missions';
import { H, PedState, SNAPSHOT_LENGTH, THREATS_AT, emptyInput, type InputState, type SimEvent } from '../src/shared/protocol';
import { THREATS, ThreatKind, ThreatState, isHostile } from '../src/shared/threats';
import { chunkId } from '../src/sim/destruction';
import { Simulation } from '../src/sim/simulation';

beforeAll(async () => { await RAPIER.init(); });

const events: SimEvent[] = [];
const run = (sim: Simulation, steps: number, input?: Partial<InputState>) => {
  for (let i = 0; i < steps; i++) {
    if (input) sim.setInput({ ...emptyInput(), ...input });
    sim.step();
    events.push(...sim.takeEvents());
  }
};
const create = async () => {
  events.length = 0;
  const sim = await Simulation.create(RAPIER, 1337);
  sim.player.teleport({ x: 0, y: PLAYER_FEET + 0.05, z: 30 });
  run(sim, 30);
  return sim;
};
const kill = (sim: Simulation, test: (kind: ThreatKind) => boolean) => {
  for (const t of sim.threats.list) if (test(t.kind)) sim.threats.damage(t, 1e6);
};

describe('missões', () => {
  it('todas começam com um objetivo', async () => {
    const sim = await create();
    for (const m of MISSIONS) {
      sim.story.start(m.id);
      run(sim, 2);
      expect(sim.story.mission?.id, m.name).toBe(m.id);
      if (m.id !== MissionId.Caos) expect(sim.story.mission!.marker, m.name).not.toBeNull();
      const out = new Float32Array(SNAPSHOT_LENGTH);
      sim.writeSnapshot(out);
      expect(out[H.mission]).toBe(m.id);
      expect(out.every((v) => Number.isFinite(v))).toBe(true);
    }
    sim.story.abandon();
    expect(sim.threats.list.filter((t) => t.kind !== ThreatKind.Police && t.kind !== ThreatKind.PoliceCar)).toHaveLength(0);
  }, 60_000);

  it('resgatar as três pessoas dá fama de herói', async () => {
    const sim = await create();
    sim.story.start(MissionId.Resgate);
    for (const t of sim.threats.list) {
      sim.player.mode = 2;
      sim.player.teleport({ x: t.x, y: t.y + 1.2, z: t.z });
      run(sim, 3);
    }
    expect(sim.story.mission).toBeNull();
    expect(sim.fame).toBeGreaterThanOrEqual(12);
  });

  it('o fogo só apaga com vento ou gelo', async () => {
    const sim = await create();
    sim.story.start(MissionId.Incendio);
    const fire = sim.threats.list[0]!;
    sim.threats.hit({ x: fire.x, y: fire.y + 1, z: fire.z }, 2, 500);
    expect(fire.hp).toBe(THREATS[ThreatKind.Fire].hp);
    for (const t of sim.threats.list) sim.threats.hit({ x: t.x, y: t.y + 1, z: t.z }, 2, 500, 1);
    run(sim, 100);
    expect(sim.story.mission).toBeNull();
  });

  it('derrotar monstro, vilão e nave conclui as missões', async () => {
    for (const [id, kind] of [[MissionId.Monstro, null], [MissionId.Vilao, null], [MissionId.Invasao, ThreatKind.Ship]] as const) {
      const sim = await create();
      sim.story.start(id);
      // Espera a chegada: enquanto emergem, não podem ser feridos.
      run(sim, 480);
      expect(sim.threats.list.some((t) => t.state !== ThreatState.Emerging)).toBe(true);
      kill(sim, (k) => kind === null || k === kind);
      run(sim, 2);
      expect(sim.story.mission).toBeNull();
      expect(sim.fame).toBeGreaterThan(0);
    }
  }, 60_000);

  it('demolição e caos no trânsito levam para o lado vilão', async () => {
    const sim = await create();
    sim.story.start(MissionId.Demolicao);
    const { block, b } = sim.story.mission!.building!;
    for (let i = b.first; i < b.first + b.count; i++) sim.destruction.damage(chunkId(block, i), 1e4, { x: 0, y: 0, z: 0 });
    run(sim, 30);
    expect(sim.story.mission).toBeNull();
    expect(sim.fame).toBeLessThan(0);
    expect(sim.story.wanted).toBeGreaterThan(0);
  });
});

describe('ameaças', () => {
  it('um monstro fere o herói e destrói a cidade', async () => {
    const sim = await create();
    sim.player.teleport({ x: 0, y: PLAYER_FEET, z: -20 });
    const golem = sim.threats.spawn(ThreatKind.Golem, 0, 0, -34)!;
    let broken = 0;
    run(sim, 600);
    for (const e of events) if (e.t === 'broken') broken += e.ids.length;
    expect(broken).toBeGreaterThan(5);
    expect(sim.player.health).toBeLessThan(100);
    expect(golem.hp).toBeGreaterThan(0);
  });

  it('o soco e a visão de calor ferem o vilão', async () => {
    const sim = await create();
    const villain = sim.threats.spawn(ThreatKind.Piro, 0, 0, 27)!;
    villain.stun = 99;
    const before = villain.hp;
    const aim = { aimOrigin: { x: 0, y: 1.5, z: 36 }, aimDir: { x: 0, y: 0, z: -1 } };
    run(sim, 1, { attackPressed: true, ...aim });
    const punched = villain.hp;
    expect(punched).toBeLessThan(before);
    run(sim, 60, { beamHeld: true, ...aim });
    expect(villain.hp).toBeLessThan(punched);
  });

  it('o evento automático avisa antes de acontecer', async () => {
    const sim = await create();
    run(sim, 60 * 76);
    expect(sim.story.event).not.toBeNull();
    expect(events.some((e) => e.t === 'news')).toBe(true);
    // Um assalto pode acontecer antes; o monstro anunciado, não.
    expect(sim.threats.list.filter((t) => isHostile(t.kind))).toHaveLength(0);
    run(sim, 60 * 16);
    expect(sim.threats.list.length).toBeGreaterThan(0);
  }, 120_000);

  it('só o vilão é perseguido pela polícia, que chega de viatura', async () => {
    const sim = await create();
    const police = () => sim.threats.list.filter((t) => t.kind === ThreatKind.Police || t.kind === ThreatKind.PoliceCar);
    sim.story.offend(40);
    run(sim, 60);
    expect(police()).toHaveLength(0);
    expect(sim.story.stars).toBe(0);
    sim.addFame(-60);
    run(sim, 60);
    // Chamar e chegar leva um tempo: ninguém brota do nada.
    expect(police()).toHaveLength(0);
    // A viatura aparece longe e vem pela rua.
    for (let i = 0; i < 40 && !sim.threats.list.some((t) => t.kind === ThreatKind.PoliceCar); i++) run(sim, 30);
    const car = sim.threats.list.find((t) => t.kind === ThreatKind.PoliceCar)!;
    expect(Math.hypot(car.x - sim.player.pos.x, car.z - sim.player.pos.z)).toBeGreaterThan(40);
    run(sim, 60 * 24);
    expect(sim.threats.list.some((t) => t.kind === ThreatKind.Police)).toBe(true);
    expect(THREATS_AT).toBeLessThan(SNAPSHOT_LENGTH);
  });

  it('a resposta cresce com o estrago até os supersoldados', async () => {
    const sim = await create();
    sim.addFame(-90);
    sim.story.offend(100);
    expect(sim.story.stars).toBe(5);
    run(sim, 60 * 40);
    const kinds = new Set(sim.threats.list.map((t) => t.kind));
    for (const kind of [ThreatKind.SuperSoldier, ThreatKind.Tank, ThreatKind.Heli]) expect(kinds.has(kind)).toBe(true);
  }, 120_000);

  it('um assalto acontece perto e derrubar o ladrão devolve a bolsa', async () => {
    const sim = await create();
    run(sim, 60 * 36);
    const thief = sim.threats.list.find((t) => t.kind === ThreatKind.Robber)!;
    expect(thief).toBeDefined();
    const from = { x: thief.x, z: thief.z };
    run(sim, 60 * 3);
    expect(Math.hypot(thief.x - from.x, thief.z - from.z)).toBeGreaterThan(5);
    sim.threats.damage(thief, 999);
    run(sim, 1);
    expect(sim.fame).toBeGreaterThan(0);
    expect(events.some((e) => e.t === 'news' && e.text.startsWith('Ladrão contido'))).toBe(true);
  }, 120_000);

  it('pequenos estragos não transformam o herói em vilão', async () => {
    const sim = await create();
    const aim = { aimOrigin: { x: 0, y: 1.5, z: 36 }, aimDir: { x: 0, y: 0, z: -1 } };
    for (let n = 0; n < 6; n++) { run(sim, 1, { attackPressed: true, ...aim }); run(sim, 40, aim); }
    expect(sim.fame).toBeGreaterThan(-20);
    expect(sim.story.wanted).toBe(0);
  });
});

describe('reação das pessoas', () => {
  it('os corajosos enfrentam o vilão a pedradas', async () => {
    const sim = await create();
    const ped = sim.pedestrians.list.find((p) => p.state !== PedState.Down)!;
    ped.bravery = 0.99;
    const who = sim.pedestrians.list.filter((p) => p !== ped);
    for (const p of who) p.bravery = 0.99;
    const villain = sim.threats.spawn(ThreatKind.Piro, ped.x + 8, 0, ped.z)!;
    villain.stun = 99;
    const before = villain.hp;
    run(sim, 60 * 8);
    expect(sim.pedestrians.list.some((p) => p.state === PedState.Fight)).toBe(true);
    expect(villain.hp).toBeLessThan(before);
  });

  it('há gritaria quando o herói chega voando', async () => {
    const sim = await create();
    run(sim, 60 * 9);
    const [a, b] = sim.pedestrians.list;
    for (const p of [a!, b!]) { p.x = 4; p.z = 30; }
    sim.player.teleport({ x: 0, y: 12, z: 30 });
    sim.player.mode = 2;
    run(sim, 2);
    sim.player.teleport({ x: 0, y: PLAYER_FEET + 0.05, z: 30 });
    sim.player.mode = 0;
    events.length = 0;
    run(sim, 30);
    expect(events.some((e) => e.t === 'fx' && e.kind === 'cheer')).toBe(true);
  });
});

describe('gangues', () => {
  it('as duas gangues lutam entre si sem dar fama a quem só assiste', async () => {
    const sim = await create();
    sim.player.teleport({ x: 0, y: 40, z: 30 });
    sim.player.mode = 2;
    sim.story.start(MissionId.Gangues);
    const gang = () => sim.threats.list.filter((t) => t.kind === ThreatKind.GangRed || t.kind === ThreatKind.GangBlue);
    expect(gang().length).toBe(12);
    run(sim, 60 * 35);
    expect(gang().length).toBeLessThan(12);
    expect(sim.fame).toBeLessThanOrEqual(14);
  });

  it('o aríete derruba paredes por onde passa', async () => {
    const sim = await create();
    const def = [...sim.blocks.values()].find((b) => b.buildings.length)!;
    const b = def.buildings[0]!;
    const wall = def.chunks.slice(b.first, b.first + b.count).find((c) => c.level === 0 && c.face === 0)!;
    // O herói espera do outro lado do prédio: o caminho do aríete é através dele.
    sim.player.teleport({ x: wall.x, y: PLAYER_FEET, z: b.z - b.nz * 1.5 - 8 });
    sim.threats.spawn(ThreatKind.Demolisher, wall.x, 0, wall.z + 7);
    run(sim, 60 * 5);
    let broken = 0;
    for (const e of events) if (e.t === 'broken') broken += e.ids.length;
    expect(broken).toBeGreaterThan(3);
  });
});

describe('poder supremo', () => {
  const unleash = async (villainNearby: boolean) => {
    const sim = await create();
    sim.story.calm = true;
    if (villainNearby) sim.threats.spawn(ThreatKind.Piro, 40, 0, 30)!.stun = 999;
    events.length = 0;
    run(sim, 1, { ultimatePressed: true, aimOrigin: { x: 0, y: 2, z: 36 }, aimDir: { x: 0, y: 0, z: -1 } });
    run(sim, 60 * 4);
    let broken = 0;
    for (const e of events) if (e.t === 'broken') broken += e.ids.length;
    return { sim, broken };
  };

  it('arrasa o bairro e transforma o herói em vilão', async () => {
    const { sim, broken } = await unleash(false);
    expect(broken).toBeGreaterThan(300);
    expect(sim.fame).toBeLessThan(-45);
  }, 120_000);

  it('não conta contra a reputação quando é usado num combate', async () => {
    const { sim, broken } = await unleash(true);
    expect(broken).toBeGreaterThan(300);
    expect(sim.fame).toBeGreaterThan(-20);
  }, 120_000);
});
