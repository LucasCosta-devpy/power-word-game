import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseSave } from '../src/save/storage';
import { Gesture, PedState, type SimEvent } from '../src/shared/protocol';
import { biography, cityPopulation, findPerson, lookOf, presentAt, relatives, routine } from '../src/shared/society';
import { decide, type Percept } from '../src/sim/brain';
import { Simulation } from '../src/sim/simulation';

const SEED = 1337;
beforeAll(async () => { await RAPIER.init(); });

describe('sociedade', () => {
  const city = cityPopulation(SEED, 0, 0);

  it('tem famílias coerentes: pais mais velhos, vínculos nos dois sentidos', () => {
    expect(city.people.length).toBeGreaterThanOrEqual(1100);
    let children = 0;
    let couples = 0;
    for (const p of city.people) {
      expect(findPerson(SEED, p.id)).toBe(p);
      for (const c of p.children) {
        expect(city.people[c]!.parents).toContain(p.index);
        expect(p.age - city.people[c]!.age).toBeGreaterThanOrEqual(17);
      }
      if (p.partner !== null) { expect(city.people[p.partner]!.partner).toBe(p.index); couples++; }
      if (p.parents.length) children++;
    }
    expect(children).toBeGreaterThan(200);
    expect(couples).toBeGreaterThan(200);
  });

  it('cada pessoa tem rotina, história, aparência e parentes', () => {
    const kid = city.people.find((p) => p.age >= 7 && p.age <= 11 && p.parents.length)!;
    expect(routine(kid, 10 - kid.offset).activity).toBe('escola');
    expect(routine(kid, 2 - kid.offset).activity).toBe('dormindo');
    expect(relatives(city, kid).map((r) => r.relation).some((r) => r === 'Mãe' || r === 'Pai')).toBe(true);
    expect(biography(city, kid)[0]).toContain('nasceu em Nova Aurora');
    expect(lookOf(kid)).toEqual(lookOf(kid));
    expect(lookOf(kid).scale).toBeLessThan(0.8);
    expect([...presentAt(city, SEED, 12).values()].flat().length).toBeGreaterThan(400);
  });

  it('é a mesma cidade para a mesma seed', () => {
    const again = cityPopulation(SEED + 1, 0, 0);
    expect(again.people[5]).not.toEqual(city.people[5]);
    expect(cityPopulation(SEED, 0, 0).people[5]).toEqual(city.people[5]);
  });
});

describe('árvore de decisão', () => {
  const city = cityPopulation(SEED, 0, 0);
  const percept = (over: Partial<Percept>): Percept => {
    const person = city.people.find((p) => p.age > 30)!;
    return { person, routine: routine(person, 10), danger: false, distance: 50, altitude: 0, holding: false, fame: 0, guardian: null, child: null, fallenNear: false, whim: 0.2, ...over };
  };

  it('segue a rotina quando não há nada acontecendo', () => {
    expect(decide(percept({})).path[1]).toBe('Seguir a rotina');
  });

  it('criança em perigo corre para a família; vilão provoca medo ou vaia', () => {
    const kid = city.people.find((p) => p.age < 10)!;
    expect(decide(percept({ person: kid, danger: true, guardian: 'Ana' })).choice.action).toBe('Correr para a família');
    const villain = decide(percept({ distance: 5, fame: -60 }));
    expect([Gesture.Fear, Gesture.Point]).toContain(villain.choice.gesture);
  });
});

describe('pessoas na rua', () => {
  it('cada um é um morador diferente, e eles percebem o herói', async () => {
    const sim = await Simulation.create(RAPIER, SEED);
    const ids = sim.pedestrians.list.map((p) => p.person);
    expect(new Set(ids).size).toBe(ids.length);
    for (let i = 0; i < 60; i++) sim.step();
    const events: SimEvent[] = [];
    const ped = sim.pedestrians.list.find((p) => p.state === PedState.Walk)!;
    sim.player.teleport({ x: ped.x + 4, y: 1, z: ped.z });
    for (let i = 0; i < 120; i++) { sim.step(); events.push(...sim.takeEvents()); }
    expect(ped.gesture).not.toBe(Gesture.None);
    expect(ped.path.length).toBeGreaterThan(1);
    expect(sim.pedestrians.savedMemories().length).toBeGreaterThan(0);
    const card = sim.pedestrians.describe(sim.pedestrians.slots.indexOf(ped))!;
    expect(card.story.length).toBeGreaterThan(2);
  });

  it('salvamento da versão anterior continua valendo', async () => {
    const sim = await Simulation.create(RAPIER, SEED);
    const data = sim.serialize() as unknown as Record<string, unknown>;
    delete data.hour;
    delete data.fame;
    delete data.memories;
    const old = parseSave({ ...data, version: 2 });
    expect(old?.hour).toBe(9);
    expect(old?.fame).toBe(0);
  });
});
