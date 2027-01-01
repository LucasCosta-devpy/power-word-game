import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { PLAYER_FEET, blockCenter } from '../src/shared/constants';
import { PedState, type SimEvent } from '../src/shared/protocol';
import { cityPopulation, familyOf, findPerson } from '../src/shared/society';
import { PropType, doorOf, generateBlock, hasStop } from '../src/shared/worldgen';
import { Simulation } from '../src/sim/simulation';
import type { Ped } from '../src/sim/pedestrians';

const SEED = 1337;
beforeAll(async () => { await RAPIER.init(); });

const events: SimEvent[] = [];
const create = () => {
  events.length = 0;
  return Simulation.create(RAPIER, SEED, null);
};
const run = (sim: Simulation, steps: number) => {
  for (let i = 0; i < steps; i++) {
    sim.step();
    events.push(...sim.takeEvents());
  }
};
const age = (p: Ped) => findPerson(SEED, p.person)!.age;
/** Põe alguém de idade escolhida num ponto da praça. */
const person = (sim: Simulation, minor: boolean) => {
  const p = sim.pedestrians.add(0, 30, 30, PedState.Walk)!;
  p.minor = minor;
  return { p, slot: sim.pedestrians.slots.indexOf(p) };
};

describe('violência só contra adultos', () => {
  it('dois golpes matam um adulto; uma criança só corre', async () => {
    const sim = await create();
    let killed = 0;
    sim.pedestrians.onKilled = () => { killed++; };
    const adult = person(sim, false);
    sim.pedestrians.hurt(adult.slot, 2, 3, 0, true);
    expect(adult.p.state).toBe(PedState.Down);
    sim.pedestrians.hurt(adult.slot, 2, 3, 0, true);
    expect(adult.p.state).toBe(PedState.Dead);
    expect(killed).toBe(1);
    const child = person(sim, true);
    for (let i = 0; i < 4; i++) sim.pedestrians.hurt(child.slot, 4, 8, 0, true);
    expect(child.p.state).toBe(PedState.Flee);
    expect(child.p.lost).toBe(0);
    expect(sim.pedestrians.grab(child.slot)).toBe(false);
    expect(age(adult.p)).toBeGreaterThan(17);
  }, 60_000);

  it('jogar do alto mata; com a violência desligada a pessoa só cai', async () => {
    for (const violence of [true, false]) {
      const sim = await create();
      sim.pedestrians.violence = violence;
      const { p, slot } = person(sim, false);
      expect(sim.pedestrians.grab(slot)).toBe(true);
      sim.pedestrians.carry(slot, 24, 60, 24, 0);
      sim.pedestrians.drop(slot, { x: 0, y: 0, z: 0 });
      run(sim, 60 * 4);
      expect(p.y).toBeLessThan(20);
      expect(p.state === PedState.Dead).toBe(violence);
    }
  }, 120_000);

  it('o herói agarra com E e a pessoa vai junto', async () => {
    const sim = await create();
    const { p } = person(sim, false);
    sim.player.teleport({ x: 30, y: PLAYER_FEET + 0.05, z: 29 });
    p.x = 30; p.z = 30;
    p.state = PedState.Sit;
    sim.setInput({ ...(await import('../src/shared/protocol')).emptyInput(), grabPressed: true, aimDir: { x: 0, y: 0, z: 1 } });
    run(sim, 1);
    expect(sim.player.holding?.type).toBe('ped');
    expect(p.state).toBe(PedState.Held);
  }, 60_000);
});

describe('vida da cidade', () => {
  it('há pontos de ônibus, com gente esperando que embarca', async () => {
    const sim = await create();
    let spot: { i: number; j: number } | null = null;
    for (let i = -3; i <= 3 && !spot; i++) for (let j = -3; j <= 3; j++) if (hasStop(i, j)) { spot = { i, j }; break; }
    const def = generateBlock(SEED, spot!.i, spot!.j);
    const stop = def.props.find((p) => p.type === PropType.Stop)!;
    expect(stop).toBeDefined();
    sim.player.teleport({ x: blockCenter(spot!.i), y: 40, z: blockCenter(spot!.j) });
    sim.player.mode = 2;
    run(sim, 60);
    const waiting = () => sim.pedestrians.list.filter((p) => p.state === PedState.Wait && p.task.stop === def.key);
    expect(waiting().length).toBeGreaterThan(0);
    let boarded = false;
    for (let i = 0; i < 90 && !boarded; i++) {
      run(sim, 60);
      boarded = waiting().some((p) => p.task.vanish);
    }
    expect(boarded).toBe(true);
  }, 180_000);

  it('parede quebrada põe moradores para fora e deixa gente presa no alto', async () => {
    const sim = await create();
    const def = [...sim.blocks.values()].find((d) => d.buildings.some((b) => b.levels >= 4 && doorOf(d, b)))!;
    const b = def.buildings.find((x) => x.levels >= 4 && doorOf(def, x))!;
    sim.player.teleport({ x: b.x, y: 60, z: b.z });
    sim.player.mode = 2;
    run(sim, 30);
    const wall = def.chunks.find((c) => c.building === b.id && c.level === 2 && c.kind !== 2)!;
    sim.destruction.damage(def.key * 4096 + wall.id, 100, { x: 0, y: 0, z: 0 });
    run(sim, 5);
    expect(sim.pedestrians.list.some((p) => p.state === PedState.Flee && p.origin === def.key)).toBe(true);
    const trapped = sim.pedestrians.list.find((p) => p.state === PedState.Trapped)!;
    expect(trapped.y).toBeGreaterThan(4);
    expect(sim.pedestrians.grab(sim.pedestrians.slots.indexOf(trapped))).toBe(!trapped.minor);
  }, 120_000);
});

describe('avatares novos', () => {
  const aim = { aimOrigin: { x: 30, y: 2, z: 20 }, aimDir: { x: 0, y: 0, z: 1 } };
  const input = async (sim: Simulation, extra: object) => {
    sim.setInput({ ...(await import('../src/shared/protocol')).emptyInput(), ...aim, ...extra });
    run(sim, 1);
  };

  it('a Mola estica o braço até um alvo distante e se lança como estilingue', async () => {
    const sim = await create();
    sim.player.teleport({ x: 30, y: PLAYER_FEET + 0.05, z: 20 });
    run(sim, 30);
    sim.player.transform(8);
    await input(sim, { beamHeld: true });
    expect(events.some((e) => e.t === 'fx' && e.kind === 'stretch')).toBe(true);
    await input(sim, { breathPressed: true });
    run(sim, 20);
    expect(Math.hypot(sim.player.vel.x, sim.player.vel.z)).toBeGreaterThan(20);
  }, 60_000);

  it('o Metamorfo gira pelos bichos e cada um tem o próprio jeito', async () => {
    const sim = await create();
    sim.player.transform(9);
    const seen = new Set<string>([sim.player.form.name]);
    for (let i = 0; i < 7; i++) {
      run(sim, 70);
      await input(sim, { breathPressed: true });
      seen.add(sim.player.form.name);
    }
    expect(seen.size).toBeGreaterThanOrEqual(7);
    run(sim, 70);
    sim.player.transform(11);
    expect(sim.player.form.flies).toBe(true);
  }, 60_000);
});

describe('raio laser', () => {
  it('corta a cabeça ou o braço de um adulto; protegidos saem inteiros', async () => {
    const sim = await create();
    const from = { x: 0, y: 2, z: 0 };
    const a = person(sim, false);
    sim.pedestrians.slice(a.slot, 1.7, from, true);
    expect(a.p.state).toBe(PedState.Dead);
    expect(a.p.lost).toBe(16);
    sim.pedestrians.slice(a.slot, 1, from, true);
    expect(a.p.lost & 3).toBeGreaterThan(0);
    const child = person(sim, true);
    sim.pedestrians.slice(child.slot, 1.7, from, true);
    expect(child.p.state).not.toBe(PedState.Dead);
    expect(child.p.lost).toBe(0);
  }, 60_000);
});

describe('gravidez e bebês', () => {
  it('acontecem só com adultas e mudam com os dias', () => {
    const city = cityPopulation(SEED, 0, 0);
    const seen = new Set<number>();
    let changed = 0;
    for (const p of city.people) {
      const now = familyOf(city, p, 0).stage;
      for (let day = 0; day < 15; day++) {
        const { stage } = familyOf(city, p, day);
        if (!stage) continue;
        expect(p.age).toBeGreaterThanOrEqual(20);
        seen.add(stage);
        if (stage !== now) changed++;
      }
    }
    expect([...seen].sort()).toEqual([1, 2]);
    expect(changed).toBeGreaterThan(0);
  });
});
