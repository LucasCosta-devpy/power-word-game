import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';

beforeAll(async () => { await RAPIER.init(); });

describe('cidade em repouso', () => {
  it('roda 2 minutos sem quebrar nada sozinha e sem travar o trânsito', async () => {
    const sim = await Simulation.create(RAPIER, 1337);
    // Sem ocorrências: aqui só a rotina da cidade.
    sim.story.calm = true;
    const last = new Map<number, { x: number; z: number; moved: number; age: number }>();
    let time = 0;
    let worst = 0;
    let broken = 0;
    let woken = 0;
    for (let i = 1; i <= 7200; i++) {
      const start = performance.now();
      sim.step();
      const took = performance.now() - start;
      time += took;
      worst = Math.max(worst, took);
      for (const e of sim.takeEvents()) if (e.t === 'broken') broken += e.ids.length;
      if (i % 60 !== 0) continue;
      for (const c of sim.vehicles.list) {
        if (c.disturbed) woken++;
        if (!c.route) continue;
        const p = c.body.translation();
        const s = last.get(c.uid) ?? { x: p.x, z: p.z, moved: 0, age: 0 };
        s.moved += Math.hypot(p.x - s.x, p.z - s.z);
        s.x = p.x; s.z = p.z; s.age++;
        last.set(c.uid, s);
      }
    }
    const veterans = [...last.values()].filter((s) => s.age > 20);
    const stuck = veterans.filter((s) => s.moved / s.age < 1.5).length;
    console.log({ msPorPasso: +(time / 7200).toFixed(2), piorPasso: +worst.toFixed(1), carros: sim.vehicles.list.length, pessoas: sim.pedestrians.list.length, veteranos: veterans.length, stuck, woken, broken });
    expect(broken).toBe(0);
    expect(woken).toBe(0);
    expect(veterans.length).toBeGreaterThan(10);
    expect(stuck / veterans.length).toBeLessThan(0.15);
    for (const c of sim.vehicles.list) expect(c.body.translation().y).toBeGreaterThan(0.3);
    for (const p of sim.pedestrians.list) expect(Math.hypot(p.x - sim.player.pos.x, p.z - sim.player.pos.z)).toBeLessThan(260);
  }, 180_000);
});
