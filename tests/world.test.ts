import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { MACRO, PITCH, PLAYER_FEET, blockCenter } from '../src/shared/constants';
import { PedState, Role, type SimEvent } from '../src/shared/protocol';
import { MOON_BASE, RIVER, SPAWN, cropStage, generateBlock, isCity, isWater, roadH, terrainHeight, terrainMesh, terrainOf } from '../src/shared/worldgen';
import { isLaw } from '../src/shared/threats';
import { Simulation } from '../src/sim/simulation';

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
const go = (sim: Simulation, i: number, j: number, y = PLAYER_FEET + 0.1) => {
  sim.player.teleport({ x: blockCenter(i), y, z: blockCenter(j) });
  run(sim, 40);
};

describe('relevo', () => {
  it('cada país tem rio com pontes, mar ao sul e serra a oeste', () => {
    for (const m of [0, MACRO]) {
      expect(terrainOf(m + RIVER, 0)).toBe('rio');
      expect(terrainOf(m, 13)).toBe('mar');
      expect(terrainOf(m - 14, 6)).toBe('montanha');
      expect(isCity(m + RIVER, 0)).toBe(false);
      expect(roadH(m + RIVER, 4)).toBe(true);
      expect(roadH(m + RIVER, 1)).toBe(false);
    }
    const bridge = generateBlock(SEED, RIVER, 0);
    expect(bridge.kind).toBe('rio');
    expect(bridge.buildings.every((b) => b.style === 'ponte')).toBe(true);
    expect(bridge.buildings.length).toBeGreaterThan(0);
    // No meio do rio há água; em cima da ponte, não.
    expect(isWater(blockCenter(RIVER), blockCenter(1))).toBe(true);
    expect(isWater(blockCenter(RIVER), 4 * PITCH + 2)).toBe(false);
  });

  it('a serra sobe muito e as bordas dos quarteirões casam', () => {
    let top = 0;
    for (let z = 100; z < 500; z += 4) top = Math.max(top, terrainHeight(-14 * PITCH, z));
    expect(top).toBeGreaterThan(40);
    expect(terrainHeight(blockCenter(0), blockCenter(0))).toBe(0);
    expect(terrainHeight(-14 * PITCH, blockCenter(0))).toBe(0);
    const a = terrainMesh(-15, 4, 4);
    const b = terrainMesh(-14, 4, 4);
    for (let row = 0; row <= 4; row++) expect(a.position[(row * 5 + 4) * 3 + 1]).toBeCloseTo(b.position[row * 5 * 3 + 1]!, 4);
  });

  it('o herói pousa na encosta em vez de atravessar o morro', async () => {
    const sim = await create();
    const [i, j] = [-14, 6];
    const ground = terrainHeight(blockCenter(i), blockCenter(j));
    expect(ground).toBeGreaterThan(8);
    go(sim, i, j, ground + 12);
    run(sim, 180);
    expect(sim.player.pos.y).toBeGreaterThan(ground - 4);
  }, 60_000);

  it('na água o herói nada', async () => {
    const sim = await create();
    go(sim, RIVER, 1);
    expect(sim.player.wading).toBe(true);
    go(sim, 0, 0);
    expect(sim.player.wading).toBe(false);
  }, 60_000);
});

const find = (kind: string) => {
  for (let r = 1; r < 16; r++) {
    for (let i = -r; i <= r; i++) {
      for (let j = -r; j <= r; j++) if (generateBlock(SEED, i, j).kind === kind) return { i, j };
    }
  }
  throw new Error(`sem quarteirão ${kind}`);
};

describe('trabalho', () => {
  it('lavradores trabalham no sítio conforme a lavoura', async () => {
    const sim = await create();
    const { i, j } = find('fazenda');
    go(sim, i, j);
    run(sim, 60 * 6);
    const farmers = sim.pedestrians.list.filter((p) => p.role === Role.Farmer);
    expect(farmers.length).toBeGreaterThan(0);
    expect(farmers.some((p) => /Plantando|Colhendo|Cuidando|Preparando|celeiro/.test(p.action))).toBe(true);
    expect(cropStage(1, 0)).toBeGreaterThanOrEqual(0);
    expect(cropStage(1, 23.9)).toBeLessThan(1);
  }, 60_000);

  it('a obra começa no térreo e os pedreiros levantam o prédio', async () => {
    const sim = await create();
    const { i, j } = find('obra');
    go(sim, i, j);
    const def = sim.blocks.get([...sim.blocks.values()].find((d) => d.i === i && d.j === j)!.key)!;
    expect(events.some((e) => e.t === 'unbuilt' && e.block === def.key)).toBe(true);
    const before = sim.destruction.destroyed.get(def.key)!.size;
    run(sim, 60 * 8);
    expect(sim.destruction.destroyed.get(def.key)!.size).toBeLessThan(before);
    expect(events.some((e) => e.t === 'built' && e.block === def.key)).toBe(true);
    expect(sim.pedestrians.list.some((p) => p.role === Role.Builder && p.state === PedState.Work)).toBe(true);
  }, 60_000);
});

describe('a Lua', () => {
  it('tem base em domo com astronautas construindo, sem ruas, polícia nem assaltos', async () => {
    const sim = await Simulation.create(RAPIER, SEED);
    sim.travel({ x: MOON_BASE.x, y: 40, z: MOON_BASE.z + 16 });
    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.player.gravity).toBeLessThan(0.3);
    const crew = sim.pedestrians.list.filter((p) => p.role === Role.Astronaut);
    expect(crew.length).toBeGreaterThanOrEqual(8);
    expect(crew.every((p) => !p.minor)).toBe(true);
    expect(sim.vehicles.list.filter((c) => c.route)).toHaveLength(0);
    sim.story.offend(90);
    const built: string[] = [];
    for (let i = 0; i < 60 * 45; i++) {
      sim.step();
      for (const e of sim.takeEvents()) if (e.t === 'built') built.push(e.t);
    }
    expect(sim.story.stars).toBe(0);
    expect(sim.threats.list.some((t) => isLaw(t.kind))).toBe(false);
    expect(built.length).toBeGreaterThan(0);
    sim.travel({ x: SPAWN.x, y: 40, z: SPAWN.z });
    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.player.gravity).toBe(1);
  }, 60000);
});
