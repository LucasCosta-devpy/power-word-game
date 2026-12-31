import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_HALF } from '../src/shared/constants';
import { Simulation } from '../src/sim/simulation';

beforeAll(async () => { await RAPIER.init(); });

describe('cidade em repouso', () => {
  it('roda 2 minutos sem quebrar nada sozinha e sem travar o trânsito', async () => {
    const sim = await Simulation.create(RAPIER, 1337);
    const traffic = sim.vehicles.list.filter((c) => c.route);
    const last = traffic.map((c) => ({ ...c.body.translation() }));
    const travelled = traffic.map(() => 0);
    let time = 0;
    for (let i = 1; i <= 7200; i++) {
      const start = performance.now();
      sim.step();
      time += performance.now() - start;
      if (i % 60 === 0) {
        traffic.forEach((c, n) => {
          const p = c.body.translation();
          travelled[n]! += Math.hypot(p.x - last[n]!.x, p.z - last[n]!.z);
          last[n] = { ...p };
        });
        sim.takeEvents();
      }
    }
    const stuck = travelled.filter((d) => d < 60).length;
    const damaged = sim.vehicles.list.filter((c) => c.health < 100).length;
    const woken = traffic.filter((c) => !c.route).length;
    const broken = sim.destruction.destroyedIds().length;
    console.log({ msPorPasso: +(time / 7200).toFixed(2), stuck, damaged, woken, broken, mediaPercorrida: Math.round(travelled.reduce((a, b) => a + b, 0) / travelled.length) });
    expect(broken).toBe(0);
    expect(damaged).toBe(0);
    expect(woken).toBe(0);
    expect(stuck).toBeLessThanOrEqual(2);
    for (const p of sim.pedestrians.list) expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeLessThan(CITY_HALF + 10);
    for (const c of sim.vehicles.list) expect(c.body.translation().y).toBeGreaterThan(0.3);
  }, 120_000);
});
