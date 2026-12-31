import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseSave } from '../src/save/storage';
import { DEBRIS_MAX, MACRO, PITCH, PLAYER_FEET, SPACE_ALT, blockCenter, blockKey } from '../src/shared/constants';
import { H, PedState, PlayerMode, SNAPSHOT_LENGTH, emptyInput, type InputState } from '../src/shared/protocol';
import { ChunkKind, SPAWN, generateBlock, isCity, segment, themeOf, type BuildingDef } from '../src/shared/worldgen';
import { chunkId } from '../src/sim/destruction';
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
  run(sim, 30);
};
const zero = { x: 0, y: 0, z: 0 };
/** Primeiro prédio carregado que satisfaz a condição. */
const building = (sim: Simulation, test: (b: BuildingDef) => boolean) => {
  for (const def of sim.blocks.values()) {
    const b = def.buildings.find(test);
    if (b) return { def, b, chunks: def.chunks.slice(b.first, b.first + b.count) };
  }
  throw new Error('nenhum prédio encontrado');
};
const parkedHatch = (sim: Simulation) => sim.vehicles.slots.findIndex((c) => c && !c.route && Math.abs(c.body.translation().z - 36) < 1 && c.body.translation().x > 0 && c.body.translation().x < 8);

describe('geração do mundo', () => {
  it('é determinística por seed e por quarteirão', () => {
    expect(generateBlock(42, 3, -7)).toEqual(generateBlock(42, 3, -7));
    expect(generateBlock(42, 1, 1).chunks).not.toEqual(generateBlock(43, 1, 1).chunks);
  });

  it('tem países diferentes lado a lado, com campo entre as cidades', () => {
    expect(new Set([themeOf(0, 0), themeOf(24, 0), themeOf(0, 24), themeOf(-24, 0)]).size).toBe(4);
    expect(generateBlock(SEED, 0, -1).city).toBe(true);
    expect(generateBlock(SEED, 14, 8).city).toBe(false);
    expect(generateBlock(SEED, 14, 8).buildings.length).toBeLessThan(2);
  });

  it('cada país tem um marco e a cidade mistura vários tipos de quarteirão', () => {
    const marks = new Set<string>();
    for (let m = 0; m < 5; m++) {
      const block = generateBlock(SEED, m * MACRO + 3, 3);
      expect(block.kind).toBe('monumento');
      expect(block.buildings[0]!.style).toBe('marco');
      marks.add(JSON.stringify(block.buildings[0]!.tiers));
    }
    expect(marks.size).toBe(5);
    const kinds = new Set<string>();
    for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) if (isCity(i, j)) kinds.add(generateBlock(SEED, i, j).kind);
    for (const k of ['centro', 'comercial', 'residencial', 'estadio', 'shopping', 'feira', 'vila', 'industria', 'obra']) expect(kinds, k).toContain(k);
  });

  it('funciona muito longe da origem', () => {
    const far = generateBlock(SEED, 900, -900);
    expect(far.kind).toBeTruthy();
    expect(Number.isFinite(far.key)).toBe(true);
  });

  it('liga as cidades por estradas contínuas', () => {
    for (let x = 0; x < 36; x++) expect(segment(x, 0, 0)).toBe(true);
  });
});

describe('carregamento por região', () => {
  it('carrega ao redor do herói e descarrega o que ficou para trás', async () => {
    const sim = await create();
    expect(sim.blocks.size).toBe(49);
    const start = blockKey(0, 0);
    sim.player.teleport({ x: blockCenter(28), y: 60, z: blockCenter(0) });
    sim.player.mode = PlayerMode.Flying;
    run(sim, 120);
    expect(sim.blocks.has(start)).toBe(false);
    expect(sim.blocks.has(blockKey(28, 0))).toBe(true);
    expect(sim.blocks.size).toBeLessThanOrEqual(81);
    expect(sim.vehicles.list.length).toBeGreaterThan(5);
    expect(sim.pedestrians.list.length).toBeGreaterThan(20);
  });

  it('lembra a destruição depois de descarregar', async () => {
    const sim = await create();
    const { def, b } = building(sim, () => true);
    const id = chunkId(def.key, b.first);
    sim.destruction.damage(id, 100, zero);
    sim.player.teleport({ x: blockCenter(30), y: 60, z: 0 });
    sim.player.mode = PlayerMode.Flying;
    run(sim, 90);
    expect(sim.blocks.has(def.key)).toBe(false);
    sim.player.teleport({ x: SPAWN.x, y: 60, z: SPAWN.z });
    run(sim, 90);
    expect(sim.blocks.has(def.key)).toBe(true);
    expect(sim.destruction.isAlive(id)).toBe(false);
  });
});

describe('movimento', () => {
  it('o herói fica em pé no chão', async () => {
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
    expect(sim.player.pos.z).toBeLessThan(z - 3);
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
    const { def, chunks } = building(sim, () => true);
    const wall = chunks.find((c) => c.kind === ChunkKind.Wall && c.level === 0 && c.face === 0)!;
    stand(sim, wall.x, wall.z + 1.4);
    const id = chunkId(def.key, wall.id);
    for (let i = 0; i < 6 && sim.destruction.isAlive(id); i++) {
      press(sim, { attackPressed: true, aimDir: { x: 0, y: 0, z: -1 } });
      run(sim, 24);
    }
    expect(sim.destruction.isAlive(id)).toBe(false);
    expect(sim.debris.active).toBeGreaterThan(0);
  });

  it('levanta um carro e o arremessa', async () => {
    const sim = await create();
    const i = parkedHatch(sim);
    expect(i).toBeGreaterThanOrEqual(0);
    const car = sim.vehicles.slots[i]!;
    const at = car.body.translation();
    stand(sim, at.x - 2.2, at.z);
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
    // Face -z de um prédio ao norte da praça: dá para a rua, sem nada no caminho.
    const { def, chunks } = building(sim, (b) => b.z < -PITCH / 2 - 8 && b.x > 0 && b.x < PITCH);
    const wall = chunks.find((c) => c.kind === ChunkKind.Wall && c.level === 1 && c.face === 0)!;
    press(sim, { flyPressed: true });
    sim.player.teleport({ x: wall.x, y: wall.y, z: wall.z + 14 });
    run(sim, 100, { moveZ: 1, sprint: true, aimDir: { x: 0, y: 0, z: -1 } });
    expect(sim.destruction.isAlive(chunkId(def.key, wall.id))).toBe(false);
  });

  it('um carro muito danificado explode uma única vez e fere quem está perto', async () => {
    const sim = await create();
    run(sim, 30);
    const i = parkedHatch(sim);
    const at = sim.vehicles.slots[i]!.body.translation();
    stand(sim, at.x - 3.5, at.z);
    sim.takeEvents();
    sim.vehicles.damage(i, 500, { x: at.x, y: at.y, z: at.z + 2 });
    run(sim, 100);
    expect(sim.vehicles.slots[i]!.exploded).toBe(true);
    expect(sim.player.health).toBeLessThan(100);
    expect(sim.takeEvents().filter((e) => e.t === 'fx' && e.kind === 'explosion')).toHaveLength(1);
  });
});

describe('destruição estrutural', () => {
  it('um prédio desaba quando as paredes do térreo são destruídas', async () => {
    const sim = await create();
    const { def, chunks } = building(sim, (b) => b.style === 'torre' && b.levels >= 6);
    for (const c of chunks) if (c.level === 0 && c.kind !== ChunkKind.Slab) sim.destruction.damage(chunkId(def.key, c.id), 100, zero);
    run(sim, 200);
    const standing = chunks.filter((c) => sim.destruction.isAlive(chunkId(def.key, c.id))).length;
    expect(standing / chunks.length).toBeLessThan(0.1);
    expect(sim.debris.active).toBeLessThanOrEqual(DEBRIS_MAX);
  });

  it('nenhuma laje fica flutuando sem parede por perto', async () => {
    const sim = await create();
    const { def, chunks } = building(sim, (b) => b.style === 'torre' && b.levels >= 6);
    const alive = (c: { id: number }) => sim.destruction.isAlive(chunkId(def.key, c.id));
    for (const c of chunks) if (c.level >= 3 && c.kind !== ChunkKind.Slab) sim.destruction.damage(chunkId(def.key, c.id), 100, zero);
    // Só a regra de apoio, sem física: escombros caindo também quebram andares.
    for (let i = 0; i < 200; i++) sim.destruction.update();
    expect(chunks.filter((c) => c.level > 3 && alive(c))).toHaveLength(0);
    expect(chunks.filter((c) => c.level < 3 && c.kind === ChunkKind.Slab).every(alive)).toBe(true);
  });

  it('uma sequência de socos abre um buraco sem derrubar a torre', async () => {
    const sim = await create();
    const { def, chunks } = building(sim, (b) => b.style === 'torre' && b.levels >= 8);
    const front = chunks.filter((c) => c.level === 0 && c.face === 1);
    stand(sim, front[0]!.x + 1.5, front[0]!.z - 1.4);
    for (let i = 0; i < 7; i++) {
      press(sim, { attackPressed: true, aimDir: { x: 0, y: 0.05, z: 1 } });
      run(sim, 25);
    }
    run(sim, 200);
    const standing = chunks.filter((c) => sim.destruction.isAlive(chunkId(def.key, c.id))).length;
    expect(standing).toBeLessThan(chunks.length);
    expect(standing / chunks.length).toBeGreaterThan(0.8);
  });
});

describe('vida na cidade', () => {
  it('tem gente em várias atividades, conversando, e animais', async () => {
    const sim = await create();
    const habits = new Set(sim.pedestrians.list.map((p) => p.state));
    for (const s of [PedState.Walk, PedState.Chat, PedState.Sit, PedState.Vendor, PedState.Jog]) expect(habits.has(s)).toBe(true);
    expect(sim.animals.slots.filter(Boolean).length).toBeGreaterThan(10);
    const said: string[] = [];
    for (let i = 0; i < 900; i++) {
      sim.step();
      for (const e of sim.takeEvents()) if (e.t === 'say') said.push(e.text);
    }
    expect(said.length).toBeGreaterThan(3);
  });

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
    const { def, b } = building(sim, () => true);
    const id = chunkId(def.key, b.first + 3);
    sim.destruction.damage(id, 100, zero);
    stand(sim, 0, 30);
    const data = sim.serialize();
    const restored = await create(parseSave(JSON.parse(JSON.stringify(data))));
    expect(restored.destruction.isAlive(id)).toBe(false);
    expect(restored.player.pos.z).toBeCloseTo(30, 0);
    expect(restored.debris.active).toBe(sim.debris.active);
  });

  it('rejeita versões antigas e dados corrompidos', () => {
    expect(parseSave({ version: 1 })).toBeNull();
    expect(parseSave(null)).toBeNull();
    expect(parseSave('x')).toBeNull();
  });

  it('o snapshot é preenchido só com números válidos', async () => {
    const sim = await create();
    run(sim, 5);
    const out = new Float32Array(SNAPSHOT_LENGTH);
    sim.writeSnapshot(out);
    expect(out[H.health]).toBe(100);
    expect(out.every((v) => Number.isFinite(v))).toBe(true);
  });
});

describe('novos poderes', () => {
  it('a supervelocidade corre muito mais que a corrida normal', async () => {
    const sim = await create();
    stand(sim, 0, 30);
    press(sim, { speedPressed: true });
    expect(sim.player.turbo).toBe(true);
    const z = sim.player.pos.z;
    run(sim, 60, { moveZ: 1, sprint: true, aimDir: { x: 0, y: 0, z: -1 } });
    expect(z - sim.player.pos.z).toBeGreaterThan(40);
  });

  it('sobe até a altitude do espaço em poucos segundos', async () => {
    const sim = await create();
    run(sim, 60);
    press(sim, { flyPressed: true });
    let steps = 0;
    for (; steps < 900 && sim.player.pos.y < SPACE_ALT; steps++) run(sim, 1, { up: true, sprint: true });
    expect(sim.player.pos.y).toBeGreaterThanOrEqual(SPACE_ALT);
    expect(steps).toBeLessThan(600);
  });

  it('a visão de calor atravessa uma parede sem ferir pessoas', async () => {
    const sim = await create();
    const { def, chunks } = building(sim, () => true);
    const wall = chunks.find((c) => c.kind === ChunkKind.Wall && c.level === 0 && c.face === 0)!;
    stand(sim, wall.x, wall.z + 6);
    const id = chunkId(def.key, wall.id);
    const aim = { beamHeld: true, aimOrigin: { x: wall.x, y: 1.85, z: wall.z + 10 }, aimDir: { x: 0, y: 0, z: -1 } };
    // Alguém no caminho do feixe, na frente da parede. Quem está atrás pode levar escombro.
    const ped = sim.pedestrians.list[0]!;
    ped.x = wall.x;
    ped.z = wall.z + 3;
    run(sim, 60, aim);
    expect(sim.destruction.isAlive(id)).toBe(false);
    expect(sim.player.energy).toBeLessThan(100);
    expect(ped.state).not.toBe(PedState.Down);
  });

  it('uma parede quebrada vira vários destroços menores que ela', async () => {
    const sim = await create();
    const { def, chunks } = building(sim, () => true);
    const wall = chunks.find((c) => c.kind === ChunkKind.Wall && c.level === 0 && c.face === 0)!;
    stand(sim, wall.x, wall.z + 20);
    sim.destruction.damage(chunkId(def.key, wall.id), 1000, zero);
    run(sim, 1);
    const pieces = sim.debris.slots.filter((s) => s.color >= 0);
    expect(pieces.length).toBeGreaterThanOrEqual(4);
    for (const s of pieces) expect(Math.max(s.hx, s.hy, s.hz)).toBeLessThan(Math.max(wall.hx, wall.hy, wall.hz));
  });

  it('o super sopro derruba quem está na frente', async () => {
    const sim = await create();
    stand(sim, 0, 30);
    const ped = sim.pedestrians.list[0]!;
    ped.x = sim.player.pos.x;
    ped.z = sim.player.pos.z - 7;
    press(sim, { breathPressed: true, aimOrigin: { x: 0, y: 2, z: 36 }, aimDir: { x: 0, y: 0, z: -1 } });
    expect(ped.state).toBe(PedState.Down);
  });

  it('desce do espaço sobre outro país já voando', async () => {
    const sim = await create();
    sim.travel({ x: blockCenter(36), y: 400, z: blockCenter(0) });
    run(sim, 120);
    expect(sim.player.mode).toBe(PlayerMode.Flying);
    expect(sim.player.pos.y).toBeGreaterThan(380);
    expect(sim.blocks.has(blockKey(36, 0))).toBe(true);
  });
});
