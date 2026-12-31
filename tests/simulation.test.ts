import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseSave } from '../src/save/storage';
import { DEBRIS_MAX, PLAYER_FEET } from '../src/shared/constants';
import { H, PedState, PlayerMode, emptyInput, type InputState } from '../src/shared/protocol';
import { ChunkKind, generateWorld } from '../src/shared/worldgen';
import { Simulation } from '../src/sim/simulation';

const SEED = 1337;
beforeAll(async () => { await RAPIER.init(); });

const create = (save: Parameters<typeof Simulation.create>[2] = null) => Simulation.create(RAPIER, SEED, save);
const run = (sim: Simulation, steps: number, input?: Partial<InputState>) => {
  for (let i = 0; i < steps; i++) {
    if (input) sim.setInput({ ...emptyInput(), ...input });
    sim.step();
  }
};
const press = (sim: Simulation, input: Partial<InputState>) => {
  sim.setInput({ ...emptyInput(), ...input });
  sim.step();
  sim.setInput(emptyInput());
};
/** Posiciona o herói no chão ao lado de um ponto. */
const stand = (sim: Simulation, x: number, z: number) => {
  sim.player.teleport({ x, y: PLAYER_FEET + 0.05, z });
  run(sim, 20);
};

describe('geração do mundo', () => {
  it('é determinística por seed', () => {
    expect(generateWorld(42)).toEqual(generateWorld(42));
    expect(generateWorld(42).chunks).not.toEqual(generateWorld(43).chunks);
  });

  it('cria uma cidade com prédios de várias alturas e ids sequenciais', () => {
    const w = generateWorld(SEED);
    expect(w.buildings.length).toBeGreaterThan(80);
    expect(new Set(w.buildings.map((b) => b.levels)).size).toBeGreaterThan(4);
    expect(w.chunks.every((c, i) => c.id === i)).toBe(true);
  });
});

describe('movimento', () => {
  it('o herói cai e fica em pé no chão', async () => {
    const sim = await create();
    run(sim, 120);
    expect(sim.player.mode).toBe(PlayerMode.Ground);
    expect(sim.player.pos.y).toBeCloseTo(PLAYER_FEET, 0);
  });

  it('anda na direção da câmera', async () => {
    const sim = await create();
    run(sim, 60);
    const z = sim.player.pos.z;
    run(sim, 60, { moveZ: 1, aimDir: { x: 0, y: 0, z: -1 } });
    expect(sim.player.pos.z).toBeLessThan(z - 4);
  });

  it('voa para cima e permanece no ar', async () => {
    const sim = await create();
    run(sim, 60);
    press(sim, { flyPressed: true });
    run(sim, 90, { up: true });
    expect(sim.player.mode).toBe(PlayerMode.Flying);
    const y = sim.player.pos.y;
    expect(y).toBeGreaterThan(15);
    run(sim, 90, {});
    expect(sim.player.pos.y).toBeGreaterThan(y - 1);
  });
});

describe('superforça', () => {
  it('o soco quebra a parede à frente e gera escombros', async () => {
    const sim = await create();
    const wall = sim.def.chunks.find((c) => c.kind === ChunkKind.Wall && c.level === 0 && c.face === 0)!;
    stand(sim, wall.x, wall.z + 1.4);
    for (let i = 0; i < 6 && sim.destruction.alive[wall.id]; i++) {
      press(sim, { attackPressed: true, aimDir: { x: 0, y: 0, z: -1 } });
      run(sim, 24);
    }
    expect(sim.destruction.alive[wall.id]).toBe(0);
    expect(sim.debris.active).toBeGreaterThan(0);
  });

  it('levanta um carro e o arremessa', async () => {
    const sim = await create();
    const i = sim.def.cars.findIndex((c) => !c.traffic);
    const car = sim.vehicles.list[i]!;
    const at = car.body.translation();
    stand(sim, at.x - 2.2, at.z);
    sim.player.yaw = Math.PI / 2;
    press(sim, { grabPressed: true, aimDir: { x: 1, y: 0, z: 0 } });
    expect(sim.player.holding).toEqual({ type: 'car', i });
    run(sim, 40);
    expect(car.body.translation().y).toBeGreaterThan(2.5);
    const before = { ...car.body.translation() };
    const aim = { aimOrigin: { x: before.x + 6, y: 4, z: before.z }, aimDir: { x: -1, y: 0, z: 0 } };
    press(sim, { attackPressed: true, attackHeld: true, ...aim });
    run(sim, 40, { attackHeld: true, ...aim });
    press(sim, { attackReleased: true, ...aim });
    expect(sim.player.holding).toBeNull();
    run(sim, 30);
    const after = car.body.translation();
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(8);
  });

  it('a pancada no chão cria cratera e derruba quem está perto', async () => {
    const sim = await create();
    run(sim, 60);
    const ped = sim.pedestrians.list[0]!;
    ped.x = sim.player.pos.x + 3;
    ped.z = sim.player.pos.z;
    press(sim, { slamPressed: true });
    let down = false;
    for (let i = 0; i < 120; i++) {
      sim.step();
      down ||= ped.state === PedState.Down;
    }
    expect(down).toBe(true);
    expect(sim.serialize().craters.length).toBeGreaterThan(0);
  });
});

describe('voo e veículos', () => {
  it('voar em alta velocidade atravessa a parede', async () => {
    const sim = await create();
    // Face -z do primeiro prédio: dá para a rua, sem nada no caminho.
    const wall = sim.def.chunks.find((c) => c.kind === ChunkKind.Wall && c.level === 1 && c.face === 1)!;
    run(sim, 10);
    press(sim, { flyPressed: true });
    sim.player.teleport({ x: wall.x, y: wall.y, z: wall.z - 25 });
    run(sim, 100, { moveZ: 1, sprint: true, aimDir: { x: 0, y: 0, z: 1 } });
    expect(sim.destruction.alive[wall.id]).toBe(0);
  });

  it('um carro muito danificado explode uma única vez e fere quem está perto', async () => {
    const sim = await create();
    run(sim, 30);
    const i = sim.def.cars.findIndex((c) => !c.traffic);
    const at = sim.vehicles.list[i]!.body.translation();
    stand(sim, at.x - 3.5, at.z);
    sim.takeEvents();
    sim.vehicles.damage(i, 500, { x: at.x, y: at.y, z: at.z + 2 });
    run(sim, 100);
    expect(sim.vehicles.list[i]!.exploded).toBe(true);
    expect(sim.player.health).toBeLessThan(100);
    const explosions = sim.takeEvents().filter((e) => e.t === 'fx' && e.kind === 'explosion');
    expect(explosions).toHaveLength(1);
  });
});

describe('destruição estrutural', () => {
  it('um prédio desaba quando as paredes do térreo são destruídas', async () => {
    const sim = await create();
    const b = sim.def.buildings.find((x) => x.style === 'torre' && x.levels >= 6)!;
    const all = sim.def.chunks.slice(b.first, b.first + b.count);
    for (const c of all) if (c.level === 0 && c.kind !== ChunkKind.Slab) sim.destruction.damage(c.id, 100, { x: 0, y: 0, z: 0 });
    run(sim, 200);
    const standing = all.filter((c) => sim.destruction.alive[c.id]).length;
    expect(standing / all.length).toBeLessThan(0.1);
    expect(sim.debris.active).toBeLessThanOrEqual(DEBRIS_MAX);
  });

  it('nenhuma laje fica flutuando sem parede por perto', async () => {
    const sim = await create();
    const b = sim.def.buildings.find((x) => x.style === 'torre' && x.levels >= 6)!;
    const all = sim.def.chunks.slice(b.first, b.first + b.count);
    // Remove todas as paredes dos andares 3 em diante, deixando as lajes.
    for (const c of all) if (c.level >= 3 && c.kind !== ChunkKind.Slab) sim.destruction.damage(c.id, 100, { x: 0, y: 0, z: 0 });
    // Só a regra de apoio, sem física: escombros caindo também quebram andares.
    for (let i = 0; i < 200; i++) sim.destruction.update();
    expect(all.filter((c) => c.level > 3 && sim.destruction.alive[c.id])).toHaveLength(0);
    expect(all.filter((c) => c.level < 3 && c.kind === ChunkKind.Slab).every((c) => sim.destruction.alive[c.id])).toBe(true);
  });

  it('uma sequência de socos abre um buraco sem derrubar a torre', async () => {
    const sim = await create();
    const b = sim.def.buildings.find((x) => x.style === 'torre' && x.levels >= 10)!;
    const front = sim.def.chunks.slice(b.first, b.first + b.count).filter((c) => c.level === 0 && c.face === 1);
    stand(sim, front[0]!.x + 1.5, front[0]!.z - 1.4);
    for (let i = 0; i < 7; i++) {
      press(sim, { attackPressed: true, aimDir: { x: 0, y: 0.05, z: 1 } });
      run(sim, 25);
    }
    run(sim, 200);
    const all = sim.def.chunks.slice(b.first, b.first + b.count);
    const standing = all.filter((c) => sim.destruction.alive[c.id]).length;
    expect(standing).toBeLessThan(all.length);
    expect(standing / all.length).toBeGreaterThan(0.8);
  });

  it('um único módulo removido não derruba o prédio', async () => {
    const sim = await create();
    const b = sim.def.buildings[0]!;
    sim.destruction.damage(b.first, 100, { x: 0, y: 0, z: 0 });
    run(sim, 30);
    const standing = sim.def.chunks.slice(b.first, b.first + b.count).filter((c) => sim.destruction.alive[c.id]).length;
    expect(standing).toBe(b.count - 1);
  });
});

describe('pedestres', () => {
  it('fogem, se abrigam ou observam após uma explosão', async () => {
    const sim = await create();
    const ped = sim.pedestrians.list[0]!;
    sim.explode({ x: ped.x + 9, y: 1, z: ped.z }, 4);
    run(sim, 70);
    expect([PedState.Flee, PedState.Cower, PedState.Watch]).toContain(ped.state);
  });
});

describe('salvamento', () => {
  it('restaura destruição e posição', async () => {
    const sim = await create();
    run(sim, 30);
    sim.destruction.damage(10, 100, { x: 0, y: 0, z: 0 });
    stand(sim, 20, 30);
    const data = sim.serialize();
    const restored = await create(parseSave(JSON.parse(JSON.stringify(data))));
    expect(restored.destruction.alive[10]).toBe(0);
    expect(restored.debris.active).toBe(sim.debris.active);
    expect(restored.player.pos.x).toBeCloseTo(20, 0);
    expect(restored.player.pos.z).toBeCloseTo(30, 0);
  });

  it('rejeita versões desconhecidas e dados corrompidos', () => {
    expect(parseSave({ version: 999 })).toBeNull();
    expect(parseSave(null)).toBeNull();
    expect(parseSave('x')).toBeNull();
  });

  it('o snapshot tem o tamanho do layout', async () => {
    const sim = await create();
    run(sim, 5);
    const out = new Float32Array(sim.layout.length);
    sim.writeSnapshot(out);
    expect(out[H.health]).toBe(100);
    expect(out.every((v) => Number.isFinite(v))).toBe(true);
  });
});
