/**
 * Pedreiros: erguem os prédios em obra andar por andar e, quando a cidade se
 * acalma, reconstroem o que foi derrubado, de baixo para cima.
 */
import { CELL, PITCH, blockCenter } from '../shared/constants';
import { PedState, Role } from '../shared/protocol';

/** Lugares onde se constrói o tempo todo: obras na Terra e a base na Lua. */
const isSite = (def: BlockDef) => def.kind === 'obra' || def.kind === 'base';
import type { BlockDef } from '../shared/worldgen';
import type { SimContext } from './context';
import type { Destruction } from './destruction';
import type { Pedestrians } from './pedestrians';

/** Passos sem estrago até os pedreiros voltarem ao trabalho. */
const CALM = 60 * 40;

export class Construction {
  private crews = new Set<number>();
  private turn = 0;

  constructor(private ctx: SimContext, private destruction: Destruction, private pedestrians: Pedestrians) {}

  /** Antes de o quarteirão ganhar física: a obra nova só tem o térreo. */
  prepare(def: BlockDef) {
    if (!isSite(def) || this.destruction.destroyed.has(def.key)) return;
    const ids = def.chunks.filter((c) => c.level > 0).map((c) => c.id);
    this.destruction.destroyed.set(def.key, new Set(ids));
    this.ctx.events.push({ t: 'unbuilt', block: def.key, ids });
  }

  unload(key: number) {
    this.crews.delete(key);
  }

  update(step: number, blocks: Map<number, BlockDef>, player: { x: number; z: number }, quietSince: number) {
    if (step % 45 !== 0) return;
    const calm = step - quietSince > CALM;
    const sites = [...blocks.values()].filter((def) => {
      if (!this.destruction.destroyed.get(def.key)?.size) return false;
      if (Math.hypot(blockCenter(def.i) - player.x, blockCenter(def.j) - player.z) > PITCH * 2.5) return false;
      return isSite(def) || calm;
    });
    if (!sites.length) return;
    // Um quarteirão por vez recebe peças, em rodízio.
    const def = sites[this.turn++ % sites.length]!;
    const gone = [...this.destruction.destroyed.get(def.key)!].sort((a, b) => def.chunks[a]!.y - def.chunks[b]!.y || a - b);
    const built: number[] = [];
    for (const id of gone.slice(0, 2)) if (this.destruction.restore(def.key, id)) built.push(id);
    if (!built.length) return;
    this.ctx.events.push({ t: 'built', block: def.key, ids: built });
    const c = def.chunks[built[0]!]!;
    this.ctx.events.push({ t: 'fx', kind: 'dust', x: c.x, y: c.y, z: c.z, s: 1 });
    // Na Lua os astronautas já chegam com o quarteirão.
    if (def.kind === 'base' || this.crews.has(def.key)) return;
    this.crews.add(def.key);
    const b = def.buildings[c.building]!;
    const site = { x: b.x, z: b.z, w: b.nx * CELL + 3, d: b.nz * CELL + 3 };
    for (let k = 0; k < 3; k++) {
      const ped = this.pedestrians.add(def.key, b.x + site.w / 2, b.z + (k - 1) * 2, PedState.Work);
      if (ped) { ped.role = Role.Builder; ped.site = site; }
    }
  }
}
