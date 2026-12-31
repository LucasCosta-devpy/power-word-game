import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { PLAYER_FEET } from '../src/shared/constants';
import { AVATARS, FORMS, FormId } from '../src/shared/forms';
import { PlayerMode, emptyInput, type InputState } from '../src/shared/protocol';
import { Simulation } from '../src/sim/simulation';

beforeAll(async () => { await RAPIER.init(); });

const run = (sim: Simulation, steps: number, input?: Partial<InputState>) => {
  for (let i = 0; i < steps; i++) {
    if (input) sim.setInput({ ...emptyInput(), ...input });
    sim.step();
  }
};
const ready = async (form: FormId) => {
  const sim = await Simulation.create(RAPIER, 1337);
  sim.player.teleport({ x: 0, y: PLAYER_FEET + 0.05, z: 30 });
  run(sim, 30);
  sim.player.transform(form);
  run(sim, 60);
  return sim;
};
const aim = { aimOrigin: { x: 0, y: 3, z: 36 }, aimDir: { x: 0, y: -0.02, z: -1 } };

describe('avatares', () => {
  it('troca de avatar e respeita quem não voa', async () => {
    const sim = await ready(FormId.Colosso);
    expect(sim.player.form.name).toBe('Colosso');
    run(sim, 1, { flyPressed: true });
    expect(sim.player.mode).not.toBe(PlayerMode.Flying);
    sim.player.health = 100;
    sim.player.hurt(20);
    expect(sim.player.health).toBeCloseTo(93, 0);
  });

  it('Faísca corre muito mais que o herói normal, sem ligar nada', async () => {
    const sim = await ready(FormId.Faisca);
    const z = sim.player.pos.z;
    run(sim, 60, { moveZ: 1, sprint: true, aimDir: { x: 0, y: 0, z: -1 } });
    expect(z - sim.player.pos.z).toBeGreaterThan(30);
  });

  it('todos os poderes funcionam e gastam energia', async () => {
    for (const form of FORMS.slice(0, AVATARS)) {
      const sim = await ready(form.id);
      sim.takeEvents();
      const from = { ...sim.player.pos };
      run(sim, 1, { beamHeld: true, ...aim });
      run(sim, 20, { beamHeld: true, ...aim });
      expect(sim.player.energy, `${form.name} V`).toBeLessThan(100);
      if (form.id === FormId.Umbra) expect(Math.hypot(sim.player.pos.x - from.x, sim.player.pos.z - from.z)).toBeGreaterThan(8);
      sim.player.energy = 100;
      run(sim, 1, { breathPressed: true, ...aim });
      // O G do Metamorfo troca de bicho em vez de gastar energia.
      if (form.id === FormId.Metamorfo) expect(sim.player.form.id).not.toBe(form.id);
      else expect(sim.player.energy, `${form.name} G`).toBeLessThan(80);
      run(sim, 200, {});
      expect(sim.takeEvents().some((e) => e.t === 'fx'), form.name).toBe(true);
      expect(Number.isFinite(sim.player.pos.x + sim.player.pos.y + sim.player.pos.z)).toBe(true);
    }
  }, 60_000);

  it('o avatar é salvo junto com o jogo', async () => {
    const sim = await ready(FormId.Nevasca);
    const restored = await Simulation.create(RAPIER, 1337, sim.serialize());
    expect(restored.player.form.id).toBe(FormId.Nevasca);
  });
});
